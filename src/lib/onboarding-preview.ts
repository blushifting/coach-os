/**
 * Helpers d'aperçu du récap d'onboarding.
 *
 * Calculs **en mémoire**, sans écriture DB/store : volume hebdo par muscle
 * (pondéré, pour les barres du récap), application de
 * variantes sur un template, delta musculaire d'un swap, estimation de durée
 * et détection de tensions. La construction du template lui-même se fait côté
 * OnboardingPage (squelette custom ou plan vide « à la main »).
 */

import type { Catalog } from '@/engine/catalog';
import type { PlannedExercise, WeeklyTemplate } from '@/engine/models';
import { sessionMinutes } from '@/engine/session-duration';

// =============================================================================
// Volume hebdo par muscle
// =============================================================================

/**
 * Séries **pondérées** par muscle sur le plan (Σ coef × base_sets sur
 * TOUS les muscles de l'exo, primaires + synergistes), pas seulement les
 * primaires. C'est l'unité des bandes de volume (`volumeMark`),
 * donc la base des barres du récap. Même logique que `sumMuscleSets` (progress).
 */
export function weightedWeeklyVolumeByMuscle(
  template: WeeklyTemplate,
  catalog: Catalog,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const day of template.days) {
    for (const planned of day.exercises) {
      if (!catalog.has(planned.exercise_id)) continue;
      const ex = catalog.get(planned.exercise_id);
      for (const [m, coef] of Object.entries(ex.muscles)) {
        if (coef <= 0) continue;
        out[m] = (out[m] ?? 0) + coef * planned.base_sets;
      }
    }
  }
  return out;
}

// =============================================================================
// Application des variantes choisies (en mémoire, sans muter l'original)
// =============================================================================

// =============================================================================
// Avertissement réequilibrage : muscles perdus / gagnés sur un swap
// =============================================================================

// =============================================================================
// Estimation durée séance + détection tensions
// =============================================================================

/** Seuil au-dessus duquel on alerte sur la durée d'une séance (minutes). */
export const SESSION_DURATION_WARN_MIN = 75;

/** Durée d'un jour de programme, avec la formule commune à toute l'app. */
export function estimateDayDurationMinutes(
  day: { readonly exercises: readonly Pick<PlannedExercise, 'exercise_id' | 'base_sets'>[] },
  catalog: Catalog,
): number {
  return sessionMinutes(
    day.exercises.map(({ exercise_id, base_sets }) => ({ exercise_id, sets: base_sets })),
    catalog,
  );
}

export interface ProgramTension {
  /** Durée estimée par jour (min). */
  readonly durationsMin: ReadonlyArray<number>;
  /** Durée moyenne (min) sur les jours non vides. */
  readonly avgMin: number;
  /** Durée max (min). */
  readonly maxMin: number;
  /** true si au moins un jour dépasse le seuil de warning. */
  readonly tooLong: boolean;
}

/**
 * Analyse le `WeeklyTemplate` pour estimer la charge horaire des séances.
 * Sert au Step5 à afficher la durée estimée + un bandeau d'arbitrage si une
 * séance dépasse le seuil (suggérer plus de séances, moins d'exos, etc.).
 */
export function analyzeProgramTension(
  template: WeeklyTemplate,
  catalog: Catalog,
): ProgramTension {
  const durationsMin = template.days.map((d) => estimateDayDurationMinutes(d, catalog));
  const nonEmpty = durationsMin.filter((d) => d > 0);
  const avgMin = nonEmpty.length === 0
    ? 0
    : nonEmpty.reduce((a, b) => a + b, 0) / nonEmpty.length;
  const maxMin = durationsMin.length === 0 ? 0 : Math.max(...durationsMin);
  const tooLong = maxMin > SESSION_DURATION_WARN_MIN;
  return { durationsMin, avgMin, maxMin, tooLong };
}
