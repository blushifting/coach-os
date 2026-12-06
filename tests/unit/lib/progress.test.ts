/**
 * Tests purs sur `src/lib/progress.ts` — sélecteurs de l'onglet Progrès.
 */

import { describe, expect, it } from 'vitest';
import {
  buildCycleHistory as buildHistory,
  buildMusclesOf,
  classifyVolume,
  computeCycleForce,
  computeCoverageThisWeek,
  computeCycleVolume,
  cycleVolumeInput,
  computeE1rmSeriesFromSnapshots,
  computeLastWorkedByMuscle,
  FORCE_GAP_DAYS,
  forceChartLayout,
  lastForceSeries,
  windowForceSeries,
  formatCycleDates,
  lastRecord,
  muscleLabel,
  sessionsPerWeek,
  volumeScale,
  weekVolumeSummary,
  type CycleVolume,
  type MuscleCycleVolume,
} from '@/lib/progress';
import { Catalog } from '@/engine/catalog';
import type { CycleRow, E1rmSnapshotRow, FeedbackRow } from '@/db/schema';
import type {
  Exercise,
  CycleReview,
  SessionFeedback,
  UserState,
  Level,
} from '@/engine/models';
import { MuscleIntention,
  ChargeType,
  ExType,
  Pattern,
  exerciseFromDict } from '@/engine/models';

// =============================================================================
// Fixtures
// =============================================================================

function makeExercise(
  id: string,
  muscles: Record<string, number>,
  charge: ChargeType = ChargeType.BARBELL,
): Exercise {
  return exerciseFromDict({
    id,
    nom_fr: `Exo ${id}`,
    pattern: Pattern.PUSH_H,
    type: ExType.COMPOUND,
    charge,
    equip: [],
    uni: false,
    muscles,
    subst: id,
    inc_kg: 2.5,
    reps_hyp: [8, 12],
    reps_force: [3, 5],
    repos_s: 120,
    dif: 'mod',
    tags: [],
    note: '',
    synonymes: [],
  });
}

function makeCatalog(): Catalog {
  return new Catalog([
    makeExercise('bp', { pectoraux: 1.0, triceps: 0.5, deltos_lateraux: 0.5 }),
    makeExercise('squat', { quadriceps: 1.0, fessiers: 0.5 }),
    makeExercise('curl', { biceps: 1.0 }),
  ]);
}

function makeState(overrides: Partial<UserState> = {}): UserState {
  return {
    profile: {
      level: 'intermediaire' as Level,
      sessions_per_week: 4,
      bodyweight_kg: 75,
      available_equip: new Set(),
    } as UserState['profile'],
    e1rm: {},
    k_user: {},
    volume_min: { pectoraux: 10, biceps: 8, quadriceps: 10 },
    current_week_in_cycle: 2,
    cycle_index: 1,
    history: [],
    last_used_for_muscle: {},
    muscle_goals: {
      pectoraux: {
        muscle: 'pectoraux',
        intention: MuscleIntention.DEVELOPPER,
        priority_rank: 1,
      },
      biceps: {
        muscle: 'biceps',
        intention: MuscleIntention.DEVELOPPER,
        priority_rank: 2,
      },
      quadriceps: {
        muscle: 'quadriceps',
        intention: MuscleIntention.DEVELOPPER,
        priority_rank: 3,
      },
    },
    current_cycle_plan: null,
    equipment_overrides: {},
    rep_ranges: {},
    exercise_notes: {},
    plafond_model: 2,
    ...overrides,
  };
}

function makeFb(
  seanceDate: string,
  sets: Array<{ exercise_id: string; n: number }>,
): FeedbackRow {
  const fbSets: SessionFeedback['sets'] = [];
  for (const { exercise_id, n } of sets) {
    for (let i = 0; i < n; i++) {
      fbSets.push({
        exercise_id,
        reps_done: 8,
        load_kg: 50,
        rpe_perceived: 8,
      });
    }
  }
  return {
    seance_date: seanceDate,
    cycle_index: 1,
    week_in_cycle: 1,
    session_id: null,
    feedback: {
      seance_date: seanceDate,
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 8,
      sets: fbSets,
      label: 'Test',
    },
    created_at: seanceDate,
  };
}

function makeCycleRow(
  cycleIndex: number,
  startDate: string,
  endDate: string | null,
  review: CycleReview | null,
): CycleRow {
  return { cycle_index: cycleIndex, start_date: startDate, end_date: endDate, review };
}

/**
 * Progression de chaque cycle de test, en kg (2 kg = 1 rep). Dans l'app, elle se
 * calcule depuis les instantanés (`computeCycleForce`, testé à part).
 */
const plafondsByCycle = new Map<number, Record<string, number>>();
/** Assiduité de chaque cycle de test, en séances par semaine. */
const perWeekByCycle = new Map<number, number>();

const buildCycleHistory = (cycles: readonly CycleRow[]) =>
  buildHistory(
    cycles,
    (cycleIndex) => ({
      byExercise: Object.fromEntries(
        Object.entries(plafondsByCycle.get(cycleIndex) ?? {}).map(([id, kg]) => [
          id,
          { kg, reps: kg / 2 },
        ]),
      ),
      byMuscle: {},
    }),
    (cycleIndex) => perWeekByCycle.get(cycleIndex) ?? 0,
  );

