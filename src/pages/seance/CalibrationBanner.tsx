/**
 * Banner de calibration affiché au-dessus des séries d'un exo en séance.
 * Apparaît si la confidence est
 * `'not_calibrated'` ou `'stale'`.
 *
 * États affichés (du plus rare au plus fréquent) :
 *  - `liveE1rm !== null` : au moins une série fiable cochée. On affiche
 *    "Plafond appris : X kg" (moyenne pondérée des séries fiables, cohérent
 *    avec l'algo fin-de-séance).
 *  - Dernière série cochée non fiable (trop facile, n_équiv > 15) : message
 *    correctif + charge auto-suggérée pour la série suivante. L'user comprend
 *    pourquoi ça n'a pas calibré et a un point de départ pour la suivante.
 *  - Aucune série cochée encore : texte pédagogique appuyé sur l'importance
 *    d'aller chercher un effort 7-8/10.
 *
 * Bandeau invisible si `confidence === 'measured'` (mode normal, vue épurée).
 */

import { useMemo } from 'react';
import { Concept } from '@/components/Concept';
import type { Exercise } from '@/engine/models';
import { formatDecimal, formatNumber } from '@/lib/format';
import {
  computeLiveE1rmFromEntries,
  lastCheckedSetTooEasy,
  suggestNextLoadAfterTooEasy,
  type SetEntry,
} from '@/lib/session-runner';
import type { E1rmConfidence } from '@/lib/calibration-status';

interface CalibrationBannerProps {
  readonly exercise: Exercise;
  readonly bodyweightKg: number;
  readonly confidence: E1rmConfidence;
  readonly entries: ReadonlyArray<SetEntry>;
  /** Exercice sans charge à régler : c'est son niveau qu'on apprend, pas sa charge. */
  readonly bodyweightOnly: boolean;
}

export function CalibrationBanner({
  exercise,
  bodyweightKg,
  confidence,
  entries,
  bodyweightOnly,
}: CalibrationBannerProps) {
  const liveE1rm = useMemo(
    () =>
      computeLiveE1rmFromEntries(exercise, bodyweightKg, entries, {
        informativeOnly: true,
      }),
    [exercise, bodyweightKg, entries],
  );
  const tooEasy = useMemo(
    () => (liveE1rm === null ? lastCheckedSetTooEasy(entries) : null),
    [entries, liveE1rm],
  );
  const suggestedLoad = useMemo(() => {
    if (tooEasy === null) return null;
    return suggestNextLoadAfterTooEasy({
      exercise,
      bodyweightKg,
      reps: tooEasy.reps,
      rpe: tooEasy.rpe,
      load_kg: tooEasy.load_kg,
    });
  }, [tooEasy, exercise, bodyweightKg]);

  if (confidence === 'measured') return null;

  const isStale = confidence === 'stale';

  return (
    <div
      data-testid={`calibration-banner-${exercise.id}`}
      data-confidence={confidence}
      className="-mx-1 mb-1 flex flex-col gap-1.5 rounded-lg border border-blue-700/40 bg-blue-900/20 px-3 py-2 text-xs leading-relaxed text-anthracite-100"
    >
      {liveE1rm !== null ? (
        <p className="text-blue-200">
          <span className="font-semibold text-white">
            <Concept topic="plafond">Plafond</Concept> appris&nbsp;:{' '}
            {formatDecimal(liveE1rm)}&nbsp;kg
          </span>{' '}
          — les séries suivantes sont ajustées automatiquement.
        </p>
      ) : tooEasy !== null ? (
        <p>
          <span className="font-semibold text-blue-300">
            Trop facile pour mesurer ton Plafond
          </span>{' '}
          — approche-toi le plus possible de l'échec.
          {suggestedLoad !== null ? (
            <>
              {' '}
              À la série suivante, essaie autour de{' '}
              <span className="font-semibold text-white">
                {formatNumber(suggestedLoad)}&nbsp;kg
              </span>
              .
            </>
          ) : null}
        </p>
      ) : (
        <p>
          <span className="font-semibold text-blue-300">
            {isStale
              ? 'À recalibrer'
              : bodyweightOnly
                ? 'On apprend ton niveau'
                : 'On apprend ta charge'}
          </span>{' '}
          —{' '}
          {isStale ? (
            "Ton Plafond n'a pas été mesuré depuis un moment, on va le rafraîchir."
          ) : (
            <>
              pour mesurer ton Plafond, approche-toi le plus possible de
              l'<Concept topic="echec">échec</Concept> sur cette série. C'est
              cette intensité qui permet à Kotsh de l'apprendre.
            </>
          )}
        </p>
      )}
    </div>
  );
}
