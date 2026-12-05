/**
 * Indication de la fin de l'onboarding (mode Kotsh) : combien de séances par
 * semaine compter, et combien de temps chacune.
 *
 * Le nombre vient de `estimateWeek` ; c'est aussi le rythme que la règle suppose
 * la première semaine. La durée est la moyenne des séances d'une première semaine
 * simulée, où chaque séance proposée serait faite telle quelle. Rien n'est
 * enregistré : l'indication se recalcule.
 */

import type { Catalog } from '@/engine/catalog';
import { addDaysToKey } from '@/engine/cycle-week';
import {
  estimateWeek,
  proposeSession,
  type DoneSession,
  type FillState,
} from '@/engine/session-fill';
import { estimateDayDurationMinutes } from '@/lib/onboarding-preview';

export interface StartingWeek {
  readonly sessions: number;
  /** Durée moyenne d'une séance, arrondie à 5 minutes. */
  readonly minutes: number;
}

/** Une date quelconque : sans historique, seule la suite des jours compte. */
const START = '2000-01-03';

export function estimateStartingWeek(state: FillState, catalog: Catalog): StartingWeek {
  const { sessions } = estimateWeek(state, catalog);
  const history: DoneSession[] = [];
  const durations: number[] = [];
  // Des jours espacés comme on s'entraîne : un jour sur deux jusqu'à 3 séances.
  const gap = sessions <= 3 ? 2 : 1;
  for (let i = 0; i < sessions; i++) {
    const date = addDaysToKey(START, Math.min(6, i * gap));
    const p = proposeSession({ state, catalog, history, cycleStart: START }, date);
    if (p.exercises.length > 0) {
      durations.push(
        estimateDayDurationMinutes(
          { exercises: p.exercises.map((e) => ({ exercise_id: e.exercise_id, base_sets: e.sets })) },
          catalog,
        ),
      );
    }
    history.push({
      seance_date: date,
      sets: p.exercises.flatMap((e) =>
        Array.from({ length: e.sets }, () => ({ exercise_id: e.exercise_id })),
      ),
    });
  }
  const mean = durations.reduce((a, b) => a + b, 0) / Math.max(1, durations.length);
  return { sessions, minutes: Math.round(mean / 5) * 5 };
}
