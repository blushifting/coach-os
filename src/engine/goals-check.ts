/**
 * Faut-il demander si les objectifs conviennent toujours ?
 *
 * Deux raisons, et une seule question à la fois :
 *   - un muscle toujours sauté : tous ses exercices ont été proposés trois fois de
 *     suite sans être faits, et l'app ne les propose plus qu'en facultatif ;
 *   - le temps : sur quatre semaines, un muscle reçoit moins de la moitié de son
 *     repère, alors que la personne vient.
 *
 * Référence : recherche/22_sans_cycles.md, §3. Module pur.
 */

import { daysBetween } from './cycle-week';
import type { Muscle } from './models';
import { targetsOf } from './session-order';
import {
  isKeeping,
  readPast,
  refusedExercises,
  setsFor,
  usualExercises,
  type RuleInput,
} from './session-rule';

/**
 * Fenêtre de la moyenne (aussi celle de Progrès › Volume), et délai avant une
 * première question sur le temps.
 */
export const PERIOD_DAYS = 28;
const MIN_SESSIONS = 4;
/** Part du repère sous laquelle on pose la question. */
const TOO_LOW = 0.5;

export interface GoalsQuestion {
  readonly reason: 'skipped' | 'time';
  /** Muscles concernés, dans l'ordre des muscles suivis. */
  readonly muscles: readonly Muscle[];
}

/** À poser le jour `today` avant sa séance, ou `null`. */
export function goalsQuestion(
  input: RuleInput,
  today: string,
): GoalsQuestion | null {
  const { state, catalog, decision } = input;
  const past = readPast(input.history, catalog, today);
  const first = past[0];
  if (first === undefined) return null;
  if (isKeeping(decision, today)) return null;

  const targets = targetsOf(state);
  const refused = refusedExercises(past, decision);
  const exercisesOf = usualExercises(input, past);
  const skipped = targets.filter(({ muscle }) => {
    const exercises = exercisesOf(muscle);
    return exercises.length > 0 && exercises.every((id) => refused.has(id));
  });
  if (skipped.length > 0) return { reason: 'skipped', muscles: skipped.map((t) => t.muscle) };

  // Une moyenne sur quatre semaines n'a de sens que si ces objectifs les ont toutes vues.
  const since = decision !== null && decision.date > first.date ? decision.date : first.date;
  if (daysBetween(since, today) < PERIOD_DAYS) return null;
  // La question se pose avant la séance du jour : on regarde les 28 jours d'avant.
  const period = past.filter(
    ({ date }) => date < today && daysBetween(date, today) <= PERIOD_DAYS,
  );
  if (period.length < MIN_SESSIONS) return null;
  const done = period.flatMap((s) => s.done);
  const low = targets.filter(
    ({ muscle, mark }) => setsFor(muscle, done, catalog) / (PERIOD_DAYS / 7) < TOO_LOW * mark,
  );
  return low.length > 0 ? { reason: 'time', muscles: low.map((t) => t.muscle) } : null;
}
