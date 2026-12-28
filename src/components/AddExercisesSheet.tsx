/**
 * Ajouter des exercices à une séance du programme (construction à l'onboarding,
 * « Modifier le programme »). La liste reste ouverte : on en coche plusieurs de
 * suite, un nouvel appui retire, « Terminé » referme.
 */

import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { Check } from '@/components/icons';
import { Sheet } from '@/components/Sheet';
import type { Catalog } from '@/engine/catalog';
import type { Exercise, GymBrand } from '@/engine/models';
import { displayExerciseName } from '@/lib/catalog-filter';
import { cn } from '@/lib/cn';
import { searchExercises } from '@/lib/favorites';
import { ExerciseEyeButton } from '@/pages/catalogue/ExerciseEyeButton';

interface AddExercisesSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly catalog: Catalog;
  readonly brand: GymBrand | undefined;
  readonly favoriteIds: ReadonlySet<string>;
  /** Exercices déjà dans la séance. */
  readonly pickedIds: ReadonlySet<string>;
  readonly onToggle: (exercise: Exercise) => void;
  readonly disabled?: boolean;
}

export function AddExercisesSheet({ open, onClose, ...rest }: AddExercisesSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Ajouter des exercices">
      <PickList {...rest} onDone={onClose} />
    </Sheet>
  );
}

/** Monté avec la feuille : la recherche repart de zéro à chaque ouverture. */
function PickList({
  catalog,
  brand,
  favoriteIds,
  pickedIds,
  onToggle,
  onDone,
  disabled = false,
}: Omit<AddExercisesSheetProps, 'open' | 'onClose'> & { readonly onDone: () => void }) {
  const [query, setQuery] = useState('');
  const results = useMemo(
    () => searchExercises(catalog.all(), query, favoriteIds),
    [catalog, query, favoriteIds],
  );
  return (
    <div className="flex flex-col gap-3">
      <input
        data-testid="add-exercises-search"
        type="search"
        placeholder="Rechercher un exercice…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full rounded-xl border border-anthracite-700 bg-anthracite-900 px-3 py-2 text-sm text-white outline-none focus:border-sang-700/60"
      />
      <ul className="flex h-[55dvh] flex-col gap-1 overflow-y-auto pr-1">
        {results.length === 0 && (
          <li className="px-2 py-4 text-center text-sm text-anthracite-400">
            Aucun exercice trouvé.
          </li>
        )}
        {results.map((ex) => {
          const on = pickedIds.has(ex.id);
          return (
            <li key={ex.id} className="flex items-stretch gap-2">
              <button
                type="button"
                aria-pressed={on}
                disabled={disabled}
                data-testid={`add-exercises-pick-${ex.id}`}
                onClick={() => onToggle(ex)}
                className={cn(
                  'flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm text-white transition',
                  on
                    ? 'border-sang-500 bg-sang-900/30'
                    : 'border-anthracite-700 bg-anthracite-900 hover:border-sang-700/50',
                )}
              >
                {favoriteIds.has(ex.id) && (
                  <span aria-hidden className="shrink-0 text-amber-400">
                    ★
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">{displayExerciseName(ex, brand)}</span>
                {on && (
                  <span
                    aria-hidden
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sang-600"
                  >
                    <Check />
                  </span>
                )}
              </button>
              <ExerciseEyeButton exercise={ex} brand={brand} />
            </li>
          );
        })}
      </ul>
      <Button fullWidth onClick={onDone} data-testid="add-exercises-done">
        Terminé
      </Button>
    </div>
  );
}