function makeReview(input: {
  cycle_index: number;
  plafonds: Record<string, number>;
  volume_total_kg: number;
  adherence_pct?: number;
  muscle_goals_snapshot?: CycleReview['muscle_goals_snapshot'];
}): CycleReview {
  plafondsByCycle.set(input.cycle_index, input.plafonds);
  return {
    cycle_index: input.cycle_index,
    muscles_undertrained: [],
    muscles_overshoot: [],
    adherence_pct: input.adherence_pct ?? 1,
    volume_total_kg: input.volume_total_kg,
    PRs: [],
    warnings: [],
    ...(input.muscle_goals_snapshot !== undefined
      ? { muscle_goals_snapshot: input.muscle_goals_snapshot }
      : {}),
  };
}

// =============================================================================
// buildMusclesOf
// =============================================================================

describe('buildMusclesOf', () => {
  it('extrait les muscles de chaque exo', () => {
    const cat = makeCatalog();
    const m = buildMusclesOf(cat);
    expect(m['bp']).toEqual({ pectoraux: 1.0, triceps: 0.5, deltos_lateraux: 0.5 });
    expect(m['squat']).toEqual({ quadriceps: 1.0, fessiers: 0.5 });
  });
});

// =============================================================================
// computeCoverageThisWeek (dump 2.4, étape 3 : un repère, zone haute à 20)
// =============================================================================

describe('computeCoverageThisWeek', () => {
  // 2026-05-13 = mercredi → lundi 2026-05-11.
  const NOW = new Date(2026, 4, 13);
  const cat = makeCatalog();
  const musclesOf = buildMusclesOf(cat);

  it('marque non_travaille les muscles sans feedback cette semaine', () => {
    const state = makeState();
    const cov = computeCoverageThisWeek(state, [], musclesOf, NOW);
    const byMuscle = new Map(cov.map((c) => [c.muscle, c]));
    expect(byMuscle.get('pectoraux')?.status).toBe('non_travaille');
    expect(byMuscle.get('biceps')?.status).toBe('non_travaille');
  });

  it('compte la semaine courante uniquement, sous le seuil → sous_repere', () => {
    const state = makeState();
    const cov = computeCoverageThisWeek(
      state,
      [
        // Semaine en cours (lun 11 → dim 17 mai) : 4 séries de bp = 4 × 1 = 4 pecs.
        makeFb('2026-05-12', [{ exercise_id: 'bp', n: 4 }]),
        // Semaine d'avant : ne doit pas être comptée.
        makeFb('2026-05-04', [{ exercise_id: 'bp', n: 8 }]),
      ],
      musclesOf,
      NOW,
    );
    const pec = cov.find((c) => c.muscle === 'pectoraux');
    expect(pec?.sets).toBe(4);
    expect(pec?.mark).toBe(10);
    expect(pec?.status).toBe('sous_repere');
  });

  it('passe à ok dès le seuil atteint, et le reste jusqu’à 20', () => {
    const state = makeState();
    const at = (n: number) =>
      computeCoverageThisWeek(
        state,
        [makeFb('2026-05-13', [{ exercise_id: 'bp', n }])],
        musclesOf,
        NOW,
      ).find((c) => c.muscle === 'pectoraux')!.status;
    expect(at(10)).toBe('ok');
    expect(at(20)).toBe('ok');
    expect(at(21)).toBe('eleve');
  });

  it('un muscle à entretenir reste « ok » au-dessus de son seuil de croissance', () => {
    const state = makeState({
      muscle_goals: {
        biceps: { muscle: 'biceps', intention: MuscleIntention.ENTRETENIR, priority_rank: 99 },
      },
    });
    const cov = computeCoverageThisWeek(
      state,
      [makeFb('2026-05-13', [{ exercise_id: 'curl', n: 12 }])],
      musclesOf,
      NOW,
    );
    const bi = cov.find((c) => c.muscle === 'biceps')!;
    expect(bi.mark).toBe(4); // plancher 0,4 × 8 = 3,2, affiché 4
    expect(bi.status).toBe('ok');
  });

  it('un muscle sans objectif : pas de repère, jamais d’alerte sous 20 (D2)', () => {
    const state = makeState({ muscle_goals: {} });
    const cov = computeCoverageThisWeek(
      state,
      [makeFb('2026-05-13', [{ exercise_id: 'bp', n: 6 }])],
      musclesOf,
      NOW,
    );
    const pec = cov.find((c) => c.muscle === 'pectoraux')!;
    expect(pec.mark).toBeNull();
    expect(pec.status).toBe('sans_objectif');
    // Travaillé hors du profil (synergiste) : listé aussi, sans repère.
    expect(cov.find((c) => c.muscle === 'triceps')?.status).toBe('sans_objectif');
  });
});

describe('classifyVolume', () => {
  it('suit l’ordre : zéro, au-delà de 20, sans repère, sous le repère, ok', () => {
    expect(classifyVolume(0, 10)).toBe('non_travaille');
    expect(classifyVolume(25, null)).toBe('eleve');
    expect(classifyVolume(25, 10)).toBe('eleve');
    expect(classifyVolume(7, null)).toBe('sans_objectif');
    expect(classifyVolume(7, 10)).toBe('sous_repere');
    expect(classifyVolume(9.98, 10)).toBe('ok'); // arrondi flottant pile au repère
    expect(classifyVolume(20.02, 10)).toBe('ok');
  });
});

