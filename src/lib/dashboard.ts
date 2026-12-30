/** Dates locales et fin de cycle. Module pur. */

import type { UserState, WeeklyTemplate } from '@/engine/models';
import { CYCLE_WEEKS } from '@/engine/cycle-week';
import type { CycleRow, FeedbackRow } from '@/db/schema';

// =============================================================================
// Helpers date (purs, sans dépendance externe)
// =============================================================================

/** YYYY-MM-DD à partir d'une `Date` locale. */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse YYYY-MM-DD vers Date locale (minuit). */
export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function plannedSessionsForCycle(plan: WeeklyTemplate | null): number {
  if (plan === null) return 0;
  return plan.days.length * CYCLE_WEEKS;
}

// =============================================================================
// État de fin de cycle
// =============================================================================

/**
 * Le cycle est considéré "terminé" — donc le bilan proposé — dans deux cas :
 *   1. **Par le travail** : toutes ses séances ont un feedback (celui qui finit
 *      en avance). Seulement avec un programme (mode programme) : en mode Kotsh,
 *      il n'y a pas de nombre de séances prévu.
 *   2. **Par la date** : la fin de cycle (`start_date + 35 j`) est dépassée ET
 *      le cycle a démarré (≥1 séance faite). Sans cette 2ᵉ porte, rater UNE
 *      séance laissait l'utilisateur coincé en semaine 5 sans jamais atteindre
 *      le bilan (Conv A, plan 11). Le garde "cycle démarré" évite de proposer
 *      un bilan vide, cohérent avec `tickWeekIfNeeded` qui n'avance pas tant
 *      qu'aucune séance n'est faite.
 */
export function isCycleFinished(
  state: Pick<UserState, 'cycle_index' | 'current_cycle_plan' | 'build_mode'>,
  feedbacks: ReadonlyArray<Pick<FeedbackRow, 'cycle_index' | 'feedback'>>,
  cycles: ReadonlyArray<Pick<CycleRow, 'cycle_index' | 'start_date'>>,
  now: Date,
): boolean {
  // Un compte en mode Kotsh garde l'ancien programme (relu par la 2.5.6) : il ne compte pas.
  const planned =
    state.build_mode === 'manual' ? plannedSessionsForCycle(state.current_cycle_plan) : 0;
  const done = feedbacks.filter(
    (f) => f.cycle_index === state.cycle_index,
  ).length;
  // Porte 1 — toutes les séances faites.
  if (planned > 0 && done >= planned) return true;
  // Porte 2 — date de fin dépassée, cycle démarré.
  if (done === 0) return false;
  const cycle = cycles.find((c) => c.cycle_index === state.cycle_index);
  if (cycle === undefined) return false;
  const cycleEnd = dateKey(
    addDays(parseDateKey(cycle.start_date), CYCLE_WEEKS * 7 - 1),
  );
  return dateKey(now) > cycleEnd;
}
