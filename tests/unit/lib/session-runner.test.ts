/**
 * Tests purs sur `src/lib/session-runner.ts`.
 */

import { describe, expect, it } from 'vitest';
import {
  buildSessionFeedback,
  countDoneSets,
  isExerciseCollapsed,
  countPlannedSets,
  initEntries,
  applyFirstDayToUpcomingSets,
  applyProgressionToUpcomingSets,
  appendSetToItem,
  updateSetEntry,
  type SessionEntries,
  type SetEntry,
} from '@/lib/session-runner';
import type { SessionPlan, UserState } from '@/engine/models';
import { Catalog } from '@/engine/catalog';
import { buildPrescriptions } from '@/engine/progression';
import { makeProfile, makeUserState, Level } from '@/engine/models';

// =============================================================================
// Fixtures
// =============================================================================

function makePlan(): SessionPlan {
  return {
    seance_date: '2026-05-13',
    week_in_cycle: 1,
    cycle_index: 1,
    rpe_target: 8,
    label: 'Push',
    items: [
      {
        exercise_id: 'bench_press',
        sets: [
          { exercise_id: 'bench_press', reps: 5, load_kg: 80, rpe_target: 8, rest_s: 180 },
          { exercise_id: 'bench_press', reps: 5, load_kg: 80, rpe_target: 8, rest_s: 180 },
        ],
      },
      {
        exercise_id: 'shoulder_press',
        sets: [
          { exercise_id: 'shoulder_press', reps: 8, load_kg: 40, rpe_target: 8, rest_s: 120 },
        ],
      },
    ],
  };
}

// =============================================================================
// État local
// =============================================================================

describe('initEntries', () => {
  it('consignes du plan, rien de coché, Réserve inconnue', () => {
    const entries = initEntries(makePlan());
    expect(entries.map((row) => row.length)).toEqual([2, 1]);
    expect(entries[0]![0]).toEqual({ reps: 5, load_kg: 80, rpe: null, done: false });
  });
});

describe('updateSetEntry', () => {
  it('mute uniquement la case ciblée, retourne une nouvelle matrice', () => {
    const e0 = initEntries(makePlan());
    const e1 = updateSetEntry(e0, 0, 1, { reps: 6, done: true });
    expect(e1[0]![1]).toEqual({ reps: 6, load_kg: 80, rpe: null, done: true, repsAuto: false });
    expect(e1[0]![0]).toEqual(e0[0]![0]);
    expect(e1[1]).toEqual(e0[1]);
    expect(e1).not.toBe(e0);
  });

  it('1.17 (D9) — éditer la charge coupe le pilotage algo (loadAuto=false)', () => {
    const e0: SessionEntries = [
      [{ reps: 8, load_kg: 60, rpe: null, done: false, loadAuto: true }],
    ];
    const e1 = updateSetEntry(e0, 0, 0, { load_kg: 65 });
    expect(e1[0]![0]!.load_kg).toBe(65);
    expect(e1[0]![0]!.loadAuto).toBe(false);
  });
});

describe('isExerciseCollapsed', () => {
  const sets = (...done: boolean[]) =>
    done.map((d) => ({ reps: 8, load_kg: 50, rpe: 8, done: d }));

  it('replié tant que rien n’est fait, et une fois tout fait', () => {
    expect(isExerciseCollapsed(undefined, sets(false, false))).toBe(true);
    expect(isExerciseCollapsed(undefined, sets(true, true))).toBe(true);
  });

  it('ouvert quand il est commencé et pas fini', () => {
    expect(isExerciseCollapsed(undefined, sets(true, false))).toBe(false);
  });

  it('le choix de l’utilisateur prime', () => {
    expect(isExerciseCollapsed(false, sets(false, false))).toBe(false);
    expect(isExerciseCollapsed(true, sets(true, false))).toBe(true);
  });
});

