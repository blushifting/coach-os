/**
 * La carte de départ (le principe, et la porte vers le mode programme), puis un
 * écran par muscle avec ses
 * exercices animés (2 × 2, ou en triangle s'il n'y en a que 3). On en coche un ou
 * plusieurs ; « Voir les autres » ouvre le reste du catalogue pour ce muscle.
 */

import { useEffect, useState } from 'react';
import { aUneAnimation, SharedExerciseAnimation } from '@/components/ExerciseAnimation';
import { Sheet } from '@/components/Sheet';
import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import type { Catalog } from '@/engine/catalog';
import type { GymBrand, Muscle } from '@/engine/models';
import { displayExerciseName } from '@/lib/catalog-filter';
import { cn } from '@/lib/cn';
import { chosenFor } from '@/lib/onboarding-state';
import { muscleLabel } from '@/lib/progress';
import { ChargeBadge } from '@/pages/catalogue/ChargeBadge';
import { CardTitle } from './OnboardingFrame';

function Tick({ size = 14 }: { readonly size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

/**
 * Quatre cases : la deuxième reste cochée, la troisième se coche et se décoche
 * lentement, pour montrer qu'on peut en choisir plusieurs.
 */
const MINI = EXERCISE_CHOICES.pectoraux.slice(0, 4);

function MiniGrid({ catalog }: { readonly catalog: Catalog }) {
  const [third, setThird] = useState(false);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setThird(true);
      return;
    }
    const t = window.setInterval(() => setThird((x) => !x), 1600);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div aria-hidden="true" className="mx-auto grid w-40 grid-cols-2 gap-2">
      {[false, true, third, false].map((on, i) => (
        <span
          key={i}
          className={cn(
            'relative aspect-square rounded-xl border-2 bg-anthracite-800 transition-colors duration-300',
            on ? 'border-sang-500' : 'border-anthracite-700',
            on && i === 2 && 'motion-safe:animate-choice-pulse',
          )}
        >
          {MINI[i] !== undefined && catalog.has(MINI[i]) && aUneAnimation(MINI[i]) && (
            <span className="block h-full w-full p-1">
              <SharedExerciseAnimation
                exerciseId={MINI[i]}
                muscles={catalog.get(MINI[i]).muscles}
              />
            </span>
          )}
          {on && (
            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-sang-600 text-white">
              <Tick size={12} />
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Après les muscles : le principe de l'app en deux phrases (la séance se prépare
 * au jour le jour), et ce qu'on attend de l'utilisateur, ses exercices préférés.
 * Le mode programme est le second bouton.
 */
export function StartCard({ catalog }: { readonly catalog: Catalog }) {
  return (
    <div className="flex min-h-full flex-col p-5" data-testid="start-card">
      <CardTitle>Ta séance, prête chaque jour</CardTitle>
      <div className="flex flex-1 flex-col justify-center gap-6 py-6">
        <p lang="fr" className="text-base leading-relaxed text-anthracite-100">
          Pas de programme à suivre à la lettre&nbsp;: chaque fois que tu viens, Kotsh compose ta
          séance du jour afin d'atteindre tes objectifs.
        </p>
        {/* Ce qui vient aux écrans suivants : un aperçu, rien à toucher ici. */}
        <section
          aria-label="Étape suivante"
          className="flex flex-col gap-4 rounded-2xl border border-anthracite-700 bg-anthracite-900/60 p-4"
        >
          <span className="self-start rounded-full bg-anthracite-700 px-2.5 py-0.5 text-[11px] font-medium text-anthracite-100">
            Étape suivante
          </span>
          <p className="text-lg font-semibold leading-snug text-white">
            Toi, tu choisis seulement tes exercices préférés.
          </p>
          <MiniGrid catalog={catalog} />
          <p lang="fr" className="text-sm leading-relaxed text-anthracite-200">
            Pour chaque muscle, coches-en un ou plusieurs. Pas d'avis&nbsp;? On prend celui marqué
            «&nbsp;Par défaut&nbsp;».
          </p>
        </section>
      </div>
    </div>
  );
}

export function ExerciseChoiceCard({
  muscle,
  develop,
  chosen,
  onToggle,
  catalog,
  brand,
  onSetAside,
}: {
  readonly muscle: Muscle;
  /** À développer (sinon à entretenir). */
  readonly develop: boolean;
  readonly chosen: ReadonlySet<string>;
  readonly onToggle: (exerciseId: string) => void;
  readonly catalog: Catalog;
  readonly brand: GymBrand | undefined;
  /** Le muscle passe sans objectif. `null` : c'est le seul à développer, il en faut un. */
  readonly onSetAside: (() => void) | null;
}) {
  const [othersOpen, setOthersOpen] = useState(false);
  const proposed = EXERCISE_CHOICES[muscle].filter((id) => catalog.has(id));
  const none = chosenFor(muscle, chosen, catalog).length === 0;
  const others = catalog.for_muscle_primary(muscle).filter((e) => !proposed.includes(e.id));
  const othersChosen = others.filter((e) => chosen.has(e.id)).length;

  return (
    <div className="flex flex-col gap-4 p-4" data-testid={`exercises-${muscle}`}>
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-1.5 text-xs text-anthracite-200">
          <span
            aria-hidden="true"
            className={cn('h-2 w-2 rounded-full', develop ? 'bg-amber-400' : 'bg-yellow-700')}
          />
          {develop ? 'À développer' : 'À entretenir'}
        </span>
        <CardTitle help="Choisis un ou plusieurs exercices.">{muscleLabel(muscle)}</CardTitle>
      </div>

      <div className="grid grid-cols-4 gap-2.5" role="group" aria-label={muscleLabel(muscle)}>
        {proposed.map((id, i) => {
          const ex = catalog.get(id);
          const on = chosen.has(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(id)}
              data-testid={`choice-${id}`}
              className={cn(
                'relative col-span-2 flex flex-col overflow-hidden rounded-2xl border-2 bg-gradient-to-b from-anthracite-800 to-anthracite-900 text-left transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-anthracite-950',
                proposed.length === 3 && i === 0 && 'col-start-2',
                on ? 'border-sang-500 motion-safe:animate-choice-pulse' : 'border-anthracite-700',
              )}
            >
              <span className="mx-auto block aspect-square w-[88%]">
                {aUneAnimation(id) && <SharedExerciseAnimation exerciseId={id} muscles={ex.muscles} />}
              </span>
              <span className="flex min-h-[2.75rem] items-center justify-center px-2 pb-2 text-center text-[13px] font-medium leading-tight text-white">
                {displayExerciseName(ex, brand)}
              </span>
              {on && (
                <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-sang-600 text-white">
                  <Tick />
                </span>
              )}
              {i === 0 && none && (
                <span className="absolute left-2 top-2 rounded-full bg-anthracite-700 px-2 py-0.5 text-[11px] font-medium text-anthracite-100">
                  Par défaut
                </span>
              )}
            </button>
          );
        })}
      </div>

      {others.length > 0 && (
        <button
          type="button"
          onClick={() => setOthersOpen(true)}
          data-testid="choice-others"
          className="mx-auto flex min-h-[44px] items-center px-3 text-sm text-anthracite-200 underline decoration-anthracite-500 underline-offset-4 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60"
        >
          {othersChosen > 0
            ? `Voir les autres (${othersChosen} choisi${othersChosen > 1 ? 's' : ''})`
            : 'Voir les autres'}
        </button>
      )}

      {onSetAside !== null && (
        <button
          type="button"
          onClick={onSetAside}
          data-testid="choice-aside"
          className="-mt-3 mx-auto flex min-h-[44px] items-center px-3 text-sm text-anthracite-200 underline decoration-anthracite-500 underline-offset-4 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60"
        >
          Laisser ce muscle de côté
        </button>
      )}

      <Sheet
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        title="Autres exercices"
        subtitle={muscleLabel(muscle)}
      >
        <ul className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
          {others.map((e) => {
            const on = chosen.has(e.id);
            return (
              <li key={e.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onToggle(e.id)}
                  className={cn(
                    'flex min-h-[52px] w-full items-center gap-3 rounded-xl border px-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60',
                    on ? 'border-sang-500 bg-sang-900/30' : 'border-anthracite-700 bg-anthracite-800',
                  )}
                >
                  <ChargeBadge charge={e.charge} size={28} />
                  <span className="min-w-0 flex-1 text-sm font-medium text-white">
                    {displayExerciseName(e, brand)}
                  </span>
                  {on && (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sang-600 text-white">
                      <Tick />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </div>
  );
}
