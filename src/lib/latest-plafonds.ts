import type { E1rmSnapshotRow } from '@/db/schema';

/** Dernière mesure de chaque exercice (le dernier instantané du jour le plus récent). */
export function latestPlafonds(
  snapshots: ReadonlyArray<Pick<E1rmSnapshotRow, 'exercise_id' | 'date' | 'e1rm'>>,
): Record<string, number> {
  const latest = new Map<string, { date: string; e1rm: number }>();
  for (const { exercise_id, date, e1rm } of snapshots) {
    if (!Number.isFinite(e1rm) || e1rm <= 0) continue;
    const known = latest.get(exercise_id);
    if (known === undefined || date >= known.date) latest.set(exercise_id, { date, e1rm });
  }
  return Object.fromEntries([...latest].map(([id, { e1rm }]) => [id, e1rm]));
}
