#!/usr/bin/env node
/**
 * Wendet eine Migrationsdatei aus neon/migrations per Owner-Verbindung an und
 * weist den Round-Trip nach — ohne dass ein Geheimnis im Terminal landet.
 *
 *   DATABASE_URL=<owner, direkter Host> node scripts/db-migrate.mjs neon/migrations/007_….sql \
 *       [--verify-child-pins] [--api-url=<Data API>] [--auth-url=<Neon Auth>] [--dry-run]
 *
 * --verify-child-pins  (für 007): liest die Klartext-PINs aller Kinder VOR der
 *     Migration in den Prozessspeicher, ruft danach auth_child(email, pin) für jedes
 *     Kind per SQL auf und zählt die Treffer. Mit --api-url/--auth-url wartet das
 *     Skript zusätzlich, bis die Data API die neue Signatur kennt (Schema-Cache
 *     manuell neu laden!), und wiederholt den Nachweis über die Data API inkl.
 *     load_child_data mit dem Sitzungs-Token. Angelegte Sitzungen und
 *     Zähler-Zeilen werden am Ende entfernt. Ausgabe: nur Zählungen.
 * --dry-run  wendet die Datei in einer Transaktion an und rollt zurück.
 */
import { readFileSync } from 'node:fs';
import { Pool } from '@neondatabase/serverless';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => (args.find((a) => a.startsWith(`--${n}=`)) || '').split('=').slice(1).join('=');
const DB_URL = process.env.DATABASE_URL || '';
const API_URL = opt('api-url').replace(/\/+$/, '');
const AUTH_URL = opt('auth-url').replace(/\/+$/, '');

if (!file || !DB_URL) {
  console.error(
    'Aufruf: DATABASE_URL=… node scripts/db-migrate.mjs <datei.sql> [--verify-child-pins] [--api-url=…] [--auth-url=…] [--dry-run]'
  );
  process.exit(2);
}
if (/-pooler\./.test(DB_URL)) {
  console.error(
    'DATABASE_URL zeigt auf den Pooler — bitte den direkten Host (ohne -pooler) verwenden.'
  );
  process.exit(2);
}

const sqlText = readFileSync(file, 'utf8');
const pool = new Pool({ connectionString: DB_URL, max: 1 });
const client = await pool.connect();
client.on('notice', (n) => console.log(`  NOTICE: ${n.message}`));

const branchInfo = (
  await client.query(
    'select current_database() as db, current_user as u, inet_server_addr()::text as addr'
  )
).rows[0];
console.log(`Ziel: ${new URL(DB_URL).hostname} · DB ${branchInfo.db} · Rolle ${branchInfo.u}`);

let pins = [];
if (flag('verify-child-pins')) {
  const hasPinCol = (
    await client.query(
      "select 1 from information_schema.columns where table_schema='public' and table_name='children' and column_name='pin'"
    )
  ).rowCount;
  if (!hasPinCol) {
    console.error(
      'children.pin existiert nicht (mehr) — Bestands-PINs können nicht gelesen werden. Migration bereits angewendet?'
    );
    process.exit(1);
  }
  pins = (
    await client.query(
      `select c.id, lower(p.email) as email, c.pin
         from children c join profiles p on p.id = c.parent_id
        where c.pin is not null order by c.created_at`
    )
  ).rows;
  console.log(`Bestand: ${pins.length} Kind(er) mit PIN (im Speicher, nicht ausgegeben)`);
}

try {
  if (flag('dry-run')) {
    // Datei enthält BEGIN/COMMIT — im Dry-Run in eine äußere Transaktion einbetten und zurückrollen
    await client.query('begin');
    await client.query(sqlText.replace(/^\s*BEGIN;\s*$/m, '').replace(/^\s*COMMIT;\s*$/m, ''));
    await client.query('rollback');
    console.log('Dry-Run: Migration lief fehlerfrei durch und wurde zurückgerollt.');
  } else {
    await client.query(sqlText);
    console.log(`Migration ${file} angewendet.`);
  }
} catch (e) {
  console.error(`Migration FEHLGESCHLAGEN (nichts geändert): ${e.message}`);
  await client.query('rollback').catch(() => {});
  client.release();
  await pool.end();
  process.exit(1);
}

if (flag('dry-run') || !pins.length) {
  client.release();
  await pool.end();
  process.exit(0);
}