describe('volumeScale', () => {
  it('vaut la zone haute (20), allongée seulement par un muscle au-delà', () => {
    expect(volumeScale([])).toBe(20);
    expect(volumeScale([3, 12, 19.5])).toBe(20);
    expect(volumeScale([3, 23])).toBe(23);
  });
});


// =============================================================================
// buildCycleHistory
// =============================================================================

describe('buildCycleHistory', () => {
  it('ignore les cycles sans review', () => {
    const items = buildCycleHistory(
      [
        makeCycleRow(1, '2026-04-01', '2026-05-01', null),
        makeCycleRow(
          2,
          '2026-05-02',
          '2026-06-01',
          makeReview({ cycle_index: 2, plafonds: { bp: 5 }, volume_total_kg: 10000 }),
        ),
      ],
    );
    expect(items).toHaveLength(1);
    expect(items[0]!.cycleIndex).toBe(2);
  });

  it('renvoie les cycles du plus récent au plus ancien', () => {
    const items = buildCycleHistory(
      [
        makeCycleRow(
          1,
          '2026-03-01',
          '2026-04-01',
          makeReview({ cycle_index: 1, plafonds: { bp: 3 }, volume_total_kg: 8000 }),
        ),
        makeCycleRow(
          2,
          '2026-04-02',
          '2026-05-01',
          makeReview({ cycle_index: 2, plafonds: { bp: 5 }, volume_total_kg: 11000 }),
        ),
      ],
    );
    expect(items.map((i) => i.cycleIndex)).toEqual([2, 1]);
  });

  it('classe et tronque les plafonds (top 3 décroissants)', () => {
    const items = buildCycleHistory(
      [
        makeCycleRow(
          1,
          '2026-03-01',
          '2026-04-01',
          makeReview({
            cycle_index: 1,
            plafonds: { a: 3, b: 7, c: 1, d: 12, e: 5 },
            volume_total_kg: 0,
          }),
        ),
      ],
    );
    expect(items[0]!.plafondsTop.map(([, c]) => c.kg)).toEqual([12, 7, 5]);
  });

  it('bilan archivé avec les champs de l’ancien calcul : ils sont ignorés', () => {
    const old = {
      ...makeReview({ cycle_index: 1, plafonds: { bp: 9.5 }, volume_total_kg: 0 }),
      plafonds_progression: { bp: -6.2 },
      muscles_progresses: [],
      muscles_plateau: ['pectoraux'],
      suggested_action: 'ajuster',
      muscle_goals_snapshot: [
        { muscle: 'pectoraux', intention: MuscleIntention.DEVELOPPER, priority_rank: 1 },
      ],
    };
    const [item] = buildHistory([makeCycleRow(1, '2026-03-01', '2026-04-01', old)], () => ({
      byExercise: { bp: { kg: 9.5, reps: 3.5 } },
      byMuscle: { pectoraux: 3.5 },
    }), () => 0);
    expect(item!.plafondsTop).toEqual([['bp', { kg: 9.5, reps: 3.5 }]]);
    expect(item!.objectivesByMuscle![0]!.outcome).toBe('progressed');
  });

  it('visé vs fait : la force d’abord, puis le volume, puis « stable »', () => {
    const outcomes = (reps: number | undefined, undertrained: string[], overshoot: string[]) => {
      const review: CycleReview = {
        ...makeReview({
          cycle_index: 1,
          plafonds: {},
          volume_total_kg: 0,
          muscle_goals_snapshot: [
            { muscle: 'pectoraux', intention: MuscleIntention.DEVELOPPER, priority_rank: 1 },
          ],
        }),
        muscles_undertrained: undertrained,
        muscles_overshoot: overshoot,
      };
      const byMuscle: Record<string, number> = reps === undefined ? {} : { pectoraux: reps };
      return buildHistory(
        [makeCycleRow(1, '2026-03-01', '2026-04-01', review)],
        () => ({ byExercise: {}, byMuscle }),
        () => 0,
      )[0]!.objectivesByMuscle![0]!.outcome;
    };
    expect(outcomes(0.6, ['pectoraux'], [])).toBe('progressed');
    expect(outcomes(-1.2, [], ['pectoraux'])).toBe('declined');
    expect(outcomes(0.2, ['pectoraux'], [])).toBe('undertrained');
    expect(outcomes(0.2, [], ['pectoraux'])).toBe('overshoot');
    expect(outcomes(0.2, [], [])).toBe('stable');
    expect(outcomes(undefined, [], [])).toBe('unknown');
  });

  it('calcule delta assiduité (séances par semaine) et delta top plafond vs cycle précédent', () => {
    perWeekByCycle.set(1, 2.4);
    perWeekByCycle.set(2, 3);
    const items = buildCycleHistory(
      [
        makeCycleRow(
          1,
          '2026-03-01',
          '2026-04-01',
          makeReview({
            cycle_index: 1,
            plafonds: { bp: 5 },
            volume_total_kg: 8000,
            adherence_pct: 0.6,
          }),
        ),
        makeCycleRow(
          2,
          '2026-04-02',
          '2026-05-01',
          makeReview({
            cycle_index: 2,
            plafonds: { bp: 8 },
            volume_total_kg: 11000,
            adherence_pct: 0.85,
          }),
        ),
      ],
    );
    const latest = items[0]!;
    expect(latest.sessionsPerWeek).toBe(3);
    expect(latest.deltaSessionsPerWeek).toBeCloseTo(0.6, 6);
    expect(latest.deltaTopPlafondKg).toBe(3);
    const oldest = items[1]!;
    expect(oldest.deltaSessionsPerWeek).toBeNull();
    expect(oldest.deltaTopPlafondKg).toBeNull();
  });

  it('objectivesByMuscle : un muscle à développer (rang 1) précède un muscle à entretenir alphabétiquement antérieur', () => {
    // 'abducteurs' passe avant 'pectoraux' en alphabétique, mais 'pectoraux'
    // est à développer (rang 1) → il doit remonter en tête. Le bilan mélange
    // ici l'ancien format (statut « suggéré », migré en entretien) et le nouveau.
    const items = buildCycleHistory([
      makeCycleRow(
        1,
        '2026-03-01',
        '2026-04-01',
        makeReview({
          cycle_index: 1,
          plafonds: { bp: 5 },
          volume_total_kg: 8000,
          muscle_goals_snapshot: [
            {
              muscle: 'abducteurs',
              objective: 'maintien',
              status: 'suggere',
              priority_rank: 99,
            },
            {
              muscle: 'pectoraux',
              intention: MuscleIntention.DEVELOPPER,
              priority_rank: 1,
            },
          ],
        }),
      ),
    ]);
    const obj = items[0]!.objectivesByMuscle!;
    expect(obj.map((o) => o.muscle)).toEqual(['pectoraux', 'abducteurs']);
    expect(obj[1]!.intention).toBe(MuscleIntention.ENTRETENIR);
  });

  it('objectivesByMuscle : plusieurs muscles à développer sont triés par rang croissant', () => {
    const items = buildCycleHistory([
      makeCycleRow(
        1,
        '2026-03-01',
        '2026-04-01',
        makeReview({
          cycle_index: 1,
          plafonds: { bp: 5 },
          volume_total_kg: 8000,
          muscle_goals_snapshot: [
            {
              muscle: 'dos',
              intention: MuscleIntention.DEVELOPPER,
              priority_rank: 2,
            },
            {
              muscle: 'jambes',
              intention: MuscleIntention.DEVELOPPER,
              priority_rank: 1,
            },
          ],
        }),
      ),
    ]);
    const obj = items[0]!.objectivesByMuscle!;
    expect(obj.map((o) => o.muscle)).toEqual(['jambes', 'dos']);
  });
});

