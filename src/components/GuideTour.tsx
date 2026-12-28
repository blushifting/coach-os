import { useEffect, useState, type ReactNode } from 'react';
import { GuideBubble } from '@/components/GuideBubble';
import { closeFirstStep, leaveFirstStep, useFirstStep, type FirstStep } from '@/lib/first-steps';

export interface TourStop {
  /** Élément montré (sélecteur, dans le même conteneur `relative`). */
  readonly target: string;
  readonly side: 'below' | 'above';
  readonly wide?: boolean;
  readonly title: ReactNode;
  readonly text: ReactNode;
}

interface GuideTourProps {
  readonly step: FirstStep;
  /** Débuts seulement ; une étape redemandée passe outre. */
  readonly beginner?: boolean;
  readonly stops: readonly TourStop[];
  readonly delayMs?: number;
}

/**
 * Une étape des premiers pas qui se lit bulle après bulle, au bouton : la même
 * bulle glisse d'un élément à l'autre. À rendre dans le conteneur `relative` des
 * éléments montrés (voir `GuideBubble`), et seulement quand il y a de quoi montrer.
 */
export function GuideTour({ step, beginner = true, stops, delayMs }: GuideTourProps) {
  const shown = useFirstStep(step, beginner);
  const [index, setIndex] = useState(0);
  const [goingBack, setGoingBack] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => () => leaveFirstStep(step), [step]);

  const stop = stops[index];
  if (!shown || stop === undefined) return null;
  const last = index === stops.length - 1;
  // Rouverte par le logo : passée, elle reprend où elle en était ; lue, au début.
  const close = (resumeAt: number) => {
    setIndex(resumeAt);
    setClosed(true);
    closeFirstStep(step);
  };
  const go = (to: number) => {
    setGoingBack(to < index);
    setIndex(to);
  };
  const advance = () => (last ? close(0) : go(index + 1));
  return (
    <GuideBubble
      target={stop.target}
      side={stop.side}
      wide={stop.wide}
      title={stop.title}
      count={stops.length > 1 ? `${index + 1} / ${stops.length}` : undefined}
      onBack={index > 0 ? () => go(index - 1) : undefined}
      onSkip={last ? undefined : () => close(index)}
      next={{ label: last ? 'Compris' : 'Suivant', onClick: advance }}
      // Élément absent de l'écran : continuer dans le sens de la lecture.
      onMissing={() => (goingBack && index > 0 ? go(index - 1) : advance())}
      delayMs={closed ? 0 : delayMs}
    >
      {stop.text}
    </GuideBubble>
  );
}
