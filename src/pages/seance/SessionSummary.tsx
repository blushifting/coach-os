import { Link } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Concept } from '@/components/Concept';
import { GuideTour, type TourStop } from '@/components/GuideTour';
import { TrendArrow } from '@/components/icons';
import type { Catalog } from '@/engine/catalog';
import { exerciseNameById } from '@/lib/catalog-filter';
import { useGymBrand } from '@/store/selectors';
import { cn } from '@/lib/cn';
import { MOTION } from '@/lib/motion';
import { useCountUp } from '@/hooks/useMotion';
import { sessionNameOrDate } from '@/lib/session-label';
import { muscleLabel, volumeScale } from '@/lib/progress';
import { useCoachOsStore } from '@/store';
import { formatSets, markLabel, VolumeBar, VOLUME_TEXT } from '@/components/VolumeBar';
import type { RepRangeSuggestion } from '@/engine/progression';
import { RepRangeSuggestionCard } from './RepRangeSuggestionCard';
import { forceTrend } from '@/engine/feedback';
import { displayedDelta, formatDecimal, formatSigned, setsWord } from '@/lib/format';
import { TREND_TEXT } from '@/lib/trend-colors';
import type {
  PlafondChange,
  SessionMuscleVolume,
  SessionSummaryData,
} from '@/lib/session-runner';

interface SessionSummaryProps {
  readonly label: string;
  /** Nom custom de la séance, s'il y en a un. */
  readonly customName?: string | null;
  /** Date de la séance : le nom d'une séance sans nom. */
  readonly seanceDate: string;
  readonly data: SessionSummaryData;
  readonly catalog: Catalog | null;
  /** Exercices dont la fourchette est trop étroite pour ses crans. */
  readonly rangeSuggestions?: readonly RepRangeSuggestion[];
  readonly onClose: () => void;
}

/**
 * Chorégraphie du bilan.
 *
 * Le bilan est un écran de LECTURE : on s'autorise ~1,3 s de mouvement total, là
 * où la séance reste sous `MOTION.action` (on y consulte l'app entre deux séries).
 *
 * Les cartes arrivent en cascade. À l'intérieur de la carte volume, les lignes ne
 * rejouent PAS de cascade d'apparition : un mouvement dans un mouvement se lit
 * mal. C'est le remplissage décalé des barres qui porte la cascade.
 */
const cardDelayMs = (index: number): number => index * MOTION.staggerCard;

/**
 * Instant où la première barre démarre. La carte volume (index 2) apparaît à
 * `cardDelayMs(2)` et son `reveal-up` dure 420 ms, mais sa courbe est très rapide
 * au début : à 420 ms l'essentiel du fondu est joué, la barre peut partir.
 */
const BAR_BASE_DELAY_MS = cardDelayMs(2) + 260;
/** Les bulles attendent que le bilan soit déroulé. */
const GUIDE_DELAY_MS = 1300;

/**
 * Écran "État C" — bilan post-séance (cf. 08 §199).
 * Volume du jour, comparaison à la semaine dernière (même `label`), PR.
 */
