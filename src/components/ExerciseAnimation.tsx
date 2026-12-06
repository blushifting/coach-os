/**
 * Animations d'exercice, chargées à la demande.
 *
 * Le moteur 3D et les poses (`animations-3d.tsx`) forment un fichier à part :
 * le démarrage de l'app ne les lit pas. `prechargerAnimations` le lit dès que
 * l'app est au repos, si bien qu'à l'ouverture d'une fiche il est déjà prêt.
 * Hors ligne, ce fichier est dans le cache de l'app comme les autres.
 *
 * Savoir si un exercice s'anime ne demande pas le moteur : `aUneAnimation`
 * lit la liste légère des poses validées.
 */

import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { POSES_VALIDEES } from '@/visuels/poses/valides';
import type { AnimationProps } from './animations-3d';

/** L'exercice a-t-il une animation validée ? */
export function aUneAnimation(exerciseId: string): boolean {
  return POSES_VALIDEES.has(exerciseId);
}

let chargement: Promise<typeof import('./animations-3d')> | null = null;
function charger(): Promise<typeof import('./animations-3d')> {
  // Un échec (fichier introuvable) n'est pas retenu : la prochaine fiche réessaie.
  chargement ??= import('./animations-3d').catch((e: unknown) => {
    chargement = null;
    throw e;
  });
  return chargement;
}

/** Lit le moteur des animations quand le téléphone n'a rien d'autre à faire. */
export function prechargerAnimations(): void {
  const lancer = (): void => {
    charger().catch(() => undefined);
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(lancer, { timeout: 3000 });
  else window.setTimeout(lancer, 1000);
}

type FicheProps = AnimationProps & { readonly onIndisponible: () => void };

/** Si le fichier ne se charge pas, l'exercice se montre comme sans WebGL. */
function Indisponible({ onIndisponible }: { readonly onIndisponible?: () => void }) {
  useEffect(() => onIndisponible?.(), [onIndisponible]);
  return null;
}

const Fiche = lazy(() =>
  charger().then(
    (m) => ({ default: m.ExerciseAnimation as ComponentType<FicheProps> }),
    () => ({ default: Indisponible as ComponentType<FicheProps> }),
  ),
);
const Carte = lazy(() =>
  charger().then(
    (m) => ({ default: m.SharedExerciseAnimation as ComponentType<AnimationProps> }),
    () => ({ default: Indisponible as ComponentType<AnimationProps> }),
  ),
);

// Le temps du chargement, la place de la toile est gardée : rien ne bouge à l'arrivée de l'animation.
const place = <div aria-hidden="true" className="block aspect-square w-full" />;

/**
 * Animation d'un exercice dans sa fiche : le mannequin en 3D qui fait le
 * mouvement, à faire tourner au doigt. Sans WebGL, prévient le parent
 * (`onIndisponible`), qui se replie sur la silhouette et les photos.
 */
export function ExerciseAnimation(props: FicheProps) {
  return (
    <Suspense fallback={place}>
      <Fiche {...props} />
    </Suspense>
  );
}

/** Une animation parmi plusieurs à l'écran, avec un seul rendu WebGL partagé. */
export function SharedExerciseAnimation(props: AnimationProps) {
  return (
    <Suspense fallback={place}>
      <Carte {...props} />
    </Suspense>
  );
}
