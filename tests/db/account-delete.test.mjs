/**
 * Strategie-Review P1-20 — Konto selbst löschen (neon/migrations/008) und
 * Geschwister-PINs (Nachtrag zu 007, error 'pin_taken').
 *
 * Läuft über die Data API (Browser-Pfad), weil auth.uid() nur mit echtem JWT gesetzt ist.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasApi, hasDb } from './env.mjs';
import {
  anonymousJwt,
  cleanupTestUsers,
  openPool,
  retry,
  rpc,
  signIn,
  signUpUser,
  warmUp,
} from './helpers.mjs';

describe.skipIf(!hasDb)('008 — Rechte', () => {
  let pool;
  beforeAll(() => {
    pool = openPool();
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('delete_my_account: authenticated ja, anonymous nein; Trigger räumt sync_state beim Kind-Löschen', async () => {
    const can = async (role) =>
      (
        await pool.query(
          `select has_function_privilege($1, 'public.delete_my_account(text)', 'execute') as ok`,
          [role]
        )
      ).rows[0].ok;
    expect(await can('authenticated')).toBe(true);
    expect(await can('anonymous')).toBe(false);
    const trg = await pool.query(
      `select 1 from pg_trigger where tgname = 'children_cleanup_sync_state' and not tgisinternal`
    );
    expect(trg.rowCount).toBe(1);
  });
});

describe.skipIf(!hasApi)('008 — Konto löschen über die Data API', () => {
  let pool;
  let P; // zu löschendes Konto
  let Q; // fremdes Konto, muss unberührt bleiben
  let CHILD;

  beforeAll(async () => {
    await warmUp();
    pool = openPool();
    P = await signUpUser('del', 'Lösch Eltern');
    Q = await signUpUser('keep', 'Bleib Eltern');
    for (const u of [P, Q]) {
      await pool.query(
        `insert into profiles (id, email, full_name, role) values ($1, $2, 'Test', 'parent')
           on conflict (id) do update set role = 'parent'`,
        [u.id, u.email]
      );
    }
    CHILD = (
      await pool.query(
        `insert into children (parent_id, name, grade) values ($1, 'Lösch Kind', 6) returning id`,
        [P.id]
      )
    ).rows[0].id;
    await pool.query(
      `insert into cards (user_id, child_id, subject, front, back) values ($1, $2, 'Mathe', 'F', 'A'), ($1, null, 'Mathe', 'F2', 'A2')`,
      [P.id, CHILD]
    );
    await pool.query(`insert into tasks (user_id, child_id, title) values ($1, $2, 'Aufgabe')`, [
      P.id,
      CHILD,
    ]);
    await pool.query(
      `insert into exams (user_id, child_id, subject, score, total) values ($1, $2, 'Mathe', 3, 5)`,
      [P.id, CHILD]
    );
    await pool.query(`insert into sync_state (scope_id, data_version) values ($1, 3), ($2, 2)`, [
      P.id,
      CHILD,
    ]);
    await pool.query(
      `insert into cards (user_id, subject, front, back) values ($1, 'Deutsch', 'Q', 'A')`,
      [Q.id]
    );
  });

  afterAll(async () => {
    if (pool) {
      await cleanupTestUsers(pool);
      await pool.end();
    }
  });

  it('ohne Bestätigung: nichts gelöscht', async () => {
    const r = await retry(
      () => rpc(P.jwt, 'delete_my_account', { p_confirm: 'ja' }),
      (x) => x.status >= 500
    );
    expect(r.status, r.text).toBe(200);
    expect(r.json).toEqual({ ok: false, error: 'confirm' });
    const n = await pool.query(`select count(*)::int as n from cards where user_id = $1`, [P.id]);
    expect(n.rows[0].n).toBe(2);
  });

  it('anonym: nicht aufrufbar', async () => {
    const anon = await anonymousJwt();
    const r = await rpc(anon, 'delete_my_account', { p_confirm: 'LÖSCHEN' });
    expect(r.status, r.text).toBeGreaterThanOrEqual(400);
  });

  it('mit Bestätigung: Konto, Kind, alle Lerndaten, sync_state und Auth-Konto weg — fremdes Konto unberührt', async () => {
    const r = await rpc(P.jwt, 'delete_my_account', { p_confirm: 'LÖSCHEN' });
    expect(r.status, r.text).toBe(200);
    expect(r.json).toEqual({ ok: true, children: 1 });
    const count = async (sql, args) => (await pool.query(sql, args)).rows[0].n;
    expect(await count(`select count(*)::int n from profiles where id = $1`, [P.id])).toBe(0);
    expect(await count(`select count(*)::int n from children where parent_id = $1`, [P.id])).toBe(
      0
    );
    expect(
      await count(`select count(*)::int n from cards where user_id = $1 or child_id = $2`, [
        P.id,
        CHILD,
      ])
    ).toBe(0);
    expect(await count(`select count(*)::int n from tasks where user_id = $1`, [P.id])).toBe(0);
    expect(await count(`select count(*)::int n from exams where user_id = $1`, [P.id])).toBe(0);
    expect(
      await count(`select count(*)::int n from sync_state where scope_id = any($1::uuid[])`, [
        [P.id, CHILD],
      ])
    ).toBe(0);
    expect(await count(`select count(*)::int n from neon_auth."user" where id = $1`, [P.id])).toBe(
      0
    );
    expect(await count(`select count(*)::int n from cards where user_id = $1`, [Q.id])).toBe(1);
    const login = await signIn(P.email);
    expect(login.status).not.toBe(200);
  });
});

describe.skipIf(!hasApi)('007-Nachtrag — Geschwister brauchen verschiedene PINs', () => {
  let pool;
  let P;
  let A;
  let B;

  beforeAll(async () => {
    await warmUp();
    pool = openPool();
    P = await signUpUser('sibl', 'Geschwister Eltern');
    await pool.query(
      `insert into profiles (id, email, full_name, role) values ($1, $2, 'Test', 'parent')
         on conflict (id) do update set role = 'parent'`,
      [P.id, P.email]
    );
    const mk = async (name) =>
      (
        await pool.query(
          `insert into children (parent_id, name, grade) values ($1, $2, 6) returning id`,
          [P.id, name]
        )
      ).rows[0].id;
    A = await mk('Kind A');
    B = await mk('Kind B');
  });

  afterAll(async () => {
    if (pool) {
      await cleanupTestUsers(pool);
      await pool.end();
    }
  });

  it('zweites Kind mit derselben PIN → pin_taken; eigene PIN → ok; jedes Kind meldet sich als es selbst an', async () => {
    const a = await retry(
      () => rpc(P.jwt, 'set_child_pin', { p_child_id: A, p_pin: 'Gleich2026' }),
      (x) => x.status >= 500
    );
    expect(a.json, a.text).toEqual({ ok: true });
    const dup = await rpc(P.jwt, 'set_child_pin', { p_child_id: B, p_pin: 'Gleich2026' });
    expect(dup.json, dup.text).toEqual({ ok: false, error: 'pin_taken' });
    const own = await rpc(P.jwt, 'set_child_pin', { p_child_id: B, p_pin: 'Eigen2026b' });
    expect(own.json, own.text).toEqual({ ok: true });
    // dieselbe PIN für dasselbe Kind erneut setzen ist erlaubt (kein Geschwister-Konflikt)
    const same = await rpc(P.jwt, 'set_child_pin', { p_child_id: A, p_pin: 'Gleich2026' });
    expect(same.json).toEqual({ ok: true });

    const anon = await anonymousJwt();
    const la = await rpc(anon, 'auth_child', { p_parent_email: P.email, p_pin: 'Gleich2026' });
    const lb = await rpc(anon, 'auth_child', { p_parent_email: P.email, p_pin: 'Eigen2026b' });
    expect(la.json?.child_id).toBe(A);
    expect(lb.json?.child_id).toBe(B);
    await pool.query(`delete from child_sessions where child_id = any($1::uuid[])`, [[A, B]]);
    await pool.query(`delete from child_login_attempts where email_lower = $1`, [
      P.email.toLowerCase(),
    ]);
  });
});
