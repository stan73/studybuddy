# Claude-Arbeitsregeln für StudyBuddy

Dieses Dokument legt fest, **was Claude in diesem Repo autark entscheiden und ausführen darf** — und wo eine Rückfrage Pflicht ist.

> **Backend: Neon (seit 2026-07-16).** Das Backend wurde von Supabase auf **Neon** (Serverless Postgres, `eu-central-1`/Frankfurt, DSGVO) migriert — Neon Auth, Neon Data API und Netlify Functions. Der Ordner `supabase/migrations/` ist ab jetzt **nur noch historisch**.

---

## 1. Autark erlaubt (kein Rückfragen nötig)

Claude darf ohne Nachfrage:

- Dateien im Repo lesen, ändern, hinzufügen oder löschen
- `git add / commit / push` auf `main` ausführen
- Netlify-Auto-Deploy triggern (passiert automatisch nach Push)
- Abhängigkeiten via `npm install` hinzufügen, wenn sie den aktuellen Test-Durchlauf nicht brechen
- Tests und Lint laufen lassen (`npm test`, `npm run lint`)
- i18n-Keys in allen 4 Sprachen (de / en / fr / es) hinzufügen
- CSS-/Tooltip-/UX-Verbesserungen, die das bestehende Design respektieren
- Neon-Schema-Änderungen via Neon MCP (`prepare_database_migration` / `run_sql`) auf einem **dev-Branch** (NICHT auf Prod ohne Freigabe)
- Backlog-Items abarbeiten, die in `BACKLOG.md` bereits freigegeben sind

## 2. Freigabe-Pflicht (Rückfrage zwingend)

Claude fragt IMMER nach, bevor:

- Destruktive DB-Migrationen auf Produktion laufen (DROP, TRUNCATE)
- Externe API-Keys / Secrets ausgetauscht werden
- Zahlungsflüsse, E-Mail-Versand an echte User oder Push-Notifications ausgelöst werden
- Eine Änderung mehr als 500 Zeilen Produktionscode gleichzeitig betrifft
- Design-Sprache / Farbschema / Logo geändert werden

## 3. Commit-Stil

- Deutsch, Konventionell: `feat: …`, `fix: …`, `refactor: …`, `docs: …`, `test: …`
- Max. 72 Zeichen Betreff, optionaler Body
- Ein Commit = ein logischer Schritt (keine Sammel-Commits mit unabhängigen Themen)

## 4. Test-Pflicht

Vor jedem Push gegen `main` (dasselbe läuft in CI: `.github/workflows/ci.yml` bei Push und PR auf `main`; Netlify deployt unabhängig davon — CI ist das Sichtbarkeits-Tor, kein Blocker):

1. `npm run lint` — Prettier-Check (`.prettierrc`, Ausnahmen in `.prettierignore`), Syntax-Check des Inline-JS von `app.html`/`index.html` sowie aller `.js`/`.mjs` (`scripts/check-syntax.mjs` extrahiert die `<script>`-Blöcke; `node --check app.html` direkt schlägt bei HTML immer fehl), Versionsgleichstand (`scripts/check-version.mjs`)
2. `npm test` — `tests/run_tests.js`, muss 156/156 liefern (Exit-Code ≠ 0 bricht CI)
3. Manueller Smoke-Test im Browser-Tab (Netlify-Preview oder Live-Server); Live-Site per `curl` → HTTP 200 + Titel „StudyBuddy Pro"
4. Bei DB-Änderungen: Round-Trip gegen Produktion nachweisen und als `neon/migrations/NNN_….sql` ablegen (siehe §8)

**Version — eine Quelle der Wahrheit:** `package.json` (`npm version <x.y.z> --no-git-tag-version`). Nachzuziehen: `app.html` (Sidebar-Badge `v<x.y>` + `@version`), `sw.js` (`@version`), `docs/SBOM.json` (`metadata.component.version`) und eine neue oberste Zeile im Versionsverlauf von `docs/SECURITY.md` — `npm run lint:version` erzwingt den Gleichstand.

