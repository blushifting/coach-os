/** Progrès › Statistiques : totaux et moyennes de tout l'entraînement. */

import { describe, expect, it } from 'vitest';

import { Catalog } from '@/engine/catalog';
import { addDaysToKey } from '@/engine/dates';
import type { SessionFeedback } from '@/engine/models';
import { countSessions, statistics } from '@/lib/statistics';

const catalog = new Catalog();
/** Un mardi. */
const TODAY = '2026-06-30';
const day = (ago: number) => addDaysToKey(TODAY, -ago);

/** Séance d'il y a `ago` jours : `[exercice, reps, effort]` par série. */
const session = (ago: number, ...sets: [string, number, number][]): SessionFeedback => ({
  seance_date: day(ago),
  week_in_cycle: 1,
  cycle_index: 1,
  rpe_target: 9,
  label: '',
  sets: sets.map(([exercise_id, reps_done, rpe_perceived]) => ({
    exercise_id,
    reps_done,
    rpe_perceived,
    load_kg: 20,
  })),
});
const measures = (exercise_id: string, ...list: [number, number][]) =>
  list.map(([ago, e1rm]) => ({ exercise_id, e1rm, date: day(ago) }));
const stats = (
  feedbacks: SessionFeedback[],
  period: 28 | 91 | null = null,
  date = TODAY,
  snapshots: ReturnType<typeof measures> = [],
) => statistics({ feedbacks, snapshots, catalog }, period, date);

const HISTORY = [
  session(34, ['bench_db', 12, 6], ['bench_db', 10, 8]),
  session(14, ['bench_db', 10, 10], ['bench_db', 8, 10], ['lat_pulldown', 12, 9]),
  session(7, ['lat_pulldown', 10, 9.5]),
];

describe('statistics', () => {
  it('sans séance, ou avant la première : rien', () => {
    expect(stats([])).toBeNull();
    expect(stats(HISTORY, null, day(35))).toBeNull();
  });

  it('totaux et moyennes depuis le début', () => {
    const s = stats(HISTORY)!;
    expect(s).toMatchObject({ from: day(34), totalSessions: 3, nextStep: 10 });
    expect(s.period).toMatchObject({
      sessions: 3,
      sets: 6,
      reps: 62,
      sessionsPerWeek: 0.6, // 3 séances en 35 jours
      setsPerSession: 2,
      biggestSession: 3,
      differentExercises: 2,
    });
    expect(s.period!.exercisesPerSession).toBeCloseTo(4 / 3);
    expect(s.period!.repsPerSet).toBeCloseTo(62 / 6);
    // 4, 2, 0, 0, 1 et 0,5.
    expect(s.period!.repsLeft).toBeCloseTo(7.5 / 6);
    expect(s.period!.topMuscle).toEqual({ muscle: 'pectoraux', sets: 4 });
  });

  it('sur 4 semaines : la période seule, mais le total reste depuis le début', () => {
    const s = stats(HISTORY, 28)!;
    expect(s).toMatchObject({ from: day(27), totalSessions: 3 });
    expect(s.period).toMatchObject({ sessions: 2, sets: 4, sessionsPerWeek: 0.5 });
    // En remontant, comme si l'on était ce jour-là.
    expect(stats(HISTORY, 28, day(20))).toMatchObject({ from: day(34), totalSessions: 1 });
  });

  it('une période sans séance n’a pas de moyenne', () => {
    const s = stats([session(60, ['bench_db', 10, 8])], 28)!;
    expect(s).toMatchObject({ totalSessions: 1, period: null });
  });

  it('première semaine : la moyenne porte sur 7 jours', () => {
    expect(stats([session(0, ['bench_db', 10, 8])])!.period!.sessionsPerWeek).toBe(1);
  });

  it('exercice préféré : à égalité le plus récent, jamais un exercice supprimé', () => {
    expect(stats(HISTORY)!.period!.favorite).toEqual({ exerciseId: 'lat_pulldown', sessions: 2 });
    const removed = [
      session(3, ['disparu', 10, 8]),
      session(2, ['disparu', 10, 8], ['bench_db', 10, 8]),
    ];
    expect(stats(removed)!.period!.favorite).toEqual({ exerciseId: 'bench_db', sessions: 1 });
    expect(stats([removed[0]!])!.period!.favorite).toBeNull();
  });

  it('jour le plus fréquent, aucun à égalité', () => {
    // Un mercredi et deux mardis.
    expect(stats(HISTORY)!.period).toMatchObject({
      weekdays: [0, 2, 1, 0, 0, 0, 0],
      topWeekday: 1,
    });
    expect(stats(HISTORY.slice(0, 2))!.period!.topWeekday).toBeNull();
  });

  it('paliers du total : 10, 25, 50, 100, puis tous les 100', () => {
    const next = (n: number) =>
      stats(Array.from({ length: n }, (_, i) => session(i, ['bench_db', 10, 8])))!.nextStep;
    expect([1, 10, 78, 100, 230].map(next)).toEqual([10, 25, 100, 200, 300]);
  });
});

describe('force globale', () => {
  const FEEDBACKS = [session(100, ['bench_db', 10, 8])];
  const force = (period: 28 | null, ...lists: ReturnType<typeof measures>[]) =>
    stats(FEEDBACKS, period, TODAY, lists.flat())!.force;

  it('la hausse du milieu, depuis la deuxième mesure de chaque exercice', () => {
    const bench = measures('bench_db', [90, 20], [80, 50], [40, 52], [2, 55]); // +10 %
    const pulldown = measures('lat_pulldown', [90, 60], [80, 60], [40, 61], [2, 63]); // +5 %
    const press = measures('pec_deck', [90, 90], [80, 100], [40, 150], [2, 200]); // +100 %
    expect(force(null, bench, pulldown, press)!.percent).toBeCloseTo(10);
    expect(force(null, bench, pulldown)).toMatchObject({ exercises: 2 });
    expect(force(null, bench, pulldown)!.percent).toBeCloseTo(7.5);
  });

  it('sur une période : depuis la dernière mesure d’avant ; une baisse se dit', () => {
    const bench = measures('bench_db', [90, 20], [80, 50], [40, 60], [2, 54]);
    expect(force(28, bench)!.percent).toBeCloseTo(-10);
  });

  it('moins de quatre séances mesurées, ou aucune sur la période : pas de chiffre', () => {
    expect(force(null, measures('bench_db', [90, 50], [80, 50], [2, 55]))).toBeNull();
    expect(force(28, measures('bench_db', [90, 50], [80, 50], [70, 55], [60, 56]))).toBeNull();
  });
});

describe('countSessions', () => {
  it('les 4 dernières semaines, aujourd’hui compris', () => {
    expect(countSessions([day(28), day(27), day(0), addDaysToKey(TODAY, 1)], TODAY)).toBe(2);
  });
});
