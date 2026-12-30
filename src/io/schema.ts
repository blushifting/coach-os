/**
 * Schéma Zod du fichier d'export/import JSON.
 *
 * Stratégie : validation **structurelle stricte** au top-level (version,
 * sections, types de surface) + validation forte des enums du `Profile`.
 * Les blobs internes (history, current_cycle_plan, plan, feedback, review)
 * sont acceptés en objects génériques — le moteur les revalide à l'usage
 * via ses factories. Ça suffit pour rejeter un fichier non-Coach-OS sans
 * dupliquer toute la grammaire des types métier.
 */

import { z } from 'zod';
import { Level, MuscleIntention } from '@/engine/models';
import type {
  CycleRow,
  E1rmSnapshotRow,
  EquipmentOverrideRow,
  FeedbackRow,
  SerializedUserState,
  SessionRow,
  UserAddedExerciseRow,
} from '@/db/schema';

export const EXPORT_VERSION = 1 as const;
export const APP_NAME = 'coach-os' as const;

const profileSchema = z
  .object({
    // Sexe et âge, supprimés en 2.5.5 : tolérés sur les anciens exports.
    sex: z.string().optional(),
    age: z.number().optional(),
    level: z.nativeEnum(Level),
    // Objectif global, supprimé en 2.4 : toléré sur les anciens exports.
    objective: z.string().optional(),
    sessions_per_week: z.number().int().min(2).max(6),
    bodyweight_kg: z.number().positive(),
    available_equip: z.array(z.string()),
    // Optionnels pour rétrocompat exports antérieurs.
    duration_category: z.string().optional(),
    equipment_preference: z.string().optional(),
    // Marque salle (libellés affichés des exos machine).
    gym_brand: z.string().optional(),
  })
  .strict();

// Nouveau format (`intention`) ou ancien (`objective` + `status`) :
// les deux s'importent, l'ancien est migré à la lecture (`migrateMuscleGoals`).
const muscleGoalSchema = z
  .object({
    muscle: z.string(),
    intention: z.nativeEnum(MuscleIntention).optional(),
    objective: z.enum(['force', 'hypertrophie', 'endurance', 'maintien']).optional(),
    status: z.enum(['prioritaire', 'suggere', 'non_couvert']).optional(),
    priority_rank: z.number().int(),
  })
  .strict()
  .refine((g) => g.intention !== undefined || g.status !== undefined, {
    message: 'Réglage de muscle sans intention ni statut',
  });

const recordOfNumber = z.record(z.string(), z.number());
const recordOfString = z.record(z.string(), z.string());

const userStateSchema = z
  .object({
    profile: profileSchema,
    e1rm: recordOfNumber,
    k_user: recordOfNumber,
    // reps_pr — vestige : accepté en import pour rétrocompat des
    // anciens exports, mais non conservé dans le modèle.
    reps_pr: recordOfNumber.optional(),
    volume_min: recordOfNumber,
    // volume_max — vestige (dump 2.4, étape 3 : zone haute commune) : accepté en
    // import pour les anciens exports, mais non conservé dans le modèle.
    volume_max: recordOfNumber.optional(),
    current_week_in_cycle: z.number().int().min(1).max(5),
    cycle_index: z.number().int().min(1),
    // Plateau désormais purement indicatif : champ toléré
    // (optionnel) pour accepter les anciens exports, mais ignoré à l'import.
    plateau_counter: recordOfNumber.optional(),
    history: z.array(z.object({}).passthrough()),
    last_used_for_muscle: recordOfString,
    muscle_goals: z.record(z.string(), muscleGoalSchema),
    current_cycle_plan: z.union([z.null(), z.object({}).passthrough()]),
    // Programmes guidés supprimés. Champ toléré (optionnel) pour
    // accepter les exports antérieurs, mais ignoré à la désérialisation.
    active_guided_program_id: z.union([z.null(), z.string()]).optional(),
    // Optionnel pour rétrocompat exports antérieurs.
    build_mode: z.enum(['auto', 'manual']).optional(),
    // Recovery mode supprimé : champs tolérés (optionnels) pour
    // accepter les anciens exports, mais ignorés à l'import.
    recovery_mode: z.boolean().optional(),
    recovery_weeks_remaining: z.number().int().min(0).optional(),
    equipment_overrides: z.record(
      z.string(),
      z
        .object({
          inc_kg: z.number().nullable(),
          min_load_kg: z.number().nullable(),
          max_load_kg: z.number().nullable(),
          // Optionnel pour rétrocompat exports antérieurs.
          pdc_only: z.boolean().nullable().optional(),
        })
        .strict(),
    ),
    // Report de volume retiré — champ toléré (optionnel) pour accepter les
    // exports antérieurs, mais ignoré à la désérialisation.
    weekly_volume_debt: recordOfNumber.optional(),
    // Anciens planchers de charge et de reps (cliquets retirés au dump 2.4,
    // étape 4) : tolérés pour accepter les exports antérieurs, ignorés ensuite.
    prescribed_load_floor: recordOfNumber.optional(),
    prescribed_reps_floor: recordOfNumber.optional(),
    // Fourchette de reps par exercice (tolérant : une clé
    // inconnue est ignorée à la lecture).
    rep_ranges: recordOfString.optional(),
    // Note libre par exercice ; absente des exports antérieurs.
    exercise_notes: recordOfString.optional(),
    // Optionnels pour rétrocompat exports antérieurs.
    current_skeleton: z.union([z.null(), z.object({}).passthrough()]).optional(),
    favorite_exercise_per_pattern: recordOfString.optional(),
    favorite_exercise_ids: z.array(z.string()).optional(),
    exercise_pick_counts: recordOfNumber.optional(),
    // Récupération, supprimée en 2.5.5 : ses deux champs successifs restent
    // tolérés pour accepter les exports antérieurs, mais sont ignorés.
    deload_strategy: z.union([z.null(), z.string()]).optional(),
    deload_decision: z.enum(['accepted', 'declined']).nullable().optional(),
    // Absent sur les exports antérieurs (Plafonds recalculés à l'import).
    plafond_model: z.number().int().optional(),
  })
  .strict();

