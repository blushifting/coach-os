import { describe, expect, it } from 'vitest';
import { sessionGuideStep } from '@/lib/session-guide';
import type { SetEntry } from '@/lib/session-runner';

const serie = (patch: Partial<SetEntry> = {}): SetEntry =>
  ({ reps: null, load_kg: 40, rpe: null, done: false, ...patch }) as SetEntry;

const deuxExos = [
  [serie(), serie()],
  [serie(), serie()],
];
const base = {
  entries: deuxExos,
  collapsed: [true, true],
  bodyweight: [false, false],
  repsNoted: null,
};

describe('sessionGuideStep', () => {
  it('tout est replié : ouvrir le premier exercice', () => {
    expect(sessionGuideStep(base)).toEqual({ kind: 'open', item: 0 });
  });

  it("montre les reps de l'exercice ouvert, quel qu'il soit", () => {
    expect(sessionGuideStep({ ...base, collapsed: [true, false] })).toEqual({
      kind: 'reps',
      item: 1,
    });
  });

  it('reps notées : la Réserve du même exercice', () => {
    expect(sessionGuideStep({ ...base, collapsed: [false, true], repsNoted: 0 })).toEqual({
      kind: 'reserve',
      item: 0,
    });
  });

  it("reps notées puis exercice refermé : on repart de l'exercice ouvert", () => {
    expect(sessionGuideStep({ ...base, collapsed: [true, false], repsNoted: 0 })).toEqual({
      kind: 'reps',
      item: 1,
    });
  });

  it('série cochée : la charge de la suivante', () => {
    const entries = [[serie({ done: true, reps: 10 }), serie()], deuxExos[1]!];
    expect(sessionGuideStep({ ...base, entries, collapsed: [false, true] })).toEqual({
      kind: 'load',
      item: 0,
      set: 1,
    });
  });

  it('rien à montrer au poids du corps, exercice fini ou replié, ou séance vide', () => {
    const entamee = [[serie({ done: true, reps: 10 }), serie()]];
    const finie = [[serie({ done: true, reps: 10 })]];
    expect(
      sessionGuideStep({ ...base, entries: entamee, collapsed: [false], bodyweight: [true] }),
    ).toBeNull();
    expect(sessionGuideStep({ ...base, entries: entamee, collapsed: [true] })).toBeNull();
    expect(sessionGuideStep({ ...base, entries: finie, collapsed: [false] })).toBeNull();
    expect(sessionGuideStep({ ...base, entries: [], collapsed: [] })).toBeNull();
  });
});
