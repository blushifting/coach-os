/**
 * Transactions multi-tables — atomicité blob `userState` ↔ tables dérivées.
 *
 * Toute mutation du moteur qui touche aussi des tables relationnelles
 * (sessions, feedbacks, snapshots, cycles) DOIT passer par une de ces
 * fonctions, jamais par les repos isolés. Garantit qu'on ne se retrouve pas
 * avec un blob mis à jour mais des dérivées désynchronisées (ou inverse).
 */

import type { SessionFeedback, SessionPlan, UserState } from '@/engine/models';
import type { GoalsDecision } from '@/engine/session-rule';
import { getDb, type E1rmSnapshotRow, type SessionDraft } from './schema';
import { serializeUserState } from './serialize';

const SINGLETON_ID = 1 as const;

function nowIso(): string {
  return new Date().toISOString();
}

function putUserStateInTx(state: UserState): Promise<unknown> {
  return getDb().userState.put({
    id: SINGLETON_ID,
    state: serializeUserState(state),
    updated_at: nowIso(),
  });
}

function syncEquipmentOverridesInTx(state: UserState): Promise<unknown> {
  const rows = Object.entries(state.equipment_overrides).map(([exercise_id, ov]) => ({
    exercise_id,
    inc_kg: ov.inc_kg,
    min_load_kg: ov.min_load_kg,
    max_load_kg: ov.max_load_kg,
    pdc_only: ov.pdc_only,
  }));
  return Promise.all([
    getDb().equipmentOverrides.clear(),
    rows.length === 0 ? Promise.resolve() : getDb().equipmentOverrides.bulkPut(rows),
  ]);
}

// =============================================================================
// Init utilisateur (Onboarding terminé)
// =============================================================================

export async function txInitUser(state: UserState): Promise<void> {
  const db = getDb();
  await db.transaction(
    'rw',
    [db.userState, db.cycles, db.equipmentOverrides],
    async () => {
      await putUserStateInTx(state);
      await syncEquipmentOverridesInTx(state);
      await db.cycles.put({
        cycle_index: state.cycle_index,
        start_date: nowIso().slice(0, 10),
        end_date: null,
        review: null,
      });
    },
  );
}

// =============================================================================
// Insertion d'un plan de séance (au tap "préparer la séance")
// =============================================================================

export async function txSaveSessionPlan(
  plan: SessionPlan,
  state: UserState,
): Promise<number> {
  const db = getDb();
  return db.transaction('rw', [db.userState, db.sessions], async () => {
    const id = await db.sessions.add({
      seance_date: plan.seance_date,
      week_in_cycle: plan.week_in_cycle,
      cycle_index: plan.cycle_index,
      plan,
      status: 'planned',
      created_at: nowIso(),
    });
    await putUserStateInTx(state);
    return Number(id);
  });
}

// =============================================================================
// Mise à jour d'un SessionPlan déjà persisté (Conv #10d : remplacement d'exo
// en cours de séance).
// =============================================================================

export async function txUpdateSessionPlan(
  sessionId: number,
  plan: SessionPlan,
  state: UserState,
  /** Séance en cours, écrite avec son plan. Omise : inchangée ; `null` : effacée. */
  draft?: SessionDraft | null,
): Promise<void> {
  const db = getDb();
  await db.transaction('rw', [db.userState, db.sessions], async () => {
    await db.sessions.update(sessionId, {
      ...(draft === undefined ? {} : { in_progress: draft ?? undefined }),
      plan,
      seance_date: plan.seance_date,
      week_in_cycle: plan.week_in_cycle,
      cycle_index: plan.cycle_index,
    });
    await putUserStateInTx(state);
  });
}

// =============================================================================
// Séance en cours : l'état de l'écran, à chaque changement.
// =============================================================================

export async function txSaveSessionDraft(sessionId: number, draft: SessionDraft): Promise<void> {
  await getDb().sessions.update(sessionId, { in_progress: draft });
}

// =============================================================================
// Annulation d'une séance planifiée.
// Supprime la ligne `sessions` correspondante. Pas d'effet sur le blob
// `userState` (les e1RM bootstrap éventuellement créés restent — bénins).
// =============================================================================

export async function txCancelSession(sessionId: number): Promise<void> {
  const db = getDb();
  await db.transaction('rw', [db.sessions], async () => {
    await db.sessions.delete(sessionId);
  });
}

// =============================================================================
// 3 — Marquer une séance en cours comme sautée.
// Met `status='skipped'` au lieu de supprimer : la séance reste visible dans
// le calendrier (case "sautée", barrée), distincte d'une annulation muette.
// =============================================================================

export async function txSkipSession(sessionId: number): Promise<void> {
  const db = getDb();
  await db.transaction('rw', [db.sessions], async () => {
    const row = await db.sessions.get(sessionId);
    if (row === undefined) return;
    await db.sessions.put({ ...row, status: 'skipped', in_progress: undefined });
  });
}

// =============================================================================
// Commit d'un feedback de séance (avec snapshot e1RM des exos touchés)
// =============================================================================

