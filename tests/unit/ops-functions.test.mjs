/**
 * Betrieb (Strategie-Review P0-12): health und client-error wirklich ausgeführt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let sqlImpl = async () => [{ one: 1 }];
vi.mock('@neondatabase/serverless', () => ({
  neon:
    () =>
    (...a) =>
      sqlImpl(...a),
}));

const { default: health } = await import('../../netlify/functions/health.mjs');
const { default: clientError, scrub } = await import('../../netlify/functions/client-error.mjs');

describe('health', () => {
  it('DB antwortet → 200 ok', async () => {
    sqlImpl = async () => [{ one: 1 }];
    const res = await health(new Request('https://x/.netlify/functions/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, db: true });
  });

  it('DB-Fehler → 503 ohne Fehlertext', async () => {
    sqlImpl = async () => {
      throw new Error('password authentication failed for neondb_owner');
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await health(new Request('https://x/.netlify/functions/health'));
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain('password');
    err.mockRestore();
  });
});

describe('client-error', () => {
  let logged;
  beforeEach(() => {
    logged = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => logged.push(a.join(' ')));
  });
  afterEach(() => vi.restoreAllMocks());

  it('loggt Kontext und Meldung, maskiert E-Mail, Tokens und lange Zahlen', async () => {
    const res = await clientError(
      new Request('https://x/.netlify/functions/client-error', {
        method: 'POST',
        body: JSON.stringify({
          ctx: 'Cloud-Sync',
          msg: 'fehlgeschlagen für eltern@example.de mit eyJhbGciOi.eyJzdWIi.sig und 1234567',
          v: '2.3.0',
          path: '/app',
        }),
      })
    );
    expect(res.status).toBe(204);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('Cloud-Sync');
    expect(logged[0]).not.toContain('eltern@example.de');
    expect(logged[0]).not.toContain('eyJhbGciOi');
    expect(logged[0]).not.toContain('1234567');
  });

  it('zu großer oder kaputter Body wird still verworfen', async () => {
    const big = await clientError(
      new Request('https://x/f', { method: 'POST', body: 'x'.repeat(5000) })
    );
    const bad = await clientError(new Request('https://x/f', { method: 'POST', body: '{' }));
    expect(big.status).toBe(204);
    expect(bad.status).toBe(204);
    expect(logged).toHaveLength(0);
  });

  it('nur POST', async () => {
    const res = await clientError(new Request('https://x/f'));
    expect(res.status).toBe(405);
  });

  it('scrub kürzt auf 300 Zeichen', () => {
    expect(scrub('z'.repeat(1000))).toHaveLength(300);
  });
});
