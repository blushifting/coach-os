/**
 * Progrès › Statistiques : tout l'entraînement en quelques totaux et moyennes, sur
 * une période qui finit un jour donné. Ni par muscle ni par exercice : Volume et
 * Force s'en chargent. Module pur.
 */

import type { Catalog } from '@/engine/catalog';
import { addDaysToKey, daysBetween, weekdayIndex } from '@/engine/dates';
import { PERIOD_DAYS } from '@/engine/goals-check';
import type { SessionFeedback } from '@/engine/models';
import { measuresByExercise, MIN_MEASURES, type Snapshots } from '@/lib/best-progress';
import { buildMusclesOf, firstSessionDate, FORCE_WINDOW_DAYS, sumMuscleSets } from '@/lib/progress';

/** En jours ; `null` : depuis la première séance. */
export type StatsPeriod = typeof PERIOD_DAYS | typeof FORCE_WINDOW_DAYS | null;
export const STATS_PERIODS: readonly StatsPeriod[] = [PERIOD_DAYS, FORCE_WINDOW_DAYS, null];

/** « 4+ » : au-delà, personne ne sait dire combien il en restait. */
const MAX_REPS_LEFT = 4;
/** Paliers du total de séances ; ensuite, un tous les 100. */
const FIRST_STEPS = [10, 25, 50, 100];

export interface GlobalForce {
  /** Hausse du Plafond de l'exercice du milieu, en pourcentage. */
  readonly percent: number;
  /** Nombre d'exercices comparés. */
  readonly exercises: number;
}

export interface PeriodStats {
  readonly sessions: number;
  readonly sets: number;
  readonly reps: number;
  readonly sessionsPerWeek: number;
  readonly setsPerSession: number;
  readonly exercisesPerSession: number;
  readonly repsPerSet: number;
  /** Reps encore possibles à la fin d'une série, en moyenne : de 0 à 4. */
  readonly repsLeft: number;
  /** Séances par jour de la semaine, lundi d'abord. */
  readonly weekdays: readonly number[];
  /** Le jour le plus fréquent, `null` à égalité. */
  readonly topWeekday: number | null;
  readonly differentExercises: number;
  readonly favorite: { readonly exerciseId: string; readonly sessions: number } | null;
  readonly topMuscle: { readonly muscle: string; readonly sets: number } | null;
  readonly biggestSession: number;
}

export interface Statistics {
  /** Premier jour compté, `YYYY-MM-DD`. */
  readonly from: string;
  /** Séances depuis le début, quelle que soit la période. */
  readonly totalSessions: number;
  /** Prochain palier du total. */
  readonly nextStep: number;
  /** `null` : aucun exercice à comparer sur la période. */
  readonly force: GlobalForce | null;
  /** `null` : aucune séance sur la période. */
  readonly period: PeriodStats | null;
}

export interface StatisticsSources {
  readonly feedbacks: readonly SessionFeedback[];
  readonly snapshots: Snapshots;
  readonly catalog: Catalog;
}

/** Séances des `days` jours qui finissent le jour `date`, inclus. */
export function countSessions(
  doneDates: Iterable<string>,
  date: string,
  days: number = PERIOD_DAYS,
): number {
  const from = addDaysToKey(date, 1 - days);
  return [...doneDates].filter((d) => d >= from && d <= date).length;
}

/** `null` sans séance jusqu'au jour `date`. */
export function statistics(
  { feedbacks, snapshots, catalog }: StatisticsSources,
  period: StatsPeriod,
  date: string,
): Statistics | null {
  const past = feedbacks.filter((f) => f.seance_date <= date);
  const first = firstSessionDate(past);
  if (first === null) return null;
  const start = period === null ? first : addDaysToKey(date, 1 - period);
  const from = start > first ? start : first;
  const totalSessions = new Set(past.map((f) => f.seance_date)).size;
  return {
    from,
    totalSessions,
    nextStep:
      FIRST_STEPS.find((step) => step > totalSessions) ??
      (Math.floor(totalSessions / 100) + 1) * 100,
    force: globalForce(snapshots, catalog, from, date),
    period: periodStats(
      past.filter((f) => f.seance_date >= from),
      catalog,
      // Moins d'une semaine d'historique : une séance faite n'en fait pas sept par semaine.
      Math.max(7, daysBetween(from, date) + 1),
    ),
  };
}

