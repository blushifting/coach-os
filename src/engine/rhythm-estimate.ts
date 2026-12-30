/**
 * Combien de séances, et de quelle durée, pour remplir ses objectifs.
 *
 * On fait tourner la règle six semaines à 2, 3, 4 et 5 séances par semaine, en
 * supposant chaque séance faite telle quelle. Pour chaque rythme, on garde la
 * plus petite durée qui suffit. Rien n'est enregistré : cela se recalcule.
 *
 * Référence : recherche/22_sans_cycles.md, §3, et la maquette du bloc M.
 */

import type { Catalog } from './catalog';
import { addDaysToKey } from './cycle-week';
import { targetsOf } from './session-order';
import {
  composeSession,
  SESSION_MINUTES,
  setsFor,
  type PastSession,
  type RuleState,
} from './session-rule';

export interface Rhythm {
  readonly sessions: number;
  readonly minutes: number;
}

/** Jours d'entraînement de la semaine, espacés comme on le fait d'habitude. */
const TRAINING_DAYS: Readonly<Record<number, readonly number[]>> = {
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 5],
  5: [0, 1, 2, 4, 5],
};
const WEEKS = 6;
/** Les deux premières semaines, le temps que les séances se mettent en place, ne comptent pas. */
const WARMUP_WEEKS = 2;
/** Un muscle qui reçoit 90 % de son repère en moyenne est servi. */
const ENOUGH = 0.9;
/** Au-delà d'une heure, une durée n'est montrée que si rien de plus court ne suffit. */
const LONG_SESSION = 60;
const MAX_RHYTHMS = 2;

/** Une date quelconque : seule la suite des jours compte. */
const START = '2000-01-03';

/**
 * Séries reçues par semaine, muscle par muscle, une fois le rythme installé.
 * Dans l'ordre des muscles suivis (`targetsOf`).
 */
export function weeklySetsAt(state: RuleState, catalog: Catalog, rhythm: Rhythm): number[] {
  const history: PastSession[] = [];
  for (let week = 0; week < WEEKS; week++) {
    for (const day of TRAINING_DAYS[rhythm.sessions]!) {
      const date = addDaysToKey(START, week * 7 + day);
      const { exercises } = composeSession(
        { state, catalog, history, decision: null },
        date,
        rhythm.minutes,
      );
      history.push({
        date,
        proposed: exercises.map((x) => x.exercise_id),
        done: exercises,
        minutes: rhythm.minutes,
      });
    }
  }
  const settled = addDaysToKey(START, WARMUP_WEEKS * 7);
  const done = history.filter(({ date }) => date >= settled).flatMap((s) => s.done);
  return targetsOf(state).map(
    ({ muscle }) => setsFor(muscle, done, catalog) / (WEEKS - WARMUP_WEEKS),
  );
}

/**
 * Un ou deux rythmes à proposer, le moins de séances d'abord ; vide si même cinq
 * séances de 90 minutes ne suffisent pas. Seuls les muscles à développer
 * comptent, sauf s'il n'y en a aucun.
 */
export function estimateRhythms(state: RuleState, catalog: Catalog): Rhythm[] {
  const targets = targetsOf(state);
  if (targets.length === 0) return [];
  const onlyMaintain = !targets.some((t) => t.develop);

  const rhythms: Rhythm[] = [];
  for (const sessions of Object.keys(TRAINING_DAYS).map(Number)) {
    // Une séance de plus par semaine n'a d'intérêt que si elle raccourcit les séances.
    const shorter = SESSION_MINUTES.filter((m) => m < (rhythms.at(-1)?.minutes ?? Infinity));
    const minutes = shorter.find((m) => {
      const sets = weeklySetsAt(state, catalog, { sessions, minutes: m });
      return targets.every((t, i) => !(t.develop || onlyMaintain) || sets[i]! >= ENOUGH * t.mark);
    });
    if (minutes !== undefined) rhythms.push({ sessions, minutes });
  }
  const short = rhythms.filter((r) => r.minutes <= LONG_SESSION);
  return (short.length > 0 ? short : rhythms).slice(0, MAX_RHYTHMS);
}
