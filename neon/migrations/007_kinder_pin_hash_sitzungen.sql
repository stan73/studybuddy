-- Härtung Stufe 1 / Punkt 1.5 — 2026-09-02
-- Kinder-PIN als bcrypt-Hash, Kind-Sitzung per Token, Sperre nach Fehlversuchen
--
-- Befund (production, vor der Änderung):
--   * children.pin hielt die PIN aller 5 Kinder im KLARTEXT; Constraint
--     children_pin_check (^[A-Za-z0-9]+$, 8–50 Zeichen) — ein Hash passt da nicht
--     hinein. Die Client-Rollen anonymous/authenticated hatten SELECT/INSERT/UPDATE
--     auf der Spalte; die Eltern-Abfrage select('*') zog die PINs in localStorage.
--   * auth_child war anonym aufrufbar, ohne Sperre, und antwortete unterscheidbar
--     („Elternteil nicht gefunden“ / „PIN ungültig“) → E-Mail-Enumeration und
--     Online-Brute-Force möglich.
--   * load_child_data / sync_child_data / update_child_stats verlangten die PIN bei
--     JEDEM Aufruf → der Client musste sie in sessionStorage vorhalten.
--
-- Änderung:
--   1. pgcrypto. Neue Tabellen OHNE Client-Zugriff (kein GRANT, RLS an, keine Policy):
--        child_credentials(child_id → pin_hash)     bcrypt, Kostenfaktor 10 (~70 ms)
--        child_sessions(child_id, token_hash, …)    sha256 des Sitzungs-Tokens, 7 Tage
--        child_login_attempts(email_lower, …)       Fehlversuche je E-Mail
--      Das Geheimnis liegt damit in keiner Tabelle, die die Data API je ausliefert —
--      ein select('*') auf children kann es nicht mehr mitziehen (Defense in Depth).
--   2. Bestandsmigration in DERSELBEN Transaktion: jede Klartext-PIN wird gehasht
--      und sofort per crypt(pin, hash) = hash gegenprobiert; weicht auch nur eine ab,
--      bricht die Migration ab und nichts ist geändert. Dann children.pin DROP
--      (samt children_pin_check) — ein alter Client kann keine Klartext-PIN mehr
--      schreiben. children.has_pin (boolean) ersetzt die Anzeige „PIN: •••• / fehlt“.
--   3. auth_child(p_parent_email, p_pin): prüft die PIN GENAU EINMAL und gibt ein
--      zufälliges Sitzungs-Token (32 Byte, hex) zurück; gespeichert wird nur sein
--      sha256. Einheitliche Fehlermeldung für „E-Mail unbekannt“ und „PIN falsch“
--      (code 'invalid'); Dummy-bcrypt bei unbekannter E-Mail gegen Zeitmessung.
--      Sperre je normalisierter E-Mail — auch für unbekannte Adressen, damit das
--      Sperrverhalten nichts über die Existenz verrät: 5 Fehlversuche → 15 min
--      (code 'locked', gilt auch für die richtige PIN). Erfolg setzt den Zähler zurück.
--   4. load_child_data(p_child_id, p_session) / sync_child_data(p_child_id, p_session, …)
--      prüfen das Sitzungs-Token statt der PIN (Fehler: {error:'session'}).
--      Parameter-Umbenennung erzwingt DROP + CREATE (Signaturen sonst identisch).
--      update_child_stats wird GELÖSCHT: kein Aufrufer mehr (Stats laufen seit
--      Migration 008/Supabase über sync_child_data) — tote, anonym aufrufbare
--      PIN-Funktion weniger.
--   5. set_child_pin(p_child_id, p_pin) für Eltern (authenticated, auth.uid() muss
--      parent_id sein): PIN-Regel (8–64 Zeichen, mind. ein Buchstabe und eine Ziffer),
--      Hash speichern, alle Kind-Sitzungen beenden. Der Client schreibt die PIN nie
--      mehr per INSERT/UPDATE in children. Geschwister dürfen nicht dieselbe PIN haben
--      (error 'pin_taken').
--
-- Nachtrag 2026-12-03 (Dev-Branch-Probe): In production teilen sich 3 Geschwister EINE
--   PIN. auth_child lieferte schon vor 007 nur das erste Kind (LIMIT 1) — die zwei
--   jüngeren konnten sich nie einzeln anmelden. 007 ändert daran nichts (ältestes Kind
--   gewinnt, ORDER BY created_at), verhindert es aber künftig. Die Eltern müssen den
--   beiden Kindern neue, eigene PINs geben. scripts/db-migrate.mjs prüft deshalb je
--   eindeutigem (E-Mail, PIN)-Paar und meldet geteilte PINs gesondert.
--   6. verify_child_session(p_child_id, p_session): nur Owner (die Netlify Function
--      child-token stellt damit das HMAC-Token für den KI-Proxy aus — ohne PIN).
--
-- Sicherheit: alle SECURITY-DEFINER-Funktionen weiter mit search_path = public, pg_temp.
-- Sitzungs-Token ist ein Bearer-Wert wie zuvor die PIN — aber zufällig, befristet,
-- serverseitig widerrufbar (PIN-Wechsel, Ablauf) und verrät die PIN nicht.
-- Bewusst nicht gebaut: Sperre je Kind in children — bei mehreren Kindern pro
-- Elternteil ist ein Fehlversuch keinem Kind zuzuordnen; die E-Mail-Sperre deckt
-- außerdem unbekannte Adressen ab.
--
-- Abwärtskompatibilität (Fenster zwischen Migration und Client-Deploy): alter
-- Kind-Client ruft load/sync mit p_pin → 404 (Signatur unbekannt) → „Cloud-Sync
-- fehlgeschlagen“, Daten bleiben lokal; nach dem Neuladen verlangt der neue Client
-- eine Neuanmeldung mit PIN. Alter Eltern-Client: select('*') läuft weiter (keine
-- Geheimnisse mehr in children); Kind anlegen/PIN ändern schlägt bis zum Neuladen
-- fehl („column pin does not exist“) — es wird KEINE Klartext-PIN mehr gespeichert.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

