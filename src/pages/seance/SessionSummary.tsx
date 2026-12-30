import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Concept } from '@/components/Concept';
import { GuideTour, type TourStop } from '@/components/GuideTour';
import { TrendArrow } from '@/components/icons';
import { MuscleVolumeRow } from '@/components/MuscleVolumeRow';
import { formatSets } from '@/components/VolumeBar';
import type { Catalog } from '@/engine/catalog';
import { forceTrend } from '@/engine/feedback';
import type { RepRangeSuggestion } from '@/engine/progression';
import { exerciseNameById } from '@/lib/catalog-filter';
import { cn } from '@/lib/cn';
import {
  countLabel,
  displayedDelta,
  formatDecimal,
  formatNumber,
  formatSigned,
} from '@/lib/format';
import { MOTION } from '@/lib/motion';
import { muscleLabel, volumeScale } from '@/lib/progress';
import { formatLongDate } from '@/lib/session-label';
import type { ExerciseDone, PlafondChange, Range, SessionReport } from '@/lib/session-report';
import { TREND_TEXT } from '@/lib/trend-colors';
import { useGymBrand } from '@/store/selectors';
import { RepRangeSuggestionCard } from './RepRangeSuggestionCard';

interface SessionSummaryProps {
  readonly report: SessionReport;
  readonly catalog: Catalog;
  /** Nom de la séance en mode programme (« Séance B »). */
  readonly name: string | null;
  /** La séance vient d'être terminée : le bilan se déroule, avec ses suites. */
  readonly justDone: boolean;
  /** Première séance de toutes : les bulles d'aide s'affichent. */
  readonly firstSession: boolean;
  /** Exercices dont la fourchette est trop étroite pour ses crans. */
  readonly rangeSuggestions: readonly RepRangeSuggestion[];
}

/** Décalage d'une carte du bilan qui se déroule. */
const cardDelayMs = (index: number): number => index * MOTION.staggerCard;

/**
 * Départ de la première barre : la carte du volume est la troisième, et l'essentiel
 * de son apparition est joué après 260 ms.
 */
const BAR_BASE_DELAY_MS = cardDelayMs(2) + 260;
/** Les bulles attendent que le bilan soit déroulé. */
const GUIDE_DELAY_MS = 1300;

/**
 * Bilan d'une séance : ce qui a été fait, le volume sur 7 jours à cette date, les
 * Plafonds mesurés. Relu plus tard, il est le même, sans animation d'arrivée.
 */
export function SessionSummary({
  report,
  catalog,
  name,
  justDone,
  firstSession,
  rangeSuggestions,
}: SessionSummaryProps) {
  const brand = useGymBrand() ?? undefined;
  const { date, setsCount, exercises, muscleVolume, plafondChanges } = report;
  const tracked = muscleVolume.filter((m) => m.mark !== null);
  const others = muscleVolume.filter((m) => m.mark === null);
  const scale = volumeScale(tracked.map((m) => m.total));
  /** Apparition de la n-ième carte. */
  const reveal = (index: number): { className: string; style?: CSSProperties } =>
    justDone
      ? {
          className: 'motion-safe:animate-reveal-up',
          style: { animationDelay: `${cardDelayMs(index)}ms` },
        }
      : { className: '' };
  const section = (index: number, testId: string, title: ReactNode, children: ReactNode) => {
    const { className, style } = reveal(index);
    return (
      <Card className={cn('flex flex-col gap-2', className)} style={style} data-testid={testId}>
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        {children}
      </Card>
    );
  };

  return (
    <div className="relative flex flex-col gap-3 pb-4" data-testid="session-summary">
      <header {...reveal(0)}>
        <h2 className="font-display text-2xl leading-tight text-white">{formatLongDate(date)}</h2>
        <p className="mt-1 text-sm tabular-nums text-anthracite-200" data-testid="summary-sets">
          {name !== null && `${name}, `}
          {countLabel(exercises.length, 'exercice')}, {countLabel(setsCount, 'série')}
        </p>
      </header>

      {section(
        1,
        'summary-exercises',
        'Exercices faits',
        <ul className="flex flex-col gap-2 text-sm">
          {exercises.map((e) => (
            <li
              key={e.exerciseId}
              className="flex items-baseline justify-between gap-3"
              data-testid={`summary-exo-${e.exerciseId}`}
            >
              <span className="min-w-0 text-white">
                {exerciseNameById(catalog, e.exerciseId, brand)}
              </span>
              <span className="shrink-0 tabular-nums text-anthracite-200">{setsDetail(e)}</span>
            </li>
          ))}
        </ul>,
      )}

      {muscleVolume.length > 0 &&
        section(
          2,
          'summary-muscle-volume',
          <>
            <Concept topic="volumeHebdo">Volume</Concept> sur 7 jours, après la séance
          </>,
          <>
            <div className="flex flex-col">
              {tracked.map((m, i) => (
                <MuscleVolumeRow
                  key={m.muscle}
                  muscle={m.muscle}
                  sets={m.total}
                  mark={m.mark}
                  status={m.status}
                  scale={scale}
                  gained={m.sessionSets}
                  delayMs={justDone ? BAR_BASE_DELAY_MS + i * MOTION.stagger : 0}
                  testId="summary"
                />
              ))}
            </div>
            {tracked.length > 0 && (
              <p className="text-xs text-anthracite-300">En blanc, ce que cette séance a apporté.</p>
            )}
            {others.length > 0 && (
              <p
                className="text-xs leading-relaxed text-anthracite-300"
                data-testid="summary-other-muscles"
              >
                Aussi travaillés&nbsp;:{' '}
                {others
                  .map((m) => `${muscleLabel(m.muscle).toLowerCase()}\u00a0${formatSets(m.total)}`)
                  .join(', ')}
                .
              </p>
            )}
          </>,
        )}

      {section(
        3,
        'summary-plafonds',
        <>
          Évolution des <Concept topic="plafond">Plafonds</Concept>
        </>,
        plafondChanges.length === 0 ? (
          <p className="text-xs leading-relaxed text-anthracite-300">
            Pas de mesure cette fois&nbsp;: tes séries étaient encore faciles.
            {justDone && ' Tu peux mettre plus lourd la prochaine fois.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {plafondChanges.map((c) => (
              <PlafondRow
                key={c.exerciseId}
                change={c}
                name={exerciseNameById(catalog, c.exerciseId, brand)}
              />
            ))}
          </ul>
        ),
      )}

      {rangeSuggestions.map((sg) => (
        <RepRangeSuggestionCard
          key={sg.exercise_id}
          suggestion={sg}
          catalog={catalog}
          style={reveal(4).style}
        />
      ))}

      {justDone && (
        <Link to="/programme" {...reveal(rangeSuggestions.length > 0 ? 5 : 4)}>
          <Button variant="primary" fullWidth data-testid="btn-back-programme" tabIndex={-1}>
            Retour à l'accueil
          </Button>
        </Link>
      )}

      <GuideTour
        step="summary"
        beginner={justDone && firstSession}
        delayMs={justDone ? GUIDE_DELAY_MS : undefined}
        stops={summaryStops(report)}
      />
    </div>
  );
}