export function SessionSummary({
  label,
  customName,
  seanceDate,
  data,
  catalog,
  rangeSuggestions = [],
  onClose,
}: SessionSummaryProps) {
  const brand = useGymBrand() ?? undefined;
  // Cette séance comprise : elle vient d'être enregistrée.
  const firstSession = useCoachOsStore((s) => s.history.feedbacks.length === 1);
  return (
    <div className="relative flex flex-col gap-3" data-testid="session-summary">
      <Card
        className="motion-safe:animate-reveal-up"
        style={{ animationDelay: `${cardDelayMs(0)}ms` }}
      >
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-wide text-anthracite-300">
            Bilan — {sessionNameOrDate({ custom_name: customName, label, seance_date: seanceDate })}
          </span>
          <span className="text-lg font-semibold text-white">
            Séance terminée
          </span>
        </div>
      </Card>

      <Card
        className="flex items-baseline gap-3 motion-safe:animate-reveal-up"
        style={{ animationDelay: `${cardDelayMs(1)}ms` }}
        data-testid="summary-sets"
      >
        <span className="font-display text-2xl font-semibold text-white tabular-nums">
          {data.setsCount}
        </span>
        <span className="text-sm text-anthracite-200">
          série{data.setsCount > 1 ? 's' : ''}
        </span>
        <span className="ml-auto text-sm tabular-nums text-anthracite-300">
          {data.exerciseCount} exercice{data.exerciseCount > 1 ? 's' : ''}
        </span>
      </Card>

      {data.muscleVolume.length > 0 && (
        <Card
          className="flex flex-col gap-2.5 motion-safe:animate-reveal-up"
          style={{ animationDelay: `${cardDelayMs(2)}ms` }}
          data-testid="summary-muscle-volume"
        >
          <h3 className="text-sm font-semibold text-white">
            <Concept topic="volumeHebdo">Volume</Concept> par muscle · cette semaine
          </h3>
          {data.muscleVolume.map((m, i) => (
            <MuscleVolumeRow
              key={m.muscle}
              data={m}
              scale={volumeScale(data.muscleVolume.map((v) => v.weekTotal))}
              delayMs={BAR_BASE_DELAY_MS + i * MOTION.stagger}
            />
          ))}
        </Card>
      )}

      <Card
        data-testid="summary-plafonds"
        className="flex flex-col gap-2 motion-safe:animate-reveal-up"
        style={{ animationDelay: `${cardDelayMs(3)}ms` }}
      >
        <h3 className="text-sm font-semibold text-white">
          Évolution des <Concept topic="plafond">Plafonds</Concept>
        </h3>
        {data.plafondChanges.length === 0 ? (
          <p className="text-xs text-anthracite-300">
            Pas de mesure cette fois&nbsp;: tes séries étaient encore faciles. Tu peux mettre plus
            lourd la prochaine fois.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {data.plafondChanges.map((c) => (
              <PlafondRow
                key={c.exerciseId}
                change={c}
                name={exerciseNameById(catalog, c.exerciseId, brand)}
              />
            ))}
          </ul>
        )}
      </Card>

      {rangeSuggestions.map((sg) => (
        <RepRangeSuggestionCard
          key={sg.exercise_id}
          suggestion={sg}
          catalog={catalog}
          style={{ animationDelay: `${cardDelayMs(4)}ms` }}
        />
      ))}

      <div
        className="flex flex-col gap-2 motion-safe:animate-reveal-up"
        style={{ animationDelay: `${cardDelayMs(rangeSuggestions.length > 0 ? 5 : 4)}ms` }}
      >
        <Link to="/programme">
          <Button variant="primary" fullWidth onClick={onClose} data-testid="btn-back-programme">
            Retour à l'accueil
          </Button>
        </Link>
      </div>

      <GuideTour
        step="summary"
        beginner={firstSession}
        delayMs={GUIDE_DELAY_MS}
        stops={summaryStops(data)}
      />
    </div>
  );
}

