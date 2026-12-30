import type { ReactNode } from 'react';
import { ChargeType, type Exercise } from '@/engine/models';
import type { FirstDayNext, RepRange } from '@/engine/progression';
import { RPE_RESERVE_FLOOR } from '@/engine/feedback';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import type { SetEntry } from '@/lib/session-runner';

interface FirstDayBannerProps {
  readonly exercise: Exercise;
  readonly range: RepRange;
  /** Sans charge à régler. */
  readonly bodyweightOnly: boolean;
  /** Dernière série faite ; `null` : rien encore. */
  readonly last: SetEntry | null;
  /** Ce qu'elle dit de la charge suivante. */
  readonly next: FirstDayNext | null;
  /** Il bat deux fois en bleu, avec la case concernée. */
  readonly calling: boolean;
}

/**
 * Le premier jour d'un exercice : quoi faire maintenant, juste au-dessus de la
 * série en cours. Il est remonté à chaque série : le battement repart.
 */
export function FirstDayBanner(props: FirstDayBannerProps) {
  const message = messageFor(props);
  if (message === null) return null;
  return (
    <div
      role="status"
      data-testid="first-day-banner"
      className={cn(
        // La marge du haut laisse voir le halo : le corps de la carte est rogné.
        'mt-1 rounded-lg border border-blue-700/40 bg-blue-900/20 px-3 py-2 text-sm leading-relaxed text-anthracite-100',
        props.calling && 'motion-safe:animate-call-blue',
      )}
    >
      <p className="font-semibold text-blue-200">{message.title}</p>
      <p>{message.text}</p>
    </div>
  );
}

function messageFor({
  exercise,
  range,
  bodyweightOnly,
  last,
  next,
}: FirstDayBannerProps): { readonly title: ReactNode; readonly text: ReactNode } | null {
  const stop = <>Arrête-toi quand il te reste 1&nbsp;ou&nbsp;2&nbsp;reps</>;
  const stopEvenPast = (
    <>
      {stop}, même si tu as dépassé&nbsp;{range.high}.
    </>
  );
  if (bodyweightOnly) {
    if (last === null) return { title: 'On apprend ton niveau', text: <>{stop}.</> };
    const tooEasy = last.rpe !== null && last.rpe <= RPE_RESERVE_FLOOR;
    return tooEasy ? { title: 'Tu peux en faire plus', text: <>{stop}.</> } : null;
  }

  const assisted = exercise.charge === ChargeType.BODYWEIGHT_ASSISTED;
  if (last === null || next === null) {
    return {
      title: assisted ? 'Trouve ton assistance' : 'Trouve ta charge',
      text: (
        <>
          Choisis une {assisted ? 'assistance' : 'charge'}
          {exercise.charge === ChargeType.DUMBBELL && ' par haltère'} pour faire {range.low} à{' '}
          {range.high}&nbsp;reps. {stopEvenPast}
        </>
      ),
    };
  }
  const load = <>{formatNumber(next.load_kg)}&nbsp;kg</>;
  if (next.load_kg !== last.load_kg) {
    return next.suggestion
      ? {
          title: assisted ? "Tu peux mettre moins d'assistance" : 'Tu peux mettre plus lourd',
          text: (
            <>
              Essaie {load}, ou une autre {assisted ? 'assistance' : 'charge'} de ton choix. {stop}.
            </>
          ),
        }
      : { title: <>Série suivante&nbsp;: {load}</>, text: stopEvenPast };
  }
  const tooHard =
    last.reps !== null &&
    last.reps < range.low &&
    last.rpe !== null &&
    last.rpe > RPE_RESERVE_FLOOR;
  return {
    title: assisted ? 'Garde cette assistance' : 'Garde cette charge',
    text: tooHard ? "Kotsh n'en connaît pas de plus légère." : stopEvenPast,
  };
}
