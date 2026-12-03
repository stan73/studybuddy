/**
 * js/learning.js — Lernlogik (Strategie-Review P1-15), echte Ausführung.
 */
import { describe, expect, it } from 'vitest';
import L from '../../js/learning.js';

const NOW = new Date('2026-12-03T10:00:00').getTime();
const DAY = L.DAY_MS;

describe('schedule (SM-2-Adaption)', () => {
  it('neue Karte, Ok → morgen fällig, reps 1', () => {
    const r = L.schedule({}, L.RATING.OK, NOW);
    expect(r).toMatchObject({ reps: 1, interval: 1, ease: 2.5, level: 1 });
    expect(r.due).toBe(NOW + DAY);
  });

  it('zweites Ok → 6 Tage, drittes Ok → Intervall × ease', () => {
    const a = L.schedule({}, L.RATING.OK, NOW);
    const b = L.schedule(a, L.RATING.OK, NOW);
    expect(b.interval).toBe(6);
    const c = L.schedule(b, L.RATING.OK, NOW);
    expect(c.interval).toBe(15);
  });

  it('Falsch setzt reps zurück und senkt ease, aber nie unter 1,3', () => {
    let c = { ease: 1.35, reps: 5, interval: 40 };
    c = L.schedule(c, L.RATING.WRONG, NOW);
    expect(c).toMatchObject({ reps: 0, interval: 1, ease: 1.3 });
  });

  it('Leicht erhöht ease und springt weiter', () => {
    const r = L.schedule({}, L.RATING.EASY, NOW);
    expect(r).toMatchObject({ reps: 1, interval: 4, ease: 2.65 });
  });

  it('Intervall ist auf 365 Tage gedeckelt', () => {
    const r = L.schedule({ ease: 3, reps: 10, interval: 300 }, L.RATING.EASY, NOW);
    expect(r.interval).toBe(365);
  });

  it('verändert die Eingabe-Karte nicht (immutabel)', () => {
    const card = Object.freeze({ ease: 2.5, reps: 1, interval: 1 });
    expect(() => L.schedule(card, L.RATING.OK, NOW)).not.toThrow();
  });

  it('Prüfungskarte wird spätestens am Prüfungstag fällig', () => {
    const r = L.schedule(
      { ease: 2.5, reps: 2, interval: 6, examName: 'Mathe-Arbeit', examDate: '2026-12-05' },
      L.RATING.OK,
      NOW
    );
    expect(r.due).toBe(new Date('2026-12-05T23:59:59').getTime());
  });

  it('vergangene Prüfung kappt nicht mehr', () => {
    const r = L.schedule({ examName: 'x', examDate: '2026-11-01' }, L.RATING.EASY, NOW);
    expect(r.due).toBe(NOW + 4 * DAY);
  });
});

describe('isMastered — eine Definition', () => {
  it('ab 3 Wiederholungen in Folge', () => {
    expect(L.isMastered({ reps: 2 })).toBe(false);
    expect(L.isMastered({ reps: 3 })).toBe(true);
    expect(L.isMastered(null)).toBe(false);
  });
});

describe('spreadNewCards (Lernlast)', () => {
  const today0 = new Date(NOW);
  today0.setHours(0, 0, 0, 0);
  const start = today0.getTime();

  it('die ersten 10 sofort, dann je 10 pro Tag', () => {
    const d = L.spreadNewCards(25, { now: NOW });
    expect(d.slice(0, 10).every((x) => x === 0)).toBe(true);
    expect(d[10]).toBe(start + DAY);
    expect(d[24]).toBe(start + 2 * DAY);
  });

  it('berücksichtigt heute schon eingeplante neue Karten', () => {
    const d = L.spreadNewCards(3, { now: NOW, alreadyNewToday: 9 });
    expect(d).toEqual([0, start + DAY, start + DAY]);
  });

  it('bei naher Prüfung: nichts nach dem Tag der Generalprobe (2 Tage vorher)', () => {
    const d = L.spreadNewCards(40, { now: NOW, examDate: '2026-12-08' });
    const latest = Math.max(...d);
    expect(latest).toBeLessThanOrEqual(start + 3 * DAY);
    expect(d.filter((x) => x === 0).length).toBeGreaterThanOrEqual(10);
  });

  it('Prüfung morgen: alles sofort', () => {
    const d = L.spreadNewCards(30, { now: NOW, examDate: '2026-12-04' });
    expect(d.every((x) => x === 0)).toBe(true);
  });
});

describe('checkAnswer (getippte Antwort)', () => {
  it.each([
    ['Photosynthese', 'Photosynthese', 'correct'],
    ['  photosynthese. ', 'Photosynthese', 'correct'],
    ['Fotosynthese', 'Photosynthese', 'close'],
    ['Mitochondrium', 'Photosynthese', 'wrong'],
    ['the mouse', 'the mouse / mouse', 'correct'],
    ['mouse', 'the mouse / mouse', 'correct'],
    ['Strasse', 'Straße', 'correct'],
    ['élève', 'eleve', 'correct'],
    ['', 'x', 'empty'],
    ['42', '42', 'correct'],
    ['41', '42', 'wrong'],
  ])('%s vs. %s → %s', (given, expected, result) => {
    expect(L.checkAnswer(given, expected)).toBe(result);
  });

  it('kurze Antworten verlangen Exaktheit (kein Tippfehler-Bonus unter 4 Zeichen)', () => {
    expect(L.checkAnswer('cat', 'car')).toBe('wrong');
  });
});

describe('mcOptions', () => {
  const seq = () => {
    let i = 0;
    return () => (i++ * 0.37) % 1;
  };
  const card = { id: '1', back: 'Mouse', topic: 'Tiere' };
  const pool = [
    card,
    { id: '2', back: 'mouse', topic: 'Tiere' },
    { id: '3', back: 'Dog', topic: 'Tiere' },
    { id: '4', back: 'Cat', topic: 'Tiere' },
    { id: '5', back: 'House', topic: 'Wohnen' },
    { id: '6', back: 'Dog', topic: 'Tiere' },
  ];

  it('keine Dubletten (auch nicht nach Normalisierung), richtige Antwort genau einmal', () => {
    const { options, correctIndex } = L.mcOptions(card, pool, seq());
    expect(options).toHaveLength(4);
    expect(new Set(options.map((o) => o.toLowerCase())).size).toBe(4);
    expect(options[correctIndex]).toBe('Mouse');
  });

  it('bevorzugt Ablenker aus dem gleichen Thema', () => {
    const { options } = L.mcOptions(card, pool, seq());
    expect(options).toEqual(expect.arrayContaining(['Dog', 'Cat']));
  });

  it('kleiner Pool → weniger Optionen statt Dubletten', () => {
    const { options } = L.mcOptions(card, [card, { id: '2', back: 'Dog' }], seq());
    expect(options.sort()).toEqual(['Dog', 'Mouse']);
  });
});
