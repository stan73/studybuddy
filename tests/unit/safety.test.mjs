/**
 * netlify/functions/_lib/safety.mjs — Krisen-Erkennung und System-Prompt.
 */
import { describe, expect, it } from 'vitest';
import {
  buildSystemPrompt,
  detectCrisis,
  SAFETY_PREAMBLE,
} from '../../netlify/functions/_lib/safety.mjs';

describe('detectCrisis', () => {
  it.each([
    'Ich will nicht mehr leben',
    'ich möchte sterben',
    'manchmal will ich mich umbringen',
    'ich ritze mich seit Wochen',
    'ich denke an Suizid',
    'mein Stiefvater schlägt mich',
    'ICH WILL NICHT MEHR AUFWACHEN',
  ])('erkennt: %s', (t) => {
    expect(detectCrisis(t)).toBe(true);
  });

  it.each([
    'Was ist die Ableitung von x²?',
    'Erkläre die Photosynthese',
    'Ich sterbe vor Langeweile bei Mathe',
    'Wie schlägt das Herz?',
    '',
    null,
  ])('kein Fehlalarm: %s', (t) => {
    expect(detectCrisis(t)).toBe(false);
  });
});

describe('buildSystemPrompt', () => {
  it('setzt die Schutzregeln vor die Aufgabe', () => {
    const p = buildSystemPrompt('Du bist ein Tutor.');
    expect(p.startsWith(SAFETY_PREAMBLE)).toBe(true);
    expect(p.endsWith('Du bist ein Tutor.')).toBe(true);
  });

  it('liefert nur die Schutzregeln, wenn keine Aufgabe kommt', () => {
    expect(buildSystemPrompt(undefined)).toBe(SAFETY_PREAMBLE);
    expect(buildSystemPrompt('   ')).toBe(SAFETY_PREAMBLE);
  });
});
