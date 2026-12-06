/**
 * Lecture de la base locale, pour vérifier ce qu'une transaction ou un import y
 * a écrit. L'app, elle, lit tout d'un coup au démarrage (`useEngine`).
 */

import type { EquipmentOverride } from '@/engine/models';
import { getDb } from '@/db/schema';
import type { CycleRow, E1rmSnapshotRow, FeedbackRow, SessionRow } from '@/db/schema';

export function listAllCycles(): Promise<CycleRow[]> {
  return getDb().cycles.orderBy('cycle_index').toArray();
}

export function listAllSessions(): Promise<SessionRow[]> {
  return getDb().sessions.orderBy('seance_date').toArray();
}

export function listSessionsByCycle(cycle_index: number): Promise<SessionRow[]> {
  return getDb().sessions.where('cycle_index').equals(cycle_index).sortBy('seance_date');
}

export function listAllFeedbacks(): Promise<FeedbackRow[]> {
  return getDb().feedbacks.orderBy('seance_date').toArray();
}

export function listAllSnapshots(): Promise<E1rmSnapshotRow[]> {
  return getDb().e1rmSnapshots.orderBy('date').toArray();
}

/** Les réglages de matériel, sous la forme qu'en a l'état utilisateur. */
export async function loadOverridesAsRecord(): Promise<Record<string, EquipmentOverride>> {
  const out: Record<string, EquipmentOverride> = {};
  for (const r of await getDb().equipmentOverrides.toArray()) {
    out[r.exercise_id] = {
      inc_kg: r.inc_kg,
      min_load_kg: r.min_load_kg,
      max_load_kg: r.max_load_kg,
      pdc_only: r.pdc_only ?? null,
    };
  }
  return out;
}
