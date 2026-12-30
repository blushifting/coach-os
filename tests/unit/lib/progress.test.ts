/**
 * Tests purs sur `src/lib/progress.ts` — sélecteurs de l'onglet Progrès.
 */

import { describe, expect, it } from 'vitest';
import {
  buildMusclesOf,
  classifyVolume,
  firstSessionDate,
  computeE1rmSeriesFromSnapshots,
  FORCE_GAP_DAYS,
  forceChartLayout,
  lastForceSeries,
  windowForceSeries,
  muscleLabel,
  volumeScale,
  rollingSets,
  volumeSummary,
  weeklyMark,
  weeklyVolume,
} from '@/lib/progress';
import { Catalog } from '@/engine/catalog';
import type { E1rmSnapshotRow, FeedbackRow } from '@/db/schema';
import type {
  Exercise,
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
// Volume sur 7 jours glissants
// =============================================================================

describe('rollingSets', () => {
  const musclesOf = buildMusclesOf(makeCatalog());
  const feedbacks = [
    makeFb('2026-05-04', [{ exercise_id: 'bp', n: 8 }]),
    makeFb('2026-05-07', [{ exercise_id: 'bp', n: 3 }]),
    makeFb('2026-05-12', [{ exercise_id: 'bp', n: 4 }]),
    makeFb('2026-05-14', [{ exercise_id: 'bp', n: 1 }]),
  ].map((r) => r.feedback);

  it('compte les 7 jours qui finissent ce jour-là, sans la suite', () => {
    expect(rollingSets(feedbacks, musclesOf, '2026-05-13').pectoraux).toBe(7);
    // Le 7 mai sort de la fenêtre le 14.
    expect(rollingSets(feedbacks, musclesOf, '2026-05-14').pectoraux).toBe(5);
    expect(rollingSets(feedbacks, musclesOf, '2026-05-13').triceps).toBe(3.5);
  });

  it('sur 28 jours', () => {
    expect(rollingSets(feedbacks, musclesOf, '2026-05-14', 28).pectoraux).toBe(16);
  });

  it('rien sans séance', () => {
    expect(rollingSets([], musclesOf, '2026-05-13')).toEqual({});
  });
});

describe('volumeSummary (tuile « Volume »)', () => {
  it('une case par muscle suivi, de la plus remplie à la moins remplie', () => {
    const goal = (muscle: string) => ({
      muscle,
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: 1,
    });
    const muscles = ['pectoraux', 'dos_largeur', 'quadriceps', 'biceps'];
    const state = makeState({
      volume_min: { pectoraux: 10, dos_largeur: 10, quadriceps: 10, biceps: 6, mollets: 10 },
      muscle_goals: Object.fromEntries(muscles.map((m) => [m, goal(m)])),
    });
    const sets = { pectoraux: 4, dos_largeur: 10, quadriceps: 22, mollets: 12 };
    expect(volumeSummary(state, sets)).toEqual({
      tracked: 4,
      reached: 2,
      cells: ['eleve', 'atteint', 'commence', 'rien'],
    });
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

describe('weeklyVolume (Progrès › Volume)', () => {
  const musclesOf = buildMusclesOf(makeCatalog());
  const bench = (date: string, n: number) =>
    makeFb(date, [{ exercise_id: 'bp', n }]).feedback;
  const at = (feedbacks: SessionFeedback[], date: string, period: 7 | 28) =>
    weeklyVolume(feedbacks, musclesOf, date, period, firstSessionDate(feedbacks));

  it('7 jours : les séries telles quelles, même avec un historique d’un jour', () => {
    const feedbacks = [bench('2026-05-04', 6)];
    expect(at(feedbacks, '2026-05-04', 7)).toEqual({
      from: '2026-04-28',
      sets: { pectoraux: 6, triceps: 3, deltos_lateraux: 3 },
    });
  });

  it('4 semaines : la moyenne par semaine sur 28 jours', () => {
    const feedbacks = [bench('2026-04-01', 40), bench('2026-05-04', 6), bench('2026-05-20', 10)];
    const { from, sets } = at(feedbacks, '2026-05-20', 28);
    expect(from).toBe('2026-04-23');
    expect(sets.pectoraux).toBe(4);
  });

  it('moins de 28 jours d’historique : sur les jours écoulés, 7 au moins', () => {
    const feedbacks = [bench('2026-05-04', 6), bench('2026-05-10', 6)];
    // Deux semaines pile.
    expect(at(feedbacks, '2026-05-17', 28)).toMatchObject({
      from: '2026-05-04',
      sets: { pectoraux: 6 },
    });
    // Trois jours : comptés comme une semaine, sans gonfler la moyenne.
    expect(at(feedbacks, '2026-05-06', 28)).toEqual(at(feedbacks, '2026-05-06', 7));
  });

  it('en remontant dans le temps, la suite ne compte pas', () => {
    const feedbacks = [bench('2026-05-10', 6), bench('2026-05-04', 5)];
    expect(firstSessionDate(feedbacks)).toBe('2026-05-04');
    expect(at(feedbacks, '2026-05-09', 7).sets.pectoraux).toBe(5);
  });

  it('sans séance : rien, sur 7 jours', () => {
    expect(at([], '2026-05-20', 28)).toEqual({ from: '2026-05-14', sets: {} });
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

  it('la variation en reps, sur la période gardée', () => {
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
  });

  it('trie chronologiquement et garde le dernier snapshot par date', () => {
    const snaps = [
      snap('2026-05-08', 'bp', 102),
      snap('2026-05-01', 'bp', 100),
      snap('2026-05-08', 'bp', 105), // même date, plus récent → fait foi
    ];
    const series = computeE1rmSeriesFromSnapshots(snaps, cat, [], 75);
    expect(series[0]!.points).toHaveLength(2);
    expect(series[0]!.points[0]).toEqual({ date: '2026-05-01', e1rm: 100 });
    expect(series[0]!.points[1]).toEqual({ date: '2026-05-08', e1rm: 105 });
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
  const statusAt = (n: number) => {
    const mark = weeklyMark(state, 'lombaires');
    const sets = rollingSets(
      [makeFb('2026-05-04', [{ exercise_id: 'hyperext', n }]).feedback],
      buildMusclesOf(catalog),
      '2026-05-06',
    );
    return { mark, status: classifyVolume(sets.lombaires ?? 0, mark) };
  };

  it('le repère annoncé est celui qui fait basculer la couleur', () => {
    expect(statusAt(2).mark).toBe(3);
    expect(statusAt(2).status).toBe('sous_repere');
    expect(statusAt(3).status).toBe('ok');
  });
});

// =============================================================================
// Courbe Force : fenêtre en temps, axe du temps
// =============================================================================

describe('courbe Force', () => {
  const cat = makeCatalog();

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

  it('axe du temps à l’échelle réelle, pauses repérées, mois placés', () => {
    const points = [{ date: '2026-09-01' }, { date: '2026-09-08' }, { date: '2026-10-13' }];
    const layout = forceChartLayout(points, '2026-08-14', '2026-11-13');
    expect(layout.xs[0]).toBeCloseTo(18 / 91, 5);
    expect(layout.xs[2]).toBeCloseTo(60 / 91, 5);
    // 35 jours entre le 8/09 et le 13/10 : au-delà du seuil, 5 semaines.
    expect(FORCE_GAP_DAYS).toBe(21);
    expect(layout.gaps).toEqual([{ index: 2, weeks: 5 }]);
    expect(layout.monthTicks.map((m) => m.label)).toEqual(['sept.', 'oct.', 'nov.']);
  });
});
