/** Point d'entrée du moteur : démarrer, composer une séance, enregistrer ce qui a été fait. */

import type { Catalog } from './catalog';
import type {
  Exercise,
  MuscleGoal,
  Profile,
  SessionFeedback,
  SessionItem,
  SessionPlan,
  SetFeedback,
  UserState,
} from './models';
import {
  ChargeType,
  ExType,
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
// 2. Bootstrap heuristique d'e1RM
// =============================================================================

const BOOTSTRAP_PCT: Record<string, number> = {
  pectoraux: 0.7, quadriceps: 1.0, ischios: 1.2, fessiers: 1.5, adducteurs: 1.0,
  dos_largeur: 0.6, dos_epaisseur: 0.7, trapezes_hauts: 1.0,
  deltos_anterieurs: 0.4, deltos_lateraux: 0.4, deltos_posterieurs: 0.2,
  biceps: 0.4, triceps: 0.5, abdos: 0.3,
  obliques: 0.2, lombaires: 0.5, mollets: 1.0,
};

/**
 * Facteur d'ajustement bootstrap pour DUMBBELL.
 *
 * Convention catalogue Coach OS : pour les exos haltères, le `load_kg` saisi
 * (et donc l'e1RM stocké) est exprimé **par haltère**. Pour un bilateral
 * comme bench_db, ce per-haltère vaut ≈ moitié du barbell-équivalent total
 * (chaque DB ne porte que la moitié du travail). Le `BOOTSTRAP_PCT` ci-dessus
 * est calibré sur les ratios barbell totaux → on divise par 2 pour les
 * DUMBBELL. Pour les unilatéraux (concentration_curl, bulgarian_split…),
 * l'approximation reste correcte au premier ordre — la calibration
 * intra-séance corrige en 1-2 séries fiables.
 */
const BOOTSTRAP_DUMBBELL_FACTOR = 0.5;

/**
 * Facteur d'ajustement bootstrap pour les ISOLATIONS.
 *
 * `BOOTSTRAP_PCT` est calé sur la force d'un muscle dans son mouvement
 * principal (polyarticulaire), pas sur une isolation : `deltos_lateraux 0,4`
 * × 75 kg = 30 kg d'« e1RM » d'élévation latérale = aberrant. On divise donc
 * par 2 pour les exos d'isolation (cumulable avec le facteur DUMBBELL). La
 * recalibration intra-séance corrige le reste en 1-2 séries.
 */
const BOOTSTRAP_ISOLATION_FACTOR = 0.5;

export function bootstrapE1rmIfMissing(state: UserState, exercise: Exercise): number {
  if (exercise.id in state.e1rm) return state.e1rm[exercise.id]!;
  const bw = state.profile.bodyweight_kg;
  const primaires = exercisePrimaires(exercise);
  let pct: number;
  if (primaires.length > 0) {
    pct = primaires.reduce((acc, m) => acc + (BOOTSTRAP_PCT[m] ?? 0.5), 0) / primaires.length;
  } else {
    pct = 0.5;
  }
  // Plus de plancher : `Math.max(20, …)` forçait ≥ 20 kg d'e1RM sur
  // tout (pour passer dessous il faudrait peser comme un enfant) → absurde sur
  // les petites isolations. On garde juste `bw × pct`, modulé par les facteurs.
  let load = bw * pct;
  if (exercise.charge === ChargeType.DUMBBELL) load *= BOOTSTRAP_DUMBBELL_FACTOR;
  if (exercise.type === ExType.ISOLATION) load *= BOOTSTRAP_ISOLATION_FACTOR;
  return load;
}

// =============================================================================
// 3. Séance à partir d'exercices choisis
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
 * `buildPrescriptions` (+ bootstrap e1RM transitoire, non persisté :
 * `state.e1rm` ne contient que des valeurs mesurées).
 */
export function buildSessionPlan(
  state: UserState,
  catalog: Catalog,
  args: BuildSessionArgs,
): SessionPlan {
  const items: SessionItem[] = [];
  for (const slot of args.slots) {
    const ex = catalog.get(slot.exerciseId);
    const e1rmTotal = bootstrapE1rmIfMissing(state, ex);
    const n = Math.max(1, Math.min(10, Math.round(slot.nSets)));
    const sets = buildPrescriptions(state, ex, e1rmTotal, n);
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
 * Mute `state` pour bootstrapper `state.e1rm[newExerciseId]` si absent. Retourne un NOUVEAU `SessionPlan` — l'appelant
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

  // Bootstrap transitoire, pas de persistance.
  const e1rmTotal = bootstrapE1rmIfMissing(state, newEx);
  const newSets = buildPrescriptions(state, newEx, e1rmTotal, nSets);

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
// 5. Enregistrement du feedback d'une séance
// =============================================================================

export type RecordFeedbackResult = Record<string, E1rmUpdate | null>;

export interface RecordFeedbackOptions {
  /**
   * Ensemble des exos qui étaient déjà calibrés *avant* cette séance (= un
   * snapshot e1RM existait pour eux en BDD). Les exos absents sont en
   * première vraie mesure : on saute le filtre EMA pour ne pas mélanger
   * l'agrégation fiable avec un éventuel bootstrap heuristique. Cf. décision
   * calibration série-par-série uniquement à la 1re séance d'un exo.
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