// =============================================================================
// computeE1rmSeriesFromSnapshots (#63 — courbe Force basée sur les snapshots
// e1RM = plafond EMA du bilan, pas un recalcul Epley brut)
// =============================================================================

function snap(
  date: string,
  exercise_id: string,
  e1rm: number,
  week_in_cycle = 1,
): E1rmSnapshotRow {
  return { date, exercise_id, e1rm, cycle_index: 1, week_in_cycle };
}

describe('computeE1rmSeriesFromSnapshots', () => {
  const cat = makeCatalog();

  it('ne renvoie pas un exo avec un seul snapshot (pas de courbe)', () => {
    expect(computeE1rmSeriesFromSnapshots([snap('2026-05-01', 'bp', 100)], cat, [], 75)).toEqual([]);
  });

  it('trace le plafond persisté tel quel (float, sans arrondi) — baisse suivie', () => {
    const snaps = [
      snap('2026-05-01', 'bp', 100.4),
      snap('2026-05-08', 'bp', 98.7), // le plafond EMA a BAISSÉ → la courbe suit
    ];
    const series = computeE1rmSeriesFromSnapshots(snaps, cat, [], 75);
    expect(series).toHaveLength(1);
    expect(series[0]!.points.map((p) => p.e1rm)).toEqual([100.4, 98.7]);
    expect(series[0]!.initial).toBe(100.4);
    expect(series[0]!.current).toBe(98.7);
    expect(series[0]!.deltaPct).toBeLessThan(0);
  });

  it('la même variation que le bilan de cycle, en reps, sur la période gardée', () => {
    // Polyarticulaire à 90 kg : une rep vaut 90 × 0,0333 = 2,997 kg de Plafond.
    const feedbacks: FeedbackRow[] = [
      {
        seance_date: '2026-05-15',
        cycle_index: 1,
        week_in_cycle: 1,
        session_id: null,
        created_at: '2026-05-15',
        feedback: {
          seance_date: '2026-05-15',
          cycle_index: 1,
          week_in_cycle: 1,
          rpe_target: 9,
          label: 'A',
          sets: [{ exercise_id: 'bp', load_kg: 90, reps_done: 5, rpe_perceived: 9 }],
        },
      },
    ];
    const snaps = [
      snap('2026-05-01', 'bp', 100),
      snap('2026-05-08', 'bp', 104),
      snap('2026-05-15', 'bp', 106),
    ];
    const series = computeE1rmSeriesFromSnapshots(snaps, cat, feedbacks, 75);
    expect(series[0]!.deltaReps).toBeCloseTo(6 / 2.997, 6);
    expect(lastForceSeries(series, 2)[0]!.deltaReps).toBeCloseTo(2 / 2.997, 6);
    expect(windowForceSeries(series, '2026-05-08')[0]!.deltaReps).toBeCloseTo(2 / 2.997, 6);

    const cycle = computeCycleForce(1, { e1rmSnapshots: snaps, feedbacks }, cat, 75);
    expect(cycle.byExercise['bp']!.reps).toBe(series[0]!.deltaReps);
    expect(cycle.byMuscle['pectoraux']).toBe(series[0]!.deltaReps);
  });

  it('trie chronologiquement et garde le dernier snapshot par date', () => {
    const snaps = [
      snap('2026-05-08', 'bp', 102),
      snap('2026-05-01', 'bp', 100),
      snap('2026-05-08', 'bp', 105), // même date, plus récent → fait foi
    ];
    const series = computeE1rmSeriesFromSnapshots(snaps, cat, [], 75);
    expect(series[0]!.points).toHaveLength(2);
    expect(series[0]!.points[0]).toEqual({ date: '2026-05-01', e1rm: 100, cycleIndex: 1, record: false });
    expect(series[0]!.points[1]).toEqual({ date: '2026-05-08', e1rm: 105, cycleIndex: 1, record: false });
  });

  it('ignore les exos absents du catalogue', () => {
    const snaps = [snap('2026-05-01', 'inconnu', 50), snap('2026-05-08', 'inconnu', 55)];
    expect(computeE1rmSeriesFromSnapshots(snaps, cat, [], 75)).toEqual([]);
  });

  // B-1/B-2 (dump 2.2.0)
  it('trie par dernière mesure la plus récente, pas par nombre de points', () => {
    const snaps = [
      // 4 points mais mesuré pour la dernière fois il y a longtemps.
      snap('2026-04-01', 'bp', 100),
      snap('2026-04-08', 'bp', 101),
      snap('2026-04-15', 'bp', 102),
      snap('2026-04-22', 'bp', 103),
      // 2 points seulement mais travaillé cette semaine.
      snap('2026-05-20', 'curl', 30),
      snap('2026-05-27', 'curl', 32),
    ];
    const series = computeE1rmSeriesFromSnapshots(snaps, cat, [], 75);
    expect(series.map((s) => s.exercise_id)).toEqual(['curl', 'bp']);
  });

  it('ne tronque plus la liste (feu le topN = 8)', () => {
    const many: Exercise[] = [];
    const snaps: E1rmSnapshotRow[] = [];
    for (let i = 0; i < 12; i++) {
      const id = `exo${i}`;
      many.push(makeExercise(id, { pectoraux: 1.0 }));
      snaps.push(snap('2026-05-01', id, 50 + i), snap('2026-05-08', id, 51 + i));
    }
    const series = computeE1rmSeriesFromSnapshots(snaps, new Catalog(many), [], 75);
    expect(series).toHaveLength(12);
  });
});

