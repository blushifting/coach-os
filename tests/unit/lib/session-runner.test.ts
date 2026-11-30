/**
 * Tests purs sur `src/lib/session-runner.ts`.
 */

import { describe, expect, it } from 'vitest';
import {
  buildSessionFeedback,
  computeLiveE1rmFromEntries,
  computeSessionSummary,
  countDoneSets,
  isExerciseCollapsed,
  countPlannedSets,
  initEntries,
  lastCheckedSetTooEasy,
  applyProgressionToUpcomingSets,
  appendSetToItem,
  recalibrateUpcomingSets,
  suggestNextLoadAfterTooEasy,
  updateSetEntry,
  type SessionEntries,
} from '@/lib/session-runner';
import type { SessionFeedback, SessionPlan, UserState } from '@/engine/models';
import { MuscleIntention } from '@/engine/models';
import type { FeedbackRow } from '@/db/schema';
import type { RecordFeedbackResult } from '@/engine/engine';
import { Catalog } from '@/engine/catalog';
import { forceTrend } from '@/engine/feedback';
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

function makeFeedbackRow(
  label: string,
  cycleIndex: number,
  weekInCycle: number,
  sets: Array<{ exercise_id: string; reps_done: number; load_kg: number }>,
): FeedbackRow {
  return {
    seance_date: '2026-05-01',
    cycle_index: cycleIndex,
    week_in_cycle: weekInCycle,
    session_id: null,
    feedback: {
      seance_date: '2026-05-01',
      week_in_cycle: weekInCycle,
      cycle_index: cycleIndex,
      rpe_target: 8,
      label,
      sets: sets.map((s) => ({ ...s, rpe_perceived: 8 })),
    },
    created_at: '2026-05-01',
  };
}

// =============================================================================
// État local
// =============================================================================

describe('initEntries', () => {
  it('mode normal : reps cibles pré-remplies, charge prescrite, réserve 4+ par défaut', () => {
    const entries = initEntries(makePlan());
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveLength(2);
    expect(entries[1]).toHaveLength(1);
    // Bloc I : rpe présélectionné à 6 (« 4+ », DEFAULT_RPE) — plus de null.
    expect(entries[0]![0]).toEqual({ reps: 5, load_kg: 80, rpe: 6, done: false });
  });

  it('mode calibration : reps vides pour les exos non calibrés', () => {
    const entries = initEntries(makePlan(), {
      calibrationExoIds: new Set(['bench_press']),
    });
    // bench_press en calibration → reps null (mais réserve 4+ comme partout)
    expect(entries[0]![0]).toEqual({ reps: null, load_kg: 80, rpe: 6, done: false });
    // shoulder_press en mode normal → reps pré-remplies
    expect(entries[1]![0]).toEqual({ reps: 8, load_kg: 40, rpe: 6, done: false });
  });
});

