/**
 * Härtung 1.5 — Kinder-PIN als bcrypt-Hash, Sitzungs-Token, Sperre (neon/migrations/007).
 *
 * Teil 1 (nur TEST_DATABASE_URL): Schema/Rechte, auth_child-Verhalten per SQL in
 *   zurückgerollten Transaktionen — falsche PIN und unbekannte E-Mail sind nicht
 *   unterscheidbar, fünf Fehlversuche sperren auch die richtige PIN, kein Klartext,
 *   Sitzungs-Token statt PIN in load/sync, PIN-Wechsel beendet Sitzungen.
 * Teil 2 (mit Data API): derselbe Weg, den der Browser nimmt — anonymes JWT →
 *   auth_child → Sitzung → load/sync; Antworten enthalten nie die PIN; set_child_pin
 *   nur für den eigenen Elternteil.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_URL, hasApi, hasDb } from './env.mjs';
import {
  anonymousJwt,
  asRole,
  cleanupTestUsers,
  inRolledBackTx,
  openPool,
  pgError,
  retry,
  rpc,
  signUpUser,
  testEmail,
  warmUp,
} from './helpers.mjs';

const PIN_A = 'KindApin1';
const PIN_B = 'KindBpin2';
const WRONG = 'FalschPin9';

/** Elternteil + zwei Kinder mit gehashter PIN (nur innerhalb der Transaktion). */
async function seed(c) {
  const email = testEmail('pin');
  const parent = (
    await c.query(
      `insert into profiles (id, email, full_name, role) values (gen_random_uuid(), $1, 'Test-Eltern', 'parent') returning id`,
      [email]
    )
  ).rows[0].id;
  const mk = async (name, pin) => {
    const id = (
      await c.query(
        `insert into children (parent_id, name, grade, has_pin) values ($1, $2, 7, true) returning id`,
        [parent, name]
      )
    ).rows[0].id;
    await c.query(
      `insert into child_credentials (child_id, pin_hash) values ($1, crypt($2, gen_salt('bf', 10)))`,
      [id, pin]
    );
    return id;
  };
  return { email, parent, childA: await mk('Kind A', PIN_A), childB: await mk('Kind B', PIN_B) };
}

const auth = (c, email, pin) =>
  c.query('select auth_child($1, $2) as r', [email, pin]).then((r) => r.rows[0].r);