// =============================================================================
// computeLastWorkedByMuscle / weeksSinceFirstFeedback (B-1 / B-3 du dump 2.2.0)
// =============================================================================

describe('computeLastWorkedByMuscle', () => {
  const musclesOf = buildMusclesOf(makeCatalog());

  it('retient la date la plus récente par muscle, synergies comprises', () => {
    const fbs = [
      makeFb('2026-05-01', [{ exercise_id: 'bp', n: 3 }]),
      makeFb('2026-05-10', [{ exercise_id: 'squat', n: 3 }]),
      makeFb('2026-05-04', [{ exercise_id: 'bp', n: 2 }]),
    ];
    const last = computeLastWorkedByMuscle(fbs, musclesOf);
    expect(last.pectoraux).toBe('2026-05-04');
    // triceps est synergiste du développé (coef 0,5) → il compte quand même.
    expect(last.triceps).toBe('2026-05-04');
    expect(last.quadriceps).toBe('2026-05-10');
  });

  it('omet les muscles jamais travaillés', () => {
    const last = computeLastWorkedByMuscle(
      [makeFb('2026-05-01', [{ exercise_id: 'curl', n: 3 }])],
      musclesOf,
    );
    expect(last.biceps).toBe('2026-05-01');
    expect(last.pectoraux).toBeUndefined();
  });
});

describe('helpers formatage', () => {
  it('muscleLabel : capitalise sans article, dictionnaire FR (Conv #14c-8)', () => {
    expect(muscleLabel('deltos_lateraux')).toBe('Deltoïdes latéraux');
    expect(muscleLabel('pectoraux')).toBe('Pectoraux');
    expect(muscleLabel('dos_largeur')).toBe('Grand dorsal');
    expect(muscleLabel('dos_epaisseur')).toBe('Trapèzes / rhomboïdes');
    expect(muscleLabel('deltos_anterieurs')).toBe('Deltoïdes antérieurs');
    expect(muscleLabel('deltos_posterieurs')).toBe('Deltoïdes postérieurs');
    expect(muscleLabel('ischios')).toBe('Ischio-jambiers');
    // Fallback : muscle inconnu → Capitalize naïf.
    expect(muscleLabel('foo_bar')).toBe('Foo Bar');
  });

  it('formatCycleDates : avec fin = plage, sans fin = "depuis le X"', () => {
    expect(formatCycleDates('2026-04-12', '2026-05-17')).toContain('avr');
    expect(formatCycleDates('2026-04-12', null)).toContain('depuis');
  });
});

// =============================================================================
// computeCycleVolume (dump 2.4, étape 3 : n° 13, n° 19)
// =============================================================================

