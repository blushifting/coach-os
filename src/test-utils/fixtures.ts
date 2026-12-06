/**
 * Fixtures partagées par les tests Conv #3.
 * Fabrique des `Profile` et `MuscleGoal` minimalistes pour bootstrap moteur.
 */

import {
  Level,
  MuscleIntention,
  makeMuscleGoal,
  makePlannedExercise,
  makeProfile,
  makeWeeklyTemplate,
  type MuscleGoal,
  type Profile,
  type WeeklyTemplate,
} from '@/engine/models';

/** Équipement complet (codes du catalogue exercises.json). */
export const EQUIP_FULL: ReadonlySet<string> = new Set([
  'bb_oly', 'db', 'bench_flat', 'bench_incl', 'bench_decl', 'rack', 'pull_bar',
  'dip_bar', 'cable_low', 'cable_high', 'cable_double', 'lat_pulldown',
  'seated_row', 'chest_press', 'pec_deck', 'leg_press', 'hack_squat', 'smith',
  'leg_curl_lying', 'leg_curl_seated', 'leg_extension', 'glute_machine',
  'calf_standing', 'calf_seated', 'lateral_machine', 'preacher',
  'back_extension', 'ab_wheel', 'assisted_pullup', 'reverse_hyper', 'glute_ham',
]);

export function makeTestProfile(overrides: Partial<Profile> = {}): Profile {
  const base = makeProfile({
    level: Level.INTERMEDIAIRE,
    sessions_per_week: 4,
    bodyweight_kg: 80,
    available_equip: EQUIP_FULL,
  });
  return { ...base, ...overrides };
}

export function makeTestMuscleGoals(): Record<string, MuscleGoal> {
  return {
    pectoraux: makeMuscleGoal({
      muscle: 'pectoraux',
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: 1,
    }),
    dos_largeur: makeMuscleGoal({
      muscle: 'dos_largeur',
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: 2,
    }),
    quadriceps: makeMuscleGoal({
      muscle: 'quadriceps',
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: 3,
    }),
  };
}

/** Muscles à développer, rangés dans l'ordre donné (1, 2, 3…). */
export function developGoals(muscles: readonly string[]): Record<string, MuscleGoal> {
  const goals: Record<string, MuscleGoal> = {};
  muscles.forEach((m, i) => {
    goals[m] = makeMuscleGoal({
      muscle: m,
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: i + 1,
    });
  });
  return goals;
}

/**
 * Petit programme fixe en 4 séances (mode « Je construis mon programme ») :
 * remplace, dans les tests, l'ancien programme généré.
 */
export function makeTestPlan(cycleIndex = 1): WeeklyTemplate {
  const day = (day_index: number, label: string, ids: readonly string[]) => ({
    day_index,
    label,
    target_muscles_focus: [],
    exercises: ids.map((exercise_id) => makePlannedExercise({ exercise_id, base_sets: 3 })),
  });
  return makeWeeklyTemplate({
    cycle_index: cycleIndex,
    rationale: 'Programme de test',
    days: [
      day(0, 'Upper A', ['bench_bb', 'lat_pulldown', 'db_lateral_raise']),
      day(1, 'Lower B', ['squat_bb_high', 'leg_curl_lying', 'leg_press_45']),
      day(2, 'Upper C', ['pullup', 'bb_row', 'triceps_pushdown_rope']),
      day(3, 'Lower D', ['rdl_bb', 'hack_squat_machine', 'bb_curl']),
    ],
  });
}
