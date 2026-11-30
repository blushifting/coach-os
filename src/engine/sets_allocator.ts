/**
 * Sets allocator — refonte « plan de volume » (recherche/09b).
 *
 * Les séries ne sont plus « allouées » par un bump glouton après coup : elles
 * sont le **produit direct** du plan de volume, déjà posées sur chaque case
 * (`cell.planned_sets`) par `buildSkeleton`. Ce module ne fait plus que
 * convertir un squelette REMPLI (chaque case a son `chosen_exercise_id`) en
 * `DayTemplate[]`, en lisant les séries planifiées. Seule retouche : un muscle à
 * entretenir resté sous son plancher affiché reçoit les séries qui manquent
 * (`topUpMaintenance`).
 *
 * Supprimés (09b) : init 3 + bump vers V_cible, `reduceJunkVolume`, contraintes
 * durée/plafond (le volume est borné par les objectifs eux-mêmes).
 */

import type {
  DayTemplate,
  PlannedExercise,
  SkeletonTemplate,
  UserState,
} from './models';
import {
  MuscleIntention,
  ProgressionRule,
  makePlannedExercise,
} from './models';
import type { Catalog } from './catalog';
import {
  displayMark,
  effectiveCycleTargetVolume,
  SETS_EPSILON,
  volumeMark,
} from './volume';
import { cycleSetProgression } from './cycle_planner';
import { buildSessionLabel } from './skeleton_builder';

/** Bornes dures séries/exo (rappel, alignées sur volume.ts). */
export const MIN_SETS_PER_EXERCISE = 3;
export const MAX_SETS_PER_EXERCISE = 5;

export interface AllocateSetsResult {
  days: DayTemplate[];
  warnings: string[];
  /** Volume hebdo réalisé par muscle (séries pondérées) après remplissage. */
  realized_volume: Record<string, number>;
  /** Muscles prio dont la cible n'est pas atteinte. */
  undershoot_muscles: string[];
}

/** Exercice retenu pour une séance, avant la mise en forme du programme. */
interface AllocatedExercise {
  readonly exercise_id: string;
  sets: number;
}

/**
 * Le plan vise le plancher exact (3,2), mais l'écran l'affiche et le teste
 * arrondi au supérieur (4) : un exercice de 3 séries laissait le muscle en
 * dessous. On ajoute une série à la fois à un exercice qui le travaille en
 * principal (celui qui en a le moins), sans dépasser le maximum par exercice et
 * sans ajouter d'exercice. Met à jour `days` et `realized`.
 */
function topUpMaintenance(
  days: ReadonlyArray<ReadonlyArray<AllocatedExercise>>,
  realized: Record<string, number>,
  state: UserState,
  catalog: Catalog,
): void {
  for (const [muscle, goal] of Object.entries(state.muscle_goals)) {
    if (goal.intention !== MuscleIntention.ENTRETENIR) continue;
    const mark = displayMark(volumeMark(state, muscle));
    if (mark === null) continue;
    while ((realized[muscle] ?? 0) < mark - SETS_EPSILON) {
      const slot = days
        .flat()
        .filter(
          (e) =>
            e.sets < MAX_SETS_PER_EXERCISE &&
            (catalog.get(e.exercise_id).muscles[muscle] ?? 0) >= 1,
        )
        .sort((a, b) => a.sets - b.sets)[0];
      if (slot === undefined) break;
      slot.sets += 1;
      for (const [m, coef] of Object.entries(catalog.get(slot.exercise_id).muscles)) {
        realized[m] = (realized[m] ?? 0) + coef;
      }
    }
  }
}

/**
 * Convertit le squelette rempli en `DayTemplate[]`. Chaque case remplie devient
 * un `PlannedExercise` dont `base_sets` = `cell.planned_sets` (borné 3-5), plus
 * les séries de `topUpMaintenance`.
 */
export function allocateSets(
  skeleton: SkeletonTemplate,
  state: UserState,
  catalog: Catalog,
): AllocateSetsResult {
  const warnings: string[] = [];
  const realized: Record<string, number> = {};

  const allocated: AllocatedExercise[][] = skeleton.days.map((sd) => {
    const exercises: AllocatedExercise[] = [];
    for (const cell of sd.cells) {
      if (cell.chosen_exercise_id === null) {
        warnings.push(
          `${sd.split_label}: case ${cell.pattern}/${cell.primary_muscle} non remplie`,
        );
        continue;
      }
      if (!catalog.has(cell.chosen_exercise_id)) {
        warnings.push(
          `${sd.split_label}: exo inconnu ${cell.chosen_exercise_id} ignoré`,
        );
        continue;
      }
      const sets = Math.max(
        MIN_SETS_PER_EXERCISE,
        Math.min(MAX_SETS_PER_EXERCISE, cell.planned_sets ?? MIN_SETS_PER_EXERCISE),
      );
      exercises.push({ exercise_id: cell.chosen_exercise_id, sets });
      const ex = catalog.get(cell.chosen_exercise_id);
      for (const [muscle, coef] of Object.entries(ex.muscles)) {
        realized[muscle] = (realized[muscle] ?? 0) + sets * coef;
      }
    }
    return exercises;
  });

  topUpMaintenance(allocated, realized, state, catalog);

  const days: DayTemplate[] = skeleton.days.map((sd, i) => ({
    day_index: sd.day_index,
    label: buildSessionLabel(sd),
    target_muscles_focus: [...sd.focus_muscles],
    exercises: allocated[i]!.map(
      ({ exercise_id, sets }): PlannedExercise =>
        makePlannedExercise({
          exercise_id,
          base_sets: sets,
          progression: cycleSetProgression(sets),
          progression_rule: ProgressionRule.ISRAETEL_VOLUME,
        }),
    ),
  }));

  // Diagnostic : muscles prio sous leur cible.
  const undershoot: string[] = [];
  for (const [muscle, goal] of Object.entries(state.muscle_goals)) {
    if (goal.intention !== MuscleIntention.DEVELOPPER) continue;
    const target = effectiveCycleTargetVolume(state, muscle);
    const got = realized[muscle] ?? 0;
    if (target > 0 && got < target - 0.5) {
      undershoot.push(muscle);
      warnings.push(
        `${muscle}: ${got.toFixed(1)} séries vs cible ${target.toFixed(1)}. ` +
          `Envisage +1 séance ou une prio de plus.`,
      );
    }
  }

  return {
    days,
    warnings,
    realized_volume: realized,
    undershoot_muscles: undershoot,
  };
}
