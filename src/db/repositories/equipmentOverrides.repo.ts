import type { EquipmentOverride } from '@/engine/models';
import { getDb } from '../schema';

export async function upsertOverride(
  exercise_id: string,
  override: EquipmentOverride,
): Promise<void> {
  await getDb().equipmentOverrides.put({
    exercise_id,
    inc_kg: override.inc_kg,
    min_load_kg: override.min_load_kg,
    max_load_kg: override.max_load_kg,
    pdc_only: override.pdc_only,
  });
}

export async function deleteOverride(exercise_id: string): Promise<void> {
  await getDb().equipmentOverrides.delete(exercise_id);
}
