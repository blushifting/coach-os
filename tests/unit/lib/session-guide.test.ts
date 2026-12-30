import { describe, expect, it } from 'vitest';
import { sessionGuideKinds, sessionGuideStep } from '@/lib/session-guide';
import type { SetEntry } from '@/lib/session-runner';

const serie = (patch: Partial<SetEntry> = {}): SetEntry => ({
  reps: null,
  load_kg: null,
  rpe: null,
  done: false,
  ...patch,
});
const NOUVEAU = { bodyweight: false, isNew: true };
const CONNU = { bodyweight: false, isNew: false };
const POIDS_DU_CORPS = { bodyweight: true, isNew: true };

const deuxExos = [
  [serie(), serie()],
  [serie(), serie()],
];
const base = {
  entries: deuxExos,
  collapsed: [true, true],
  exercises: [NOUVEAU, NOUVEAU],
  noted: { load: [], reps: [] },
};

describe('sessionGuideKinds', () => {
  it('cinq bulles pour un exercice nouveau, quatre s’il est connu, trois au poids du corps', () => {
    expect(sessionGuideKinds(NOUVEAU)).toEqual(['open', 'load', 'reps', 'reserve', 'next']);
    expect(sessionGuideKinds(CONNU)).toEqual(['open', 'reps', 'reserve', 'next']);
    expect(sessionGuideKinds(POIDS_DU_CORPS)).toEqual(['open', 'reps', 'reserve']);
  });
});

describe('sessionGuideStep', () => {
  it('tout est replié : ouvrir le premier exercice', () => {
    expect(sessionGuideStep(base)).toEqual({ kind: 'open', item: 0 });
  });

  it("exercice nouveau ouvert, quel qu'il soit : sa charge", () => {
    expect(sessionGuideStep({ ...base, collapsed: [true, false] })).toEqual({
      kind: 'load',
      item: 1,
    });
  });

  it('charge notée : les reps ; connu ou au poids du corps, les reps tout de suite', () => {
    const entries = [[serie({ load_kg: 20 }), serie()], deuxExos[1]!];
    const open = { ...base, entries, collapsed: [false, true] };
    expect(sessionGuideStep(open)?.kind).toBe('load'); // encore en train d'écrire
    expect(sessionGuideStep({ ...open, noted: { load: [0], reps: [] } })?.kind).toBe('reps');
    for (const exo of [CONNU, POIDS_DU_CORPS]) {
      expect(sessionGuideStep({ ...open, exercises: [exo, NOUVEAU] })?.kind).toBe('reps');
    }
  });

  it('charge effacée après coup : on y revient', () => {
    const open = { ...base, collapsed: [false, true], noted: { load: [0], reps: [] } };
    expect(sessionGuideStep(open)?.kind).toBe('load');
  });

  it('reps notées : la Réserve du même exercice', () => {
    const entries = [[serie({ load_kg: 20, reps: 12 }), serie()], deuxExos[1]!];
    const noted = { load: [0], reps: [0] };
    expect(sessionGuideStep({ ...base, entries, collapsed: [false, true], noted })).toEqual({
      kind: 'reserve',
      item: 0,
    });
    // Refermé pour un autre : on repart de l'exercice ouvert.
    expect(sessionGuideStep({ ...base, entries, collapsed: [true, false], noted })).toEqual({
      kind: 'load',
      item: 1,
    });
  });

  it('série cochée : la suivante ; replié en cours de route : le rouvrir', () => {
    const entries = [deuxExos[0]!, [serie({ done: true, reps: 10, load_kg: 20 }), serie()]];
    expect(sessionGuideStep({ ...base, entries, collapsed: [true, false] })).toEqual({
      kind: 'next',
      item: 1,
    });
    expect(sessionGuideStep({ ...base, entries })).toEqual({ kind: 'open', item: 1 });
  });

  it('rien à montrer après une série au poids du corps, un exercice fini, ou une séance vide', () => {
    const entamee = [[serie({ done: true, reps: 10 }), serie()]];
    const finie = [[serie({ done: true, reps: 10 })]];
    const seul = { ...base, collapsed: [false] };
    expect(sessionGuideStep({ ...seul, entries: entamee, exercises: [POIDS_DU_CORPS] })).toBeNull();
    expect(sessionGuideStep({ ...seul, entries: finie })).toBeNull();
    expect(sessionGuideStep({ ...base, entries: [], collapsed: [] })).toBeNull();
  });
});
