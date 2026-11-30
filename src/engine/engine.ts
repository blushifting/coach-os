/**
 * Orchestrateur Coach OS — API stable.
 *
 * `generateSession(state, catalog, day_index, date)` lit
 * `state.current_cycle_plan.days[day_index]` et calcule les charges live via
 * `buildPrescriptions` (state).
 */

import type { Catalog } from './catalog';
import type {
  DayTemplate,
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
import {
  advanceWeek,
  initialGrowthThresholds,
} from './volume';
import { generateCycleReview } from './lifecycle';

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
  state.volume_min = initialGrowthThresholds(profile);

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
 * intra-séance corrige en 1-2 séries fiables. Cf. Conv #17b
 * (`ALEX_SWAP_E1RM.ohp_db_seated = 20 kg/haltère` posé manuellement parce
 * que le bootstrap retournait ~34 kg).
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
// 4. Génération d'une séance — voie nouvelle (lit current_cycle_plan)
// =============================================================================

export function generateSession(
  state: UserState,
  catalog: Catalog,
  dayIndex: number,
  seanceDate: string,
  /**
   * Semaine du cycle **de la date de la séance**
   * (`weekOfCycle`), pas celle du jour où on la programme. Par défaut, la
   * semaine courante (appelants qui génèrent pour aujourd'hui).
   */
  weekInCycle: number = state.current_week_in_cycle,
): SessionPlan {
  if (state.current_cycle_plan === null) {
    throw new Error(
      'state.current_cycle_plan est null — appelle autoGenerateCyclePlanV3 ' +
      'avant generateSession.',
    );
  }
  const days = state.current_cycle_plan.days;
  if (dayIndex < 0 || dayIndex >= days.length) {
    throw new Error(`day_index=${dayIndex} hors plage [0, ${days.length})`);
  }

  const day: DayTemplate = days[dayIndex]!;
  const items: SessionItem[] = [];

  for (const planned of day.exercises) {
    const ex = catalog.get(planned.exercise_id);
    // Bootstrap purement transitoire. Avant : on persistait le
    // résultat dans state.e1rm[ex.id], ce qui faisait apparaître un "plafond
    // enregistré" dans le Catalogue pour des exos jamais réellement faits.
    // Décision : state.e1rm ne contient QUE des valeurs mesurées
    // (issues de `updateE1rmForExercise` après feedback réel). Le bootstrap
    // n'est utilisé que pour la prescription en cours et recalculé à chaque
    // génération.
    const e1rmTotal = bootstrapE1rmIfMissing(state, ex);

    const sets = buildPrescriptions(state, ex, e1rmTotal, Math.max(1, planned.base_sets));
    items.push({ exercise_id: ex.id, sets });

    for (const m of exercisePrimaires(ex)) {
      state.last_used_for_muscle[m] = ex.id;
    }
  }

  const planOut: SessionPlan = {
    seance_date: seanceDate,
    week_in_cycle: weekInCycle,
    cycle_index: state.cycle_index,
    rpe_target: INTERNAL_RPE,
    items,
    label: day.label,
    // La séance générée hérite du nom custom du jour de cycle (la
    // rotation reste portée par `label`).
    custom_name: day.custom_name ?? null,
  };

  return planOut;
}

/**
 * Recalcule les charges et les reps d'une séance programmée, sans toucher à ses
 * exercices ni à leur nombre de séries. Appelé à l'ouverture : des séances ont pu
 * être faites depuis qu'elle a été programmée. Un exercice absent du catalogue
 * garde ses cibles. Retourne un nouveau plan.
 */
export function refreshSessionTargets(
  plan: SessionPlan,
  state: UserState,
  catalog: Catalog,
): SessionPlan {
  const items = plan.items.map((item) => {
    if (!catalog.has(item.exercise_id)) return item;
    const ex = catalog.get(item.exercise_id);
    const e1rmTotal = bootstrapE1rmIfMissing(state, ex);
    return {
      exercise_id: item.exercise_id,
      sets: buildPrescriptions(state, ex, e1rmTotal, item.sets.length),
    };
  });
  return { ...plan, items, rpe_target: INTERNAL_RPE };
}

export interface BuildCustomSessionArgs {
  readonly seanceDate: string;
  /** Slots (exo + nb de séries) déjà choisis par l'UI (feuille de création). */
  readonly slots: readonly { readonly exerciseId: string; readonly nSets: number }[];
  /** Nom affiché choisi par l'user (sinon `null`). */
  readonly displayName?: string | null;
  /** Semaine du cycle de `seanceDate` (cf. `generateSession`). Défaut : semaine courante. */
  readonly weekInCycle?: number;
}

/**
 * Construit le `SessionPlan` d'une séance custom
 * (hors-rotation) à partir de slots déjà choisis. Pose une prescription par
 * série via `buildPrescriptions` (+ bootstrap e1RM transitoire NON persisté,
 * comme `generateSession`/`replaceSessionItem`).
 *
 * `label` reste `'Séance libre'` : une séance custom n'entre jamais dans la
 * rotation A/B/C (cf. `suggestNextSession`). Le nom lisible vit dans
 * `custom_name`.
 */
export function buildCustomSessionPlan(
  state: UserState,
  catalog: Catalog,
  args: BuildCustomSessionArgs,
): SessionPlan {
  const week = args.weekInCycle ?? state.current_week_in_cycle;
  const items: SessionItem[] = [];
  for (const slot of args.slots) {
    const ex = catalog.get(slot.exerciseId);
    const e1rmTotal = bootstrapE1rmIfMissing(state, ex);
    const n = Math.max(1, Math.min(10, Math.round(slot.nSets)));
    const sets = buildPrescriptions(state, ex, e1rmTotal, n);
    items.push({ exercise_id: slot.exerciseId, sets });
  }
  const name = args.displayName?.trim();
  return {
    seance_date: args.seanceDate,
    week_in_cycle: week,
    cycle_index: state.cycle_index,
    rpe_target: INTERNAL_RPE,
    items,
    label: 'Séance libre',
    custom_name: name !== undefined && name.length > 0 ? name : null,
  };
}

/**
 * Remplace l'exo à `itemIndex` d'un `SessionPlan` existant par `newExerciseId`,
 * en recalculant la prescription (charges / reps / RPE) avec `buildPrescriptions`
 * pour le nouvel exo et en conservant le nombre de séries.
 *
 * Mute `state` pour bootstrapper `state.e1rm[newExerciseId]` si absent (même
 * logique que `generateSession`). Retourne un NOUVEAU `SessionPlan` — l'appelant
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

  // Bootstrap transitoire, pas de persistance (cf. generateSession).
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
   * conv #16 — calibration série-par-série uniquement à la 1re séance d'un exo.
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

// =============================================================================
// 6. Fin de semaine
// =============================================================================

export interface EndOfWeekResult {
  event: string;
  week_before: number;
  cycle_before: number;
  current_week: number;
  cycle_index: number;
}

/**
 * Passe à la semaine suivante du cycle : un simple `advanceWeek` (le plateau
 * est indicatif, calculé au bilan de cycle).
 */
export function endOfWeek(state: UserState): EndOfWeekResult {
  const weekBefore = state.current_week_in_cycle;
  const cycleBefore = state.cycle_index;
  const event = advanceWeek(state);

  return {
    event,
    week_before: weekBefore,
    cycle_before: cycleBefore,
    current_week: state.current_week_in_cycle,
    cycle_index: state.cycle_index,
  };
}

// =============================================================================
// 7. Fin de cycle
// =============================================================================

/**
 * Ne mute plus rien. `adjustVolumeBoundsAtCycleEnd` a été supprimé
 * (cf. `lifecycle.ts` §3) : une fin de cycle produit un bilan, elle ne touche
 * plus aux bornes de volume. La fonction reste le point d'entrée du bilan pour
 * ne pas disperser l'API du moteur.
 */
export function endOfCycle(state: UserState, catalog: Catalog) {
  return generateCycleReview(state, catalog);
}