-- 1. Tabellen ohne Client-Zugriff -------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.child_credentials (
  child_id   uuid PRIMARY KEY REFERENCES public.children(id) ON DELETE CASCADE,
  pin_hash   text NOT NULL CHECK (pin_hash ~ '^\$2[aby]\$[0-9]{2}\$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.child_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.child_credentials FROM PUBLIC, anonymous, authenticated;

CREATE TABLE IF NOT EXISTS public.child_sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id   uuid NOT NULL REFERENCES public.children(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS child_sessions_child_idx ON public.child_sessions (child_id);
ALTER TABLE public.child_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.child_sessions FROM PUBLIC, anonymous, authenticated;

CREATE TABLE IF NOT EXISTS public.child_login_attempts (
  email_lower  text PRIMARY KEY,
  failed       integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_attempt timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.child_login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.child_login_attempts FROM PUBLIC, anonymous, authenticated;

-- 2. Bestandsmigration: Klartext → bcrypt, in derselben Transaktion gegengeprüft ------
ALTER TABLE public.children ADD COLUMN IF NOT EXISTS has_pin boolean NOT NULL DEFAULT false;

INSERT INTO public.child_credentials (child_id, pin_hash)
  SELECT id, crypt(pin, gen_salt('bf', 10)) FROM public.children WHERE pin IS NOT NULL
  ON CONFLICT (child_id) DO NOTHING;

DO $$
DECLARE v_total int; v_ok int;
BEGIN
  SELECT count(*) INTO v_total FROM public.children WHERE pin IS NOT NULL;
  SELECT count(*) INTO v_ok
    FROM public.children c JOIN public.child_credentials cc ON cc.child_id = c.id
   WHERE c.pin IS NOT NULL AND crypt(c.pin, cc.pin_hash) = cc.pin_hash;
  IF v_ok <> v_total THEN
    RAISE EXCEPTION 'PIN-Migration: nur % von % Bestands-PINs verifizieren gegen ihren Hash — Abbruch, nichts geändert', v_ok, v_total;
  END IF;
  RAISE NOTICE 'PIN-Migration: % Bestands-PIN(s) gehasht und per crypt() gegengeprüft', v_ok;
END $$;

UPDATE public.children c
   SET has_pin = EXISTS (SELECT 1 FROM public.child_credentials cc WHERE cc.child_id = c.id);

-- Klartextspalte weg — nimmt children_pin_check mit
ALTER TABLE public.children DROP COLUMN IF EXISTS pin;

-- 3. Sitzungsprüfung (nur Owner: Netlify Function + interne Aufrufe) ---------------------
CREATE OR REPLACE FUNCTION public.verify_child_session(p_child_id uuid, p_session text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM child_sessions s
     WHERE s.child_id = p_child_id
       AND p_session IS NOT NULL AND length(p_session) BETWEEN 32 AND 128
       AND s.token_hash = digest(p_session, 'sha256')
       AND s.expires_at > now()
  )
$$;
REVOKE ALL ON FUNCTION public.verify_child_session(uuid, text) FROM PUBLIC, anonymous, authenticated;

-- 4. auth_child: PIN genau einmal, Sitzungs-Token, einheitliche Antwort, Sperre ----------
CREATE OR REPLACE FUNCTION public.auth_child(p_parent_email text, p_pin text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_email   text := lower(trim(coalesce(p_parent_email, '')));
  v_pin     text := trim(coalesce(p_pin, ''));
  v_att     child_login_attempts%ROWTYPE;
  v_child   children%ROWTYPE;
  v_token   text;
  v_exp     timestamptz;
  v_minutes int;
  c_max_failed constant int      := 5;
  c_lock       constant interval := '15 minutes';
  c_ttl        constant interval := '7 days';
  c_generic    constant text     := 'E-Mail oder PIN ungültig — bitte Elternteil fragen';
  -- fester bcrypt-Salt für den Dummy-Vergleich bei unbekannter E-Mail (kein Geheimnis)
  c_dummy      constant text     := '$2a$10$UzzZZQQsNYM1RJnqUpgFge';
BEGIN
  IF v_email = '' OR v_pin = '' OR length(v_email) > 254 OR length(v_pin) > 64 THEN
    RETURN json_build_object('error', c_generic, 'code', 'invalid');
  END IF;

  -- Abgelaufenes wegräumen (Tabellen bleiben klein; billig bei dieser Größe)
  DELETE FROM child_sessions WHERE expires_at < now();
  DELETE FROM child_login_attempts
   WHERE last_attempt < now() - interval '1 day' AND (locked_until IS NULL OR locked_until < now());

  -- Sperre je E-Mail — auch für unbekannte Adressen (verrät keine Existenz)
  INSERT INTO child_login_attempts (email_lower) VALUES (v_email) ON CONFLICT (email_lower) DO NOTHING;
  SELECT * INTO v_att FROM child_login_attempts WHERE email_lower = v_email FOR UPDATE;
  IF v_att.locked_until IS NOT NULL AND v_att.locked_until > now() THEN
    v_minutes := GREATEST(1, ceil(extract(epoch FROM (v_att.locked_until - now())) / 60))::int;
    RETURN json_build_object(
      'error', format('Zu viele Fehlversuche — bitte in %s Minute(n) erneut versuchen', v_minutes),
      'code', 'locked', 'retry_after_min', v_minutes);
  END IF;
  IF v_att.locked_until IS NOT NULL THEN
    -- Sperre abgelaufen: frisch zählen
    UPDATE child_login_attempts SET failed = 0, locked_until = NULL WHERE email_lower = v_email;
    v_att.failed := 0;
  END IF;

  -- PIN gegen alle Kinder des Elternteils prüfen (bcrypt je Kind)
  SELECT c.* INTO v_child
    FROM children c
    JOIN profiles p ON p.id = c.parent_id
    JOIN child_credentials cc ON cc.child_id = c.id
   WHERE lower(p.email) = v_email
     AND cc.pin_hash = crypt(v_pin, cc.pin_hash)
   ORDER BY c.created_at
   LIMIT 1;

  IF v_child.id IS NULL THEN
    PERFORM crypt(v_pin, c_dummy); -- Zeitverhalten wie ein echter Vergleich
    UPDATE child_login_attempts
       SET failed = v_att.failed + 1,
           last_attempt = now(),
           locked_until = CASE WHEN v_att.failed + 1 >= c_max_failed THEN now() + c_lock ELSE NULL END
     WHERE email_lower = v_email;
    RETURN json_build_object('error', c_generic, 'code', 'invalid');
  END IF;

  -- Erfolg: Zähler weg, Sitzung anlegen — gespeichert wird nur der Hash des Tokens
  DELETE FROM child_login_attempts WHERE email_lower = v_email;
  v_token := encode(gen_random_bytes(32), 'hex');
  v_exp   := now() + c_ttl;
  INSERT INTO child_sessions (child_id, token_hash, expires_at)
    VALUES (v_child.id, digest(v_token, 'sha256'), v_exp);

  RETURN json_build_object(
    'child_id',            v_child.id,
    'child_name',          v_child.name,
    'grade',               v_child.grade,
    'parent_email',        v_email,
    'language',            COALESCE(v_child.language, 'de'),
    'school_url',          v_child.school_url,
    'subjects',            v_child.subjects,
    'can_manage_subjects', COALESCE(v_child.can_manage_subjects, false),
    'session',             v_token,
    'session_exp',         extract(epoch FROM v_exp)::bigint
  );
END; $function$;

REVOKE ALL ON FUNCTION public.auth_child(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_child(text, text) TO anonymous, authenticated;

-- 5. Eltern setzen die PIN nur noch über diese Funktion ------------------------------------
CREATE OR REPLACE FUNCTION public.set_child_pin(p_child_id uuid, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_pin text := trim(coalesce(p_pin, ''));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM children WHERE id = p_child_id AND parent_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF length(v_pin) < 8 OR length(v_pin) > 64 OR v_pin !~ '[A-Za-z]' OR v_pin !~ '[0-9]' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pin_policy');
  END IF;
  -- Geschwister brauchen verschiedene PINs: auth_child ordnet eine PIN genau einem Kind zu.
  -- Gleiche PINs führten dazu, dass sich nur das älteste Kind anmelden konnte (Befund 2026-12-03).
  IF EXISTS (SELECT 1 FROM children c JOIN child_credentials cc ON cc.child_id = c.id
              WHERE c.parent_id = v_uid AND c.id <> p_child_id
                AND cc.pin_hash = crypt(v_pin, cc.pin_hash)) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pin_taken');
  END IF;
  INSERT INTO child_credentials (child_id, pin_hash)
    VALUES (p_child_id, crypt(v_pin, gen_salt('bf', 10)))
  ON CONFLICT (child_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, updated_at = now();
  UPDATE children SET has_pin = true WHERE id = p_child_id;
  DELETE FROM child_sessions WHERE child_id = p_child_id; -- neue PIN = alle Kind-Sitzungen beenden
  RETURN jsonb_build_object('ok', true);
END; $function$;

REVOKE ALL ON FUNCTION public.set_child_pin(uuid, text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.set_child_pin(uuid, text) TO authenticated;

-- 6. Kind-Datenpfad: Sitzungs-Token statt PIN ----------------------------------------------
DROP FUNCTION IF EXISTS public.update_child_stats(uuid, text, integer, integer, integer, integer, jsonb);
DROP FUNCTION IF EXISTS public.load_child_data(uuid, text);
DROP FUNCTION IF EXISTS public.sync_child_data(uuid, text, jsonb, jsonb, jsonb, integer, integer, integer, integer, jsonb, integer, integer, bigint, bigint);

CREATE FUNCTION public.load_child_data(p_child_id uuid, p_session text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF NOT verify_child_session(p_child_id, p_session) THEN
    RETURN json_build_object('error', 'session');
  END IF;
  RETURN json_build_object(
    'version', COALESCE((SELECT data_version FROM sync_state WHERE scope_id = p_child_id), 0),
    'cards', COALESCE((SELECT json_agg(row_to_json(x)) FROM
      (SELECT id, subject, front, back, level, due_at, ease, reps, interval_days, topic, exam_name, exam_date, explain, updated_at
         FROM cards WHERE child_id = p_child_id) x), '[]'::json),
    'tasks', COALESCE((SELECT json_agg(row_to_json(x)) FROM
      (SELECT id, title, subject, due_at, completed, updated_at FROM tasks WHERE child_id = p_child_id) x), '[]'::json),
    'exams', COALESCE((SELECT json_agg(row_to_json(x)) FROM
      (SELECT id, subject, score, total, created_at, updated_at FROM exams WHERE child_id = p_child_id) x), '[]'::json),
    'stats', (SELECT stats FROM children WHERE id = p_child_id)
  );
END; $function$;

CREATE FUNCTION public.sync_child_data(
  p_child_id uuid, p_session text,
  p_cards jsonb DEFAULT '[]'::jsonb, p_tasks jsonb DEFAULT '[]'::jsonb, p_exams jsonb DEFAULT '[]'::jsonb,
  p_xp integer DEFAULT 0, p_streak integer DEFAULT 0, p_correct integer DEFAULT 0, p_total integer DEFAULT 0,
  p_weekly jsonb DEFAULT '[0, 0, 0, 0, 0, 0, 0]'::jsonb,
  p_daily_goal integer DEFAULT 5, p_freezes integer DEFAULT 0, p_lfg bigint DEFAULT NULL::bigint,
  p_base_version bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_parent UUID;
  v_cur bigint;
  v_new bigint;
BEGIN
  IF NOT verify_child_session(p_child_id, p_session) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'session');
  END IF;
  SELECT parent_id INTO v_parent FROM children WHERE id = p_child_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'session'); END IF;
  IF p_base_version IS NULL THEN
    RAISE EXCEPTION 'sync_version_required'
      USING ERRCODE = 'PT428',
            DETAIL  = json_build_object('server_version',
                        COALESCE((SELECT data_version FROM sync_state WHERE scope_id = p_child_id), 0))::text,
            HINT    = 'Client sendet keine Datenversion (veralteter Client) — Seite neu laden.';
  END IF;

  INSERT INTO sync_state (scope_id) VALUES (p_child_id) ON CONFLICT (scope_id) DO NOTHING;
  SELECT data_version INTO v_cur FROM sync_state WHERE scope_id = p_child_id FOR UPDATE;
  IF v_cur <> p_base_version THEN
    RAISE EXCEPTION 'sync_conflict'
      USING ERRCODE = 'PT409',
            DETAIL  = json_build_object('server_version', v_cur, 'client_version', p_base_version)::text,
            HINT    = 'Serverstand ist neuer — Client muss laden, zusammenführen und erneut schreiben.';
  END IF;

  DELETE FROM cards WHERE child_id = p_child_id
    AND id NOT IN (SELECT (c->>'id')::uuid FROM jsonb_array_elements(COALESCE(p_cards,'[]'::jsonb)) c
                    WHERE NULLIF(c->>'id','') IS NOT NULL);
  INSERT INTO cards (id, user_id, child_id, subject, front, back, level, due_at, ease, reps, interval_days, topic, exam_name, exam_date, explain, updated_at)
    SELECT DISTINCT ON (1) COALESCE(NULLIF(c->>'id','')::uuid, gen_random_uuid()),
           v_parent, p_child_id, c->>'subject', c->>'front', c->>'back',
           COALESCE((c->>'level')::int, 0), COALESCE((c->>'due_at')::timestamptz, NOW()),
           COALESCE((c->>'ease')::numeric, 2.5), COALESCE((c->>'reps')::int, 0),
           COALESCE((c->>'interval_days')::int, 0), NULLIF(c->>'topic',''),
           NULLIF(c->>'exam_name',''), NULLIF(c->>'exam_date','')::date, NULLIF(c->>'explain',''),
           clock_timestamp()
    FROM jsonb_array_elements(COALESCE(p_cards,'[]'::jsonb)) c
  ON CONFLICT (id) DO UPDATE SET
    subject = EXCLUDED.subject, front = EXCLUDED.front, back = EXCLUDED.back,
    level = EXCLUDED.level, due_at = EXCLUDED.due_at, ease = EXCLUDED.ease,
    reps = EXCLUDED.reps, interval_days = EXCLUDED.interval_days, topic = EXCLUDED.topic,
    exam_name = EXCLUDED.exam_name, exam_date = EXCLUDED.exam_date, explain = EXCLUDED.explain,
    updated_at = CASE WHEN (cards.subject, cards.front, cards.back, cards.level, cards.due_at, cards.ease,
                            cards.reps, cards.interval_days, cards.topic, cards.exam_name, cards.exam_date, cards.explain)
                      IS DISTINCT FROM
                      (EXCLUDED.subject, EXCLUDED.front, EXCLUDED.back, EXCLUDED.level, EXCLUDED.due_at, EXCLUDED.ease,
                       EXCLUDED.reps, EXCLUDED.interval_days, EXCLUDED.topic, EXCLUDED.exam_name, EXCLUDED.exam_date, EXCLUDED.explain)
                      THEN clock_timestamp() ELSE cards.updated_at END
  WHERE cards.child_id = p_child_id;

  DELETE FROM tasks WHERE child_id = p_child_id
    AND id NOT IN (SELECT (t->>'id')::uuid FROM jsonb_array_elements(COALESCE(p_tasks,'[]'::jsonb)) t
                    WHERE NULLIF(t->>'id','') IS NOT NULL);
  INSERT INTO tasks (id, user_id, child_id, title, subject, due_at, completed, updated_at)
    SELECT DISTINCT ON (1) COALESCE(NULLIF(t->>'id','')::uuid, gen_random_uuid()),
           v_parent, p_child_id, t->>'title', NULLIF(t->>'subject',''), NULLIF(t->>'due_at','')::date,
           COALESCE((t->>'completed')::boolean, false), clock_timestamp()
    FROM jsonb_array_elements(COALESCE(p_tasks,'[]'::jsonb)) t
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title, subject = EXCLUDED.subject, due_at = EXCLUDED.due_at, completed = EXCLUDED.completed,
    updated_at = CASE WHEN (tasks.title, tasks.subject, tasks.due_at, tasks.completed)
                      IS DISTINCT FROM (EXCLUDED.title, EXCLUDED.subject, EXCLUDED.due_at, EXCLUDED.completed)
                      THEN clock_timestamp() ELSE tasks.updated_at END
  WHERE tasks.child_id = p_child_id;

  DELETE FROM exams WHERE child_id = p_child_id
    AND id NOT IN (SELECT (e->>'id')::uuid FROM jsonb_array_elements(COALESCE(p_exams,'[]'::jsonb)) e
                    WHERE NULLIF(e->>'id','') IS NOT NULL);
  INSERT INTO exams (id, user_id, child_id, subject, score, total, created_at, updated_at)
    SELECT DISTINCT ON (1) COALESCE(NULLIF(e->>'id','')::uuid, gen_random_uuid()),
           v_parent, p_child_id, e->>'subject', (e->>'score')::int, (e->>'total')::int,
           COALESCE((e->>'created_at')::timestamptz, NOW()), clock_timestamp()
    FROM jsonb_array_elements(COALESCE(p_exams,'[]'::jsonb)) e
  ON CONFLICT (id) DO UPDATE SET
    subject = EXCLUDED.subject, score = EXCLUDED.score, total = EXCLUDED.total, created_at = EXCLUDED.created_at,
    updated_at = CASE WHEN (exams.subject, exams.score, exams.total, exams.created_at)
                      IS DISTINCT FROM (EXCLUDED.subject, EXCLUDED.score, EXCLUDED.total, EXCLUDED.created_at)
                      THEN clock_timestamp() ELSE exams.updated_at END
  WHERE exams.child_id = p_child_id;

  UPDATE children SET stats = jsonb_build_object(
    'xp', p_xp, 'streak', p_streak, 'correct', p_correct, 'total', p_total,
    'lastStudy', NOW(), 'weeklyXP', COALESCE(p_weekly,'[0,0,0,0,0,0,0]'::jsonb),
    'dailyGoal', p_daily_goal, 'freezes', p_freezes, 'lastFreezeGrant', p_lfg
  ) WHERE id = p_child_id;

  v_new := v_cur + 1;
  UPDATE sync_state SET data_version = v_new, updated_at = clock_timestamp() WHERE scope_id = p_child_id;
  RETURN jsonb_build_object('ok', true, 'version', v_new, 'updated_at', clock_timestamp());
END; $function$;

REVOKE ALL ON FUNCTION public.load_child_data(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_child_data(uuid, text, jsonb, jsonb, jsonb, integer, integer, integer, integer, jsonb, integer, integer, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.load_child_data(uuid, text) TO anonymous, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_child_data(uuid, text, jsonb, jsonb, jsonb, integer, integer, integer, integer, jsonb, integer, integer, bigint, bigint) TO anonymous, authenticated;

COMMIT;

-- PFLICHTSCHRITT NACH DEM LAUF: Schema-Cache der Data API neu laden (Neon-Konsole
-- → Data API → „Refresh schema cache“ oder MCP `update_data_api`). Sonst kennt die
-- Data API load_child_data(p_child_id, p_session) / set_child_pin nicht (404).
-- Anwenden + Nachweis: `node scripts/db-migrate.mjs neon/migrations/007_… --verify-child-pins`
-- (liest die Klartext-PINs VOR der Migration nur in den Prozessspeicher, prüft sie
-- danach gegen auth_child — per SQL und, mit --api-url/--auth-url, über die Data API —
-- und gibt ausschließlich Zählungen aus).

-- Verifikation ----------------------------------------------------------------------
-- a) SECURITY DEFINER weiterhin mit festgenageltem search_path (muss 0 liefern):
-- SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--  WHERE n.nspname = 'public' AND p.prosecdef
--    AND (p.proconfig IS NULL OR NOT ('search_path=public, pg_temp' = ANY(p.proconfig)));
-- b) Keine Klartext-PIN mehr, jeder Bestand gehasht:
-- SELECT count(*) FROM information_schema.columns WHERE table_name='children' AND column_name='pin'; -- 0
-- SELECT count(*) FILTER (WHERE pin_hash !~ '^\$2[aby]\$') AS klartext, count(*) AS gesamt FROM child_credentials; -- 0 | 5
-- c) Rechte:
-- SELECT has_table_privilege('anonymous','public.child_credentials','SELECT'),        -- false
--        has_table_privilege('authenticated','public.child_sessions','SELECT'),        -- false
--        has_function_privilege('anonymous','public.verify_child_session(uuid,text)','EXECUTE'), -- false
--        has_function_privilege('anonymous','public.set_child_pin(uuid,text)','EXECUTE'),        -- false
--        has_function_privilege('authenticated','public.set_child_pin(uuid,text)','EXECUTE'),    -- true
--        has_function_privilege('anonymous','public.auth_child(text,text)','EXECUTE');           -- true
-- d) Verhalten (tests/db/child-pin.test.mjs): unbekannte E-Mail und falsche PIN liefern
--    dieselbe Antwort; 5 Fehlversuche sperren auch die richtige PIN; Sitzungs-Token
--    öffnet load/sync, „falsch“ nicht; PIN taucht in keiner Antwort auf.
