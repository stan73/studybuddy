/**
 * StudyBuddy — Lernlogik als reines Modul (Strategie-Review P1-15)
 *
 * Läuft im Browser (window.SBLearn) und in Node/Vitest (module.exports), ohne DOM
 * und ohne globalen Zustand. Alle Funktionen sind rein: Sie verändern ihre
 * Eingaben nicht, sondern liefern neue Werte zurück. app.html übernimmt die
 * Ergebnisse in seinen Zustand.
 *
 * Inhalt:
 *   - schedule()        SM-2-Adaption: nächste Wiederholung nach einer Bewertung
 *   - capToExam()       Karten einer Prüfung spätestens am Prüfungstag wieder fällig
 *   - isMastered()      EINE Definition von „beherrscht“ (vorher 2× und 3× gemischt)
 *   - spreadNewCards()  Lernlast: neue Karten auf Tage verteilen statt alle sofort
 *   - checkAnswer()     getippte Antwort tolerant prüfen (Groß/Klein, Akzente, Tippfehler)
 *   - mcOptions()       Ablenker für Multiple Choice ohne Dubletten
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SBLearn = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const DAY_MS = 86400000;
  const MIN_EASE = 1.3;
  const MAX_INTERVAL_DAYS = 365;
  /** Ab so vielen Wiederholungen in Folge ohne Fehler gilt eine Karte als beherrscht. */
  const MASTERY_REPS = 3;
  /** Höchstens so viele neue Karten pro Tag werden sofort fällig. */
  const NEW_PER_DAY = 10;

  /** 0 = Falsch, 1 = Schwer, 2 = Ok, 3 = Leicht */
  const RATING = Object.freeze({ WRONG: 0, HARD: 1, OK: 2, EASY: 3 });

  const round2 = (n) => Math.round(n * 100) / 100;

  /**
   * Ende des Prüfungstags (lokale Zeit) als Millisekunden oder null.
   * @param {string|null|undefined} examDate  YYYY-MM-DD
   */
  function examEndMs(examDate) {
    if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
    const ms = new Date(examDate + 'T23:59:59').getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  /**
   * Fälligkeit auf den Prüfungstag kappen, solange die Prüfung noch bevorsteht.
   * @returns {number}
   */
  function capToExam(due, examDate, now) {
    const examMs = examEndMs(examDate);
    if (examMs && examMs > now && due > examMs) return examMs;
    return due;
  }

  /**
   * Nächster Wiederholungsstand nach einer Bewertung (SM-2-Adaption).
   * @param {{ease?:number, reps?:number, interval?:number, examName?:string, examDate?:string}} card
   * @param {0|1|2|3} rating
   * @param {number} [now=Date.now()]
   * @returns {{ease:number, reps:number, interval:number, level:number, due:number}}
   */
  function schedule(card, rating, now) {
    const t = typeof now === 'number' ? now : Date.now();
    let ease = card.ease || 2.5;
    let reps = card.reps || 0;
    let intv = card.interval || 0;
    if (rating === RATING.WRONG) {
      reps = 0;
      intv = 1;
      ease = Math.max(MIN_EASE, ease - 0.2);
    } else if (rating === RATING.HARD) {
      reps += 1;
      ease = Math.max(MIN_EASE, ease - 0.15);
      intv = intv > 0 ? Math.max(1, Math.round(intv * 1.2)) : 1;
    } else if (rating === RATING.OK) {
      reps += 1;
      intv = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(intv * ease);
    } else {
      reps += 1;
      ease += 0.15;
      intv = reps === 1 ? 4 : Math.round((intv > 0 ? intv : 6) * ease * 1.3);
    }
    intv = Math.max(1, Math.min(intv, MAX_INTERVAL_DAYS));
    let due = t + intv * DAY_MS;
    if (card.examName) due = capToExam(due, card.examDate, t);
    return {
      ease: round2(ease),
      reps,
      interval: intv,
      level: Math.max(0, Math.min(4, reps)),
      due,
    };
  }

  /** Eine einzige Definition für „beherrscht“ (Karten-Seite, Prüfungs-Fortschritt, Eltern). */
  function isMastered(card) {
    return (card?.reps || 0) >= MASTERY_REPS;
  }

  /**
   * Verteilt neue Karten: die ersten `perDay` sofort, die nächsten am Folgetag usw.
   * Bei einer Prüfung wird nie später als zwei Tage vor dem Termin eingeplant
   * (Generalprobe), sondern dann gleichmäßig auf die verbleibenden Tage verteilt.
   * @param {number} count
   * @param {{now?:number, perDay?:number, examDate?:string|null, alreadyNewToday?:number}} [opts]
   * @returns {number[]} Fälligkeiten (ms) in Reihenfolge der Karten
   */
  function spreadNewCards(count, opts) {
    const o = opts || {};
    const now = typeof o.now === 'number' ? o.now : Date.now();
    const perDay = Math.max(1, o.perDay || NEW_PER_DAY);
    const usedToday = Math.max(0, o.alreadyNewToday || 0);
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime();
    const examMs = examEndMs(o.examDate);
    let lastDay = Infinity;
    if (examMs && examMs > now) {
      lastDay = Math.max(0, Math.floor((examMs - startMs) / DAY_MS) - 2);
    }
    const out = [];
    for (let i = 0; i < count; i++) {
      let day = Math.floor((i + usedToday) / perDay);
      if (day > lastDay) {
        // Mehr Karten als Tage × perDay: gleichmäßig auf die Tage bis zur Generalprobe
        day = lastDay === 0 ? 0 : Math.floor((i * (lastDay + 1)) / count);
      }
      out.push(day === 0 ? 0 : startMs + day * DAY_MS);
    }
    return out;
  }

  /** Kleinbuchstaben, ohne Akzente, ohne Satzzeichen am Rand, einfache Leerzeichen. */
  function normalizeAnswer(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss')
      .replace(/[“”„"'`´.,;:!?()[\]{}]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(
          prev[j] + 1,
          cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      prev = cur;
    }
    return prev[b.length];
  }

  /**
   * Prüft eine getippte Antwort gegen die Rückseite.
   * Mehrere gültige Antworten auf der Rückseite mit „/“ oder „;“ trennen.
   * @returns {'correct'|'close'|'wrong'|'empty'}
   *   close = kleiner Tippfehler (≤ 20 % der Zeichen, mind. 1) — zählt als richtig,
   *           wird aber angezeigt.
   */
  function checkAnswer(input, expected) {
    const given = normalizeAnswer(input);
    if (!given) return 'empty';
    const variants = String(expected || '')
      .split(/[/;]| oder /i)
      .map(normalizeAnswer)
      .filter(Boolean);
    if (!variants.length) return 'wrong';
    let best = 'wrong';
    for (const v of variants) {
      if (given === v) return 'correct';
      // Lange Rückseiten (Erklärsätze): enthält die Eingabe den Kern bzw. umgekehrt?
      if (
        v.length > 30 &&
        given.length >= 4 &&
        v.includes(given) &&
        given.length >= v.length * 0.5
      ) {
        best = 'close';
        continue;
      }
      const tolerance = Math.max(1, Math.floor(v.length * 0.2));
      if (v.length >= 4 && levenshtein(given, v) <= tolerance) best = 'close';
    }
    return best;
  }

  /**
   * Bis zu 3 Ablenker + richtige Antwort, gemischt. Keine Dubletten (auch nicht
   * nach Normalisierung), bevorzugt aus dem gleichen Thema.
   * @param {{id:string, back:string, topic?:string}} card
   * @param {Array<{id:string, back:string, topic?:string}>} pool
   * @param {() => number} [rand=Math.random]
   * @returns {{options:string[], correctIndex:number}}
   */
  function mcOptions(card, pool, rand) {
    const rnd = rand || Math.random;
    const correctKey = normalizeAnswer(card.back);
    const seen = new Set([correctKey]);
    const pick = (list) => {
      const out = [];
      for (const c of shuffle(list.slice(), rnd)) {
        const k = normalizeAnswer(c.back);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push(c.back);
      }
      return out;
    };
    const others = (pool || []).filter((c) => c && c.id !== card.id && c.back);
    const sameTopic = card.topic ? others.filter((c) => c.topic === card.topic) : [];
    const distractors = pick(sameTopic).concat(pick(others)).slice(0, 3);
    const options = shuffle([card.back].concat(distractors), rnd);
    return { options, correctIndex: options.indexOf(card.back) };
  }

  function shuffle(a, rnd) {
    const r = rnd || Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  return {
    DAY_MS,
    MASTERY_REPS,
    NEW_PER_DAY,
    RATING,
    schedule,
    capToExam,
    isMastered,
    spreadNewCards,
    normalizeAnswer,
    checkAnswer,
    mcOptions,
  };
});
