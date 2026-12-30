/**
 * Onglet Progrès → vue « Volume » : silhouette et une barre par muscle, sur 7
 * jours glissants ou en moyenne sur 4 semaines. Un curseur remonte jour par jour
 * jusqu'à la première séance.
 *
 * Les objectifs sont ceux d'aujourd'hui, même en remontant : les anciens ne sont
 * pas gardés.
 */

import { useMemo, useRef, useState } from 'react';
import {
  AnatomicalSilhouette,
  statusToSilhouette,
  type SilhouetteStatus,
} from '@/components/AnatomicalSilhouette';
import { Card } from '@/components/Card';
import { GuideTour, type TourStop } from '@/components/GuideTour';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { MuscleVolumeRow } from '@/components/MuscleVolumeRow';
import { formatSets } from '@/components/VolumeBar';
import { addDaysToKey, daysBetween } from '@/engine/cycle-week';
import { MUSCLES, type SessionFeedback, type UserState } from '@/engine/models';
import { targetsOf, type Target } from '@/engine/session-order';
import { cn } from '@/lib/cn';
import { useReplayed } from '@/lib/first-steps';
import {
  classifyVolume,
  firstSessionDate,
  muscleLabel,
  VOLUME_DAYS,
  VOLUME_PERIODS,
  volumeScale,
  weeklyVolume,
  type VolumePeriod,
} from '@/lib/progress';
import { formatPeriod } from '@/lib/session-label';

interface VolumeViewProps {
  readonly state: UserState;
  readonly feedbacks: readonly SessionFeedback[];
  readonly musclesOf: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** `YYYY-MM-DD`. */
  readonly today: string;
}

/** Premiers pas : la silhouette. */
const VOLUME_GUIDE: readonly TourStop[] = [
  {
    target: '[data-testid="volume-silhouette"]',
    side: 'below',
    title: 'Carte du volume',
    text: 'Plus un muscle est rouge, plus il a fait de séries.',
  },
];

