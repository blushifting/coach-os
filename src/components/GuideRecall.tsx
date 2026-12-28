import { replayFirstSteps, useRecall } from '@/lib/first-steps';

/**
 * Logo d'aide, en haut à droite : il clignote quelques secondes quand on vient de
 * fermer les bulles d'un écran, puis reste là pour les rouvrir tant qu'on ne quitte
 * pas cet écran. En miroir du K, sur la ligne des titres : il ne couvre rien.
 */
export function GuideRecall() {
  const step = useRecall();
  if (step === null) return null;
  return (
    <button
      type="button"
      onClick={() => replayFirstSteps([step])}
      aria-label="Revoir l'aide de cet écran"
      data-testid="guide-recall"
      className="absolute right-1.5 z-20 flex h-11 w-11 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
      style={{ top: 'max(env(safe-area-inset-top), 0.3rem)' }}
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-violet-500/70 bg-[#241e33] text-sm font-semibold text-violet-200 motion-safe:animate-recall-blink">
        ?
      </span>
    </button>
  );
}