const sessionStatusSchema = z.enum(['planned', 'completed', 'skipped']);

// Séance en cours : absente des exports antérieurs. Illisible, elle est laissée
// de côté plutôt que de bloquer tout l'import.
const sessionDraftSchema = z.object({
  exercises: z.array(
    z.object({
      exercise_id: z.string(),
      sets: z.array(
        z.object({
          reps: z.number().nullable(),
          load_kg: z.number().nullable(),
          rpe: z.number().nullable(),
          done: z.boolean(),
          loadAuto: z.boolean().optional(),
          repsAuto: z.boolean().optional(),
        }),
      ),
    }),
  ),
  collapsed: z.record(z.string(), z.boolean()),
});

const sessionRowSchema = z.object({
  id: z.number().int().optional(),
  seance_date: z.string(),
  week_in_cycle: z.number().int(),
  cycle_index: z.number().int(),
  plan: z.object({}).passthrough(),
  status: sessionStatusSchema,
  in_progress: sessionDraftSchema.optional().catch(undefined),
  created_at: z.string(),
});

const feedbackRowSchema = z.object({
  id: z.number().int().optional(),
  session_id: z.number().int().nullable(),
  seance_date: z.string(),
  cycle_index: z.number().int(),
  week_in_cycle: z.number().int(),
  feedback: z.object({}).passthrough(),
  created_at: z.string(),
});

const e1rmSnapshotRowSchema = z.object({
  id: z.number().int().optional(),
  date: z.string(),
  exercise_id: z.string(),
  e1rm: z.number(),
  cycle_index: z.number().int(),
  week_in_cycle: z.number().int(),
});

const cycleRowSchema = z.object({
  cycle_index: z.number().int(),
  start_date: z.string(),
  end_date: z.string().nullable(),
  // Programmes guidés supprimés. Champ toléré (optionnel) pour
  // accepter les exports antérieurs, mais ignoré à l'import.
  programme_id: z.string().nullable().optional(),
  review: z.union([z.null(), z.object({}).passthrough()]),
  // Absent avant la 3.1.
  goals_decision: z.object({ date: z.string(), kept: z.boolean() }).optional(),
});

const equipmentOverrideRowSchema = z.object({
  exercise_id: z.string(),
  inc_kg: z.number().nullable(),
  min_load_kg: z.number().nullable(),
  max_load_kg: z.number().nullable(),
  pdc_only: z.boolean().nullable().optional(),
});

const userAddedExerciseRowSchema = z.object({
  exercise_id: z.string(),
  exercise_dict: z.object({}).passthrough(),
  added_at: z.string(),
});

export const exportSchema = z
  .object({
    version: z.literal(EXPORT_VERSION),
    appName: z.literal(APP_NAME),
    exportedAt: z.string(),
    data: z
      .object({
        userState: userStateSchema.nullable(),
        sessions: z.array(sessionRowSchema),
        feedbacks: z.array(feedbackRowSchema),
        e1rmSnapshots: z.array(e1rmSnapshotRowSchema),
        cycles: z.array(cycleRowSchema),
        equipmentOverrides: z.array(equipmentOverrideRowSchema),
        userAddedExercises: z.array(userAddedExerciseRowSchema),
      })
      .strict(),
  })
  .strict();

/**
 * Type *produit* (forme runtime). Les blobs internes (history,
 * current_cycle_plan, plan, feedback, review, exercise_dict) sont validés
 * structurellement par Zod en `passthrough`, mais le type exposé reflète
 * leur vraie forme métier — le cast après `parseExportPayload` est sûr.
 */
export interface ExportPayload {
  version: typeof EXPORT_VERSION;
  appName: typeof APP_NAME;
  exportedAt: string;
  data: {
    userState: SerializedUserState | null;
    sessions: SessionRow[];
    feedbacks: FeedbackRow[];
    e1rmSnapshots: E1rmSnapshotRow[];
    cycles: CycleRow[];
    equipmentOverrides: EquipmentOverrideRow[];
    userAddedExercises: UserAddedExerciseRow[];
  };
}