describe('countDoneSets / countPlannedSets', () => {
  it('compte correctement', () => {
    const e0 = initEntries(makePlan());
    expect(countPlannedSets(e0)).toBe(3);
    expect(countDoneSets(e0)).toBe(0);
    let e = updateSetEntry(e0, 0, 0, { done: true });
    e = updateSetEntry(e, 1, 0, { done: true });
    expect(countDoneSets(e)).toBe(2);
  });
});

// =============================================================================
// buildSessionFeedback
// =============================================================================

describe('buildSessionFeedback', () => {
  it('null si aucun set marqué done', () => {
    const e = initEntries(makePlan());
    expect(buildSessionFeedback(makePlan(), e)).toBeNull();
  });

  it('retient uniquement les sets done avec reps > 0 ET rpe renseigné', () => {
    let e = initEntries(makePlan());
    // Conv #16 : rpe doit être renseigné explicitement par l'user — on simule.
    e = updateSetEntry(e, 0, 0, { done: true, rpe: 8 });
    e = updateSetEntry(e, 0, 1, { done: true, reps: 0, rpe: 8 }); // skip (reps=0)
    e = updateSetEntry(e, 1, 0, { done: true, reps: 8, load_kg: 42, rpe: 9 });
    const fb = buildSessionFeedback(makePlan(), e);
    expect(fb).not.toBeNull();
    expect(fb!.sets).toHaveLength(2);
    expect(fb!.sets[0]).toMatchObject({ exercise_id: 'bench_press', reps_done: 5, load_kg: 80 });
    expect(fb!.sets[1]).toMatchObject({ exercise_id: 'shoulder_press', reps_done: 8, load_kg: 42, rpe_perceived: 9 });
  });

  it('reporte les métadonnées du plan', () => {
    let e = initEntries(makePlan());
    e = updateSetEntry(e, 0, 0, { done: true, rpe: 8 });
    const fb = buildSessionFeedback(makePlan(), e)!;
    expect(fb.seance_date).toBe('2026-05-13');
    expect(fb.cycle_index).toBe(1);
    expect(fb.week_in_cycle).toBe(1);
    expect(fb.label).toBe('Push');
    expect(fb.rpe_target).toBe(8);
  });

  // Conv #11e — input vidé par l'user (reps ou load_kg === null) ne doit
  // pas remonter comme un faux 0.
  it('skip un set done si reps === null', () => {
    let e = initEntries(makePlan());
    e = updateSetEntry(e, 0, 0, { done: true, reps: null, rpe: 8 });
    e = updateSetEntry(e, 1, 0, { done: true, reps: 8, rpe: 8 });
    const fb = buildSessionFeedback(makePlan(), e);
    expect(fb).not.toBeNull();
    expect(fb!.sets).toHaveLength(1);
    expect(fb!.sets[0]!.exercise_id).toBe('shoulder_press');
  });

  it('skip un set done si load_kg === null', () => {
    let e = initEntries(makePlan());
    e = updateSetEntry(e, 0, 0, { done: true, load_kg: null, rpe: 8 });
    e = updateSetEntry(e, 1, 0, { done: true, rpe: 8 });
    const fb = buildSessionFeedback(makePlan(), e);
    expect(fb).not.toBeNull();
    expect(fb!.sets).toHaveLength(1);
    expect(fb!.sets[0]!.exercise_id).toBe('shoulder_press');
  });

  it('curseur jamais touché : enregistré « 4+ »', () => {
    const e = updateSetEntry(initEntries(makePlan()), 0, 0, { done: true });
    expect(buildSessionFeedback(makePlan(), e)!.sets).toMatchObject([
      { exercise_id: 'bench_press', rpe_perceived: 6 },
    ]);
  });

  it('accepte load_kg === 0 (poids du corps)', () => {
    let e = initEntries(makePlan());
    e = updateSetEntry(e, 0, 0, { done: true, load_kg: 0, reps: 8, rpe: 8 });
    const fb = buildSessionFeedback(makePlan(), e);
    expect(fb).not.toBeNull();
    expect(fb!.sets).toHaveLength(1);
    expect(fb!.sets[0]!.load_kg).toBe(0);
  });
});

const catalog = new Catalog();