describe('computeCycleVolume', () => {
  // Cycle commencé le lundi 5 janvier 2026 : semaines du lundi au dimanche.
  const START = '2026-01-05';
  const musclesOf = buildMusclesOf(makeCatalog());
  /** 10 séries de développé par semaine 1 à 4, 5 en semaine 5. */
  const fullCycle = [
    makeFb('2026-01-06', [{ exercise_id: 'bp', n: 10 }]),
    makeFb('2026-01-13', [{ exercise_id: 'bp', n: 10 }]),
    makeFb('2026-01-20', [{ exercise_id: 'bp', n: 10 }]),
    makeFb('2026-01-27', [{ exercise_id: 'bp', n: 10 }]),
    makeFb('2026-02-03', [{ exercise_id: 'bp', n: 5 }]),
  ];
  const closed = () =>
    computeCycleVolume(
      makeState(),
      fullCycle,
      musclesOf,
      { cycleIndex: 1, startDate: START, endDate: '2026-02-09' },
      '2026-02-20',
    );
  const pec = (v: ReturnType<typeof closed>) => v.muscles.find((m) => m.muscle === 'pectoraux')!;

  it('la semaine 5 compte comme les autres, avec le même repère', () => {
    const v = closed();
    expect(v.weeks).toHaveLength(5);
    expect(v.countedWeeks).toEqual([1, 2, 3, 4, 5]);
    expect(pec(v).perWeek).toEqual([10, 10, 10, 10, 5]);
    expect(pec(v).mark).toBe(10);
    expect(pec(v).average).toBe(9); // 45 ÷ 5
    expect(pec(v).averageStatus).toBe('sous_repere');
  });

  it('cycle clos plus tôt → seules les semaines écoulées comptent', () => {
    const v = computeCycleVolume(
      makeState(),
      fullCycle.slice(0, 2),
      musclesOf,
      { cycleIndex: 1, startDate: START, endDate: '2026-01-15' },
      '2026-02-20',
    );
    expect(v.weeks).toHaveLength(2);
    expect(pec(v).average).toBe(10);
  });

  it('cycle en cours : cinq colonnes, la moyenne sur les semaines terminées', () => {
    const v = computeCycleVolume(
      makeState(),
      fullCycle.slice(0, 3),
      musclesOf,
      { cycleIndex: 1, startDate: START, endDate: null },
      '2026-01-21', // semaine 3
    );
    expect(v.weeks).toHaveLength(5);
    expect(v.weeks.map((w) => w.started)).toEqual([true, true, true, false, false]);
    expect(v.countedWeeks).toEqual([1, 2]);
    expect(pec(v).perWeek).toEqual([10, 10, 10, 0, 0]);
  });

  it('une séance faite après la fin prévue tombe en semaine 6 et compte', () => {
    const v = computeCycleVolume(
      makeState(),
      [...fullCycle, makeFb('2026-02-10', [{ exercise_id: 'bp', n: 10 }])],
      musclesOf,
      { cycleIndex: 1, startDate: START, endDate: null },
      '2026-02-11',
    );
    expect(v.weeks).toHaveLength(6);
    expect(pec(v).perWeek[5]).toBe(10);
    expect(v.countedWeeks).toEqual([1, 2, 3, 4, 5]); // semaine 6 en cours
  });

  describe('le bilan garde ses moyennes quand on clôture le cycle', () => {
    /** Mode programme, une séance par semaine : cinq séances finissent le cycle. */
    const plan = {
      cycle_index: 1,
      days: [{ day_index: 0, label: 'A', target_muscles_focus: [], exercises: [] }],
      rationale: '',
      warnings: [],
    };
    /** Moyennes lues le jour `today`, avant puis après une clôture ce jour-là. */
    function beforeAndAfter(feedbacks: FeedbackRow[], today: string) {
      const day = new Date(`${today}T12:00:00`);
      const open = makeState({ build_mode: 'manual', current_cycle_plan: plan });
      const openRow = makeCycleRow(1, START, null, null);
      const review = makeReview({ cycle_index: 1, plafonds: {}, volume_total_kg: 0 });
      const closedRows = [
        makeCycleRow(1, START, today, review),
        makeCycleRow(2, today, null, null),
      ];
      const next = makeState({ cycle_index: 2, build_mode: 'manual', current_cycle_plan: plan });
      return {
        before: computeCycleVolume(
          open,
          feedbacks,
          musclesOf,
          cycleVolumeInput(openRow, [openRow], open, feedbacks, day),
          today,
        ),
        after: computeCycleVolume(
          next,
          feedbacks,
          musclesOf,
          cycleVolumeInput(closedRows[0]!, closedRows, next, feedbacks, day),
          today,
        ),
      };
    }

    it.each([
      ['toutes les séances faites, pendant la semaine 5', fullCycle, '2026-02-04', [1, 2, 3, 4, 5]],
      ['en semaine 6', fullCycle, '2026-02-10', [1, 2, 3, 4, 5]],
      ['deux semaines après la fin prévue', fullCycle, '2026-02-20', [1, 2, 3, 4, 5]],
      [
        'avec une séance en semaine 6',
        [...fullCycle, makeFb('2026-02-10', [{ exercise_id: 'bp', n: 10 }])],
        '2026-02-11',
        [1, 2, 3, 4, 5, 6],
      ],
    ])('%s', (_cas, feedbacks, today, weeks) => {
      const { before, after } = beforeAndAfter(feedbacks, today);
      expect(before.countedWeeks).toEqual(weeks);
      expect(after.countedWeeks).toEqual(weeks);
      expect(pec(before).average).toBe(pec(after).average);
      expect(pec(before).mark).toBe(pec(after).mark);
    });

    it('cycle pas encore fini : la semaine entamée reste hors de la moyenne', () => {
      const { before } = beforeAndAfter(fullCycle.slice(0, 3), '2026-01-21');
      expect(before.countedWeeks).toEqual([1, 2]);
    });

    it('cycle passé sans date de fin : il s’arrête au début du suivant', () => {
      const rows = [makeCycleRow(1, START, null, null), makeCycleRow(2, '2026-02-09', null, null)];
      const state = makeState({ cycle_index: 2 });
      const input = cycleVolumeInput(rows[0]!, rows, state, fullCycle, new Date());
      expect(input.endDate).toBe('2026-02-09');
    });
  });

  it('un muscle sans objectif est compté, sans repère', () => {
    const v = closed();
    const tri = v.muscles.find((m) => m.muscle === 'triceps')!; // synergiste du bp
    expect(tri.intention).toBeNull();
    expect(tri.mark).toBeNull();
    expect(tri.average).toBe(4.5);
    expect(tri.averageStatus).toBe('sans_objectif');
  });

  it('ignore les séances d’un autre cycle', () => {
    const other = { ...makeFb('2026-01-06', [{ exercise_id: 'bp', n: 30 }]), cycle_index: 2 };
    const v = computeCycleVolume(
      makeState(),
      [...fullCycle, other],
      musclesOf,
      { cycleIndex: 1, startDate: START, endDate: '2026-02-09' },
      '2026-02-20',
    );
    expect(pec(v).perWeek[0]).toBe(10);
  });
});