## 5. Git-Lock-Workaround

Falls `.git/index.lock` nicht gelöscht werden kann (Sandbox-Beschränkung):

```bash
# In /tmp frisch klonen, dort committen, dann pushen
git clone https://github.com/<user>/studybuddy /tmp/sb-fresh
cp -r <geänderte Dateien> /tmp/sb-fresh/
cd /tmp/sb-fresh && git add -A && git commit -m "…" && git push
```

Siehe `scripts/autopush.sh` für den automatisierten Helper.

## 6. Workflow im Einklang mit VS Code

Der User arbeitet in VS Code mit:
- `git.postCommitCommand: "push"` → Commits pushen automatisch
- Auto-Save nach 1 s
- Prettier als Formatter
- Live-Server-Extension

Daraus folgt für Claude:
- Änderungen sofort speichern (kein Staging im Kopf)
- Formatierung Prettier-konform halten (2-Space-Indent, LF, Semikolons)
- Nach Abschluss einer Task: Commit + Push, damit VS-Code-Sync-Button beim User grün bleibt
- User pullt bei Bedarf mit einem Klick auf "Sync Changes" in VS Code

## 7. Eskalations-Pfad

Wenn Claude in einer 3-Versuche-Schleife hängt (z. B. Test schlägt fehl, Build bricht ab):
1. Stop.
2. Kurzbericht an User: Was versucht, was gescheitert, Hypothese, Vorschlag.
3. User entscheidet.

## 8. Aktueller Stand (2026-12-03) — Strategie-Review + Härtungsplan

- **v2.3.0 (2026-12-03):** Umsetzung des Strategie-Reviews, Stand in `docs/STRATEGIE-REVIEW-2026-12.md` Abschnitt 0. Lernlogik liegt in `js/learning.js` (rein, Unit-getestet) — neue Lernregeln dort, nicht in `app.html`. Jugendschutz-Regeln für jede KI-Anfrage in `netlify/functions/_lib/safety.mjs`.
- **Migration 007/008 nur auf Dev getestet, NICHT auf Prod** (Freigabe nötig, 007 enthält DROP COLUMN). Der Client läuft vor und nach 007/008.
- **Deploy-Tor:** Netlify baut mit `npm run lint && npm run test:legacy && npm run test:unit` — rote Tests verhindern den Deploy.

- **Stufe 0 abgeschlossen, Stufe 1/2 teilweise.** Maßnahmen, Commit-Hashes, Nachweise und offene Punkte stehen in `BACKLOG.md` → „Härtung 2026-09". Nicht daraus abweichen, ohne den Eintrag dort zu aktualisieren.
- **Erkenntnis, die nicht vergessen werden darf:** Die Eltern-Cloud-Persistenz (`sync_my_data`/`load_my_data`) war von der Neon-Migration (2026-07-16) bis `183ad4f` (2026-09-02) **komplett defekt** (42501, von leeren `catch`-Blöcken verschluckt). `BACKLOG.md` P0.1 galt in dieser Zeit fälschlich als erledigt. Lehre: „erledigt" heißt **nachgewiesener Round-Trip gegen Produktion**, und Fehler müssen sichtbar sein.
- **DB-Änderungen** — auch wenn per Neon-MCP ausgeführt — immer als Datei `neon/migrations/NNN_….sql` mit Befund, Begründung und Verifikation ablegen. `supabase/migrations/` ist nur Historie.
- **Nur der Betreiber kann:** `CHILD_TOKEN_SECRET` in Netlify setzen (bis dahin liefert der Kind-KI-Pfad bewusst 503 — kein Bug), Neon-Auth-Flags in der Konsole, die zwei Familienkonten neu registrieren. Liste: `BACKLOG.md` → „Offene Nutzer-Aufgaben".
- **Bewusst noch nicht angefasst:** Sync-Semantik/Konflikte (1.1), PIN-Klartext (1.5), Accessibility (2.5), Lazy-Loading (2.6), Recht (2.7).

---

**Stand: 2026-12-03 · Autor: Claude + Fatmir**