export function VolumeView({ state, feedbacks, musclesOf, today }: VolumeViewProps) {
  const [period, setPeriod] = useState<VolumePeriod>(VOLUME_DAYS);
  const [date, setDate] = useState(today);
  const [selected, setSelected] = useState<string | null>(null);
  const replayed = useReplayed('volume');
  const barsRef = useRef<HTMLDivElement>(null);

  const firstDate = useMemo(() => firstSessionDate(feedbacks), [feedbacks]);
  const { from, sets } = useMemo(
    () => weeklyVolume(feedbacks, musclesOf, date, period, firstDate),
    [feedbacks, musclesOf, date, period, firstDate],
  );
  const targets = useMemo(() => targetsOf(state), [state]);

  const setsOf = (muscle: string): number => sets[muscle] ?? 0;
  const markOf = (muscle: string): number | null =>
    targets.find((t) => t.muscle === muscle)?.mark ?? null;
  const highlights: Record<string, SilhouetteStatus> = Object.fromEntries(
    MUSCLES.map((m) => [m, statusToSilhouette(classifyVolume(setsOf(m), markOf(m)))]),
  );
  const others = MUSCLES.filter((m) => markOf(m) === null && setsOf(m) > 0);
  const scale = volumeScale(targets.map((t) => setsOf(t.muscle)));

  function select(muscle: string) {
    const next = muscle === selected ? null : muscle;
    setSelected(next);
    if (next === null) return;
    barsRef.current
      ?.querySelector(`[data-row="${next}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const group = (title: string, rows: readonly Target[]) =>
    rows.length > 0 && (
      <section>
        <h3 className="mb-1 text-xs uppercase tracking-wide text-anthracite-300">{title}</h3>
        {rows.map(({ muscle, mark }) => (
          <div
            key={muscle}
            data-row={muscle}
            data-selected={muscle === selected ? 'true' : undefined}
            className={cn(
              'rounded-lg outline outline-1 outline-offset-4',
              muscle === selected ? 'outline-white' : 'outline-transparent',
            )}
          >
            <MuscleVolumeRow
              muscle={muscle}
              sets={setsOf(muscle)}
              mark={mark}
              status={classifyVolume(setsOf(muscle), mark)}
              scale={scale}
              testId="volume"
            />
          </div>
        ))}
      </section>
    );

  return (
    <section className="relative flex flex-col gap-3" data-testid="volume-view">
      <Card className="flex flex-col items-center gap-2" data-testid="volume-silhouette">
        <AnatomicalSilhouette
          highlights={highlights}
          palette="volume"
          selectedMuscle={selected}
          onMuscleClick={select}
          className="h-56 w-auto"
          testId="volume-silhouette-svg"
        />
        <Legend />
      </Card>

      <PeriodCard
        period={period}
        onPeriodChange={setPeriod}
        from={from}
        date={date}
        firstDate={firstDate ?? today}
        today={today}
        onDateChange={setDate}
      />

      <div ref={barsRef}>
        <Card className="flex flex-col gap-3" data-testid="volume-bars">
          {group(
            'À développer',
            targets.filter((t) => t.develop),
          )}
          {group(
            'À entretenir',
            targets.filter((t) => !t.develop),
          )}
          {others.length > 0 && (
            <p
              className="text-xs leading-relaxed text-anthracite-300"
              data-testid="volume-other-muscles"
            >
              Aussi travaillés&nbsp;:{' '}
              {others.map((m, i) => (
                <span key={m}>
                  {i > 0 && ', '}
                  <span
                    data-row={m}
                    className={cn(m === selected && 'font-semibold text-white')}
                  >
                    {muscleLabel(m).toLowerCase()}&nbsp;{formatSets(setsOf(m))}
                  </span>
                </span>
              ))}
              .
            </p>
          )}
        </Card>
      </div>

      {/* À l'arrivée sur l'onglet, quand il y a de quoi montrer (ou à la demande). */}
      {(replayed || targets.some((t) => setsOf(t.muscle) > 0)) && (
        <GuideTour step="volume" stops={VOLUME_GUIDE} delayMs={700} />
      )}
    </section>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-anthracite-300">
      <LegendItem dotClass="bg-anthracite-500" label="pas travaillé" />
      <LegendItem dotClass="bg-sang-900 ring-1 ring-anthracite-600" label="travaillé" />
      <LegendItem dotClass="bg-sang-600" label="à l'objectif" />
      <LegendItem dotClass="bg-sang-400" label="volume élevé" />
    </div>
  );
}

function LegendItem({ dotClass, label }: { readonly dotClass: string; readonly label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span aria-hidden="true" className={cn('inline-block h-2 w-2 rounded-full', dotClass)} />
      {label}
    </span>
  );
}

interface PeriodCardProps {
  readonly period: VolumePeriod;
  readonly onPeriodChange: (period: VolumePeriod) => void;
  /** Premier et dernier jours comptés. */
  readonly from: string;
  readonly date: string;
  /** Bornes du curseur. */
  readonly firstDate: string;
  readonly today: string;
  readonly onDateChange: (date: string) => void;
}

/** La période : 7 jours ou 4 semaines, et le jour où elle finit. */
function PeriodCard({
  period,
  onPeriodChange,
  from,
  date,
  firstDate,
  today,
  onDateChange,
}: PeriodCardProps) {
  const last = daysBetween(firstDate, today);
  const position = daysBetween(firstDate, date);
  const range = formatPeriod(from, date, today);
  const title =
    period !== VOLUME_DAYS
      ? 'Moyenne par semaine'
      : date === today
        ? '7\u00a0derniers jours'
        : '7\u00a0jours';
  return (
    <Card padded={false} className="p-2.5" data-testid="volume-period">
      <div className="mb-1.5 flex gap-1 rounded-xl bg-anthracite-700 p-1">
        {VOLUME_PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === period}
            data-testid={`volume-period-${p}`}
            onClick={() => onPeriodChange(p)}
            className={cn(
              'min-h-10 flex-1 rounded-lg text-sm font-medium transition',
              p === period ? 'bg-anthracite-500 text-white' : 'text-anthracite-200 hover:text-white',
            )}
          >
            {p === VOLUME_DAYS ? <>7&nbsp;jours</> : <>4&nbsp;semaines</>}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-1">
        <DayButton
          label="Jour précédent"
          disabled={position <= 0}
          onClick={() => onDateChange(addDaysToKey(date, -1))}
        >
          <ChevronLeft className="h-5 w-5" />
        </DayButton>
        <p className="min-w-0 text-center text-sm font-semibold text-white">
          <span data-testid="volume-period-title">{title}</span>
          <span
            className="block text-xs font-normal tabular-nums text-anthracite-300"
            data-testid="volume-period-range"
          >
            {range}
          </span>
        </p>
        <DayButton
          label="Jour suivant"
          disabled={position >= last}
          onClick={() => onDateChange(addDaysToKey(date, 1))}
        >
          <ChevronRight className="h-5 w-5" />
        </DayButton>
      </div>
      <input
        type="range"
        className="time-slider"
        min={0}
        max={last}
        value={position}
        disabled={last === 0}
        onChange={(e) => onDateChange(addDaysToKey(firstDate, Number(e.target.value)))}
        aria-label="Remonter dans le temps"
        aria-valuetext={range}
        data-testid="volume-slider"
      />
    </Card>
  );
}

function DayButton({
  label,
  disabled,
  onClick,
  children,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-anthracite-100 transition hover:bg-anthracite-700 disabled:pointer-events-none disabled:opacity-25"
    >
      {children}
    </button>
  );
}
