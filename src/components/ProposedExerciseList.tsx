import type { Catalog } from '@/engine/catalog';
import { displayExerciseName } from '@/lib/catalog-filter';
import type { ProposedItem } from '@/lib/session-proposal';
import { ChargeBadge } from '@/pages/catalogue/ChargeBadge';
import { useGymBrand } from '@/store/selectors';

/**
 * Exercices d'une séance proposée ou prévue, avec leurs séries (calendrier).
 * Un exercice absent du catalogue garde son identifiant.
 */
export function ProposedExerciseList({
  items,
  catalog,
  testId,
}: {
  readonly items: readonly ProposedItem[];
  readonly catalog: Catalog | null;
  readonly testId?: string;
}) {
  const brand = useGymBrand() ?? undefined;
  return (
    <ul
      data-testid={testId}
      className="flex flex-col divide-y divide-anthracite-700/70 rounded-xl border border-anthracite-700 bg-anthracite-800 px-3"
    >
      {items.map(({ exercise_id, sets }, i) => {
        const ex = catalog !== null && catalog.has(exercise_id) ? catalog.get(exercise_id) : null;
        return (
          <li key={`${exercise_id}-${i}`} className="flex min-h-[44px] items-center gap-3 py-2">
            {ex !== null && <ChargeBadge charge={ex.charge} size={24} />}
            <span className="min-w-0 flex-1 text-sm text-white">
              {ex !== null ? displayExerciseName(ex, brand) : exercise_id}
            </span>
            <span className="shrink-0 text-sm tabular-nums text-anthracite-200">
              {sets} série{sets > 1 ? 's' : ''}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
