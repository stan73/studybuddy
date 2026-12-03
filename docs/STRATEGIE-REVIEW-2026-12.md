# StudyBuddy — Strategie- und Technik-Review (Dezember 2026)

**Stand:** 2026-12-03 · **Basis:** Commit `e67e228` (main) plus uncommittete Arbeitskopie (Migration 007, `child-token`) · **Art:** reine Lese-Analyse, nichts geändert außer dieser Datei.

**Ziel des Betreibers:** die beste Lern-App für Schüler in Deutschland, Klasse 5–13, alle Schulformen, 16 Länder-Lehrpläne.

**Lesehinweise**

- Belege stehen als `Datei:Zeile`. Zeilennummern beziehen sich auf den Stand vom 2026-12-03.
- **[Annahme]** markiert Aussagen, die nicht aus dem Repo belegt sind (Markt, Recht, Nutzerverhalten).
- Rechtliche Einordnungen sind eine technische Risiko-Sicht, keine Rechtsberatung. Vor Vermarktung anwaltlich prüfen lassen.
- Nicht geprüft: Live-Site, Produktions-DB, Netlify-Konfiguration, Neon-Konsole. Alle Aussagen dazu stammen aus Repo-Dokumenten.

---

## 0. Umsetzungsstand (2026-12-03, v2.3.0)

Umgesetzt in diesem Durchgang — Details in den Commits und in `docs/SECURITY.md`:

| ID | Stand | Was |
|---|---|---|
| P0-1, P0-5, P1-22 (Teil) | ✅ | Landing ohne erfundene Zahlen und Features; ein „Testphase 0 €"-Tarif; Abo-Seite in der App ehrlich; FAQ neu |
| P0-2 | 🟡 | `impressum.html`, `datenschutz.html`, `nutzungsbedingungen.html` — **Betreiberangaben sind Platzhalter**, anwaltliche Prüfung offen |
| P0-3 | 🟡 | Migration 007 auf Dev-Branch angewendet, Nachweis 3/3 eindeutige PINs, `tests/db` 46/46. Befund: 3 Geschwister teilen eine PIN (nur das älteste konnte sich je anmelden) → `set_child_pin` lehnt gleiche Geschwister-PINs ab. **Produktion wartet auf Freigabe** |
| P0-6 | ⏳ | Betreiber: AVV/DPF/DSFA, Anbieterbedingungen für Minderjährige |
| P0-7 | ✅ | Serverseitige Sicherheits-Präambel, Krisen-Erkennung im Tutor (`_lib/safety.mjs`) |
| P0-8 | ✅ | Key im Body nur mit Eltern-JWT |
| P0-9 | ✅ | Fachliche Fehler in Demo-/Fallback-Fragen korrigiert |
| P0-10 | ✅ | KI-Kennzeichnung (Tutor-Antworten, KI-Karten-Badge, Hinweis) |
| P0-11 | ✅ | Netlify-Build führt Lint + Text-Suite + Function-Tests aus; rot = kein Deploy. Staging offen |
| P0-12 | ✅ | `health`-Function, stündlicher Uptime-Workflow, Browser-Fehler → `client-error`-Function (maskiert) |
| P1-3 | 🟡 | Tutor-Prompt sokratisch (Hinweis vor Lösung), mehr Kontext; Gedächtnis/Persistenz offen |
| P1-4 | ✅ | Review-Dialog für KI-Karten (bearbeiten, abwählen, übernehmen) |
| P1-6 | 🟡 | Antwort tippen mit toleranter Prüfung; Lückentext/Zuordnen offen |
| P1-7 | ✅ | Prüfungsmodus: Erklärung je Frage, Weiter-Button, falsche Antworten → Karten; eigene Karten als Stoffbezug |
| P1-9 | ✅ | Neue Karten max. 10/Tag, Verteilung bis 2 Tage vor dem Termin |
| P1-10 | 🟡 | Eine Mastery-Definition (≥ 3 Wiederholungen); XP-Kopplung offen |
| P1-15 | 🟡 | `js/learning.js` (SM-2, Mastery, Lernlast, Antwortprüfung, MC) mit 28 Unit-Tests |
| P1-16 | ✅ | xlsx und Chart.js werden erst bei Bedarf geladen |
| P1-17 | 🟡 | Karte per Tastatur, Dialog-Fokus, Richtig/Falsch mit Symbol + Screenreader-Text; Kontrast-Audit offen |
| P1-19 | 🟡 | Kein KI-Key mehr in `localStorage`; MS-Token bleibt (Integration ausgeblendet) |
| P1-20 | 🟡 | Konto-Löschung (Migration 008, Dev getestet) + JSON-Export in den Einstellungen; Einwilligungs-Protokoll offen |
| P2-13 | ✅ | Inter lokal, keine Google-Fonts-Anfrage, CSP angepasst |
| P2-18 | ✅ | SECURITY.md: CRA-Aussage, Auftragsverarbeiter, Löschung realistisch |

**Bewusst nicht in diesem Durchgang** (Entscheidung oder Großprojekt nötig): P1-1/P1-21 (BYOK ablösen, Kosten), P1-2 (serverseitige Aufgaben-Prompts — folgt P1-1), P1-5 (Kern-Loop, Grundsatzentscheidung Abschnitt 3), P1-8 (Review-Log/FSRS), P1-11–P1-14, P1-18, alle P2 außer P2-13/P2-18, P3.

---

## 1. Executive Summary

**Urteil: Fundament behalten, Produkt-Kurs wechseln.** Kein Rewrite des Backends, aber ein klarer Wechsel bei Fokus, KI-Modell und Frontend-Architektur.

1. **Das Ziel ist mit dem heutigen Ansatz nicht erreichbar.** StudyBuddy ist ein Karteikarten- und Planungswerkzeug mit dünnem KI-Aufsatz und ohne eigene Lerninhalte. „Alle Fächer, 5–13, 16 Lehrpläne" ist ein Content-Problem, das simpleclub, sofatutor und Anton mit Redaktionen und Jahren Vorsprung lösen; das Repo enthält dafür 49 hartkodierte Fallback-Fragen (`app.html:3907-3977`).
2. **Die KI-Funktionen sind für normale Familien faktisch nicht nutzbar.** Eltern müssen einen eigenen API-Key bei Anthropic/OpenAI/Google besorgen (BYOK, `index.html:278`, `ai-proxy.mjs:103-116`). Das ist der größte einzelne Conversion-Killer und zugleich ein Datenschutz- und Jugendschutzproblem.
3. **Vor jeder Vermarktung stehen Rechtsblocker:** erfundene Kennzahlen auf der Landingpage („50K+ aktive Schüler", „89 % bessere Noten", `index.html:83-96`), Impressum/Datenschutz/AGB nur als Toast-Einzeiler (`index.html:606-613`), Preis-Tarife ohne Zahlungsfunktion (`app.html:4868-4897`).
4. **Die Backend-Härtung vom September ist gut und sollte bleiben:** RLS, versionierter Sync mit Drei-Wege-Merge, echte DB-/E2E-Tests, CI. Das ist für ein Ein-Personen-Projekt überdurchschnittlich.
5. **Das Frontend ist die technische Bremse:** `app.html` hat 5 538 Zeilen / 337 KB mit 200 Funktionen, 409 Inline-Styles und globalem Zustand; rund 1,5 MB Vendor-JS werden eager geladen (`app.html:22-30`).
6. **Die Entwicklung steht seit drei Monaten:** letzter Commit im September (14 Commits im Juni, 7 im Juli, 29 im September, danach keiner). Migration 007 (PIN-Hashing) liegt uncommittet in der Arbeitskopie; laut ihrem eigenen Befund liegen in Produktion die PINs von 5 Kindern im Klartext (`neon/migrations/007_kinder_pin_hash_sitzungen.sql:4-8`).
7. **Wo StudyBuddy gewinnen kann:** nicht als Inhaltsbibliothek, sondern als **Klassenarbeits-Coach aus dem eigenen Schulmaterial** (Foto vom Heft/Arbeitsblatt → Karten → Plan bis zum Termin), mit Eltern-Einblick ohne Überwachung. Das ist lehrplanunabhängig, braucht keine Redaktion und nutzt die vorhandenen Stärken.

**Empfohlene Richtung:** Zielgruppe auf Klasse 5–10 mit Eltern als Käufer eingrenzen, BYOK durch einen betreiberseitig bezahlten, serverseitig gesteuerten KI-Dienst ersetzen, den Kern-Loop „Foto → Üben → Klassenarbeit" zur Hauptsache machen, das Frontend schrittweise modularisieren. Erst mit 20–50 echten Familien validieren, dann über Breite reden.

---

