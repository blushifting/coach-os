/**
 * Fusion des exercices équivalents d'un programme (mode « Je construis mon
 * programme ») : deux cases d'une même séance qui désignent le même mouvement
 * n'en font plus qu'une, séries additionnées.
 */

import type { Catalog } from './catalog';
import type { DayTemplate, Exercise, PlannedExercise, WeeklyTemplate } from './models';
import { exercisePrimaires } from './models';
import { MAX_SETS_PER_EXERCISE_PER_SESSION } from './volume';

/**
 * Clé d'équivalence pour la fusion d'exos après choix de variantes.
 * Deux exos sont équivalents s'ils partagent :
 *  - le même `pattern` (mouvement de base)
 *  - les mêmes muscles primaires (coef ≥ 1.0), set comparé par contenu
 *  - le même `charge` type (DUMBBELL vs BARBELL etc. restent distincts)
 *
 * Validé par Azur — strict pour éviter des fusions douteuses
 * (bench barre vs haltère restent séparés car charge différente).
 */
function equivalenceKey(ex: Exercise): string {
  const primaries = exercisePrimaires(ex).slice().sort().join(',');
  return `${ex.pattern}|${primaries}|${ex.charge}`;
}

/**
 * Fusionne dans un jour les exos équivalents (cf. `equivalenceKey`) en
 * additionnant leurs `base_sets`. Le 1er exo rencontré sert d'ancre
 * (conserve son `exercise_id`, `role`, `intensity_scheme`, `progression_rule`).
 *
 * Cas typique : en construisant son programme, deux cases d'une même séance
 * pointent vers le même exercice ou vers deux exercices équivalents.
 *
 * Cap : la somme de `base_sets` est cappée au plafond DUR par-exo (`MAX_SETS_PER_EXERCISE_PER_SESSION` = 5) — la fusion
 * produit UN exercice, qui doit respecter la règle 3-5.
 */
export function mergeEquivalentExercises(
  day: DayTemplate,
  catalog: Catalog,
): DayTemplate {
  const byKey = new Map<string, number>(); // key → index dans `exercises`
  const merged: PlannedExercise[] = [];
  for (const planned of day.exercises) {
    if (!catalog.has(planned.exercise_id)) {
      merged.push(planned);
      continue;
    }
    const ex = catalog.get(planned.exercise_id);
    const key = equivalenceKey(ex);
    const existingIdx = byKey.get(key);
    if (existingIdx === undefined) {
      byKey.set(key, merged.length);
      merged.push(planned);
      continue;
    }
    const existing = merged[existingIdx]!;
    const cap = MAX_SETS_PER_EXERCISE_PER_SESSION;
    const fusedSets = Math.min(cap, existing.base_sets + planned.base_sets);
    merged[existingIdx] = {
      ...existing,
      base_sets: fusedSets,
      role: existing.role ?? planned.role,
      intensity_scheme: existing.intensity_scheme ?? planned.intensity_scheme,
      progression_rule: existing.progression_rule ?? planned.progression_rule,
    };
  }
  return { ...day, exercises: merged };
}

/**
 * Variante WeeklyTemplate : applique `mergeEquivalentExercises` à chaque jour.
 * Mute le `WeeklyTemplate` (remplace `days` par les jours fusionnés).
 */
export function mergeEquivalentExercisesInPlan(
  weekly: WeeklyTemplate,
  catalog: Catalog,
): void {
  weekly.days = weekly.days.map((d) => mergeEquivalentExercises(d, catalog));
}