function periodStats(
  feedbacks: readonly SessionFeedback[],
  catalog: Catalog,
  days: number,
): PeriodStats | null {
  const sets = feedbacks.flatMap((f) => f.sets);
  if (sets.length === 0) return null;

  // Par jour : la date de chaque série, et les exercices de chaque séance.
  const byDay = new Map<string, { sets: number; exercises: Set<string> }>();
  for (const f of feedbacks) {
    const day = byDay.get(f.seance_date) ?? { sets: 0, exercises: new Set<string>() };
    day.sets += f.sets.length;
    for (const s of f.sets) day.exercises.add(s.exercise_id);
    byDay.set(f.seance_date, day);
  }
  const sessions = byDay.size;
  const weekdays = Array.from({ length: 7 }, () => 0);
  const done = new Map<string, { sessions: number; last: string }>();
  let biggestSession = 0;
  let exercisesDone = 0;
  for (const [date, day] of byDay) {
    weekdays[weekdayIndex(date)]! += 1;
    biggestSession = Math.max(biggestSession, day.sets);
    exercisesDone += day.exercises.size;
    for (const id of day.exercises) {
      const known = done.get(id);
      done.set(id, {
        sessions: (known?.sessions ?? 0) + 1,
        last: known !== undefined && known.last > date ? known.last : date,
      });
    }
  }
  const most = Math.max(...weekdays);
  // À égalité, l'exercice fait le plus récemment. Un exercice supprimé n'a plus de nom.
  const [favorite] = [...done]
    .filter(([id]) => catalog.has(id))
    .sort(([, a], [, b]) => b.sessions - a.sessions || b.last.localeCompare(a.last));
  const [topMuscle] = Object.entries(sumMuscleSets(feedbacks, buildMusclesOf(catalog))).sort(
    ([, a], [, b]) => b - a,
  );
  const reps = sets.reduce((n, s) => n + s.reps_done, 0);
  const repsLeft = sets.reduce((n, s) => n + Math.min(MAX_REPS_LEFT, 10 - s.rpe_perceived), 0);
  return {
    sessions,
    sets: sets.length,
    reps,
    sessionsPerWeek: (sessions * 7) / days,
    setsPerSession: sets.length / sessions,
    exercisesPerSession: exercisesDone / sessions,
    repsPerSet: reps / sets.length,
    repsLeft: repsLeft / sets.length,
    weekdays,
    topWeekday: weekdays.filter((n) => n === most).length === 1 ? weekdays.indexOf(most) : null,
    differentExercises: done.size,
    favorite:
      favorite === undefined ? null : { exerciseId: favorite[0], sessions: favorite[1].sessions },
    topMuscle: topMuscle === undefined ? null : { muscle: topMuscle[0], sets: topMuscle[1] },
    biggestSession,
  };
}

/**
 * La hausse du milieu : un exercice neuf, qui monte vite, ne change pas le chiffre.
 * Mêmes départs que « Meilleur progrès » : la dernière mesure d'avant la période, à
 * défaut la deuxième, et quatre séances mesurées au moins.
 */
function globalForce(
  snapshots: Snapshots,
  catalog: Catalog,
  from: string,
  date: string,
): GlobalForce | null {
  const gains: number[] = [];
  for (const measures of measuresByExercise(snapshots, catalog, date).values()) {
    if (measures.length < MIN_MEASURES) continue;
    const last = measures.at(-1)!;
    const before = measures.filter((m) => m.date < from).at(-1) ?? measures[1]!;
    if (last.date < from || last.date <= before.date) continue;
    gains.push((last.plafond / before.plafond - 1) * 100);
  }
  if (gains.length === 0) return null;
  gains.sort((a, b) => a - b);
  const middle = gains.length / 2;
  const percent =
    gains.length % 2 === 1 ? gains[Math.floor(middle)]! : (gains[middle - 1]! + gains[middle]!) / 2;
  return { percent, exercises: gains.length };
}
