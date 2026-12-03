/**
 * netlify/functions/child-token.mjs — echte Ausführung: Die Function prüft das
 * Sitzungs-Token des Kindes über die (gemockte) SQL-Funktion verify_child_session
 * und stellt nur dann ein HMAC-Token aus. Eine PIN nimmt sie nicht mehr an
 * (Härtung 1.5) — die PIN geht genau einmal an auth_child (Data API).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyChildToken } from '../../netlify/functions/_lib/child-token.mjs';
import { CHILD_ID, SECRET, fakeSql, postJson, readJson } from './helpers.mjs';

vi.mock('@neondatabase/serverless', () => ({ neon: () => fakeSql }));

const { default: handler } = await import('../../netlify/functions/child-token.mjs');
const PATH = '/.netlify/functions/child-token';
const SESSION = 'a'.repeat(64);

beforeEach(() => {
  fakeSql.reset();
  process.env.CHILD_TOKEN_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.CHILD_TOKEN_SECRET;
});

async function call(body) {
  const res = await handler(postJson(PATH, body));
  return { res, json: await readJson(res) };
}

describe('child-token', () => {
  it('ohne CHILD_TOKEN_SECRET → 503, Datenbank wird nicht gefragt', async () => {
    delete process.env.CHILD_TOKEN_SECRET;
    const { res, json } = await call({ childId: CHILD_ID, session: SESSION });
    expect(res.status).toBe(503);
    expect(json.error).toMatch(/CHILD_TOKEN_SECRET/);
    expect(fakeSql.calls).toHaveLength(0);
  });

  it('PIN oder Eltern-E-Mail im Body → 400, kein SQL (PIN wird hier nie verarbeitet)', async () => {
    expect((await call({ parentEmail: 'p@example.com', pin: 'Hund2024x' })).res.status).toBe(400);
    expect((await call({ childId: CHILD_ID, session: SESSION, pin: 'Hund2024x' })).res.status).toBe(
      400
    );
    expect(fakeSql.calls).toHaveLength(0);
  });

  it('fehlende/ungültige Eingaben → 400', async () => {
    expect((await call({})).res.status).toBe(400);
    expect((await call({ childId: CHILD_ID })).res.status).toBe(400);
    expect((await call({ childId: 'keine-uuid', session: SESSION })).res.status).toBe(400);
    expect((await call({ childId: CHILD_ID, session: 'zu-kurz' })).res.status).toBe(400);
    expect((await call({ childId: CHILD_ID, session: 'Z'.repeat(64) })).res.status).toBe(400);
    expect((await call('kein json')).res.status).toBe(400);
    expect(fakeSql.calls).toHaveLength(0);
  });

  it('verify_child_session = false → 401, kein Token', async () => {
    fakeSql.on(() => [{ ok: false }]);
    const { res, json } = await call({ childId: CHILD_ID, session: SESSION });
    expect(res.status).toBe(401);
    expect(json).not.toHaveProperty('token');
    expect(fakeSql.calls[0].text).toContain('verify_child_session');
    expect(fakeSql.calls[0].values).toEqual([CHILD_ID, SESSION]);
  });

  it('DB-Fehler → 500', async () => {
    fakeSql.on(() => {
      throw new Error('boom');
    });
    expect((await call({ childId: CHILD_ID, session: SESSION })).res.status).toBe(500);
  });

  it('gültige Sitzung → Token, das verifyChildToken auf genau dieses Kind auflöst', async () => {
    fakeSql.on(() => [{ ok: true }]);
    const { res, json } = await call({ childId: CHILD_ID, session: SESSION });
    expect(res.status).toBe(200);
    expect(json.childId).toBe(CHILD_ID);
    const v = verifyChildToken(SECRET, json.token);
    expect(v.cid).toBe(CHILD_ID);
    expect(v.exp).toBe(json.exp);
    expect(() =>
      verifyChildToken('wrong-secret-that-is-long-enough-32chars', json.token)
    ).toThrow();
  });
});