// =============================================================================
// Le premier jour d'un exercice, série après série
// =============================================================================

describe('applyFirstDayToUpcomingSets', () => {
  const press = catalog.get('leg_press_45'); // machine, fourchette 8–13
  const state = makeUserState(
    makeProfile({
      level: Level.INTERMEDIAIRE,
      sessions_per_week: 3,
      bodyweight_kg: 70,
      available_equip: new Set(['leg_press']),
    }),
  );
  const plan: SessionPlan = {
    ...makePlan(),
    items: [{ exercise_id: 'leg_press_45', sets: buildPrescriptions(state, press, 4) }],
  };
  const edit = (entries: SessionEntries, j: number, patch: Partial<SetEntry>) =>
    applyFirstDayToUpcomingSets({
      entries: updateSetEntry(entries, 0, j, patch),
      itemIdx: 0,
      state,
      exercise: press,
    });
  const loads = (entries: SessionEntries) => entries[0]!.map((s) => s.load_kg);
  const reps = (entries: SessionEntries) => entries[0]!.map((s) => s.reps);
  const start = initEntries(plan);

  it('au départ, charge et reps vides', () => {
    expect(loads(start)).toEqual([null, null, null, null]);
    expect(reps(start)).toEqual([null, null, null, null]);
  });

  it('charge trouvée : toutes les séries suivantes la prennent, sans reps', () => {
    const e = edit(start, 0, { load_kg: 60, reps: 10, rpe: 9, done: true });
    expect(loads(e)).toEqual([60, 60, 60, 60]);
    expect(reps(e)).toEqual([10, null, null, null]);
  });

  it('« 4+ » : une suggestion pour la série suivante seulement', () => {
    const e = edit(start, 0, { load_kg: 60, reps: 13, rpe: 6, done: true });
    expect(e[0]![1]!.load_kg).toBeGreaterThan(60);
    expect(e[0]![1]!.loadAuto).toBe(true);
    expect(loads(e).slice(2)).toEqual([null, null]);
  });

  it('une valeur saisie à la main ne bouge pas ; décocher rejoue la règle', () => {
    let e = updateSetEntry(start, 0, 2, { load_kg: 75, reps: 9 });
    e = edit(e, 0, { load_kg: 60, reps: 10, rpe: 9, done: true });
    expect(loads(e)).toEqual([60, 60, 75, 60]);
    e = edit(e, 0, { done: false });
    expect(loads(e)).toEqual([60, null, 75, null]);
    expect(reps(e)).toEqual([10, null, 9, null]);
  });

  it('« + série » suit la même règle', () => {
    const e = edit(start, 0, { load_kg: 60, reps: 10, rpe: 9, done: true });
    const found = appendSetToItem({ plan, entries: e, itemIdx: 0, state, exercise: press })!;
    expect(found.entries[0]![4]).toMatchObject({ load_kg: 60, reps: null, rpe: null, done: false });
    expect(found.plan.items[0]!.sets).toHaveLength(5);
    const empty = appendSetToItem({ plan, entries: start, itemIdx: 0, state, exercise: press })!;
    expect(empty.entries[0]![4]).toMatchObject({ load_kg: null, reps: null });
  });

  it('poids du corps : charge 0, reps jamais préremplies', () => {
    const pushup = catalog.get('pushup');
    const bw: SessionPlan = {
      ...plan,
      items: [{ exercise_id: 'pushup', sets: buildPrescriptions(state, pushup, 2) }],
    };
    const e = applyFirstDayToUpcomingSets({
      entries: updateSetEntry(initEntries(bw), 0, 0, { reps: 15, rpe: 8, done: true }),
      itemIdx: 0,
      state,
      exercise: pushup,
    });
    expect(e[0]![1]).toMatchObject({ load_kg: 0, reps: null });
  });
});

// =============================================================================
// La règle de progression, série après série
// =============================================================================

