/** Outils des tests de la règle qui compose les séances. */

import { addDaysToKey } from '@/engine/cycle-week';
import { makeMuscleGoal, MuscleIntention, type Muscle } from '@/engine/models';
import type { Catalog } from '@/engine/catalog';
import {
  composeSession,
  setsFor,
  type ComposedSession,
  type GoalsDecision,
  type PastSession,
  type RuleState,
} from '@/engine/session-rule';
import { initialGrowthThresholds } from '@/engine/volume';

/** Un lundi. */
export const START = '2026-01-05';
export const day = (n: number) => addDaysToKey(START, n);

export function ruleState(
  develop: readonly Muscle[],
  maintain: readonly Muscle[] = [],
  favorites: readonly string[] = [],
): RuleState {
  const goals = [
    ...develop.map((muscle) => makeMuscleGoal({ muscle, intention: MuscleIntention.DEVELOPPER })),
    ...maintain.map((muscle) => makeMuscleGoal({ muscle, intention: MuscleIntention.ENTRETENIR })),
  ];
  return {
    muscle_goals: Object.fromEntries(goals.map((g) => [g.muscle, g])),
    volume_min: initialGrowthThresholds(),
    favorite_exercise_ids: [...favorites],
  };
}

/** La sélection « full-body » de l'onboarding, avec les exercices par défaut. */
export const FULL_BODY = ruleState(
  ['pectoraux', 'dos_largeur', 'quadriceps'],
  ['ischios', 'deltos_lateraux', 'deltos_posterieurs', 'abdos'],
  [
    'chest_press_machine',
    'lat_pulldown',
    'leg_press_45',
    'leg_curl_seated',
    'db_lateral_raise',
    'reverse_pec_deck',
    'crunch_floor',
  ],
);

/** Les jours `days` où tout est fait comme proposé, sauf les exercices de `skip`. */
export function follow(
  state: RuleState,
  catalog: Catalog,
  days: readonly number[],
  {
    minutes = 60,
    skip = [],
    history = [],
    decision = null,
  }: {
    minutes?: number;
    skip?: readonly string[];
    history?: readonly PastSession[];
    decision?: GoalsDecision | null;
  } = {},
): PastSession[] {
  const past = [...history];
  for (const n of days) {
    const session = composeSession({ state, catalog, history: past, decision }, day(n), minutes);
    past.push(asDone(session, day(n), minutes, skip));
  }
  return past;
}

export function asDone(
  { exercises }: ComposedSession,
  date: string,
  minutes: number,
  skip: readonly string[] = [],
): PastSession {
  return {
    date,
    proposed: exercises.map((x) => x.exercise_id),
    done: exercises.filter((x) => !skip.includes(x.exercise_id)),
    minutes,
  };
}

export function totalSets(sessions: readonly PastSession[], muscle: Muscle, catalog: Catalog) {
  return setsFor(
    muscle,
    sessions.flatMap((s) => s.done),
    catalog,
  );
}

/** Jours d'entraînement sur plusieurs semaines : `weekly([0, 2, 4], 3)`. */
export function weekly(days: readonly number[], weeks: number, from = 0): number[] {
  return Array.from({ length: weeks }, (_, w) => days.map((d) => (from + w) * 7 + d)).flat();
}