export interface CommitSessionFeedbackArgs {
  feedback: SessionFeedback;
  state: UserState;
  sessionId: number | null;
  /**
   * Exos dont la MAJ e1RM de cette séance est DÉFINITIVE (≥ 1 série
   * informative, RPE > 4+). Seuls ceux-là reçoivent un snapshot daté (→ passent
   * en confidence 'measured'). Une séance tout-4+ ne snapshote pas : un exo jamais
   * mesuré reste en calibration, un exo mesuré garde son Plafond. Absent →
   * comportement legacy (snapshot de tous les exos touchés).
   */
  definitiveExoIds?: ReadonlySet<string>;
}

export async function txCommitSessionFeedback(args: CommitSessionFeedbackArgs): Promise<void> {
  const { feedback, state, sessionId, definitiveExoIds } = args;
  const db = getDb();
  await db.transaction(
    'rw',
    [db.userState, db.sessions, db.feedbacks, db.e1rmSnapshots],
    async () => {
      await putUserStateInTx(state);
      await db.feedbacks.add({
        session_id: sessionId,
        seance_date: feedback.seance_date,
        cycle_index: feedback.cycle_index,
        week_in_cycle: feedback.week_in_cycle,
        feedback,
        created_at: nowIso(),
      });
      if (sessionId !== null) {
        await db.sessions.update(sessionId, { status: 'completed', in_progress: undefined });
      }
      const touchedExIds = new Set(feedback.sets.map((s) => s.exercise_id));
      const snapshots = [...touchedExIds]
        .filter(
          (exId) =>
            state.e1rm[exId] !== undefined &&
            (definitiveExoIds?.has(exId) ?? true),
        )
        .map((exId) => ({
          date: feedback.seance_date,
          exercise_id: exId,
          e1rm: state.e1rm[exId]!,
          cycle_index: feedback.cycle_index,
          week_in_cycle: feedback.week_in_cycle,
        }));
      if (snapshots.length > 0) {
        await db.e1rmSnapshots.bulkAdd(snapshots);
      }
    },
  );
}

// =============================================================================
// Saisie manuelle d'un plafond e1RM (Conv #12b — option "Je connais mon plafond").
// Pose `state.e1rm[exo]` + insère un snapshot daté pour que la calibration
// passe en `'measured'` sans avoir besoin de feedback de séance.
// =============================================================================

export interface CommitManualE1rmArgs {
  state: UserState;
  exerciseId: string;
  e1rmTotal: number;
  date: string;
  cycleIndex: number;
  weekInCycle: number;
}

export async function txCommitManualE1rm(args: CommitManualE1rmArgs): Promise<void> {
  const { state, exerciseId, e1rmTotal, date, cycleIndex, weekInCycle } = args;
  const db = getDb();
  await db.transaction('rw', [db.userState, db.e1rmSnapshots], async () => {
    await putUserStateInTx(state);
    await db.e1rmSnapshots.add({
      date,
      exercise_id: exerciseId,
      e1rm: e1rmTotal,
      cycle_index: cycleIndex,
      week_in_cycle: weekInCycle,
    });
  });
}

// =============================================================================
// Reset d'un plafond e1RM (fiche catalogue). Le caller a déjà fait
// `delete state.e1rm[exerciseId]` : on persiste l'état nettoyé + on efface tous
// les snapshots de l'exo → il repart en calibration (bootstrap reseed), comme
// jamais fait.
// =============================================================================

export interface ResetE1rmArgs {
  state: UserState;
  exerciseId: string;
}

export async function txResetE1rm(args: ResetE1rmArgs): Promise<void> {
  const { state, exerciseId } = args;
  const db = getDb();
  await db.transaction('rw', [db.userState, db.e1rmSnapshots], async () => {
    await putUserStateInTx(state);
    await db.e1rmSnapshots.where('exercise_id').equals(exerciseId).delete();
  });
}

// =============================================================================
// Sauvegarde du seul UserState
// =============================================================================

export async function txSaveUserStateOnly(state: UserState): Promise<void> {
  const db = getDb();
  await db.transaction('rw', [db.userState], async () => {
    await putUserStateInTx(state);
  });
}

// =============================================================================
// Objectifs : l'état, et la date de la décision sur le cycle ouvert
// =============================================================================

/** `decision` `null` : l'état change, pas les objectifs (changement de mode). */
export async function txSaveGoals(state: UserState, decision: GoalsDecision | null): Promise<void> {
  const db = getDb();
  await db.transaction('rw', [db.userState, db.cycles], async () => {
    await putUserStateInTx(state);
    if (decision === null) return;
    const open = (await db.cycles.get(state.cycle_index)) ?? {
      cycle_index: state.cycle_index,
      start_date: decision.date,
      end_date: null,
      review: null,
    };
    await db.cycles.put({ ...open, goals_decision: decision });
  });
}

// =============================================================================
// Remplacement des Plafonds après recalcul de l'historique.
// Les séances et leurs séries ne sont pas touchées : seuls les Plafonds et leurs
// instantanés changent.
// =============================================================================

export interface ReplacePlafondsArgs {
  state: UserState;
  snapshots: ReadonlyArray<Omit<E1rmSnapshotRow, 'id'>>;
}

export async function txReplacePlafonds(args: ReplacePlafondsArgs): Promise<void> {
  const { state, snapshots } = args;
  const db = getDb();
  await db.transaction('rw', [db.userState, db.e1rmSnapshots], async () => {
    await putUserStateInTx(state);
    await db.e1rmSnapshots.clear();
    if (snapshots.length > 0) {
      await db.e1rmSnapshots.bulkAdd(snapshots.map((s) => ({ ...s })));
    }
  });
}