## 2. Ist-Analyse je Faktor

Noten nach deutschem Schulnotensystem (1 = sehr gut, 6 = ungenügend), gemessen am Anspruch „Top-Lern-App", nicht an einem Hobbyprojekt.

| Faktor | Note |
|---|---|
| 2.1 Lernwirksamkeit / Didaktik | 3– |
| 2.2 Curriculum-Abdeckung | 6 |
| 2.3 KI-Einsatz | 5 |
| 2.4 Motivation / Retention | 3– |
| 2.5 UX, Mobile, Offline, Performance, Accessibility | 4 |
| 2.6 Rollen (Schüler, Eltern, Lehrkräfte) | 4 |
| 2.7 Datenschutz / Recht | 5 |
| 2.8 Technik | 3 (Backend 2, Frontend 4–5) |
| 2.9 Geschäftsmodell / Positionierung | 5 |

### 2.1 Lernwirksamkeit / Didaktik — Note 3–

**Vorhanden und sinnvoll**

- Spaced Repetition als SM-2-Adaption mit karten-individuellem `ease`/`interval` (`app.html:3606-3622`). Der Backlog nennt es „FSRS/SM-2" (P1.3); implementiert ist SM-2, kein FSRS.
- Retrieval Practice in zwei Formen: Aufdecken mit Selbstbewertung und Multiple-Choice-Test (`app.html:3291-3319`).
- Metakognition: Sicherheits-Einschätzung vor dem Aufdecken und Kalibrierungs-Rückmeldung (`app.html:3378-3382`, `3639-3641`). Das haben viele Wettbewerber nicht.
- Erklärendes Feedback („Warum") pro Karte, von der KI erzeugt und gecacht (`app.html:3385-3392`, `3657-3669`).
- Prüfungsbezug: Karten hängen an einem Termin, Fälligkeit wird auf den Prüfungstag gekappt (`app.html:3623-3627`), „Heute-Fokus" priorisiert die nächste Arbeit (`app.html:3090-3113`).

**Lücken**

- **Nur ein Aufgabenformat:** Frage/Antwort-Text. Keine Freitext-Eingabe mit Auswertung, kein Lückentext, keine Rechenwege, keine Formeldarstellung (kein KaTeX/MathJax im Repo), keine Bilder auf Karten, kein Audio für Sprachen. Für Mathe, Physik, Chemie und Vokabel-Aussprache ist das zu wenig.
- **Selbstbewertung ohne Kontrolle:** Die Karte wird per Klick als „Leicht" bewertet und gibt 10 XP (`app.html:3631`, `362`). Durchklicken ist der schnellste Weg zu XP und Tagesziel.
- **MC-Ablenker stammen aus den Rückseiten anderer Karten** (`app.html:3282-3289`). Bei heterogenen Karten sind die falschen Optionen offensichtlich; der Test misst Wiedererkennen, nicht Können.
- **Prüfungsmodus ohne Lernwirkung:** KI erzeugt MC-Fragen aus einem Einzeiler-Prompt ohne Stoffbezug (`app.html:1352`), die Auswertung springt nach 1,2 s weiter (`app.html:4093-4097`), ohne Erklärung, ohne Übernahme der Fehler in die Wiederholung.
- **Kein Interleaving, keine Lernziele, kein Kompetenzmodell.** „Beherrscht" heißt dreimal in Folge richtig (`app.html:3362`), im Prüfungs-Fortschritt aber schon zweimal (`app.html:3414`) — inkonsistent, und beides ist ein Zähler, kein Behaltensmaß.
- **Kein Tageslimit für neue Karten, keine Lernlast-Steuerung.** Ein Foto-Import mit 40 Karten macht alle sofort fällig (`due:0`, `app.html:3817`).
- **Qualität der eingebauten Inhalte ist nicht gesichert.** Beispiele: „Was entsteht bei einer Verbrennung immer? → Kohlendioxid" ist fachlich falsch (`app.html:3942`); eine Englisch-Frage hat zweimal die Option „Mouse" (`app.html:3926`); Demo-Karten schreiben „ein Metapher", „ein Hyperbel" (`app.html:2676-2677`).
- **KI-generierte Karten werden ungeprüft gespeichert** (`app.html:3778-3783`). Es gibt keinen Review-Schritt, obwohl die Akzeptanz von P1.2 „Vorschlag editierbarer Karten" verlangt.
- **Wirksamkeit wird nicht gemessen.** Keine Erhebung von Behaltensquote, Vorhersagegüte des Algorithmus oder Noten-Effekt.

### 2.2 Curriculum-Abdeckung — Note 6

- **Es gibt keine Lerninhalte.** Kein Themenkatalog, keine Erklärungen, keine Aufgabenpools, keine Videos. Der Nutzer bringt alles selbst mit.
- **Fächer sind eine hartkodierte Liste je Klassenstufe** mit Gymnasial-Annahme (`app.html:254-264`): Latein ab 6, Philosophie ab 11, Klasse 13 als Standard. Real-/Gesamtschule, G8/G9, Wahlpflichtfächer, Leistungskurse sind nicht modelliert. `SCHOOL_TYPES` existiert (`app.html:253`), steuert aber nichts Didaktisches.
- **Das Bundesland spielt keine Rolle.** Die `schools`-Tabelle hat ein `state`-Feld (BACKLOG „Schul-Anbindung"), aber weder Prompts noch Fächer noch Inhalte nutzen es; laut Backlog hat kein Kind eine Schule verknüpft.
- **Keine Abiturvorbereitung:** keine Operatoren, keine Anforderungsbereiche I–III, keine Aufgabenformate nach KMK-Bildungsstandards, kein Bezug zum IQB-Aufgabenpool.
- **Der Lehrplanbezug der KI ist die Zeichenkette „Klasse 9"** (`app.html:1328`, `1352`).
- **Fehlinvestition:** Fächerlisten und Oberfläche für Englisch/Französisch/Spanisch (`app.html:266-300`, `582-1100`) bedienen nicht die Zielgruppe „Schüler in Deutschland" und vervierfachen den Pflegeaufwand jedes Textes.

### 2.3 KI-Einsatz — Note 5

- **BYOK ist das Kernproblem.** Ohne Key der Eltern gibt es keinen Tutor, keine KI-Karten, keinen Foto-Import (`app.html:3866`, `3770`, `3797`). Kaum eine Familie legt ein Entwicklerkonto bei einem KI-Anbieter an und hinterlegt eine Kreditkarte. **[Annahme]**, aber gut begründet.
- **Der Tutor ist ein Einzeiler-Prompt** (`app.html:1328`): „freundlicher KI-Lernassistent … max. 3–4 Sätze". Nicht sokratisch, keine Schritt-für-Schritt-Führung, kein Verbot, Hausaufgaben zu lösen, kein Bezug zu den eigenen Karten oder Fehlern.
- **Kein Gedächtnis:** Verlauf wird bei jedem Seitenaufruf geleert (`app.html:3832`), nur die letzten 6 Nachrichten gehen mit, jede auf 400 Zeichen gekürzt (`app.html:3878`). Eine längere Aufgabe oder ein Text wird abgeschnitten.
- **Kein Halluzinationsschutz:** kein Grounding auf Quellen, keine Rechenprüfung, keine Kennzeichnung unsicherer Antworten, keine Stichproben-Evaluation.
- **Der System-Prompt kommt vom Client** (`ai-proxy.mjs:58`, durchgereicht in `:143`). Ein Kind kann ihn in den Entwicklertools ersetzen; der Proxy ist damit ein allgemeiner Chatbot auf Kosten des Eltern-Keys. Serverseitige Inhaltsfilter oder ein Jugendschutz-Prompt fehlen.
- **Kein Krisen-Pfad:** Äußerungen zu Selbstverletzung, Mobbing oder Gewalt werden nicht erkannt; es gibt keinen Hinweis auf Hilfsangebote (z. B. Nummer gegen Kummer).
- **Keine KI-Kennzeichnung im Sinne der Transparenzpflicht**, außer einer Fußzeile zum aktiven Anbieter (`app.html:3852`).
- **Der Proxy akzeptiert beliebige fremde Keys ohne Anmeldung** (`ai-proxy.mjs:81`, Pfad „Eigener Key im Body"). Das ist ein offenes Relay hinter CORS; CORS schützt nicht vor Nicht-Browser-Clients.
- **Modelle sind hart verdrahtet und teils alt** (`ai-proxy.mjs:22-26`: `gpt-4o-mini`, `gemini-2.0-flash`). **[Annahme]** Abkündigungen prüfen.
- **Kosten sind nicht steuerbar, weil nicht die eigenen:** Das Limit von 20 Anfragen/Tag (`ai-proxy.mjs:20`, `118-126`) zählt Anfragen, nicht Tokens; ein Kostenmodell pro aktivem Schüler existiert nicht.
- **Positiv:** Keys liegen serverseitig, der Kind-Pfad braucht ein HMAC-Token, Größen- und Zeitlimits sind sauber gesetzt (`ai-proxy.mjs:28-39`). Der Foto-Import ist der Funktion nach das stärkste Feature der App.

### 2.4 Motivation, Engagement, Retention — Note 3–

- **Vorhanden:** XP, Streak mit wöchentlichem Freeze (`app.html:1901-1923`), Tagesziel, „Heute-Fokus" mit einem klaren nächsten Schritt, Prüfungs-Countdown.
- **Keine Dark Patterns** (keine Verlustdrohungen, keine Kauf-Trigger). Das ist gegenüber Minderjährigen richtig und sollte so bleiben.
- **Erinnerungen wirken nur bei geöffneter App:** `maybeNotifyDue` läuft beim Start (`app.html:2625`), echtes Push fehlt (Backlog P1.1 offen). Damit fehlt der wichtigste Rückhol-Mechanismus.
- **XP haben keinen Zweck** (keine Level-Wirkung, keine Freischaltungen). Die Landingpage verspricht „Abzeichen" (`index.html`, Feature „Gamification"); im Code gibt es keine.
- **Keine sozialen Elemente** (Lerngruppe, Teilen von Kartensätzen, Klassenpool) — bei Knowunity und Quizlet der zentrale Wachstumsmotor.
- **XP misst Klicks statt Lernen** (siehe 2.1): Tutor-Nachricht 5 XP, Karte 10 XP, auch bei bloßem Durchklicken.
- **Keine Daten:** kein Produkt-Analytics, keine Retention-Kurve. Niemand weiß, ob Kinder am Tag 7 wiederkommen.

### 2.5 UX/UI, Onboarding, Mobile, Offline, Performance, Accessibility — Note 4

- **Onboarding ist ein einzelnes Modal mit einem Textabsatz** (`app.html:2647-2666`). Kein geführter Erststart „Klasse wählen → erstes Foto → erste fünf Karten".
- **Der Weg zum ersten Erfolg ist lang:** Elternteil registriert sich → legt Kind an → vergibt eine 8-stellige alphanumerische PIN → Kind meldet sich mit der **E-Mail des Elternteils** und PIN an (`index.html:503-510`) → für KI zusätzlich API-Key. Jeder Schritt kostet Nutzer.
- **Keine nativen Apps.** Schüler suchen Lern-Apps im App Store / Play Store; iOS-Web-Push funktioniert nur nach „Zum Home-Bildschirm". **[Annahme]** zum Suchverhalten.
- **Layout ist Desktop-first** (Sidebar, `grid-4`, 409 Inline-Styles). Die Karten-Erstellung hängt als langes Formular unter der Lernkarte (`app.html:3554-3595`).
- **Performance:** `xlsx.full.min.js` (861 KB), `neon-js.bundle.js` (494 KB) und `chart.umd.min.js` (200 KB) werden auf jeder Seite synchron geladen (`app.html:22-30`), dazu 337 KB `app.html`. Excel-Export und Diagramm nutzt nur ein Bruchteil der Sitzungen. Lazy-Loading steht als 2.6 offen.
- **Offline:** App-Shell und Sync-Warteschlange sind solide gelöst (`sw.js`, Härtung 1.1). KI-Funktionen sind offline nicht verfügbar, was erwartbar ist.
- **Accessibility:** 46 `aria-`-Attribute auf 5 538 Zeilen, 1 `tabindex`, 90 `onclick`. Die Lernkarte ist ein klickbares `<div>` ohne Rolle und Tastaturbedienung (`app.html:3521`). Richtig/Falsch wird nur über Rot/Grün vermittelt (`app.html:4089-4090`). Kein Lesemodus für LRS (Schrift, Zeilenabstand, Vorlesen), nichts für Dyskalkulie. Kontrast-Audit steht aus (Backlog P0.2).
- **Inkonsistente Sprache:** viele Meldungen sind trotz i18n hart deutsch (`app.html:3773`, `3799-3802`, Abo- und Lehrer-Seite komplett).
- **Positiv:** Design-Tokens, Dark Mode, Skeletons, sichtbare Fehler statt stiller `catch`-Blöcke, Sync-Statusanzeige.

### 2.6 Rollen: Schüler, Eltern, Lehrkräfte — Note 4

- **Eltern:** am weitesten. Wochenrückblick und „Gesprächsanstöße" statt Überwachungs-Dashboard (`app.html:4324-4364`) sind eine gute Produktidee.
  - Einschränkung: Kartenstände des Kindes liest das Eltern-Dashboard aus dem `localStorage` desselben Geräts, ergänzt um `children.stats` (`app.html:4301-4304`). **[Annahme]** Auf einem anderen Gerät fehlen damit Beherrschungs- und Themen-Angaben, sofern `stats` keine Karten enthält — verifizieren.
- **Schüler:** können sich nicht selbst registrieren (`index.html:376-381`, nur Eltern-Konto). Das ist sauber für unter 16-Jährige, schließt aber Oberstufe und Abitur faktisch aus, obwohl sie zur Zielgruppe gehören.
- **Lehrkräfte / Schulen:** Platzhalterseite „Phase 3 — Coming soon" (`app.html:4855-4863`), gleichzeitig wird ein Teacher-Tarif für 6,99 € beworben (`index.html:201-210`). Kein Klassenmodell, keine Aufgabenzuweisung, kein Schul-Login.
- **Schul-Integration:** Microsoft-Anbindung gebaut und ausgeblendet (`app.html:4142`), Untis offen (P2.1). Richtige Entscheidung, das auszublenden; der Code liegt aber weiter im Monolithen.

### 2.7 Datenschutz und Recht — Note 5

**Blocker für jede öffentliche Vermarktung**

- **Erfundene Kennzahlen:** „50K+ aktive Schüler", „4.9★", „2M+ Karteikarten", „89 % bessere Noten" (`index.html:83-96`) bei laut Migration 007 fünf Kindern in Produktion. Das ist irreführende Werbung (UWG) und abmahnfähig. Ebenso „Intelligenter Wochenplan, der optimale Lernzeiten vorschlägt" (tatsächlich eine Aufgabenliste, `app.html:4126-4175`), „Abzeichen", „Wochenberichte", „Sicherheit nach CRA-Standard", „DSGVO-konform".
- **Kein Impressum, keine Datenschutzerklärung, keine AGB.** Die Links zeigen einen Toast mit einem Satz (`index.html:606-613`). Pflicht nach § 5 DDG und Art. 13 DSGVO; `docs/PRIVACY.md` aus dem Masterplan existiert nicht.
- **Preisangaben ohne Kaufmöglichkeit** und ohne Verbraucher-Pflichtangaben (`app.html:4868-4897`). Bei Einführung von Abos zusätzlich: Kündigungsbutton (§ 312k BGB), Widerrufsbelehrung, Preisangabenverordnung.

**Datenschutz**

- **Minderjährige:** Das Eltern-Konto-Modell passt zu Art. 8 DSGVO, aber es gibt keinen dokumentierten Einwilligungstext, keine Altersangabe, keinen Nachweis der Einwilligung. E-Mail-Verifikation ist aus (BACKLOG „Offene Nutzer-Aufgaben").
- **Drittlandtransfer zu KI-Anbietern:** Texte und Fotos von Kindern (Hefte mit Namen, Handschrift, ggf. Lehrkraft-Kommentaren) gehen an Anthropic/OpenAI/Google in die USA. „Keine Weitergabe an Dritte" in `docs/SECURITY.md` ist damit falsch. Mit BYOK ist zudem unklar, wer Verantwortlicher ist und wer den Vertrag mit dem KI-Anbieter hat.
- **Fehlend:** Verzeichnis von Verarbeitungstätigkeiten, Datenschutz-Folgenabschätzung (bei Kinderdaten plus KI naheliegend), Auftragsverarbeitungsverträge mit Neon und Netlify, Löschkonzept, Auskunfts- und Exportprozess. „Recht auf Löschung implementiert" (`docs/SECURITY.md`) ist nicht durch einen Test belegt.
- **Google Fonts** sind in der CSP freigegeben (`netlify.toml:36`). **[Annahme]** Falls tatsächlich von Google geladen, ist das ohne Einwilligung ein bekanntes Abmahnthema — prüfen und lokal einbinden.
- **Geheimnisse im Browser-Speicher:** KI-Keys der Eltern in `localStorage` (`app.html:1518`), Microsoft-Refresh-Token ebenfalls (`app.html:1689`), Kind-PIN in `sessionStorage` (`index.html:531-532`).

**Jugendschutz und KI-Regulierung**

- **JMStV:** kein Jugendschutzkonzept, keine Altersstufen-Logik, kein benannter Jugendschutzbeauftragter. Ein offener KI-Chat für 10-Jährige ohne Filter ist der kritische Punkt.
- **KI-Verordnung:** Die Transparenzpflichten (Art. 50) gelten nach Recherche seit dem 2. August 2026; die Hochrisiko-Pflichten für Anhang-III-Systeme (darunter Bildung) wurden durch den KI-Omnibus auf Dezember 2027 verschoben. Ein Tutor und Karteikarten-Generator ist voraussichtlich nicht Hochrisiko, solange er keine Leistungen bewertet, die über Bildungswege entscheiden. **[Annahme]** Das „Prüfungsmodus"-Wording und jede künftige Bewertungsfunktion daraufhin prüfen lassen.
- **Nutzungsbedingungen der KI-Anbieter:** Anthropic und OpenAI verlangen für Angebote an Minderjährige zusätzliche Schutzmaßnahmen (Altersprüfung, Inhaltsfilter, bei OpenAI Zero Data Retention unterhalb der Einwilligungsgrenze). Nichts davon ist umgesetzt.
- **Barrierefreiheit (BFSG):** Für Kleinstunternehmen (unter 10 Beschäftigte und höchstens 2 Mio. € Umsatz) gilt bei Dienstleistungen eine Ausnahme. Der Backlog nennt es „Rechtspflicht" (P0.2); das trifft für den Betreiber derzeit vermutlich nicht zu. **[Annahme]** Für Schul- und Behördenvertrieb bleibt Barrierefreiheit trotzdem Voraussetzung.
- **Schul-Datenschutz der Länder:** für B2B relevant (Landeslisten, Verträge, teils Zulassungsverfahren). Heute nicht adressiert und für den empfohlenen B2C-Fokus auch nicht nötig.
- **`docs/SECURITY.md` behauptet CRA-Konformität.** Das ist eine Eigenaussage ohne Konformitätsbewertung; die Meldeadresse `security@studybuddy.pro` und die Domain sind im Repo nicht als existent belegt (Live-Site läuft laut Masterplan auf einer `netlify.app`-Subdomain).

### 2.8 Technik — Note 3 (Backend 2, Frontend 4–5)

**Stärken**

- Postgres mit RLS, `SECURITY DEFINER`-Funktionen mit festem `search_path`, dokumentierte Migrationen mit Befund und Verifikation (`neon/migrations/001-006`).
- Sync mit Versionierung, Konflikterkennung und Drei-Wege-Merge als eigenes, getestetes Modul (`js/sync-merge.js`, 267 Zeilen, 19 Unit-Tests).
- Ausführende Tests seit September: Vitest für Functions, SQL-/RLS-Tests gegen Neon-Branch, Playwright für Registrierung, Sync, Offline (`tests/unit`, `tests/db`, `tests/e2e`).
- CI mit SHA-gepinnten Actions, minimalen Rechten, Dependabot, Wegwerf-DB-Branch (`.github/workflows/ci.yml`).
- Ehrliche Fehlerkultur: der Sieben-Wochen-Ausfall der Eltern-Persistenz ist dokumentiert, die Lehre daraus steht in `CLAUDE.md` §8.

**Schwächen**

- **Monolith:** `app.html` mit 5 538 Zeilen, 200 Funktionen, globalem Zustand (`U`, `D`, `AI`, `FC`, `EX`), 47 `innerHTML`-Zuweisungen, 90 Inline-Handlern. Der Masterplan vom April sah Module vor (`docs/PHASE2_MASTERPLAN.md`, Stufe 1, Status „noch nicht implementiert"); umgesetzt wurden nur vier CSS-Dateien. Das Projekt verstößt damit gegen seine eigenen Regeln (800-Zeilen-Grenze, Funktionen unter 50 Zeilen).
- **Keine Typen, kein Build, kein Linter außer Prettier** — und Prettier ist für HTML abgeschaltet (`.prettierignore`), also für den gesamten App-Code.
- **Tests decken den App-Code kaum ab:** Die 156er-Suite prüft Zeichenketten (`tests/run_tests.js:63-67`, `has()`/`fnDefined()`). Lernlogik wie `rateCard`, `touchStreak`, `_exams`, `_mcOptions` hat keinen ausführenden Test, weil sie im HTML steckt und nicht importierbar ist. Playwright deckt drei Abläufe ab.
- **CI blockiert den Deploy nicht:** Netlify veröffentlicht jeden Push auf `main` unabhängig vom Testergebnis (`CLAUDE.md` §4). Die DB-/E2E-Stufe läuft nur, wenn das Secret gesetzt ist.
- **CSP mit `script-src 'unsafe-inline'`** (`netlify.toml:36`) — erzwungen durch Inline-Script und Inline-Handler. Der XSS-Schutz hängt damit allein an der konsequenten Nutzung von `safe()`; es gibt Stellen ohne (`app.html:3492`, `3840`: Fächernamen, die Eltern frei eingeben können).
- **Datenmodell als Blob-Sync:** Der gesamte Lernstand wird als Dokument synchronisiert, Sessions auf 300 gekappt (`app.html:1890`). Für Auswertungen (Behaltensquote, Wirksamkeit) fehlt ein Review-Log pro Antwort.
- **Kein Rate-Limiting auf Netzwerkebene**, keine Bot-Abwehr bei Registrierung, kein 2FA.
- **Observability fehlt:** Fehler landen im `localStorage`-Log des Nutzers (`app.html:5281-5300`). Kein serverseitiges Error-Tracking, kein Uptime-Check, keine Kosten- oder Nutzungsmetriken. Der Sieben-Wochen-Ausfall wäre mit einem einzigen synthetischen Round-Trip pro Tag am ersten Tag aufgefallen.
- **Abhängigkeit von Beta-Software:** `@neondatabase/neon-js` 0.7.0-beta (`package.json`), dazu eine Supabase-kompatible Fassade als zusätzliche Schicht.
- **Netlify-Function-Timeout 10 s gegen 20 s Upstream-Timeout** (`ai-proxy.mjs:39`, `docs/SECURITY.md`). Foto-Importe mit vielen Karten laufen vermutlich in den Plattform-Timeout, bevor der eigene greift. **[Annahme]** — in Produktion messen.
- **Kein Staging:** Push auf `main` ist Produktion.
- **Altlasten:** `supabase/`-Ordner, `StudyBuddy_old`-Parallelrepo mit nicht portierten Fixes (BACKLOG „Bekannte Bugs"), `AGENTS.md` als manuell gespiegelte Kopie von `CLAUDE.md`, veraltete Kommentare (`SR_DAYS` in `app.html:241` und `361`, `CLAUDE_MODEL` im Client).

### 2.9 Geschäftsmodell, Positionierung, Wettbewerb — Note 5

- **Kein Umsatzweg:** Tarife sind UI-Attrappen; Stripe steht seit Juni offen (P0.3).
- **Das Preismodell widerspricht dem KI-Modell:** 9,99 €/Monat verlangen und den Kunden zusätzlich seine KI-Kosten selbst zahlen lassen, ist nicht vermittelbar.
- **Kein Vertriebskanal:** nicht in App Stores, keine SEO-Inhalte, keine teilbaren Inhalte, keine Schul- oder Lehrer-Empfehlung, keine eigene Domain belegt.
- **Positionierung ist austauschbar:** „Smarter lernen mit KI-Unterstützung" (`index.html:75`) sagt jeder.

**Wettbewerb in Kurzform** ([Annahme], Marktkenntnis und Recherche; Zahlen nicht unabhängig geprüft)

| Anbieter | Stärke | Was das für StudyBuddy heißt |
|---|---|---|
| simpleclub | Lehrplan-Inhalte, Videos, eigener KI-Tutor und KI-Prüfungsmodus, Schul- und Azubi-Lizenzen | Inhaltlich nicht einholbar |
| sofatutor | große Video- und Übungsbibliothek, Hausaufgaben-Chat, Eltern als Käufer | Gleicher Käufer, viel mehr Inhalt |
| Anton | kostenlos, an Schulen verbreitet, Klasse 1–10 | Über Lehrkräfte verteilt, Preis null |
| Knowunity | Schüler-Community mit geteilten Lernzetteln, KI-Begleiter, kostenlos | Netzwerkeffekt, Reichweite |
| StudySmarter / Quizlet | Karteikarten aus Dokumenten, geteilte Sets | Direkter Funktionskonkurrent mit Netzwerkeffekt |
| ChatGPT-Lernmodus, Gemini Guided Learning | sokratischer Tutor, kostenlos, bestes Modell | Schlägt jeden Einzeiler-Tutor; nicht für Kinder gebaut, kein Elternbezug, kein Langzeitgedächtnis für den Schulstoff |
| Anki | bester Algorithmus, kostenlos | Zu sperrig für Zehnjährige |

**Wo StudyBuddy realistisch gewinnen kann**

1. **Eigenes Schulmaterial statt Fremdinhalt:** Was am Donnerstag in der Arbeit drankommt, steht im Heft des Kindes, nicht bei simpleclub. Foto → Karten → Plan ist lehrplan- und bundeslandunabhängig.
2. **Familie als Einheit:** Eltern-Einblick, der Gespräche anstößt statt zu überwachen, ist bei den Großen ein Nebenprodukt.
3. **Kindersicher und datensparsam als Kaufargument** gegenüber „einfach ChatGPT nehmen" — glaubwürdig nur, wenn Abschnitt 2.7 erledigt ist.
4. **Jüngere Schüler (5–8):** dort sind Eltern beteiligt und die Community-Apps schwächer. In der Oberstufe entscheidet der Schüler selbst und nimmt Knowunity oder ChatGPT.

---

## 3. Alternativer Ansatz

### 3.1 Die Grundsatzfrage

Der heutige Ansatz ist „Funktionssammlung für alle" (Karten, Tutor, Prüfungsmodus, Planer, Pomodoro, drei Rollen, vier Sprachen, drei KI-Anbieter). Jede Funktion ist für sich schwächer als das jeweilige Spezialprodukt, und keine davon löst das Content-Problem des Ziels.

**Drei Optionen**

| Option | Inhalt | Bewertung |
|---|---|---|
| A. Weiter wie bisher | Backlog abarbeiten (Stripe, Push, Untis, Lehrer) | Mehr Funktionen ohne Nutzer und ohne Alleinstellung. Nicht empfohlen. |
| B. Content-Plattform | Lehrplan-Inhalte für 16 Länder KI-gestützt erzeugen | Braucht Fachredaktion zur Qualitätssicherung; KI-Inhalte ohne Prüfung sind bei Schulstoff ein Haftungs- und Reputationsrisiko. Frontal gegen simpleclub/sofatutor. Nicht empfohlen. |
| **C. Klassenarbeits-Coach aus eigenem Material** | Ein Kern-Loop, eine Zielgruppe, KI als Dienst des Betreibers | **Empfohlen.** |

### 3.2 Zielbild (Option C)

**Produktversprechen:** „Mach ein Foto von dem, was in der Arbeit drankommt. StudyBuddy macht daraus einen Übungsplan bis zum Termin — und deine Eltern sehen, dass du dran bist."

**Zielgruppe:** Klasse 5–10, alle Schulformen; Käufer sind die Eltern. Oberstufe/Abitur ausdrücklich später, mit eigenem Zugang für Schüler ab 16.

**Kern-Loop**

1. Klassenarbeit anlegen (Fach, Termin).
2. Material fotografieren (Heft, Arbeitsblatt, Buchseite) oder Themen eintippen.
3. KI schlägt Karten und Aufgaben vor; das Kind bestätigt oder korrigiert (Review-Schritt).
4. Tägliche Portion bis zum Termin, mit Antwort-Eingabe statt bloßem Aufdecken.
5. Generalprobe zwei Tage vorher aus genau diesem Stoff, mit Erklärung zu jedem Fehler.
6. Nach der Arbeit: Note eintragen — das wird die Wirksamkeitsmessung und das Marketing-Argument.

**Was sich gegenüber heute ändert**

- **KI als Betreiber-Dienst statt BYOK:** ein Anbieter, ein Vertrag, serverseitige Prompt-Vorlagen je Aufgabe (`cards_from_photo`, `explain`, `tutor_turn`, `mock_exam`) statt frei befüllbarem Proxy. Kontingent nach Tokens je Familie, Kosten pro aktivem Kind als Kennzahl.
- **Tutor mit Bezug zum eigenen Stoff:** Er kennt die Karten und Fehler der laufenden Arbeit, führt schrittweise, gibt Hinweise vor Lösungen, hat serverseitige Jugendschutz-Regeln und einen Krisen-Pfad.
- **Anmeldung ohne Eltern-E-Mail für das Kind:** Kind-Zugang per Einladungslink oder QR-Code vom Eltern-Gerät, danach Geräte-Sitzung.
- **Mobile zuerst:** PWA bleibt, zusätzlich Store-Präsenz über eine Hülle (Capacitor), sobald der Loop trägt. Kamera ist der wichtigste Eingang.
- **Eine Sprache:** Deutsch. en/fr/es einfrieren.
- **Zurückstellen:** Lehrer-Tarif, Microsoft/Untis, Pomodoro-Ausbau, Mehr-Anbieter-KI, Klassenpool.

**Was bleibt**

- Neon-Datenbank, RLS, Migrationsdisziplin, Sync-Merge-Modul, Netlify Functions, Test- und CI-Aufbau.
- SM-2-Logik, Metakognitions-Abfrage, Erklär-Feedback, Prüfungstermin-Logik, Heute-Fokus, Eltern-Gesprächsanstöße.
- Design-Tokens und CSS-Grundlage.

### 3.3 Architektur-Zielbild

- **Frontend:** Vite + TypeScript, ES-Module, ein Ordner je Funktion (`cards/`, `exams/`, `tutor/`, `parent/`, `sync/`, `auth/`). Lernlogik als reine Funktionen in `domain/` mit Unit-Tests. Kein Framework-Zwang; ein kleines (Preact, Svelte oder Lit) erleichtert Zustand und Barrierefreiheit erheblich. **[Annahme]** zur Framework-Wahl — Entscheidung nach einem Spike.
- **Kein Big-Bang-Rewrite:** Strangler-Muster. `app.html` bleibt lauffähig, Module werden einzeln herausgelöst, `window`-Brücken halten Inline-Handler am Leben, bis die jeweilige Seite umgezogen ist.
- **CSP ohne `unsafe-inline`** als messbares Endkriterium der Migration.
- **Daten:** zusätzlich zum Blob-Sync eine `reviews`-Tabelle (Karte, Zeitpunkt, Antwort, Dauer, vorhergesagtes Intervall). Das ist die Grundlage für FSRS, Wirksamkeitsmessung und Eltern-Berichte.
- **KI-Schicht:** Aufgaben-Endpunkte mit serverseitigen Prompts, Schema-validierter Ausgabe, Eingangs- und Ausgangsfilter, Protokoll ohne Klartext-Inhalte, Evaluations-Set mit echten Arbeitsblättern.
- **Betrieb:** Staging-Umgebung (Netlify-Branch-Deploy + Neon-Branch), Deploy nur bei grüner CI, Error-Tracking, täglicher synthetischer Round-Trip.

### 3.4 Migrationspfad

| Phase | Dauer (Solo, Teilzeit) [Annahme] | Inhalt | Abschlusskriterium |
|---|---|---|---|
| 0 Aufräumen | 1–2 Wochen | Falsche Angaben entfernen, Rechtstexte, Migration 007 abschließen, offene Betreiber-Aufgaben | Seite ist rechtlich vorzeigbar; keine Klartext-PINs |
| 1 KI umstellen | 3–4 Wochen | Betreiber-Key, Aufgaben-Endpunkte, Kontingente, Jugendschutz-Regeln, Review-Schritt, AVV/DSFA | Familie nutzt Foto-Import ohne eigenen Key |
| 2 Kern-Loop | 4–6 Wochen | Arbeit anlegen → Foto → Plan → Generalprobe → Note; Antwort-Eingabe; geführtes Onboarding; Kind-Zugang per Link | Zeit bis zur ersten geübten Karte unter 3 Minuten |
| 3 Validierung | 6–8 Wochen | 20–50 Familien, Analytics, Interviews, Push | D7- und D30-Retention gemessen; Zahlungsbereitschaft erfragt |
| 4 Modularisierung | parallel ab Phase 1 | Lernlogik zuerst nach `domain/` mit Tests, dann Seite für Seite | `app.html` unter 800 Zeilen, CSP ohne `unsafe-inline` |
| 5 Monetarisierung | nach Phase 3 | Stripe, ein Tarif, Kündigungsbutton | erste zahlende Familien |
| 6 Ausbau | danach | Store-Apps, Oberstufe, geteilte Sets, Schul-Kanal | abhängig von den Daten |

### 3.5 Risiken des Kurswechsels

- **KI-Kosten liegen beim Betreiber.** Gegenmittel: Token-Kontingente, günstiges Modell für Massenaufgaben, Caching der Erklärungen (existiert bereits je Karte), harte Tagesgrenzen.
- **Foto-Qualität und Handschrift:** Erkennungsfehler erzeugen falsche Karten. Gegenmittel: Review-Schritt, Evaluations-Set, „Karte melden".
- **Urheberrecht:** Fotos von Schulbuchseiten werden verarbeitet. **[Annahme]** Private Nutzung durch den Schüler ist unkritischer als das Teilen; geteilte Sets erst nach rechtlicher Prüfung.
- **Verantwortung für KI-Antworten wandert zum Betreiber.** Mit BYOK war sie diffus; mit eigenem Dienst braucht es AVV, DSFA, Jugendschutzkonzept — die braucht es aber ohnehin.
- **Große Anbieter bauen Foto-zu-Karten ebenfalls.** Der Schutz liegt nicht in der Funktion, sondern in der Familien-Einbettung, im Prüfungs-Plan und im Vertrauen.
- **Fokus kostet Optionen:** Oberstufe und Schulen warten. Das ist gewollt.

### 3.6 Was gegen diese Empfehlung spricht

- Wenn StudyBuddy primär ein Familien- und Lernprojekt des Betreibers ist und kein Produkt mit Marktanspruch, sind Phase 0 und die PIN-Migration ausreichend; alles Weitere ist dann Kür.
- Wenn ein Zugang zu Schulen oder Lehrkräften besteht (Kollegium, Träger), kann ein B2B2C-Pilot an einer Schule schneller Reichweite bringen als B2C. Das ist eine andere Strategie mit anderen Pflichten (Landes-Datenschutz, Barrierefreiheit, Schul-Login) und sollte dann bewusst gewählt werden — siehe Abschnitt 6.

---

## 4. Priorisierte TODO-Liste

**Aufwand:** S unter 1 Tag · M 1–3 Tage · L 1–2 Wochen · XL über 2 Wochen. **Herkunft:** „Backlog" = bereits in `BACKLOG.md` geführt, **NEU** = bisher nicht geführt.

### P0 — blockierend / Risiko

| ID | Titel | Befund / Begründung | Aufwand | Abhängig von | Kategorie | Herkunft |
|---|---|---|---|---|---|---|
| P0-1 | Erfundene Kennzahlen und nicht existierende Features von der Landingpage entfernen | `index.html:83-96` (50K+, 4.9★, 2M+, 89 %); „Abzeichen", „intelligenter Wochenplan", „Wochenberichte", Teacher-Tarif (`index.html:201-210`), „CRA-Standard" | S | — | Recht / Marketing | **NEU** |
| P0-2 | Impressum, Datenschutzerklärung, AGB als echte Seiten | Heute Toast-Einzeiler (`index.html:606-613`); Backlog 2.7 nennt es nur als „offen" | M (Texte durch Anwalt/Generator) | Q1, Q2 in Abschnitt 6 | Recht | Backlog 2.7, hochgestuft |
| P0-3 | Migration 007 (PIN-Hash, Kind-Sitzungen, Login-Sperre) abschließen, committen, Round-Trip gegen Produktion | Uncommittet seit September; Klartext-PINs von 5 Kindern, E-Mail-Enumeration, Brute-Force laut `neon/migrations/007…:4-11` | M | Klärung, ob 007 schon auf Prod lief | Security | Backlog 1.5 |
| P0-4 | Offene Betreiber-Aufgaben erledigen | `CHILD_TOKEN_SECRET` fehlt → Kind-KI liefert 503; E-Mail-Verifikation aus; zwei Familien nicht re-registriert | S | OTP-Eingabe im Client für die Verifikation | Betrieb | Backlog |
| P0-5 | Preis-/Abo-Attrappen entfernen oder als „geplant" kennzeichnen | `app.html:4868-4897`, Landing-Preise; „Zahlung per Kreditkarte, PayPal …" ohne Funktion | S | — | Recht | **NEU** |
| P0-6 | KI-Datenfluss rechtlich klären: AVV, Drittlandtransfer, DSFA, Anbieter-Bedingungen für Minderjährige | Kinderdaten und Heftfotos gehen an US-Anbieter; „Keine Weitergabe an Dritte" in `docs/SECURITY.md` ist falsch | M–L | P1-1 (Anbieter-Entscheidung) | Recht / KI | **NEU** |
| P0-7 | Serverseitige Jugendschutz-Regeln im KI-Proxy | System-Prompt kommt vom Client (`ai-proxy.mjs:58`); kein Filter, kein Krisen-Pfad | M | — | KI / Jugendschutz | **NEU** |
| P0-8 | Anonymen „Key im Body"-Pfad des Proxys schließen oder an Anmeldung binden | `ai-proxy.mjs:81`; offenes Relay, nur für Key-Test nötig | S | — | Security | **NEU** |
| P0-9 | Fachliche Fehler in Fallback- und Demo-Inhalten korrigieren oder Inhalte entfernen | `app.html:3942`, `3926`, `2676-2677` | S | — | Didaktik | **NEU** |
| P0-10 | KI-Kennzeichnung im Tutor und bei generierten Karten | Art. 50 KI-VO gilt laut Recherche seit 08/2026; heute nur Anbieter-Fußzeile (`app.html:3852`) | S | — | Recht / KI | **NEU** |
| P0-11 | Deploy an CI koppeln und Staging einführen | Netlify deployt unabhängig von CI (`CLAUDE.md` §4) | S–M | — | Technik | **NEU** |
| P0-12 | Täglicher synthetischer Round-Trip + Error-Tracking | Sieben-Wochen-Ausfall blieb unbemerkt; Fehler nur im `localStorage` des Nutzers (`app.html:5281-5300`) | M | — | Observability | **NEU** |

### P1 — wichtig für „Top-App"

| ID | Titel | Befund / Begründung | Aufwand | Abhängig von | Kategorie | Herkunft |
|---|---|---|---|---|---|---|
| P1-1 | BYOK ablösen: Betreiber-Key, ein Anbieter, Token-Kontingent je Familie | `index.html:278`, `ai-proxy.mjs:103-126`; Hauptgrund, warum KI-Features nicht genutzt werden | L | P0-6, Kostenmodell | KI / Geschäftsmodell | **NEU** (ersetzt „Rate-Limiting pro User") |
| P1-2 | Aufgaben-Endpunkte mit serverseitigen Prompts und Schema-Validierung | Prompts im Client (`app.html:1328`, `1352`, `3777`, `3812`); JSON per Regex geparst (`app.html:3778`) | L | P1-1 | KI / Security | **NEU** |
| P1-3 | Tutor neu: schrittweise Führung, Hinweise vor Lösung, Bezug auf eigene Karten/Fehler, persistenter Verlauf | Einzeiler-Prompt, 6×400 Zeichen Kontext, Verlauf flüchtig (`app.html:3832`, `3878`) | L | P1-2 | KI / Didaktik | Backlog P2.2, hochgestuft |
| P1-4 | Review-Schritt für KI-Karten (Vorschau, bearbeiten, verwerfen) | Karten werden ungeprüft gespeichert (`app.html:3778-3783`, `3814-3819`); P1.2-Akzeptanz nicht erfüllt | M | — | Didaktik / KI | **NEU** (Lücke in P1.2) |
| P1-5 | Kern-Loop „Klassenarbeit": anlegen → Foto → Tagesportionen → Generalprobe → Note | Bausteine vorhanden (`_exams`, `prepExam`, `_todayFocus`), aber als Nebenfunktion der Karten-Seite | XL | P1-4 | Produkt | **NEU** |
| P1-6 | Antwort-Eingabe und weitere Formate (Tippen, Lückentext, Zuordnen); KI-Bewertung von Freitext optional | Nur Aufdecken und MC aus eigenen Rückseiten (`app.html:3282-3289`) | L | P1-2 | Didaktik | **NEU** |
| P1-7 | Prüfungsmodus mit Erklärung je Fehler und Übernahme in die Wiederholung; Stoffbezug | 1,2 s Auto-Weiter ohne Feedback (`app.html:4093-4097`); Fragen ohne Bezug zum eigenen Stoff | M | P1-2 | Didaktik | **NEU** |
| P1-8 | `reviews`-Log je Antwort; darauf FSRS und Behaltens-Kennzahlen | Nur Zähler `reps`; Sessions auf 300 gekappt (`app.html:1890`); Backlog nennt FSRS als erledigt, implementiert ist SM-2 (`app.html:3611-3616`) | L | Migration | Didaktik / Daten | **NEU** (korrigiert P1.3) |
| P1-9 | Lernlast steuern: Limit für neue Karten pro Tag, Verteilung bis zum Termin | Import setzt alle Karten sofort fällig (`app.html:3817`) | M | — | Didaktik | **NEU** |
| P1-10 | Einheitliche Mastery-Definition; XP an belegtes Lernen koppeln | `reps>=3` gegen `reps>=2` (`app.html:3362`, `3414`); XP per Klick (`app.html:3631`) | S–M | P1-8 | Didaktik / Motivation | **NEU** |
| P1-11 | Geführtes Onboarding bis zur ersten geübten Karte | Ein Modal mit Textabsatz (`app.html:2647-2666`) | M | P1-5 | UX | Backlog P2.3 (Verfeinerung) |
| P1-12 | Kind-Zugang per Einladungslink/QR statt Eltern-E-Mail + PIN | `index.html:503-510`; hohe Hürde für Zehnjährige | M | P0-3 | UX / Auth | **NEU** |
| P1-13 | Echtes Push und Eltern-Wochenmail | Erinnerung nur bei geöffneter App (`app.html:2625`) | L | E-Mail-Dienst, VAPID, Einwilligung | Retention | Backlog P1.1 |
| P1-14 | Datenschutzfreundliches Produkt-Analytics (Aktivierung, D1/D7/D30, Kern-Loop-Trichter) | Keinerlei Nutzungsmessung | M | Datenschutzerklärung | Produkt | **NEU** |
| P1-15 | Lernlogik aus `app.html` in testbare Module (`domain/`) mit Unit-Tests | `rateCard`, `touchStreak`, `_exams`, `_mcOptions` ohne ausführenden Test | L | — | Technik / Tests | **NEU** |
| P1-16 | Vendor-Bibliotheken lazy laden (xlsx, Chart) | 1,06 MB für zwei selten genutzte Funktionen (`app.html:28-30`) | S | — | Performance | Backlog 2.6 |
| P1-17 | Accessibility-Grundlagen: Karte als Button, Tastatur, Fokus-Management in Dialogen, Richtig/Falsch nicht nur über Farbe, Kontrast-Audit | `app.html:3521`, `4089-4090`; 1 `tabindex` im ganzen Dokument | L | sinnvoll zusammen mit P2-1 | Accessibility | Backlog P0.2 / 2.5 (von P0 herabgestuft, siehe 2.7) |
| P1-18 | Mobile-Layout der Lern- und Erfassungs-Seiten überarbeiten; Kamera als Haupt-Einstieg | Desktop-first, Erstellformular unter der Karte (`app.html:3554-3595`) | L | P1-5 | UX | **NEU** |
| P1-19 | Geheimnisse aus Browser-Speicher entfernen | KI-Keys (`app.html:1518`), MS-Refresh-Token (`app.html:1689`) | S–M | entfällt großteils mit P1-1 | Security | Backlog (bekannte Einschränkung) |
| P1-20 | Einwilligung der Eltern dokumentieren (Text, Zeitpunkt, Version), Alter des Kindes erfassen, Lösch- und Exportfunktion mit Test | Art. 8 DSGVO; „Recht auf Löschung implementiert" ohne Nachweis | M | P0-2 | Recht | **NEU** |
| P1-21 | Kostenmodell: Tokens je Vorgang messen, Kosten pro aktivem Kind, Preis ableiten | Limit zählt Anfragen, nicht Tokens (`ai-proxy.mjs:118-126`) | M | P1-1 | Geschäftsmodell | **NEU** |
| P1-22 | Positionierung und Landingpage neu, ehrlich, mit einem Versprechen | `index.html:75` generisch | M | P1-5 | Marketing | **NEU** |

### P2 — Ausbau

| ID | Titel | Befund / Begründung | Aufwand | Abhängig von | Kategorie | Herkunft |
|---|---|---|---|---|---|---|
| P2-1 | Frontend-Modularisierung (Vite + TypeScript, Strangler), CSP ohne `unsafe-inline` | 5 538 Zeilen, 200 Funktionen, 90 Inline-Handler; Masterplan-Stufe 1 nie umgesetzt | XL | P1-15 | Technik | Backlog (Masterplan), **NEU** als konkreter Pfad |
| P2-2 | Stripe mit einem Tarif, Kündigungsbutton, Webhook | UI-Attrappe | L | Validierung (Phase 3), P0-2 | Geschäftsmodell | Backlog P0.3 (herabgestuft: erst validieren) |
| P2-3 | Formeldarstellung (KaTeX), Bilder auf Karten, Vorlesen/Audio für Sprachen | Reiner Text; MINT und Vokabeln leiden | L | P2-1 hilfreich | Didaktik | **NEU** |
| P2-4 | LRS-/Dyskalkulie-Modus: Schrift, Abstände, Vorlesen, mehr Zeit | Nichts vorhanden | M | P1-17 | Accessibility | **NEU** |
| P2-5 | Store-Präsenz über App-Hülle (iOS/Android) | Kein Store-Kanal; iOS-Push-Grenzen | L | P1-13, P1-18 | Distribution | Backlog P3.3 (hochgestuft) |
| P2-6 | Eltern-Dashboard vollständig serverseitig speisen | Kartenstände aus `localStorage` desselben Geräts (`app.html:4301-4304`) | M | P1-8 | Rollen | **NEU** |
| P2-7 | Schüler-Selbstregistrierung ab 16 und Oberstufen-Profil (Kurse, Operatoren, Anforderungsbereiche) | Nur Eltern-Konto (`index.html:376-381`); Fächerliste Gymnasium-zentriert (`app.html:254-264`) | L | P0-2, P1-20 | Rollen / Curriculum | **NEU** |
| P2-8 | Schulform, Bundesland, G8/G9, Wahlfächer im Profil; im KI-Kontext nutzen | Hartkodierte Fächer; `state` ungenutzt | M | P1-2 | Curriculum | **NEU** |
| P2-9 | Themen-Gerüst je Fach/Klasse als Navigations- und Tagging-Hilfe (kein Volltext-Content) | Kein Themenkatalog; Themen sind Freitext (`app.html:3356`) | L | P2-8 | Curriculum | **NEU** |
| P2-10 | KI-Evaluations-Set (echte Arbeitsblätter, erwartete Karten) und Stichproben-Prüfung | Keine Qualitätsmessung der KI-Ausgabe | M | P1-2 | KI | **NEU** |
| P2-11 | Legacy-Textsuite durch echte Tests ersetzen; Coverage messen | `tests/run_tests.js` prüft Zeichenketten | M | P1-15 | Tests | Backlog (als „Kanarienvogel" geführt) |
| P2-12 | Altlasten bereinigen: `supabase/`, ausgeblendeter MS-Code, `AGENTS.md`-Spiegel, veraltete Kommentare, `StudyBuddy_old`-Fixes sichten | `app.html:4142`, `241`; BACKLOG „Bekannte Bugs" | M | — | Technik | Backlog (teilweise) |
| P2-13 | Lokale Fonts statt Google Fonts; CSP-`connect-src` auf tatsächlich genutzte Ziele kürzen | `netlify.toml:36` erlaubt Google Fonts und Microsoft-Endpunkte | S | Prüfung der tatsächlichen Nutzung | Recht / Security | **NEU** |
| P2-14 | Netzwerk-Rate-Limiting, Bot-Schutz bei Registrierung, 2FA für Eltern | Nicht vorhanden; 2FA in `docs/SECURITY.md` als geplant | M | — | Security | Backlog (2FA), sonst **NEU** |
| P2-15 | Function-Timeout gegen Upstream-Timeout prüfen; lange KI-Aufgaben asynchron oder gestreamt | 10 s Plattform gegen 20 s Upstream (`ai-proxy.mjs:39`) | M | Messung in Produktion | Technik | **NEU** |
| P2-16 | Session-Refresh, OTP-E-Mail-Verifikation im Client | BACKLOG „Bekannte Bugs" | M | — | Auth | Backlog |
| P2-17 | Eigene Domain, funktionierende Kontakt- und Security-Adressen | `security@studybuddy.pro`, `support@…` nicht belegt | S | Q1 | Betrieb | **NEU** |
| P2-18 | `docs/SECURITY.md` und SBOM an die Realität anpassen (CRA-Aussage, „keine Weitergabe", „DOMPurify für alle Inputs") | Eigenaussagen ohne Beleg | S | — | Doku | **NEU** |

### P3 — Nice-to-have / strategisch später

| ID | Titel | Befund / Begründung | Aufwand | Abhängig von | Kategorie | Herkunft |
|---|---|---|---|---|---|---|
| P3-1 | Geteilte Kartensätze / Klassenpool | Netzwerkeffekt; Urheberrecht und Moderation nötig | XL | Nutzerbasis, Rechtsprüfung | Sozial | Backlog P3.1 |
| P3-2 | Lehrer- und Schul-Angebot (Klassen, Zuweisung, Schul-Login, Landes-Datenschutz) | Platzhalter (`app.html:4855-4863`) | XL | Strategie-Entscheidung Q3 | B2B2C | Backlog (Phase 3) |
| P3-3 | Untis-Integration | Speist den Planer | M–L | Kern-Loop stabil | Integration | Backlog P2.1 (herabgestuft) |
| P3-4 | Microsoft Teams / Classroom / Moodle / IServ | Ausgeblendet, Schul-Tenants sperren Consent | L | P3-2 | Integration | Backlog |
| P3-5 | Abitur-Modul (Operatoren, Aufgabenformate, Zeitplan über Monate) | Eigene Zielgruppe | XL | P2-7 | Curriculum | **NEU** |
| P3-6 | Mehrsprachige Oberfläche reaktivieren | Vier Sprachen heute halb gepflegt (`app.html:388-1100`) | M | Bedarf belegt | i18n | Backlog (erledigt geführt) |
| P3-7 | Wirksamkeitsstudie mit Noten-Verlauf | Glaubwürdigkeit statt erfundener „89 %" | L | P1-5, P1-8, Einwilligung | Didaktik / Marketing | **NEU** |
| P3-8 | Schulverzeichnis-Aktualisierung | 32 343 Einträge, Import-Job entfernt, kein Kind verknüpft | M | P3-2 | Daten | Backlog |
| P3-9 | Formatierungsschuld (`.prettierignore`) abbauen | BACKLOG „Bekannte Bugs" | S | erledigt sich teils mit P2-1 | Technik | Backlog |

**Einordnung gegenüber dem bestehenden Backlog**

- **Hochgestuft:** Rechtstexte (2.7 → P0), PIN-Härtung (1.5 → P0), Tutor (P2.2 → P1), Store-Hülle (P3.3 → P2).
- **Herabgestuft:** Stripe (P0.3 → P2; erst belegen, dass jemand zahlen will), Untis (P2.1 → P3), Accessibility als „Rechtspflicht" (P0.2 → P1; Pflicht vermutlich nicht einschlägig, Qualität trotzdem nötig).
- **Korrekturbedarf im Backlog:** P1.3 nennt FSRS, implementiert ist SM-2. P1.2 gilt als erledigt, die Akzeptanz „editierbarer Vorschlag" ist nicht erfüllt. Der Stand-Stempel (2026-09-02) und die Zahl „156/156" in `CLAUDE.md` §4 beschreiben nur die Textsuite.

---

## 5. Empfohlene nächste 3 Schritte

1. **Diese Woche — rechtlich und sicherheitlich aufräumen (P0-1 bis P0-5, P0-8, P0-9).** Falsche Zahlen und Attrappen raus, echte Rechtstexte rein, Migration 007 abschließen und gegen Produktion nachweisen, `CHILD_TOKEN_SECRET` setzen. Aufwand zusammen wenige Tage; danach ist die Seite vorzeigbar und der bekannteste Sicherheitsbefund geschlossen.
2. **Danach — Grundsatzentscheidung treffen und die KI umstellen (Abschnitt 6, dann P0-6, P0-7, P1-1, P1-2, P1-4).** Ohne Entscheidung über Zielgruppe und KI-Betriebsmodell ist jede weitere Funktion Zufall. Mit Betreiber-Key und Review-Schritt wird der Foto-Import zum ersten Mal für normale Familien nutzbar.
3. **Dann — den Kern-Loop bauen und mit echten Familien messen (P1-5, P1-11, P1-12, P1-14, parallel P1-15).** Ziel sind 20–50 Familien und belastbare Retention-Zahlen. Erst diese Daten entscheiden über Stripe, Store-Apps, Oberstufe oder Schulen.

---

## 6. Offene Fragen an den Betreiber

**Rahmen und Ambition**

1. **Rechtsform und Anbieter:** Wer ist der Anbieter im Impressum (Privatperson, Einzelunternehmen, GmbH)? Davon hängen Haftung, Rechtstexte und die BFSG-Einordnung ab.
2. **Existiert die Domain `studybuddy.pro` mit funktionierenden Postfächern?** Im Repo ist nur eine `netlify.app`-Subdomain belegt.
3. **Produkt oder Familienprojekt?** Welches Zeit- und Geldbudget steht pro Monat zur Verfügung, und gibt es ein Ziel für Nutzerzahl oder Umsatz in 12 Monaten?
4. **Gibt es einen Zugang zu Schulen, Lehrkräften oder Elternvertretungen**, der einen Schul-Piloten realistisch macht? Das würde die Empfehlung in Richtung B2B2C verschieben.

**Produkt**

5. **Trägt die Eingrenzung auf Klasse 5–10 mit Eltern als Käufer**, oder ist die Oberstufe ein Muss von Anfang an?
6. **Wie nutzen die vorhandenen Familien die App tatsächlich?** Welche Funktion wird wöchentlich geöffnet, welche nie? Gibt es Rückmeldungen der Kinder?
7. **Hat irgendeine Familie außer dem Betreiber einen eigenen API-Key eingerichtet?**

**KI und Kosten**

8. **Ist der Betreiber bereit, die KI-Kosten zu tragen**, und bis zu welchem Betrag pro Monat in der Validierungsphase?
9. **Welcher Anbieter?** Entscheidend sind Vertragslage für Minderjährige, Datenverarbeitung in der EU bzw. Null-Speicherung und Bildverständnis für Handschrift. Soll EU-Hosting des Modells Bedingung sein?

**Betrieb und Stand**

10. **Wurde Migration 007 bereits auf Produktion ausgeführt** oder nur auf einem Dev-Branch? Die Arbeitskopie enthält Migration, Skript und Tests, aber keinen Commit.
11. **Warum ruht die Entwicklung seit September?** Wenn es Zeitmangel ist, sollte Phase 0 der einzige Pflichtteil sein.
12. **Sind die drei offenen Betreiber-Aufgaben** (`CHILD_TOKEN_SECRET`, Auth-Flags, zwei Familienkonten) inzwischen erledigt?
13. **Welcher Netlify-Tarif** ist aktiv (Function-Timeout 10 s oder 26 s)?
14. **Werden Google Fonts tatsächlich von Google geladen** oder ist das nur ein CSP-Rest?

**Recht**

15. **Gibt es anwaltliche Begleitung** oder ein Budget dafür? Für Kinderdaten plus KI sind Datenschutzerklärung, DSFA und Jugendschutzkonzept keine Aufgabe für Textbausteine allein.

---

## Anhang: Recherchequellen (Stand 2026-12-03)

Marktzahlen und Rechtslage wurden nur stichprobenartig recherchiert und sind als Orientierung zu verstehen.

- KI-Verordnung / KI-Omnibus: [IHK Frankfurt zur VO (EU) 2026/1744](https://www.frankfurt-main.ihk.de/recht/uebersicht-alle-rechtsthemen/digitalisierung2/neue-ki-omnibus-verordnung-eu-2026-1744-7137020), [FGS: Was ab 2. August 2026 gilt](https://www.fgs.de/news-and-insights/blog/detail/eu-ai-act-was-ab-dem-2-august-2026-gilt-und-was-verschoben-wurde), [Gibson Dunn zum Omnibus](https://www.gibsondunn.com/eu-ai-act-omnibus-agreement)
- BFSG-Ausnahme für Kleinstunternehmen: [IHK Gera](https://www.ihk.de/gera/recht-und-steuern/barrierefreiheitsstaerkungsgesetz/welche-unternehmen-fallen-unter-das-bfsg--6484762), [Händlerbund](https://ohn.haendlerbund.de/recht/rechtsfragen/kleinstunternehmen-bfsg-ausnahme)
- KI-Anbieter und Minderjährige: [OpenAI Under-18 API Guidance](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance), [Anthropic: Guidelines for Organizations Serving Minors](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors.md), [Anthropic: Child Safety Guidance for Developers](https://support.claude.com/en/articles/15591275-child-safety-guidance-for-developers)
- Wettbewerb: [simpleclub KI-Tutor (Munich Startup)](https://www.munich-startup.de/news/simpleclub-praesentiert-eigenen-ki-tutor), [ChatGPT-Lernmodus (Vodafone Featured)](https://www.vodafone.de/featured/digital-life/chatgpt-lernmodus-nutzen-study-mode-aktivieren-tipps/), [Gemini Guided Learning (TechCrunch)](https://techcrunch.com/2025/08/06/google-takes-on-chatgpts-study-mode-with-new-guided-learning-tool-in-gemini/), [Gemini Lernmodus (heise)](https://heise.de/-10631594)