describe('applyProgressionToUpcomingSets', () => {
  const cat = new Catalog();
  const pecDeck = cat.get('pec_deck'); // fourchette 10–16
  const pushup = cat.get('pushup');

  function stateWithPecDeck(): UserState {
    const st = makeUserState(
      makeProfile({
        level: Level.INTERMEDIAIRE,
        sessions_per_week: 3,
        bodyweight_kg: 65,
        available_equip: new Set(['pec_deck']),
      }),
    );
    st.e1rm['pec_deck'] = 95;
    st.history = [
      {
        seance_date: '2026-10-01',
        week_in_cycle: 1,
        cycle_index: 1,
        rpe_target: 9,
        label: 'A',
        sets: [52, 59, 66].map((load_kg) => ({
          exercise_id: 'pec_deck',
          reps_done: 12,
          load_kg,
          rpe_perceived: 9,
        })),
      },
    ];
    return st;
  }

  function planOf(exerciseId: string, load: number, reps: number, n = 3): SessionPlan {
    return {
      seance_date: '2026-10-05',
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 9,
      label: 'A',
      items: [
        {
          exercise_id: exerciseId,
          sets: Array.from({ length: n }, () => ({
            exercise_id: exerciseId,
            reps,
            load_kg: load,
            rpe_target: 9,
            rest_s: 90,
          })),
        },
      ],
    };
  }

  it('haut de la fourchette atteint : la charge ne monte pas, rien ne bouge', () => {
    const plan = planOf('pec_deck', 59, 14);
    const entries: SessionEntries = [
      [
        { reps: 16, load_kg: 59, rpe: 9, done: true },
        { reps: 14, load_kg: 59, rpe: 6, done: false },
        { reps: 14, load_kg: 59, rpe: 6, done: false },
      ],
    ];
    const next = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
    });
    expect(next).toBe(entries);
  });

  it('sous le bas : cran inférieur, reps converties', () => {
    const plan = planOf('pec_deck', 66, 12);
    const entries: SessionEntries = [
      [
        { reps: 8, load_kg: 66, rpe: 10, done: true },
        { reps: 12, load_kg: 66, rpe: 6, done: false },
      ],
    ];
    const next = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
    });
    expect(next[0]![1]).toMatchObject({ load_kg: 59, reps: 11, loadAuto: true, repsAuto: true });
  });

  it('à la charge prévue : jamais plus de reps que la série qu’on vient de faire', () => {
    const plan = planOf('pec_deck', 59, 13);
    const entries: SessionEntries = [
      [
        { reps: 11, load_kg: 59, rpe: 9, done: true },
        { reps: 13, load_kg: 59, rpe: 6, done: false },
        { reps: 15, load_kg: 59, rpe: 6, done: false, repsAuto: false },
      ],
    ];
    const after = (e: SessionEntries, fromSetIdx: number) =>
      applyProgressionToUpcomingSets({
        entries: e, plan, itemIdx: 0, fromSetIdx, state: stateWithPecDeck(), exercise: pecDeck,
      });
    let next = after(entries, 0);
    // Des reps saisies à la main restent.
    expect(next[0]!.map((s) => [s.load_kg, s.reps])).toEqual([[59, 11], [59, 11], [59, 15]]);
    // Une meilleure série ensuite : on remonte, sans dépasser ce qui était prévu.
    next = after([[entries[0]![0]!, { ...next[0]![1]!, reps: 14, done: true }, next[0]![1]!]], 1);
    expect(next[0]![2]!.reps).toBe(13);
  });

  it('charge changée à la main : reportée sur les suivantes, avec les reps qui viennent d’être faites', () => {
    const plan = planOf('pec_deck', 59, 13);
    const entries: SessionEntries = [
      [
        { reps: 12, load_kg: 66, rpe: 9, done: true },
        { reps: 13, load_kg: 59, rpe: 6, done: false },
      ],
    ];
    const next = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
    });
    expect(next[0]![1]).toMatchObject({ load_kg: 66, reps: 12 });
  });

  it('des reps saisies à la main ne sont jamais remplacées, même après un changement de charge par l’app', () => {
    const plan = planOf('pec_deck', 66, 12);
    const state = stateWithPecDeck();
    let entries: SessionEntries = [
      [
        { reps: 8, load_kg: 66, rpe: 10, done: true },
        { reps: 12, load_kg: 66, rpe: 6, done: false },
        { reps: 12, load_kg: 66, rpe: 6, done: false },
      ],
    ];
    entries = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state, exercise: pecDeck,
    });
    entries = updateSetEntry(entries, 0, 2, { reps: 15 });
    entries = updateSetEntry(entries, 0, 1, { reps: 9, done: true });
    entries = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 1, state, exercise: pecDeck,
    });
    expect(entries[0]![2]).toMatchObject({ load_kg: 52, reps: 15 });
  });

  it('préserve une série ajustée à la main et les séries déjà cochées', () => {
    const plan = planOf('pec_deck', 59, 14);
    const entries: SessionEntries = [
      [
        { reps: 15, load_kg: 59, rpe: 9, done: true },
        { reps: 14, load_kg: 52, rpe: 6, done: false, loadAuto: false },
        { reps: 14, load_kg: 59, rpe: 9, done: true },
      ],
    ];
    const next = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
    });
    expect(next).toBe(entries);
  });

  it('poids du corps : rien ne change', () => {
    const plan = planOf('pushup', 0, 20);
    const entries: SessionEntries = [
      [
        { reps: 25, load_kg: 0, rpe: 9, done: true },
        { reps: 20, load_kg: 0, rpe: 6, done: false },
      ],
    ];
    const next = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state: stateWithPecDeck(), exercise: pushup,
    });
    expect(next).toBe(entries);
  });

  // Dump 2.4, n° 12 — « + série » en séance.
  describe('appendSetToItem', () => {
    it('dernière série pas faite : la série ajoutée en est la copie, plan et saisie s’allongent ensemble', () => {
      const plan = planOf('pec_deck', 59, 13, 2);
      const entries: SessionEntries = [
        [
          { reps: 12, load_kg: 59, rpe: 9, done: true },
          { reps: 13, load_kg: 62, rpe: 6, done: false, loadAuto: false },
        ],
      ];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.plan.items[0]!.sets).toHaveLength(3);
      expect(r.entries[0]).toHaveLength(3);
      expect(r.entries[0]![2]).toMatchObject({ reps: 13, load_kg: 62, done: false });
      // Rien n'est muté.
      expect(plan.items[0]!.sets).toHaveLength(2);
      expect(entries[0]).toHaveLength(2);
    });

    it('dernière série faite, dans la fourchette : charge de cette série, et pas plus de reps qu’elle', () => {
      const plan = planOf('pec_deck', 59, 13, 2);
      const entries: SessionEntries = [
        [
          { reps: 12, load_kg: 59, rpe: 9, done: true },
          { reps: 11, load_kg: 59, rpe: 9.5, done: true },
        ],
      ];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.entries[0]![2]).toMatchObject({ reps: 11, load_kg: 59, done: false });
    });

    it('dernière série faite au haut de la fourchette : la série ajoutée ne monte pas', () => {
      const plan = planOf('pec_deck', 59, 14, 2);
      const entries: SessionEntries = [
        [
          { reps: 15, load_kg: 59, rpe: 9, done: true },
          { reps: 16, load_kg: 59, rpe: 9, done: true },
        ],
      ];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.entries[0]![2]).toMatchObject({ reps: 14, load_kg: 59, done: false });
    });

    it('charge changée en cours de séance : la série ajoutée prend la charge et les reps faites', () => {
      const plan = planOf('pec_deck', 59, 14, 1);
      const entries: SessionEntries = [[{ reps: 12, load_kg: 66, rpe: 9, done: true }]];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.entries[0]![1]).toMatchObject({ reps: 12, load_kg: 66, done: false });
    });

    it('exercice inconnu : null', () => {
      const plan = planOf('pec_deck', 59, 13, 2);
      expect(
        appendSetToItem({ plan, entries: [], itemIdx: 3, state: stateWithPecDeck(), exercise: null }),
      ).toBeNull();
    });
  });
});
