/**
 * Schéma Dexie v1 — Coach OS.
 *
 * Stratégie hybride :
 * - `userState` (singleton id=1) = blob JSON sérialisé du `UserState` complet,
 *   source de vérité du moteur (cf. `engine/engine.ts`). Permet à `useEngine`
 *   d'appeler les fonctions du moteur sans recomposer l'état depuis 7 tables.
 * - Tables relationnelles append-only / dérivées (`sessions`, `feedbacks`,
 *   `e1rmSnapshots`, `cycles`) = vues pour l'UI Progrès, écrites dans la même
 *   transaction que le blob.
 * - Tables d'input externalisées (`equipmentOverrides`, `userAddedExercises`)
 *   éditables depuis la page Profil sans recharger tout l'état.
 *
 * Toute mutation passe par les repositories (`db/repositories/*`) qui ouvrent
 * une transaction multi-tables pour garantir l'atomicité blob ↔ dérivées.
 */

import Dexie, { type Table } from 'dexie';
import type {
  CycleReview,
  EquipmentOverride,
  ExerciseDict,
  SessionFeedback,
  SessionPlan,
} from '@/engine/models';
import type { GoalsDecision } from '@/engine/session-rule';
import type { SetEntry } from '@/lib/session-runner';

// =============================================================================
// Forme sérialisable de UserState
// =============================================================================

/**
 * `Profile.available_equip` est un `Set<string>` (non sérialisable JSON).
 * À la sérialisation : `Set` → `string[]`. À la lecture : `string[]` → `Set`.
 * Tout le reste de UserState est déjà JSON-sérialisable.
 */
export interface SerializedProfile {
  /** Sexe et âge, supprimés en 2.5.5 : présents sur les anciens blobs, ignorés. */
  sex?: string;
  age?: number;
  level: string;
  /** Objectif global, supprimé en 2.4 : présent sur les anciens blobs, ignoré. */
  objective?: string;
  sessions_per_week: number;
  bodyweight_kg: number;
  available_equip: string[];
  /** Durée MAX par séance (path co-construit). Absent sur anciens blobs. */
  duration_category?: string;
  /** Préférence équipement. Absent sur anciens blobs. */
  equipment_preference?: string;
  /** Marque de la salle (Technogym, Hammer Strength, Matrix…). Absent sur anciens blobs. */
  gym_brand?: string;
}

export interface SerializedUserState {
  profile: SerializedProfile;
  e1rm: Record<string, number>;
  k_user: Record<string, number>;
  volume_min: Record<string, number>;
  current_week_in_cycle: number;
  cycle_index: number;
  history: SessionFeedback[];
  last_used_for_muscle: Record<string, string>;
  /** Nouveau format (`intention`) ou ancien (`objective` + `status`), migré à la lecture. */
  muscle_goals: Record<string, import('@/engine/intentions').StoredMuscleGoal>;
  current_cycle_plan: import('@/engine/models').WeeklyTemplate | null;
  /** Mode de construction ('auto'|'manual'). Absent sur anciens blobs (default 'auto'). */
  build_mode?: 'auto' | 'manual';
  equipment_overrides: Record<string, EquipmentOverride>;
  /**
   * Anciens planchers de charge et de reps (cliquets retirés au dump 2.4, étape 4) :
   * encore présents dans les anciennes bases, ignorés à la lecture.
   */
  prescribed_load_floor?: Record<string, number>;
  prescribed_reps_floor?: Record<string, number>;
  /** Fourchette de reps choisie par exercice. Absent sur anciens blobs. */
  rep_ranges?: Record<string, string>;
  /** Note libre par exercice. Absent sur anciens blobs. */
  exercise_notes?: Record<string, string>;
  /** Squelette du cycle courant (path co-construit). Absent sur anciens blobs. */
  current_skeleton?: import('@/engine/models').SkeletonTemplate | null;
  /** Exos préférés par pattern. Absent sur anciens blobs. */
  favorite_exercise_per_pattern?: Record<string, string>;
  /** Favoris unifiés (étoile catalogue + onboarding). Absent sur anciens blobs (migré depuis le par-pattern). */
  favorite_exercise_ids?: string[];
  /** Compteur d'ajouts ad-hoc/variante par exo (prompt favoris à 3). Absent sur anciens blobs. */
  exercise_pick_counts?: Record<string, number>;
  /** Récupération, supprimée en 2.5.5 : présente sur les anciens blobs, ignorée. */
  deload_decision?: 'accepted' | 'declined' | null;
  /** Version du calcul des Plafonds. Absent sur anciens blobs (= 1, à recalculer). */
  plafond_model?: number;
}

