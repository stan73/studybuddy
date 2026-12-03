-- Strategie-Review 2026-12 / P1-20 — Konto selbst löschen (Art. 17 DSGVO)
--
-- Befund (production, 2026-12-03):
--   * Es gab keinen Weg, ein Eltern-Konto zu löschen. Die Datenschutzerklärung
--     verspricht das Recht auf Löschung; docs/SECURITY.md nannte es „implementiert“
--     — ohne Funktion und ohne Test.
--   * Fremdschlüssel sind bereits ON DELETE CASCADE: profiles → children, cards,
--     tasks, exams, sessions, user_stats, api_keys, ai_usage; children → cards, tasks,
--     exams, sessions (und ab 007 child_credentials, child_sessions);
--     neon_auth."user" → session, account, member, invitation.
--   * sync_state(scope_id) hat KEINEN Fremdschlüssel (scope = Eltern- oder Kind-ID)
--     und bliebe als Waise liegen.
--
-- Änderung:
--   delete_my_account(p_confirm text) für authenticated, SECURITY DEFINER:
--     - verlangt p_confirm = 'LÖSCHEN' (Schutz gegen versehentliche Aufrufe)
--     - löscht sync_state der Eltern-ID und aller Kind-IDs
--     - löscht profiles-Zeile (Kaskade über alle Lerndaten und Kinder)
--     - löscht neon_auth."user" (Kaskade: Sitzungen, Konten) — danach ist die
--       Anmeldung unmöglich, die E-Mail kann neu registriert werden
--   Kein Rückgabewert mit Inhalten, nur {ok, children}.
--
-- Bewusst nicht gebaut: verzögertes Löschen / Papierkorb. Neon-Point-in-Time-
-- Restore (innerhalb der History-Retention des Projekts) bleibt der Notanker für
-- Bedienfehler. Der Client verlangt vorher die Eingabe „LÖSCHEN“.
--
-- Verifikation (Dev-Branch dev-review-2026-12-b, 2026-12-03, tests/db/account-delete.test.mjs;
--   gesamte tests/db-Suite 46/46 grün nach 007 + 008):
--   Konto mit Kind, Karte, Aufgabe, Prüfung, Session, sync_state anlegen →
--   delete_my_account('LÖSCHEN') als dieses Konto → alle Zeilen weg, fremdes Konto
--   unberührt; ohne Bestätigung → Fehler, nichts gelöscht; anonymous → kein EXECUTE.

BEGIN;

CREATE OR REPLACE FUNCTION public.delete_my_account(p_confirm text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_children uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  IF p_confirm IS DISTINCT FROM 'LÖSCHEN' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'confirm');
  END IF;

  SELECT coalesce(array_agg(id), '{}') INTO v_children FROM children WHERE parent_id = v_uid;

  DELETE FROM sync_state WHERE scope_id = v_uid OR scope_id = ANY (v_children);
  DELETE FROM profiles WHERE id = v_uid;          -- Kaskade über alle Lerndaten und Kinder
  DELETE FROM neon_auth."user" WHERE id = v_uid;  -- Kaskade über Sitzungen und Konten

  RETURN jsonb_build_object('ok', true, 'children', cardinality(v_children));
END; $function$;

REVOKE ALL ON FUNCTION public.delete_my_account(text) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text) TO authenticated;

-- Kind entfernen: sync_state des Kindes mit aufräumen (vorher blieb es als Waise liegen).
CREATE OR REPLACE FUNCTION public.cleanup_child_sync_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  DELETE FROM sync_state WHERE scope_id = OLD.id;
  RETURN OLD;
END; $function$;

REVOKE ALL ON FUNCTION public.cleanup_child_sync_state() FROM PUBLIC, anonymous, authenticated;

DROP TRIGGER IF EXISTS children_cleanup_sync_state ON public.children;
CREATE TRIGGER children_cleanup_sync_state
  AFTER DELETE ON public.children
  FOR EACH ROW EXECUTE FUNCTION public.cleanup_child_sync_state();

COMMIT;