describe.skipIf(!hasDb)('Härtung 1.5 — PIN-Hash, Sitzung, Sperre (SQL)', () => {
  let pool;
  beforeAll(() => {
    pool = openPool();
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('Schema: kein children.pin mehr, Geheimnisse in Tabellen ohne Client-Rechte, pgcrypto aktiv', async () => {
    const cols = (
      await pool.query(
        `select column_name from information_schema.columns where table_schema='public' and table_name='children'`
      )
    ).rows.map((r) => r.column_name);
    expect(cols).not.toContain('pin');
    expect(cols).toContain('has_pin');
    const priv = async (role, tbl, p) =>
      (await pool.query(`select has_table_privilege($1, $2, $3) as ok`, [role, tbl, p])).rows[0].ok;
    for (const tbl of [
      'public.child_credentials',
      'public.child_sessions',
      'public.child_login_attempts',
    ]) {
      for (const role of ['anonymous', 'authenticated']) {
        expect(await priv(role, tbl, 'SELECT'), `${role} SELECT ${tbl}`).toBe(false);
        expect(await priv(role, tbl, 'INSERT'), `${role} INSERT ${tbl}`).toBe(false);
        expect(await priv(role, tbl, 'UPDATE'), `${role} UPDATE ${tbl}`).toBe(false);
      }
    }
    const fn = async (role, sig) =>
      (await pool.query(`select has_function_privilege($1, $2, 'EXECUTE') as ok`, [role, sig]))
        .rows[0].ok;
    expect(await fn('anonymous', 'public.verify_child_session(uuid,text)')).toBe(false);
    expect(await fn('authenticated', 'public.verify_child_session(uuid,text)')).toBe(false);
    expect(await fn('anonymous', 'public.set_child_pin(uuid,text)')).toBe(false);
    expect(await fn('authenticated', 'public.set_child_pin(uuid,text)')).toBe(true);
    expect(await fn('anonymous', 'public.auth_child(text,text)')).toBe(true);
    const gone = await pool.query(
      `select count(*)::int as n from pg_proc where proname = 'update_child_stats'`
    );
    expect(gone.rows[0].n, 'update_child_stats (tote PIN-Funktion) muss weg sein').toBe(0);
    const ext = await pool.query(`select 1 from pg_extension where extname = 'pgcrypto'`);
    expect(ext.rowCount).toBe(1);
  });

  it('Bestand: jede gespeicherte PIN ist ein bcrypt-Hash, keine Klartext-PIN in der Datenbank', async () => {
    const { rows } = await pool.query(
      `select count(*)::int as gesamt,
              count(*) filter (where pin_hash !~ '^\\$2[aby]\\$[0-9]{2}\\$.{53}$')::int as nicht_bcrypt,
              (select count(*)::int from children where has_pin) as kinder_mit_pin
         from child_credentials`
    );
    expect(rows[0].nicht_bcrypt).toBe(0);
    expect(rows[0].gesamt).toBe(rows[0].kinder_mit_pin);
  });

  it('auth_child: falsche PIN, fremde Kinder-PIN und unbekannte E-Mail liefern dieselbe Antwort — richtige PIN eine Sitzung ohne PIN', async () => {
    await inRolledBackTx(pool, async (c) => {
      const s = await seed(c);
      await asRole(c, 'anonymous', async () => {
        const wrong = await auth(c, s.email, WRONG);
        const lower = await auth(c, s.email, PIN_A.toLowerCase());
        const nobody = await auth(c, 'niemand-' + s.email, PIN_A);
        const empty = await auth(c, s.email, '');
        expect(wrong).toEqual({ error: expect.any(String), code: 'invalid' });
        expect(lower).toEqual(wrong);
        expect(nobody).toEqual(wrong);
        expect(empty).toEqual(wrong);
        expect(wrong.error).not.toMatch(/nicht gefunden|unbekannt/i);

        const ok = await auth(c, s.email.toUpperCase(), PIN_A);
        expect(ok.child_id).toBe(s.childA);
        expect(ok.session).toMatch(/^[0-9a-f]{64}$/);
        expect(ok.session_exp).toBeGreaterThan(Date.now() / 1000 + 6 * 86400);
        expect(JSON.stringify(ok)).not.toContain(PIN_A);
        expect(ok).not.toHaveProperty('pin');
        expect(ok).not.toHaveProperty('error');
        const okB = await auth(c, s.email, PIN_B);
        expect(okB.child_id).toBe(s.childB);
      });
      // Gespeichert ist nur der sha256 des Tokens, nie das Token selbst
      const stored = await c.query(
        `select encode(token_hash,'hex') as h from child_sessions where child_id = $1`,
        [s.childA]
      );
      expect(stored.rows).toHaveLength(1);
      expect(stored.rows[0].h).toHaveLength(64);
    });
  });

  it('Brute-Force: nach 5 Fehlversuchen ist die E-Mail gesperrt — auch für die richtige PIN und für unbekannte Adressen', async () => {
    await inRolledBackTx(pool, async (c) => {
      const s = await seed(c);
      await asRole(c, 'anonymous', async () => {
        for (let i = 0; i < 5; i++) expect((await auth(c, s.email, WRONG)).code).toBe('invalid');
        const locked = await auth(c, s.email, PIN_A);
        expect(locked.code).toBe('locked');
        expect(locked.error).toMatch(/Fehlversuche/);
        expect(locked).not.toHaveProperty('session');
        // unbekannte Adresse verhält sich identisch (kein Enumerations-Orakel)
        const ghost = 'ghost-' + s.email;
        for (let i = 0; i < 5; i++) expect((await auth(c, ghost, WRONG)).code).toBe('invalid');
        expect((await auth(c, ghost, WRONG)).code).toBe('locked');
      });
      const att = (
        await c.query(
          'select failed, locked_until from child_login_attempts where email_lower = $1',
          [s.email.toLowerCase()]
        )
      ).rows[0];
      expect(att.failed).toBe(5);
      expect(new Date(att.locked_until).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
      // Sperre abgelaufen → Zähler beginnt neu, richtige PIN geht wieder
      await c.query(
        `update child_login_attempts set locked_until = now() - interval '1 second' where email_lower = $1`,
        [s.email.toLowerCase()]
      );
      await asRole(c, 'anonymous', async () => {
        expect((await auth(c, s.email, PIN_A)).child_id).toBe(s.childA);
      });
      const gone = await c.query('select 1 from child_login_attempts where email_lower = $1', [
        s.email.toLowerCase(),
      ]);
      expect(gone.rowCount, 'Erfolg löscht den Zähler').toBe(0);
    });
  });

  it('load/sync: Sitzungs-Token statt PIN — falsches oder fremdes Token liest und schreibt nichts', async () => {
    await inRolledBackTx(pool, async (c) => {
      const s = await seed(c);
      const cards = JSON.stringify([{ subject: 'Mathe', front: 'Frage A', back: 'Antwort A' }]);
      await asRole(c, 'anonymous', async () => {
        const sessA = (await auth(c, s.email, PIN_A)).session;
        const sessB = (await auth(c, s.email, PIN_B)).session;
        const load = (id, tok) =>
          c.query('select load_child_data($1::uuid, $2) as r', [id, tok]).then((r) => r.rows[0].r);
        const sync = (id, tok) =>
          c
            .query('select sync_child_data($1::uuid, $2, $3::jsonb, p_base_version => 0) as r', [
              id,
              tok,
              cards,
            ])
            .then((r) => r.rows[0].r);
        // PIN als „Token“ (alter Client), Unsinn, fremdes Token: abgelehnt
        expect(await load(s.childA, PIN_A)).toEqual({ error: 'session' });
        expect(await load(s.childA, 'x'.repeat(64))).toEqual({ error: 'session' });
        expect(await load(s.childA, sessB)).toEqual({ error: 'session' });
        expect(await sync(s.childA, sessB)).toEqual({ ok: false, error: 'session' });
        expect(await sync(s.childA, null)).toEqual({ ok: false, error: 'session' });
        // eigenes Token: Roundtrip
        expect(await sync(s.childA, sessA)).toMatchObject({ ok: true, version: 1 });
        const a = await load(s.childA, sessA);
        expect(a.version).toBe(1);
        expect(a.cards.map((x) => x.front)).toEqual(['Frage A']);
        expect(JSON.stringify(a)).not.toContain(PIN_A);
        expect((await load(s.childB, sessB)).cards).toEqual([]);
      });
      const rows = await c.query('select child_id from cards where child_id in ($1, $2)', [
        s.childA,
        s.childB,
      ]);
      expect(rows.rows).toEqual([{ child_id: s.childA }]);
    });
  });

  it('Sitzung: abgelaufen → abgelehnt; PIN-Wechsel (set_child_pin) beendet alle Sitzungen des Kindes', async () => {
    await inRolledBackTx(pool, async (c) => {
      const s = await seed(c);
      const sess = await asRole(
        c,
        'anonymous',
        async () => (await auth(c, s.email, PIN_A)).session
      );
      const ok = async (tok) =>
        (await c.query('select verify_child_session($1::uuid, $2) as ok', [s.childA, tok])).rows[0]
          .ok;
      expect(await ok(sess)).toBe(true);
      await c.query(
        `update child_sessions set expires_at = now() - interval '1 minute' where child_id = $1`,
        [s.childA]
      );
      expect(await ok(sess), 'abgelaufene Sitzung').toBe(false);
      await c.query(
        `update child_sessions set expires_at = now() + interval '1 day' where child_id = $1`,
        [s.childA]
      );
      expect(await ok(sess)).toBe(true);
      // set_child_pin verlangt auth.uid() = parent_id — ohne Sitzung: 'not authenticated'
      const noAuth = await asRole(c, 'authenticated', () =>
        pgError(c.query('select set_child_pin($1::uuid, $2)', [s.childA, 'NeuePin2026']))
      );
      expect(noAuth?.message).toMatch(/not authenticated/);
      // Owner-Simulation des Elternteils ist per SQL nicht möglich (auth.uid() kommt aus dem JWT) —
      // der Eltern-Pfad wird im Data-API-Teil geprüft. Hier: Sitzungen werden beim PIN-Wechsel gelöscht.
      await c.query(
        `insert into child_credentials (child_id, pin_hash) values ($1, crypt($2, gen_salt('bf', 10)))
           on conflict (child_id) do update set pin_hash = excluded.pin_hash`,
        [s.childA, 'NeuePin2026']
      );
      await c.query('delete from child_sessions where child_id = $1', [s.childA]);
      expect(await ok(sess)).toBe(false);
      await asRole(c, 'anonymous', async () => {
        expect((await auth(c, s.email, PIN_A)).code).toBe('invalid');
        expect((await auth(c, s.email, 'NeuePin2026')).child_id).toBe(s.childA);
      });
    });
  });
});

describe.skipIf(!hasApi)('Härtung 1.5 — über die Data API (Browser-Pfad)', () => {
  let pool;
  let P; // Elternteil (Neon Auth + Profil)
  let anon;
  let CHILD;
  const PIN = 'Sonne2026x';

  beforeAll(async () => {
    await warmUp();
    pool = openPool();
    P = await signUpUser('pinapi', 'PIN Eltern');
    // Profil wie link-profile es anlegt (Owner), Kind ohne PIN
    await pool.query(
      `insert into profiles (id, email, full_name, role) values ($1, $2, 'PIN Eltern', 'parent')
         on conflict (id) do update set role = 'parent'`,
      [P.id, P.email]
    );
    CHILD = (
      await pool.query(
        `insert into children (parent_id, name, grade) values ($1, 'API Kind', 6) returning id`,
        [P.id]
      )
    ).rows[0].id;
    anon = await anonymousJwt();
  });
  afterAll(async () => {
    if (pool) {
      await cleanupTestUsers(pool);
      await pool.end();
    }
  });

  it('Elternteil setzt die PIN per set_child_pin (Regel wird serverseitig geprüft), anonym ist die Funktion unerreichbar', async () => {
    const weak = await retry(
      () => rpc(P.jwt, 'set_child_pin', { p_child_id: CHILD, p_pin: 'nurbuchstaben' }),
      (r) => r.status >= 500
    );
    expect(weak.status, weak.text).toBe(200);
    expect(weak.json).toEqual({ ok: false, error: 'pin_policy' });
    const ok = await rpc(P.jwt, 'set_child_pin', { p_child_id: CHILD, p_pin: PIN });
    expect(ok.json, ok.text).toEqual({ ok: true });
    const asAnon = await rpc(anon, 'set_child_pin', { p_child_id: CHILD, p_pin: 'Hacker2026' });
    expect(asAnon.status, asAnon.text).toBeGreaterThanOrEqual(400);
    // fremdes Kind: anderes Elternkonto sieht not_found
    const other = await signUpUser('pinapi2', 'Fremd');
    const foreign = await rpc(other.jwt, 'set_child_pin', {
      p_child_id: CHILD,
      p_pin: 'Fremd2026x',
    });
    expect(foreign.json, foreign.text).toEqual({ ok: false, error: 'not_found' });
    const flag = await pool.query('select has_pin from children where id = $1', [CHILD]);
    expect(flag.rows[0].has_pin).toBe(true);
  });

  it('Kind-Login → Sitzung → load/sync; keine Antwort enthält die PIN; PIN als Token wird abgelehnt', async () => {
    const bad = await rpc(anon, 'auth_child', { p_parent_email: P.email, p_pin: 'Falsch2026' });
    expect(bad.status, bad.text).toBe(200);
    expect(bad.json).toEqual({ error: expect.any(String), code: 'invalid' });
    const ghost = await rpc(anon, 'auth_child', { p_parent_email: 'ghost-' + P.email, p_pin: PIN });
    expect(ghost.json).toEqual(bad.json);

    const login = await rpc(anon, 'auth_child', {
      p_parent_email: P.email.toUpperCase(),
      p_pin: PIN,
    });
    expect(login.status, login.text).toBe(200);
    expect(login.json.child_id).toBe(CHILD);
    expect(login.json.session).toMatch(/^[0-9a-f]{64}$/);
    expect(login.text).not.toContain(PIN);
    const S = login.json.session;

    const viaPin = await rpc(anon, 'load_child_data', { p_child_id: CHILD, p_session: PIN });
    expect(viaPin.json).toEqual({ error: 'session' });
    const l0 = await rpc(anon, 'load_child_data', { p_child_id: CHILD, p_session: S });
    expect(l0.json, l0.text).toMatchObject({ version: 0, cards: [] });
    const w = await rpc(anon, 'sync_child_data', {
      p_child_id: CHILD,
      p_session: S,
      p_cards: [{ subject: 'Deutsch', front: 'Kind-Karte', back: 'Antwort' }],
      p_base_version: 0,
    });
    expect(w.json, w.text).toMatchObject({ ok: true, version: 1 });
    const l1 = await rpc(anon, 'load_child_data', { p_child_id: CHILD, p_session: S });
    expect(l1.json.cards.map((c) => c.front)).toEqual(['Kind-Karte']);
    expect(l1.text).not.toContain(PIN);

    // Data API liefert die Geheimnis-Tabellen nicht aus
    for (const tbl of ['child_credentials', 'child_sessions', 'child_login_attempts']) {
      const r = await fetch(`${API_URL}/${tbl}?select=*`, {
        headers: { authorization: `Bearer ${anon}` },
      });
      expect(r.status, tbl).toBeGreaterThanOrEqual(400);
      const rp = await fetch(`${API_URL}/${tbl}?select=*`, {
        headers: { authorization: `Bearer ${P.jwt}` },
      });
      expect(rp.status, tbl + ' (Elternteil)').toBeGreaterThanOrEqual(400);
    }
    // children selbst enthält kein Geheimnis mehr — auch mit select=* nicht
    const kids = await fetch(`${API_URL}/children?select=*`, {
      headers: { authorization: `Bearer ${P.jwt}` },
    });
    const body = await kids.text();
    expect(kids.status, body).toBe(200);
    expect(body).not.toContain(PIN);
    expect(JSON.parse(body)[0]).not.toHaveProperty('pin');
    expect(JSON.parse(body)[0]).toHaveProperty('has_pin', true);

    // PIN-Wechsel beendet die Sitzung
    const chg = await rpc(P.jwt, 'set_child_pin', { p_child_id: CHILD, p_pin: 'Regen2026y' });
    expect(chg.json).toEqual({ ok: true });
    const dead = await rpc(anon, 'load_child_data', { p_child_id: CHILD, p_session: S });
    expect(dead.json).toEqual({ error: 'session' });
  });

  it('Aufräumen: Testkonten, Kind, Karten, Sitzungen und Zähler restlos weg', async () => {
    const left = await cleanupTestUsers(pool);
    expect(left).toEqual({ users: 0, profiles: 0, orphan_cards: 0 });
    await pool.query('delete from sync_state where scope_id = $1', [CHILD]);
    // Fehlversuchs-Zähler entstehen absichtlich (falsche PIN, Geister-Adresse) — wegräumen
    await pool.query(
      `delete from child_login_attempts where email_lower like '%studybuddy-test.invalid'`
    );
    const { rows } = await pool.query(
      `select (select count(*)::int from child_sessions where child_id = $1) as sessions,
              (select count(*)::int from child_credentials where child_id = $1) as creds,
              (select count(*)::int from child_login_attempts where email_lower like '%studybuddy-test.invalid') as attempts`,
      [CHILD]
    );
    expect(rows[0]).toEqual({ sessions: 0, creds: 0, attempts: 0 });
  });
});