describe('repère affiché et statut ne se contredisent pas (bug lombaires #77)', () => {
  // Lombaires en entretien, seuil 6 → plancher 2,4, affiché 3. Avant le fix,
  // 2 séries pile sortaient en rouge sous un repère qui annonçait 2.
  const catalog = new Catalog([makeExercise('hyperext', { lombaires: 1.0 })]);
  const state = makeState({
    volume_min: { lombaires: 6 },
    muscle_goals: {
      lombaires: {
        muscle: 'lombaires',
        intention: MuscleIntention.ENTRETENIR,
        priority_rank: 99,
      },
    },
  });
  const statusAt = (n: number) =>
    computeCoverageThisWeek(
      state,
      [makeFb('2026-05-04', [{ exercise_id: 'hyperext', n }])],
      buildMusclesOf(catalog),
      new Date('2026-05-06T12:00:00'),
      '2026-05-04',
    ).find((r) => r.muscle === 'lombaires')!;

  it('le repère annoncé est celui qui fait basculer la couleur', () => {
    expect(statusAt(2).mark).toBe(3);
    expect(statusAt(2).status).toBe('sous_repere');
    expect(statusAt(3).status).toBe('ok');
  });
});

// =============================================================================
// Courbe Force : records, fenêtre en temps, axe du temps (dump 2.4, étape 5)
// =============================================================================

function benchSession(date: string, reps: number): FeedbackRow {
  return {
    seance_date: date,
    cycle_index: 1,
    week_in_cycle: 1,
    session_id: null,
    created_at: date,
    feedback: {
      seance_date: date,
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 8,
      label: 'A',
      sets: [{ exercise_id: 'bp', reps_done: reps, load_kg: 100, rpe_perceived: 9 }],
    },
  };
}

describe('courbe Force — étape 5', () => {
  const cat = makeCatalog();

  it('étoile sur la séance qui bat la meilleure mesure passée de deux reps', () => {
    const snaps = [snap('2026-05-01', 'bp', 120), snap('2026-05-08', 'bp', 121), snap('2026-05-15', 'bp', 123)];
    const fbs = [benchSession('2026-05-01', 6), benchSession('2026-05-08', 7), benchSession('2026-05-15', 9)];
    const [series] = computeE1rmSeriesFromSnapshots(snaps, cat, fbs, 75);
    // 7 reps contre 6 : une seule de mieux ; 9 contre 7 : deux de mieux.
    expect(series!.points.map((p) => p.record)).toEqual([false, false, true]);
  });

  it('12 dernières séances : garde les dernières mesures de chaque exercice', () => {
    const snaps = Array.from({ length: 15 }, (_, i) =>
      snap(`2026-05-${String(i + 1).padStart(2, '0')}`, 'bp', 100 + i),
    );
    const [last] = lastForceSeries(computeE1rmSeriesFromSnapshots(snaps, cat, [], 75), 12);
    expect(last!.points).toHaveLength(12);
    expect(last!.initial).toBe(103);
  });

  it('la fenêtre garde les mesures récentes et recalcule la variation', () => {
    const snaps = [snap('2026-01-10', 'bp', 80), snap('2026-04-01', 'bp', 100), snap('2026-05-01', 'bp', 110), snap('2026-05-01', 'curl', 30), snap('2026-01-01', 'curl', 25)];
    const series = computeE1rmSeriesFromSnapshots(snaps, cat, [], 75);
    const recent = windowForceSeries(series, '2026-03-01');
    // curl n'a plus qu'un point dans la fenêtre : il n'apparaît que dans « Tout ».
    expect(recent.map((s) => s.exercise_id)).toEqual(['bp']);
    expect(recent[0]!.initial).toBe(100);
    expect(recent[0]!.deltaPct).toBeCloseTo(10, 5);
  });

  it('axe du temps à l’échelle réelle, pauses repérées, mois et cycles placés', () => {
    const points = [{ date: '2026-09-01' }, { date: '2026-09-08' }, { date: '2026-10-13' }];
    const layout = forceChartLayout(points, '2026-08-14', '2026-11-13', [
      { cycle_index: 1, start_date: '2026-07-06' },
      { cycle_index: 2, start_date: '2026-09-14' },
    ]);
    expect(layout.xs[0]).toBeCloseTo(18 / 91, 5);
    expect(layout.xs[2]).toBeCloseTo(60 / 91, 5);
    // 35 jours entre le 8/09 et le 13/10 : au-delà du seuil, 5 semaines.
    expect(FORCE_GAP_DAYS).toBe(21);
    expect(layout.gaps).toEqual([{ index: 2, weeks: 5 }]);
    expect(layout.cycleMarks).toEqual([{ x: 31 / 91, cycleIndex: 2 }]);
    expect(layout.monthTicks.map((m) => m.label)).toEqual(['sept.', 'oct.', 'nov.']);
  });
});