/** Premier bilan : comment se lisent les barres, puis le Plafond. */
function summaryStops({ muscleVolume, plafondChanges }: SessionSummaryData): TourStop[] {
  const shown = muscleVolume.find((m) => m.mark !== null) ?? muscleVolume[0];
  const helper = muscleVolume.find((m) => m.helped);
  const plafond = plafondChanges[0];
  const stops: TourStop[] = [];
  if (shown !== undefined) {
    stops.push({
      target: `[data-testid="summary-muscle-${shown.muscle}"]`,
      side: 'below',
      title: 'Le volume travaillé',
      text: `« +${formatSets(shown.sessionSets)} » : séries effectuées cette séance. À droite, le total cette semaine.`,
    });
    if (shown.mark !== null) {
      stops.push({
        target: `[data-testid="summary-bar-${shown.muscle}"]`,
        side: 'below',
        title: "L'objectif de la semaine",
        text: `Le trait marque les ${formatSets(shown.mark)} séries à atteindre pour ce muscle.`,
      });
    }
  }
  if (helper !== undefined) {
    stops.push({
      target: `[data-testid="summary-muscle-${helper.muscle}"]`,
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
 * Formate une valeur INTERMÉDIAIRE de compteur avec la précision de sa cible.
 * Sans ça, un compteur qui monte vers 3 afficherait « 0,8 » puis « 1,9 » puis
 * « 3 » : la décimale apparaît et disparaît en cours de route.
 */
function formatSetsLike(v: number, target: number): string {
  return Number.isInteger(target) ? String(Math.round(v)) : v.toFixed(1).replace('.', ',');
}

/**
 * Ligne « volume d'un muscle » : apport de
 * la séance (+X), total de la semaine avec son repère, et la barre commune. Tous
 * les muscles travaillés ont leur barre, avec ou sans objectif.
 */
function MuscleVolumeRow({
  data,
  scale,
  delayMs,
}: {
  data: SessionMuscleVolume;
  scale: number;
  delayMs: number;
}) {
  const shownSets = useCountUp(data.sessionSets, MOTION.fill, delayMs);
  const mark = markLabel(data.mark);

  return (
    <div className="flex flex-col gap-1" data-testid={`summary-muscle-${data.muscle}`}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate text-anthracite-200">
          {muscleLabel(data.muscle)}
          <span className="ml-1 text-emerald-500 tabular-nums">
            +{formatSetsLike(shownSets, data.sessionSets)}
          </span>
        </span>
        <span className={cn('shrink-0 tabular-nums', VOLUME_TEXT[data.status])}>
          {formatSets(data.weekTotal)}
          <span className="text-anthracite-400">
            {' '}
            {setsWord(data.weekTotal)}
            {mark !== null && ` · ${mark}`}
          </span>
        </span>
      </div>
      <VolumeBar
        sets={data.weekTotal}
        mark={data.mark}
        status={data.status}
        scale={scale}
        gained={data.sessionSets}
        delayMs={delayMs}
        testId={`summary-bar-${data.muscle}`}
      />
    </div>
  );
}

/**
 * Ligne d'évolution plafond pour un exo. Quatre rendus :
 *   - première calibration : "X kg · 1re mesure" (vert — on a un repère)
 *   - hausse : "X → Y kg (+Δ) ↑" (vert)
 *   - stable : "X → Y kg –" (neutre clair)
 *   - baisse : "X → Y kg (−Δ) ↓" (orange)
 * La tendance compare la séance, avant lissage, au Plafond d'avant
 * (`forceTrend`). La flèche double la couleur (accessibilité). Une étoile
 * signale un record.
 */
function PlafondRow({
  change,
  name,
}: {
  change: PlafondChange;
  name: string;
}) {
  const { exerciseId, oldE, newE, record } = change;
  const isFirst = oldE === null;
  // L'écart des deux valeurs affichées, pour que le compte tombe juste.
  const delta = isFirst ? 0 : displayedDelta(oldE, newE);
  const trend = forceTrend(change.gainReps);

  return (
    <li
      data-testid={`plafond-${exerciseId}`}
      data-direction={isFirst ? 'first' : trend}
      className="flex items-baseline justify-between gap-2 text-sm"
    >
      <span className="min-w-0 flex-1 truncate text-white">
        {name}
        {record && (
          <span
            role="img"
            aria-label="Record"
            className="ml-1.5 text-xs text-amber-400"
            data-testid={`plafond-record-${exerciseId}`}
          >
            ★
          </span>
        )}
      </span>
      {isFirst ? (
        <span className={cn('shrink-0 tabular-nums', TREND_TEXT.up)}>
          {formatDecimal(newE)}&nbsp;kg · 1re&nbsp;mesure
        </span>
      ) : (
        <span
          className={cn('flex shrink-0 items-baseline gap-1 tabular-nums', TREND_TEXT[trend])}
        >
          <TrendArrow trend={trend} className="self-center text-[0.9em]" />
          {formatDecimal(oldE!)} → {formatDecimal(newE)}&nbsp;kg
          {delta !== 0 && <span className="text-xs">({formatSigned(delta)})</span>}
        </span>
      )}
    </li>
  );
}
