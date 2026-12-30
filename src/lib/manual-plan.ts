/**
 * Plans « à la main ».
 *
 * Mode où l'utilisateur construit son programme lui-même : une grille de N
 * séances VIDES (N = séances/sem), non typées (jours nus, aucun focus muscle
 * suggéré), qu'il remplit à l'onboarding (`ProgramBuilder`),
 * guidé par les jauges de volume. Aucun passage par le moteur de génération.
 */

import {
  makeWeeklyTemplate,
  type DayTemplate,
  type WeeklyTemplate,
} from '@/engine/models';

/** Labels de rotation des jours nus (A, B, C, …). */
const DAY_LETTERS = 'ABCDEFGH';

/**
 * Construit un plan VIDE de `sessionsPerWeek` séances : jours nus labellisés
 * A/B/C…, sans focus muscle ni exercice. L'utilisateur le remplit ensuite.
 * Le plan est posé tel quel via `setCurrentCyclePlan`.
 */
export function buildEmptyManualPlan(
  sessionsPerWeek: number,
  cycleIndex = 1,
): WeeklyTemplate {
  const count = Math.max(
    1,
    Math.min(DAY_LETTERS.length, Math.round(sessionsPerWeek)),
  );
  const days: DayTemplate[] = Array.from({ length: count }, (_, i) => ({
    day_index: i,
    label: DAY_LETTERS[i]!,
    target_muscles_focus: [],
    exercises: [],
  }));
  return makeWeeklyTemplate({
    cycle_index: cycleIndex,
    rationale: 'Programme construit à la main.',
    days,
  });
}

/** Le même programme avec `sessionsPerWeek` séances : les premières restent, les nouvelles sont vides. */
export function resizeManualPlan(plan: WeeklyTemplate | null, sessionsPerWeek: number): WeeklyTemplate {
  const empty = buildEmptyManualPlan(sessionsPerWeek);
  if (plan === null) return empty;
  return { ...plan, days: empty.days.map((day, i) => plan.days[i] ?? day) };
}