// =============================================================================
// Lignes des tables Dexie
// =============================================================================

/** Singleton (id = 1). */
export interface UserStateRow {
  id: 1;
  state: SerializedUserState;
  updated_at: string;
}

export type SessionStatus = 'planned' | 'completed' | 'skipped';

/**
 * Séance en cours, telle qu'elle est à l'écran : réécrite en entier à chaque
 * changement, effacée quand la séance est terminée. Chaque ligne porte son
 * exercice, pour se recaler sur le plan même si l'app s'arrête entre deux
 * écritures. Absent des bases et des exports antérieurs, ignoré par eux.
 */
export interface SessionDraft {
  readonly exercises: ReadonlyArray<{
    readonly exercise_id: string;
    readonly sets: ReadonlyArray<SetEntry>;
  }>;
  /** Cartes repliées ou dépliées à la main, par exercice. */
  readonly collapsed: Readonly<Record<string, boolean>>;
}

export interface SessionRow {
  id?: number;
  seance_date: string;
  week_in_cycle: number;
  cycle_index: number;
  plan: SessionPlan;
  status: SessionStatus;
  /** Séance ouverte et pas encore terminée. */
  in_progress?: SessionDraft;
  created_at: string;
}

export interface FeedbackRow {
  id?: number;
  session_id: number | null;
  seance_date: string;
  cycle_index: number;
  week_in_cycle: number;
  feedback: SessionFeedback;
  created_at: string;
}

export interface E1rmSnapshotRow {
  id?: number;
  date: string;
  exercise_id: string;
  e1rm: number;
  cycle_index: number;
  week_in_cycle: number;
}

/**
 * Il n'y a plus de cycles : le dernier reste ouvert pour toujours. Les anciens et
 * leurs bilans sont gardés pour les Statistiques.
 */
export interface CycleRow {
  cycle_index: number;
  start_date: string;
  end_date: string | null;
  review: CycleReview | null;
  /**
   * Dernière décision sur les objectifs, portée par le cycle ouvert. Ici et pas dans
   * `userState` : la 3.0.6 refuse une sauvegarde dont l'état a un champ inconnu,
   * alors qu'elle ignore celui-ci.
   */
  goals_decision?: GoalsDecision;
}

export interface EquipmentOverrideRow {
  exercise_id: string;
  inc_kg: number | null;
  min_load_kg: number | null;
  max_load_kg: number | null;
  /** Mode "poids du corps seulement" pour exos BW_LOADED/ASSISTED. */
  pdc_only: boolean | null;
}

export interface UserAddedExerciseRow {
  exercise_id: string;
  exercise_dict: ExerciseDict;
  added_at: string;
}

// =============================================================================
// Base Dexie
// =============================================================================

export const DB_NAME = 'coach-os';
export const DB_VERSION = 1;

export class CoachOsDb extends Dexie {
  userState!: Table<UserStateRow, 1>;
  sessions!: Table<SessionRow, number>;
  feedbacks!: Table<FeedbackRow, number>;
  e1rmSnapshots!: Table<E1rmSnapshotRow, number>;
  cycles!: Table<CycleRow, number>;
  equipmentOverrides!: Table<EquipmentOverrideRow, string>;
  userAddedExercises!: Table<UserAddedExerciseRow, string>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(DB_VERSION).stores({
      userState: 'id',
      sessions: '++id, seance_date, cycle_index, [cycle_index+week_in_cycle], status',
      feedbacks: '++id, session_id, seance_date, cycle_index',
      e1rmSnapshots: '++id, date, exercise_id, [exercise_id+date], cycle_index',
      cycles: 'cycle_index, start_date',
      equipmentOverrides: 'exercise_id',
      userAddedExercises: 'exercise_id, added_at',
    });
  }
}

let _instance: CoachOsDb | null = null;

/** Instance singleton de la DB applicative (paresseuse). */
export function getDb(): CoachOsDb {
  if (_instance === null) {
    _instance = new CoachOsDb();
  }
  return _instance;
}

/** Réinitialise l'instance (réservé aux tests). */
export function resetDbInstance(): void {
  if (_instance !== null) {
    _instance.close();
    _instance = null;
  }
}
