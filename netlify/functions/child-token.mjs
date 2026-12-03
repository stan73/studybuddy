/**
 * child-token — stellt für eine gültige Kind-Sitzung ein kurzlebiges HMAC-Token
 * für den KI-Proxy aus (Härtung 0.3 + 1.5).
 *
 * Die PIN wird hier NICHT mehr entgegengenommen: Der Kind-Login läuft über die
 * RPC auth_child an der Data API, die die PIN genau einmal prüft und ein
 * Sitzungs-Token zurückgibt (neon/migrations/007). Diese Function prüft das
 * Sitzungs-Token serverseitig (verify_child_session, nur Owner) und signiert bei
 * Erfolg { cid, exp } mit CHILD_TOKEN_SECRET. ai-proxy akzeptiert den Kind-Pfad
 * nur mit diesem Token.
 */
import { neon } from "@neondatabase/serverless";
import { childTokenSecret, issueChildToken } from "./_lib/child-token.mjs";
import { corsHeaders } from "./_lib/cors.mjs";

const sql = neon(process.env.DATABASE_URL);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_RE = /^[0-9a-f]{64}$/;

export default async (req) => {
  const CORS = corsHeaders(req);
  const json = (status, obj) =>
    new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Method Not Allowed" });

  const secret = childTokenSecret();
  if (!secret) {
    return json(503, {
      error: "Kind-Zugang serverseitig nicht konfiguriert (CHILD_TOKEN_SECRET fehlt) — bitte den Betreiber informieren",
    });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Ungültiger Request-Body (JSON erwartet)" });
  }
  if (body && (body.pin != null || body.parentEmail != null)) {
    // Alte Client-Variante: PIN wird hier grundsätzlich nicht mehr verarbeitet.
    return json(400, { error: "PIN wird hier nicht akzeptiert — bitte neu einloggen" });
  }
  const childId = typeof body?.childId === "string" ? body.childId : "";
  const session = typeof body?.session === "string" ? body.session : "";
  if (!UUID_RE.test(childId) || !SESSION_RE.test(session)) {
    return json(400, { error: "Kind-ID und Sitzungs-Token erforderlich" });
  }

  try {
    const rows = await sql`select verify_child_session(${childId}::uuid, ${session}) as ok`;
    if (rows[0]?.ok !== true) return json(401, { error: "Kind-Sitzung ungültig oder abgelaufen — bitte neu einloggen" });
    const { token, exp } = issueChildToken(secret, childId);
    return json(200, { token, exp, childId });
  } catch {
    return json(500, { error: "Kind-Token konnte nicht ausgestellt werden — bitte später erneut versuchen" });
  }
};

export const config = { path: "/.netlify/functions/child-token" };