describe('updateSetEntry', () => {
  it('mute uniquement la case ciblée, retourne une nouvelle matrice', () => {
    const e0 = initEntries(makePlan());
    const e1 = updateSetEntry(e0, 0, 1, { reps: 6, done: true });
    expect(e1[0]![1]).toEqual({ reps: 6, load_kg: 80, rpe: 6, done: true, repsAuto: false });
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

  // Conv #16 — rpe null = série non comptée pour le feedback (au même titre
  // que reps null), car l'effort est obligatoire pour calculer le plafond.
  // Bloc I : le défaut est désormais 6 (« 4+ »), donc on vide explicitement le
  // rpe pour vérifier que le skip-sur-null fonctionne toujours.
  it('skip un set done si rpe === null', () => {
    let e = initEntries(makePlan());
    e = updateSetEntry(e, 0, 0, { done: true, rpe: null });
    e = updateSetEntry(e, 1, 0, { done: true, rpe: 8 });
    const fb = buildSessionFeedback(makePlan(), e);
    expect(fb).not.toBeNull();
    expect(fb!.sets).toHaveLength(1);
    expect(fb!.sets[0]!.exercise_id).toBe('shoulder_press');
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

// =============================================================================
// computeSessionVolume / computeSessionSummary
// =============================================================================

describe('computeSessionSummary', () => {
  const fb: SessionFeedback = {
    seance_date: '2026-05-13',
    week_in_cycle: 2,
    cycle_index: 1,
    rpe_target: 8,
    label: 'Push',
    sets: [{ exercise_id: 'bench_press', reps_done: 5, load_kg: 80, rpe_perceived: 8 }],
  };
  // bench_press n'existe pas dans le catalog réel → muscleVolume vide, mais
  // setsCount / exerciseCount / plafondChanges restent testables.
  const emptyState = {
    profile: { bodyweight_kg: 75 },
    volume_min: {},
    volume_max: {},
    muscle_goals: {},
  } as unknown as UserState;

  it('#13 — séries effectuées + exos distincts', () => {
    const r = computeSessionSummary(fb, {}, [], catalog, emptyState);
    expect(r.setsCount).toBe(1);
    expect(r.exerciseCount).toBe(1);
  });

  it('#13 — volume par muscle : contribution du jour + total hebdo vs cible', () => {
    const exo = 'leg_press_45';
    const muscles = catalog.get(exo).muscles;
    const primary = Object.keys(muscles)[0]!;
    const coef = muscles[primary]!;
    const state = {
      profile: { bodyweight_kg: 75 },
    volume_min: { [primary]: 8 },
      volume_max: { [primary]: 14 },
      muscle_goals: {
        [primary]: {
          intention: MuscleIntention.DEVELOPPER,
          priority_rank: 1,
        },
      },
    } as unknown as UserState;
    const today: SessionFeedback = {
      seance_date: '2026-05-13',
      week_in_cycle: 2,
      cycle_index: 1,
      rpe_target: 8,
      label: 'Legs',
      sets: [
        { exercise_id: exo, reps_done: 8, load_kg: 100, rpe_perceived: 8 },
        { exercise_id: exo, reps_done: 8, load_kg: 100, rpe_perceived: 8 },
      ],
    };
    // Antérieure la MÊME semaine de programme → comptée dans le total hebdo.
    const priorSameWeek = makeFeedbackRow('Legs', 1, 2, [
      { exercise_id: exo, reps_done: 8, load_kg: 90 },
    ]);
    // Antérieure une AUTRE semaine → exclue du total hebdo.
    const priorOtherWeek = makeFeedbackRow('Legs', 1, 1, [
      { exercise_id: exo, reps_done: 8, load_kg: 90 },
    ]);
    const r = computeSessionSummary(
      today,
      {},
      [priorSameWeek, priorOtherWeek],
      catalog,
      state,
    );
    const row = r.muscleVolume.find((m) => m.muscle === primary)!;
    expect(row).toBeDefined();
    expect(row.sessionSets).toBeCloseTo(2 * coef, 5);
    expect(row.weekTotal).toBeCloseTo(3 * coef, 5);
  });

  it('plafondChanges : distingue 1re calibration, hausse, baisse, plat', () => {
    const summary: RecordFeedbackResult = {
      bench_press: { old: 80, next: 82, definitive: true }, // hausse
      shoulder_press: { old: 40, next: 39, definitive: true }, // baisse
      squat: { old: 100, next: 100, definitive: true }, // plat
      pullup: { old: 60, next: 70, definitive: true }, // 1re calibration
    };
    const calibrated = new Set(['bench_press', 'shoulder_press', 'squat']);
    const r = computeSessionSummary(fb, summary, [], catalog, emptyState, calibrated);
    expect(r.plafondChanges).toHaveLength(4);
    const byId = new Map(r.plafondChanges.map((c) => [c.exerciseId, c]));
    expect(byId.get('pullup')!.oldE).toBeNull();
    expect(byId.get('pullup')!.newE).toBe(70);
    expect(byId.get('pullup')!.deltaKg).toBeNull();
    expect(byId.get('bench_press')!.oldE).toBe(80);
    expect(byId.get('bench_press')!.deltaKg).toBeCloseTo(2, 2);
    expect(byId.get('shoulder_press')!.deltaKg).toBeCloseTo(-1, 2);
    expect(byId.get('squat')!.deltaKg).toBe(0);
    // Tri : 1re calibration en tête.
    expect(r.plafondChanges[0]!.exerciseId).toBe('pullup');
  });

  it('tendance : la mesure avant lissage contre le Plafond d’avant, en reps', () => {
    // 5 reps à 100 kg et 2 en réserve : mesure de 100 × (1 + 0,0333 × 7) = 123,31 kg.
    // Une rep y vaut 3,33 kg de Plafond.
    const today: SessionFeedback = {
      ...fb,
      sets: [{ exercise_id: 'bench_bb', reps_done: 5, load_kg: 100, rpe_perceived: 8 }],
    };
    const measured = 100 * (1 + 0.0333 * 7);
    const changeFrom = (old: number, calibrated = true) =>
      computeSessionSummary(
        today,
        // Le Plafond affiché ne parcourt que 30 % de l'écart.
        { bench_bb: { old, next: 0.3 * measured + 0.7 * old, definitive: true } },
        [],
        catalog,
        emptyState,
        new Set(calibrated ? ['bench_bb'] : []),
      ).plafondChanges[0]!;
    const trendFor = (gain: number) => forceTrend(changeFrom(measured - gain * 3.33).gainReps);
    expect(changeFrom(measured - 3.33).gainReps).toBeCloseTo(1, 6);
    expect([0.6, 0.4, -0.9, -1.1].map(trendFor)).toEqual(['up', 'flat', 'flat', 'down']);
    // Première mesure : rien à comparer.
    expect(changeFrom(100, false).gainReps).toBeNull();
  });

  it('étape 5 (n° 9) — record : la séance bat la meilleure mesure passée de 2 reps', () => {
    const past = (reps: number): FeedbackRow => ({
      ...makeFeedbackRow('Push', 1, 1, []),
      feedback: {
        ...makeFeedbackRow('Push', 1, 1, []).feedback,
        sets: [{ exercise_id: 'bench_bb', reps_done: reps, load_kg: 100, rpe_perceived: 9 }],
      },
    });
    const today: SessionFeedback = {
      ...fb,
      sets: [{ exercise_id: 'bench_bb', reps_done: 8, load_kg: 100, rpe_perceived: 9 }],
    };
    const recordAfter = (bestReps: number) =>
      computeSessionSummary(
        today,
        { bench_bb: { old: 120, next: 122, definitive: true } },
        [past(4), past(bestReps)],
        catalog,
        emptyState,
        new Set(['bench_bb']),
      ).plafondChanges[0]!.record;
    expect(recordAfter(6)).toBe(true); // 8 reps contre 6 au mieux
    expect(recordAfter(7)).toBe(false); // une rep seulement
  });

  it('une mise à jour provisoire (séance trop facile) n’apparaît pas au bilan', () => {
    const summary: RecordFeedbackResult = {
      bench_press: { old: 80, next: 80, definitive: false },
      squat: { old: 100, next: 104, definitive: true },
    };
    const r = computeSessionSummary(
      fb, summary, [], catalog, emptyState, new Set(['bench_press', 'squat']),
    );
    expect(r.plafondChanges.map((c) => c.exerciseId)).toEqual(['squat']);
  });
});

// =============================================================================
// listDayCandidates
// =============================================================================

// =============================================================================
// Calibration intra-séance (Conv #16)
// =============================================================================

const catalog = new Catalog();

function makeCalibPlan(): SessionPlan {
  return {
    seance_date: '2026-05-13',
    week_in_cycle: 1,
    cycle_index: 1,
    rpe_target: 7,
    label: 'Legs',
    items: [
      {
        exercise_id: 'leg_press_45',
        sets: [
          { exercise_id: 'leg_press_45', reps: 8, load_kg: 50, rpe_target: 7, rest_s: 120 },
          { exercise_id: 'leg_press_45', reps: 8, load_kg: 50, rpe_target: 7, rest_s: 120 },
          { exercise_id: 'leg_press_45', reps: 8, load_kg: 50, rpe_target: 7, rest_s: 120 },
        ],
      },
    ],
  };
}

describe('computeLiveE1rmFromEntries', () => {
  const exo = catalog.get('leg_press_45');

  it('null si aucune série cochée', () => {
    expect(computeLiveE1rmFromEntries(exo, 75, [])).toBeNull();
  });

  it('null si la série cochée a rpe = null', () => {
    const entries = [{ reps: 8, load_kg: 80, rpe: null, done: true }];
    expect(computeLiveE1rmFromEntries(exo, 75, entries)).toBeNull();
  });

  it('informativeOnly : null si la série est trop facile (4+)', () => {
    // 15 reps RPE 5 (réserve 5+) → trop facile → exclu du plafond « appris ».
    const entries = [{ reps: 15, load_kg: 50, rpe: 5, done: true }];
    expect(
      computeLiveE1rmFromEntries(exo, 75, entries, { informativeOnly: true }),
    ).toBeNull();
  });

  it('Bloc R — par défaut, une série haute-rep/facile compte (Epley étendu)', () => {
    // Même série : sans le filtre informatif, elle produit un e1RM (sert au
    // recalibrage intra-séance, y compris depuis une série lourde en 4+).
    const entries = [{ reps: 15, load_kg: 50, rpe: 5, done: true }];
    expect(computeLiveE1rmFromEntries(exo, 75, entries)).not.toBeNull();
  });

  it('moyenne pondérée de 2 séries fiables — pas un simple max', () => {
    const entries = [
      { reps: 12, load_kg: 80, rpe: 7, done: true }, // e1rm ≈ 120
      { reps: 10, load_kg: 80, rpe: 7.5, done: true }, // e1rm ≈ 113.3
      { reps: 8, load_kg: 50, rpe: 7, done: false }, // pas done → ignoré
    ];
    const r = computeLiveE1rmFromEntries(exo, 75, entries);
    expect(r).not.toBeNull();
    // Moyenne pondérée → entre les deux observés, pas le max.
    expect(r!).toBeGreaterThan(113);
    expect(r!).toBeLessThan(120);
  });
});

describe('lastCheckedSetTooEasy', () => {
  it('null si la dernière cochée a un vrai effort (RPE > 4+)', () => {
    const entries = [{ reps: 8, load_kg: 80, rpe: 8, done: true }];
    expect(lastCheckedSetTooEasy(entries)).toBeNull();
  });

  it('retourne la série si la dernière cochée est en 4+ (RPE ≤ plancher)', () => {
    const entries = [{ reps: 15, load_kg: 50, rpe: 5, done: true }];
    expect(lastCheckedSetTooEasy(entries)).toEqual({
      reps: 15,
      load_kg: 50,
      rpe: 5,
    });
  });

  it('ignore les séries non cochées avant', () => {
    const entries = [
      { reps: 8, load_kg: 80, rpe: 8, done: false },
      { reps: 15, load_kg: 50, rpe: 5, done: true },
    ];
    expect(lastCheckedSetTooEasy(entries)).not.toBeNull();
  });
});

describe('suggestNextLoadAfterTooEasy', () => {
  it('propose une charge plus haute quand la série a été trop facile', () => {
    const exo = catalog.get('leg_press_45');
    const r = suggestNextLoadAfterTooEasy({
      exercise: exo,
      bodyweightKg: 75,
      reps: 15,
      rpe: 5,
      load_kg: 50,
    });
    expect(r).not.toBeNull();
    expect(r!).toBeGreaterThan(50);
  });
});

describe('recalibrateUpcomingSets (chantier E — dérivation directe du e1RM live)', () => {
  it('série lourde en calibration → re-dérive les charges suivantes vers le HAUT', () => {
    const plan = makeCalibPlan();
    // Bootstrap prescrit 50 kg. L'user fait série 1 à 80 kg × 10 RPE 7 → e1RM
    // live ≈ 115 → charge cible (8 reps RPE 7) nettement > 50.
    const entries: SessionEntries = [
      [
        { reps: 10, load_kg: 80, rpe: 7, done: true },
        { reps: null, load_kg: 50, rpe: null, done: false },
        { reps: null, load_kg: 50, rpe: null, done: false },
      ],
    ];
    const next = recalibrateUpcomingSets({
      entries,
      plan,
      catalog,
      bodyweightKg: 75,
      itemIdx: 0,
    });
    expect(next[0]![1]!.load_kg).toBeGreaterThan(50);
    expect(next[0]![2]!.load_kg).toBeGreaterThan(50);
    // reps pré-remplies avec la cible programme (8) + charge posée par l'algo.
    expect(next[0]![1]!.reps).toBe(8);
    expect(next[0]![2]!.reps).toBe(8);
    expect(next[0]![1]!.loadAuto).toBe(true);
  });

  it('série plus légère que le bootstrap → re-dérive vers le BAS (fix #6, plus de gel)', () => {
    const plan = makeCalibPlan();
    // Bootstrap prescrit 50 kg, trop optimiste. L'user peine à 30 kg × 8 RPE 8
    // → e1RM live ≈ 40 → charge cible (8 reps RPE 7) < 50. L'ancien ratio
    // pouvait rester ≈ 1 et ne rien bouger ; ici ça descend systématiquement.
    const entries: SessionEntries = [
      [
        { reps: 8, load_kg: 30, rpe: 8, done: true },
        { reps: null, load_kg: 50, rpe: null, done: false },
      ],
    ];
    const next = recalibrateUpcomingSets({
      entries,
      plan,
      catalog,
      bodyweightKg: 75,
      itemIdx: 0,
    });
    expect(next[0]![1]!.load_kg).toBeLessThan(50);
    expect(next[0]![1]!.load_kg).toBeGreaterThan(0);
    expect(next[0]![1]!.loadAuto).toBe(true);
  });

  it("ne touche pas aux séries où l'user a déjà modifié la charge", () => {
    const plan = makeCalibPlan();
    const entries: SessionEntries = [
      [
        { reps: 10, load_kg: 80, rpe: 7, done: true },
        { reps: null, load_kg: 100, rpe: null, done: false }, // user déjà touché
        { reps: null, load_kg: 50, rpe: null, done: false },
      ],
    ];
    const next = recalibrateUpcomingSets({
      entries,
      plan,
      catalog,
      bodyweightKg: 75,
      itemIdx: 0,
    });
    expect(next[0]![1]!.load_kg).toBe(100); // respecté
    expect(next[0]![2]!.load_kg).toBeGreaterThan(50); // ajusté
  });

  it('série pile sur la cible (8 reps RPE 7 à 50 kg) → redonne la même charge', () => {
    const plan = makeCalibPlan();
    const entries: SessionEntries = [
      [
        // e1RM live d'une série pile à la cible → charge re-dérivée = prescription.
        { reps: 8, load_kg: 50, rpe: 7, done: true },
        { reps: null, load_kg: 50, rpe: null, done: false },
      ],
    ];
    const next = recalibrateUpcomingSets({
      entries,
      plan,
      catalog,
      bodyweightKg: 75,
      itemIdx: 0,
    });
    expect(next[0]![1]!.load_kg).toBe(50);
    // Pré-remplissage des reps reste actif même si la charge est inchangée.
    expect(next[0]![1]!.reps).toBe(8);
  });

  it('re-pilote une série déjà posée par l’algo (loadAuto) depuis le e1RM live', () => {
    const plan = makeCalibPlan();
    // Série 2 déjà posée par un précédent recalibrage : charge 60 ≠ prescription
    // (50) mais `loadAuto: true`. Une nouvelle mesure fiable la RE-dérive (pas
    // figée comme « touchée user »).
    const entries: SessionEntries = [
      [
        { reps: 10, load_kg: 80, rpe: 7, done: true },
        { reps: 8, load_kg: 60, rpe: null, done: false, loadAuto: true },
      ],
    ];
    const next = recalibrateUpcomingSets({
      entries,
      plan,
      catalog,
      bodyweightKg: 75,
      itemIdx: 0,
    });
    expect(next[0]![1]!.load_kg).toBeGreaterThan(60);
    expect(next[0]![1]!.loadAuto).toBe(true);
  });
});

// =============================================================================
// Report de charge hors calibration (Bloc S, Conv #45)
// =============================================================================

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

  it('dans la fourchette, charge prescrite : rien ne bouge', () => {
    const plan = planOf('pec_deck', 59, 13);
    const entries: SessionEntries = [
      [
        { reps: 12, load_kg: 59, rpe: 9, done: true },
        { reps: 13, load_kg: 59, rpe: 6, done: false },
      ],
    ];
    const next = applyProgressionToUpcomingSets({
      entries, plan, itemIdx: 0, fromSetIdx: 0, state: stateWithPecDeck(), exercise: pecDeck,
    });
    expect(next).toBe(entries);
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
        plan, entries, itemIdx: 0, measured: true, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.plan.items[0]!.sets).toHaveLength(3);
      expect(r.entries[0]).toHaveLength(3);
      expect(r.entries[0]![2]).toMatchObject({ reps: 13, load_kg: 62, done: false });
      // Rien n'est muté.
      expect(plan.items[0]!.sets).toHaveLength(2);
      expect(entries[0]).toHaveLength(2);
    });

    it('dernière série faite, dans la fourchette : charge de cette série et reps prévues par le plan', () => {
      const plan = planOf('pec_deck', 59, 13, 2);
      const entries: SessionEntries = [
        [
          { reps: 12, load_kg: 59, rpe: 9, done: true },
          { reps: 11, load_kg: 59, rpe: 9.5, done: true },
        ],
      ];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, measured: true, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.entries[0]![2]).toMatchObject({ reps: 13, load_kg: 59, done: false });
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
        plan, entries, itemIdx: 0, measured: true, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.entries[0]![2]).toMatchObject({ reps: 14, load_kg: 59, done: false });
    });

    it('charge changée en cours de séance : la série ajoutée prend la charge et les reps faites', () => {
      const plan = planOf('pec_deck', 59, 14, 1);
      const entries: SessionEntries = [[{ reps: 12, load_kg: 66, rpe: 9, done: true }]];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, measured: true, state: stateWithPecDeck(), exercise: pecDeck,
      })!;
      expect(r.entries[0]![1]).toMatchObject({ reps: 12, load_kg: 66, done: false });
    });

    it('exercice en calibration : reprend les reps et la charge de la dernière série faite', () => {
      const plan = planOf('pec_deck', 40, 12, 1);
      const entries: SessionEntries = [[{ reps: 9, load_kg: 45, rpe: 9, done: true }]];
      const r = appendSetToItem({
        plan, entries, itemIdx: 0, measured: false, state: null, exercise: null,
      })!;
      expect(r.entries[0]![1]).toMatchObject({ reps: 9, load_kg: 45, done: false });
    });

    it('exercice inconnu : null', () => {
      const plan = planOf('pec_deck', 59, 13, 2);
      expect(
        appendSetToItem({ plan, entries: [], itemIdx: 3, measured: true, state: null, exercise: null }),
      ).toBeNull();
    });
  });
});
