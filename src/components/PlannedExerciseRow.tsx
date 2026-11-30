/**
 * Ligne d'un exercice dans un programme ou une séance qu'on compose : récap de
 * l'onboarding, « Modifier le programme », création de séance.
 *
 * Les muscles sont sous le nom et le nombre de séries a sa propre ligne : sur
 * une seule, les boutons ne laissaient plus voir que le « s » de « séries ».
 */

import type { ReactNode } from 'react';
import type { Exercise, GymBrand } from '@/engine/models';
import { exercisePrimaires } from '@/engine/models';
import { displayExerciseName } from '@/lib/catalog-filter';
import { muscleLabel } from '@/lib/progress';
import { ChargeBadge } from '@/pages/catalogue/ChargeBadge';
import { ExerciseEyeButton } from '@/pages/catalogue/ExerciseEyeButton';
import { SetsStepper } from './SetsStepper';

interface PlannedExerciseRowProps {
  /** `null` si l'exercice n'est plus au catalogue : on affiche son identifiant. */
  readonly exercise: Exercise | null;
  readonly exerciseId: string;
  readonly brand: GymBrand | undefined;
  readonly sets: number;
  readonly onSetsChange: (next: number) => void;
  readonly onRemove: () => void;
  readonly disabled?: boolean;
  /** Étoile dorée à côté du nom. */
  readonly favorite?: boolean;
  /** Bouton de plus, à droite du nombre de séries. */
  readonly action?: ReactNode;
  readonly setsTestId: string;
  readonly removeTestId: string;
}

export function PlannedExerciseRow({
  exercise,
  exerciseId,
  brand,
  sets,
  onSetsChange,
  onRemove,
  disabled = false,
  favorite = false,
  action,
  setsTestId,
  removeTestId,
}: PlannedExerciseRowProps) {
  const name = exercise === null ? exerciseId : displayExerciseName(exercise, brand);
  const muscles =
    exercise === null ? '' : exercisePrimaires(exercise).map(muscleLabel).join(', ');
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-anthracite-700 bg-anthracite-900 p-2">
      <div className="flex items-center gap-2.5">
        {exercise !== null && <ChargeBadge charge={exercise.charge} size={24} />}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-medium leading-snug text-white">
            {name}
            {favorite && (
              <span aria-hidden style={{ color: '#d4a052' }} className="ml-1">
                ★
              </span>
            )}
          </span>
          {muscles !== '' && (
            <span className="text-[11px] leading-snug text-anthracite-300">{muscles}</span>
          )}
        </div>
        {exercise !== null && <ExerciseEyeButton exercise={exercise} brand={brand} />}
        <button
          type="button"
          data-testid={removeTestId}
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Retirer ${name}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-anthracite-700 text-anthracite-300 transition hover:border-sang-700 hover:text-white disabled:opacity-50"
        >
          ✕
        </button>
      </div>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs text-anthracite-300">
          <SetsStepper
            value={sets}
            onChange={onSetsChange}
            disabled={disabled}
            testid={setsTestId}
            label={name}
          />
          série{sets > 1 ? 's' : ''}
        </span>
        {action}
      </div>
    </div>
  );
}