/** « 8 » ou « 8–12 ». */
function rangeText({ min, max }: Range): string {
  return min === max ? formatNumber(min) : `${formatNumber(min)}–${formatNumber(max)}`;
}

/** « 3 × 8–12, 40 kg », ou « 3 × 12 reps » sans charge. */
function setsDetail({ sets, reps, loadKg }: ExerciseDone): string {
  const done = `${sets}\u00a0×\u00a0${rangeText(reps)}`;
  return loadKg.max === 0 ? `${done}\u00a0reps` : `${done}, ${rangeText(loadKg)}\u00a0kg`;
}

/** Premier bilan : comment se lisent les barres, puis le Plafond. */
function summaryStops({ muscleVolume, plafondChanges }: SessionReport): TourStop[] {
  const shown = muscleVolume.find((m) => m.mark !== null);
  const helper = muscleVolume.find((m) => m.helped);
  const plafond = plafondChanges[0];
  const stops: TourStop[] = [];
  if (shown !== undefined && shown.mark !== null) {
    stops.push(
      {
        target: `[data-testid="summary-muscle-${shown.muscle}"]`,
        side: 'below',
        title: 'Le volume travaillé',
        text: 'Tes séries des 7 derniers jours, muscle par muscle.',
      },
      {
        target: `[data-testid="summary-bar-${shown.muscle}"]`,
        side: 'below',
        title: "L'objectif du muscle",
        text: `Le trait marque les ${formatSets(shown.mark)} séries à atteindre en 7 jours.`,
      },
    );
  }
  if (helper !== undefined) {
    stops.push({
      target:
        helper.mark === null
          ? '[data-testid="summary-other-muscles"]'
          : `[data-testid="summary-muscle-${helper.muscle}"]`,
      side: 'below',
      title: 'Les muscles synergistes',
      text: 'Ils aident le mouvement et peuvent donc compter comme une demi-série.',
    });
  }
  if (plafond !== undefined) {
    stops.push({
      target: `[data-testid="plafond-${plafond.exerciseId}"]`,
      side: 'above',
      title: 'Ton Plafond',
      text: "Ta charge maximale sur cet exercice. C'est ton indicateur de progrès.",
    });
  }
  return stops;
}

/**
 * Le Plafond d'un exercice après la séance : « X kg · 1re mesure », ou « X → Y kg »
 * avec sa tendance. Elle compare la séance, avant lissage, au Plafond d'avant
 * (`forceTrend`) ; la flèche double la couleur.
 */
function PlafondRow({ change, name }: { change: PlafondChange; name: string }) {
  const { exerciseId, oldE, newE } = change;
  // L'écart des deux valeurs affichées, pour que le compte tombe juste.
  const delta = oldE === null ? 0 : displayedDelta(oldE, newE);
  const trend = forceTrend(change.gainReps);
  return (
    <li
      data-testid={`plafond-${exerciseId}`}
      data-direction={oldE === null ? 'first' : trend}
      className="flex items-baseline justify-between gap-2 text-sm"
    >
      <span className="min-w-0 flex-1 truncate text-white">{name}</span>
      {oldE === null ? (
        <span className={cn('shrink-0 tabular-nums', TREND_TEXT.up)}>
          {formatDecimal(newE)}&nbsp;kg · 1re&nbsp;mesure
        </span>
      ) : (
        <span className={cn('flex shrink-0 items-baseline gap-1 tabular-nums', TREND_TEXT[trend])}>
          <TrendArrow trend={trend} className="self-center text-[0.9em]" />
          {formatDecimal(oldE)} → {formatDecimal(newE)}&nbsp;kg
          {delta !== 0 && <span className="text-xs">({formatSigned(delta)})</span>}
        </span>
      )}
    </li>
  );
}