// Geschwister mit derselben PIN: auth_child ordnet eine PIN genau einem Kind zu (dem
// ältesten). Solche Kinder konnten sich schon vor 007 nicht einzeln anmelden; geprüft
// wird deshalb je eindeutigem (E-Mail, PIN)-Paar gegen das älteste Kind.
const allPins = pins;
const seenPair = new Set();
pins = allPins.filter((k) => {
  const key = `${k.email}\u0000${k.pin}`;
  if (seenPair.has(key)) return false;
  seenPair.add(key);
  return true;
});
const shared = allPins.length - pins.length;
if (shared) {
  console.log(
    `Hinweis: ${shared} Kind(er) teilen ihre PIN mit einem älteren Geschwisterkind und brauchen eine neue, eigene PIN (Eltern-Aufgabe).`
  );
}

// ── Nachweis 1: jede Bestands-PIN öffnet per SQL genau ihr Kind ──────────────
let okSql = 0;
const sessionsToDelete = [];
for (const k of pins) {
  const r = (await client.query('select auth_child($1, $2) as r', [k.email, k.pin])).rows[0].r;
  if (r?.child_id === k.id && typeof r.session === 'string' && !('pin' in r)) okSql++;
  if (r?.session) sessionsToDelete.push(r.session);
}
console.log(
  `Nachweis SQL: ${okSql}/${pins.length} Bestands-PINs öffnen ihr Kind über auth_child (Antwort ohne PIN)`
);
if (okSql !== pins.length) {
  console.error('ABBRUCH: nicht alle Bestands-PINs funktionieren — bitte prüfen (Snapshot/PITR).');
}

// ── Nachweis 2: über die Data API (nach Schema-Cache-Refresh) ─────────────────
let okApi = 0;
if (API_URL && AUTH_URL && okSql === pins.length) {
  const anon = async () => {
    const res = await fetch(`${AUTH_URL}/token/anonymous`, {
      headers: { origin: 'https://gleaming-gaufre-b15c11.netlify.app' },
    });
    const j = await res.json().catch(() => ({}));
    if (!j.token) throw new Error(`anonymes JWT: ${res.status}`);
    return j.token;
  };
  const rpc = async (jwt, name, body) => {
    const res = await fetch(`${API_URL}/rpc/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* kein JSON */
    }
    return { status: res.status, json, text };
  };
  process.stdout.write('Warte auf Data API mit neuer Signatur (Schema-Cache neu laden) ');
  const t0 = Date.now();
  let ready = false;
  while (Date.now() - t0 < 15 * 60_000) {
    try {
      const jwt = await anon();
      const probe = await rpc(jwt, 'load_child_data', {
        p_child_id: pins[0].id,
        p_session: 'x'.repeat(40),
      });
      if (probe.status === 200 && probe.json?.error === 'session') {
        ready = true;
        break;
      }
    } catch {
      /* Kaltstart */
    }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 5000));
  }
  console.log(ready ? ' bereit.' : ' TIMEOUT.');
  if (ready) {
    const jwt = await anon();
    for (const k of pins) {
      const a = await rpc(jwt, 'auth_child', { p_parent_email: k.email, p_pin: k.pin });
      const s = a.json?.session;
      if (s) sessionsToDelete.push(s);
      if (a.status === 200 && a.json?.child_id === k.id && s && !('pin' in a.json)) {
        const l = await rpc(jwt, 'load_child_data', { p_child_id: k.id, p_session: s });
        if (l.status === 200 && typeof l.json?.version === 'number' && Array.isArray(l.json.cards))
          okApi++;
      }
    }
    console.log(
      `Nachweis Data API: ${okApi}/${pins.length} Bestands-PINs → Sitzung → load_child_data`
    );
  }
}

// ── Aufräumen: angelegte Sitzungen und Zählerzeilen entfernen ─────────────────
if (sessionsToDelete.length) {
  const del = await client.query(
    `delete from child_sessions where token_hash = any(select digest(t, 'sha256') from unnest($1::text[]) t)`,
    [sessionsToDelete]
  );
  console.log(`Aufräumen: ${del.rowCount} Nachweis-Sitzung(en) gelöscht`);
}
await client.query('delete from child_login_attempts where email_lower = any($1::text[])', [
  pins.map((k) => k.email),
]);
const rest = (await client.query('select count(*)::int as n from child_sessions')).rows[0].n;
console.log(`child_sessions verbleibend: ${rest}`);

client.release();
await pool.end();
process.exit(okSql === pins.length && (!API_URL || okApi === pins.length) ? 0 : 1);