// =============================================================================
// Accueil : tuile « Volume hebdo », assiduité, dernier record
// =============================================================================

function muscleVolume(muscle: string, mark: number | null, perWeek: number[]): MuscleCycleVolume {
  return {
    muscle,
    intention: mark === null ? null : MuscleIntention.DEVELOPPER,
    priorityRank: null,
    perWeek,
    mark,
    average: 0,
    averageStatus: 'non_travaille',
  };
}

function cycleVolumeOf(muscles: MuscleCycleVolume[], countedWeeks: number[] = [1, 2]): CycleVolume {
  return {
    cycleIndex: 1,
    weeks: [
      { week: 1, start: '2026-03-02', started: true },
      { week: 2, start: '2026-03-09', started: true },
    ],
    countedWeeks,
    muscles,
  };
}

describe('weekVolumeSummary (tuile « Volume hebdo »)', () => {
  it('une case par muscle suivi, de la plus remplie à la moins remplie', () => {
    const volume = cycleVolumeOf([
      muscleVolume('pectoraux', 10, [0, 4]),
      muscleVolume('dos_largeur', 10, [0, 10]),
      muscleVolume('quadriceps', 10, [0, 22]),
      muscleVolume('biceps', 6, [0, 0]),
      muscleVolume('mollets', null, [0, 8]),
    ]);
    expect(weekVolumeSummary(volume, 2)).toEqual({
      tracked: 4,
      reached: 2,
      cells: ['eleve', 'atteint', 'commence', 'rien'],
    });
  });

  it('se lit semaine par semaine', () => {
    const volume = cycleVolumeOf([muscleVolume('pectoraux', 10, [12, 0])]);
    expect(weekVolumeSummary(volume, 1).reached).toBe(1);
    expect(weekVolumeSummary(volume, 2).reached).toBe(0);
  });
});

describe('sessionsPerWeek (assiduité)', () => {
  it('séances du cycle ÷ semaines comptées dans sa moyenne', () => {
    const fbs = [
      ...Array.from({ length: 6 }, () => ({ cycle_index: 1 })),
      { cycle_index: 2 },
    ];
    expect(sessionsPerWeek(cycleVolumeOf([], [1, 2, 3]), fbs)).toBe(2);
  });
});

describe('lastRecord (tuile « Dernier record »)', () => {
  function session(date: string, sets: Array<{ exercise_id: string; reps: number }>): FeedbackRow {
    const fb = makeFb(date, []);
    return {
      ...fb,
      feedback: {
        ...fb.feedback,
        sets: sets.map(({ exercise_id, reps }) => ({
          exercise_id,
          reps_done: reps,
          load_kg: 50,
          rpe_perceived: 8,
        })),
      },
    };
  }

  it("aucun record tant qu'aucune séance n'en bat une autre", () => {
    const fbs = [session('2026-03-02', [{ exercise_id: 'bp', reps: 8 }])];
    expect(lastRecord(fbs, makeCatalog(), 75)).toBeNull();
  });

  it('le plus récent ; la première séance d’un exercice ne compte pas', () => {
    const fbs = [
      session('2026-03-02', [{ exercise_id: 'bp', reps: 6 }]),
      session('2026-03-09', [{ exercise_id: 'bp', reps: 10 }]),
      session('2026-03-12', [{ exercise_id: 'curl', reps: 12 }]),
    ];
    expect(lastRecord(fbs, makeCatalog(), 75)).toEqual({ exerciseId: 'bp', date: '2026-03-09' });
  });

  it('deux records le même jour : celui qui gagne le plus de reps', () => {
    const fbs = [
      session('2026-03-02', [
        { exercise_id: 'squat', reps: 6 },
        { exercise_id: 'bp', reps: 6 },
      ]),
      session('2026-03-09', [
        { exercise_id: 'squat', reps: 9 },
        { exercise_id: 'bp', reps: 11 },
      ]),
    ];
    expect(lastRecord(fbs, makeCatalog(), 75)?.exerciseId).toBe('bp');
  });

  it('deux records égaux le même jour : le premier exercice de la séance', () => {
    const fbs = [
      session('2026-03-02', [
        { exercise_id: 'squat', reps: 6 },
        { exercise_id: 'bp', reps: 6 },
      ]),
      session('2026-03-09', [
        { exercise_id: 'squat', reps: 10 },
        { exercise_id: 'bp', reps: 10 },
      ]),
    ];
    expect(lastRecord(fbs, makeCatalog(), 75)?.exerciseId).toBe('squat');
  });
});
