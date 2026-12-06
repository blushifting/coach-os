import { photosFor } from '@/data/exercise-photos';
import { aUneAnimation } from '@/components/ExerciseAnimation';

/** Un exercice a-t-il un aperçu du mouvement (animation ou photos) ? Sinon, pas de bouton « œil ». */
export function apercuDisponible(exerciseId: string): boolean {
  return aUneAnimation(exerciseId) || photosFor(exerciseId) !== null;
}
