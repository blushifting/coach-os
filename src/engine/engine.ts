/** Point d'entrée du moteur : démarrer, composer une séance, enregistrer ce qui a été fait. */

import type { Catalog } from './catalog';
import type {
  MuscleGoal,
  Profile,
  SessionFeedback,
  SessionItem,
  SessionPlan,
  SetFeedback,
  UserState,
} from './models';
import {
  exercisePrimaires,
  makeUserState,
} from './models';
import { buildPrescriptions, INTERNAL_RPE } from './progression';
import { updateE1rmForExercise, type E1rmUpdate } from './feedback';
import { initialGrowthThresholds } from './volume';

// =============================================================================
// 1. Initialisation utilisateur
// =============================================================================

export interface StartUserOptions {
  /**
   * Intentions choisies par l'utilisateur, telles quelles. Dump 2.4 : les
   * muscles proposés par la fenêtre « Équilibre » n'y figurent que s'il les a
   * acceptés ; rien n'est ajouté ici.
   */
  muscleGoals?: Record<string, MuscleGoal> | null;
}

export function startUser(
  profile: Profile,
  _catalog?: Catalog | null,
  options: StartUserOptions = {},
): UserState {
  const muscleGoals = options.muscleGoals ?? null;

  const state = makeUserState(profile);
  state.volume_min = initialGrowthThresholds();

  if (muscleGoals && Object.keys(muscleGoals).length > 0) {
    state.muscle_goals = { ...muscleGoals };
  }

  return state;
}

// =============================================================================
// 2. Séance à partir d'exercices choisis
// =============================================================================

export interface BuildSessionArgs {
  readonly seanceDate: string;
  /** Exercices retenus et leur nombre de séries. */
  readonly slots: readonly { readonly exerciseId: string; readonly nSets: number }[];
  /**
   * Nom de rotation : celui du jour du programme en mode programme, vide en
   * mode Kotsh (la date suffit). Défaut : vide.
   */
  readonly label?: string;
  readonly customName?: string | null;
}

/**
 * Construit le `SessionPlan` d'une séance à partir d'exercices déjà choisis
 * (séance proposée, favoris cochés). Pose une prescription par série via
 * `buildPrescriptions`.
 */
export function buildSessionPlan(
  state: UserState,
  catalog: Catalog,
  args: BuildSessionArgs,
): SessionPlan {
  const items: SessionItem[] = [];
  for (const slot of args.slots) {
    const ex = catalog.get(slot.exerciseId);
    const n = Math.max(1, Math.min(10, Math.round(slot.nSets)));
    const sets = buildPrescriptions(state, ex, n);
    items.push({ exercise_id: slot.exerciseId, sets });
  }
  return {
    seance_date: args.seanceDate,
    // Plus de cycles : ces deux numéros restent écrits, figés, pour la 3.0.6.
    week_in_cycle: state.current_week_in_cycle,
    cycle_index: state.cycle_index,
    rpe_target: INTERNAL_RPE,
    items,
    label: args.label ?? '',
    custom_name: args.customName ?? null,
  };
}

/**
 * Remplace l'exo à `itemIndex` d'un `SessionPlan` existant par `newExerciseId`,
 * en recalculant la prescription (charges / reps / RPE) avec `buildPrescriptions`
 * pour le nouvel exo et en conservant le nombre de séries.
 *
 * Retourne un NOUVEAU `SessionPlan` — l'appelant
 * persiste l'ancien `sessionId` avec ce nouveau plan.
 *
 * Origine Conv #10d : Azur veut pouvoir remplacer un exo pendant la séance
 * si une machine n'est pas dispo. Plus permissif que la sélection initiale —
 * le candidat peut venir d'un autre pattern (cf. `alternativeVariantsFor`
 * mode `expand=true`).
 */
export function replaceSessionItem(
  plan: SessionPlan,
  itemIndex: number,
  newExerciseId: string,
  state: UserState,
  catalog: Catalog,
): SessionPlan {
  if (itemIndex < 0 || itemIndex >= plan.items.length) {
    throw new Error(`item_index=${itemIndex} hors plage [0, ${plan.items.length})`);
  }
  const newEx = catalog.get(newExerciseId);
  const oldItem = plan.items[itemIndex]!;
  const nSets = Math.max(1, oldItem.sets.length);

  const newSets = buildPrescriptions(state, newEx, nSets);

  const newItems = plan.items.map((it, i) =>
    i === itemIndex ? { exercise_id: newEx.id, sets: newSets } : it,
  );

  for (const m of exercisePrimaires(newEx)) {
    state.last_used_for_muscle[m] = newEx.id;
  }

  return {
    ...plan,
    items: newItems,
    rpe_target: INTERNAL_RPE,
  };
}

// =============================================================================
// 3. Enregistrement du feedback d'une séance
// =============================================================================

export type RecordFeedbackResult = Record<string, E1rmUpdate | null>;

export interface RecordFeedbackOptions {
  /**
   * Ensemble des exos qui étaient déjà calibrés *avant* cette séance (= un
   * snapshot e1RM existait pour eux en BDD). Les exos absents sont en
   * première vraie mesure : on saute le filtre EMA pour ne pas mélanger
   * l'agrégation fiable avec un Plafond jamais mesuré.
   *
   * Si non fourni, fallback comportement historique (EMA partout).
   */
  calibratedExoIds?: ReadonlySet<string> | null;
}

export function recordFeedback(
  state: UserState,
  catalog: Catalog,
  sessionFeedback: SessionFeedback,
  options: RecordFeedbackOptions = {},
): RecordFeedbackResult {
  const byEx: Record<string, SetFeedback[]> = {};
  for (const f of sessionFeedback.sets) {
    (byEx[f.exercise_id] ??= []).push(f);
  }

  const calibrated = options.calibratedExoIds ?? null;

  const summary: RecordFeedbackResult = {};
  for (const [exId, fbs] of Object.entries(byEx)) {
    const ex = catalog.get(exId);
    const skipEma = calibrated !== null && !calibrated.has(exId);
    summary[exId] = updateE1rmForExercise(state, ex, fbs, { skipEma });
  }

  state.history.push(sessionFeedback);
  return summary;
}
