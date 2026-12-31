/**
 * Onglet Progrès → vue « Statistiques » : tout l'entraînement en totaux et en
 * moyennes, sans rien qui se lise déjà dans Volume ou dans Force. La période et le
 * curseur restent en bas de l'écran : les chiffres changent sous les yeux.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { Card } from '@/components/Card';
import { Concept } from '@/components/Concept';
import type { Catalog } from '@/engine/catalog';
import { addDaysToKey, daysBetween } from '@/engine/dates';
import type { SessionFeedback } from '@/engine/models';
import { hasEnoughMeasures, type Snapshots } from '@/lib/best-progress';
import { exerciseNameById } from '@/lib/catalog-filter';
import { cn } from '@/lib/cn';
import { countLabel, formatCount, formatNumber, setsWord } from '@/lib/format';
import { firstSessionDate, muscleLabel } from '@/lib/progress';
import { formatPeriod } from '@/lib/session-label';
import {
  statistics,
  STATS_PERIODS,
  type PeriodStats,
  type Statistics,
  type StatsPeriod,
} from '@/lib/statistics';
import { useGymBrand } from '@/store/selectors';

interface StatsViewProps {
  readonly feedbacks: readonly SessionFeedback[];
  readonly snapshots: Snapshots;
  readonly catalog: Catalog;
  /** `YYYY-MM-DD`. */
  readonly today: string;
}

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/** Le bouton, et la même période dans une phrase. */
const PERIOD_TEXT = {
  28: { button: '4\u00a0semaines', phrase: 'en 4\u00a0semaines' },
  91: { button: '3\u00a0mois', phrase: 'en 3\u00a0mois' },
  all: { button: 'Tout', phrase: 'depuis le début' },
} as const;
const periodText = (period: StatsPeriod) => PERIOD_TEXT[period ?? 'all'];

/** Une décimale au plus : « 3,1 », « 14 ». */
const average = (v: number): string => formatNumber(Math.round(v * 10) / 10);

export function StatsView({ feedbacks, snapshots, catalog, today }: StatsViewProps) {
  const [period, setPeriod] = useState<StatsPeriod>(null);
  const [date, setDate] = useState(today);
  const firstDate = useMemo(() => firstSessionDate(feedbacks), [feedbacks]);
  const stats = useMemo(
    () => statistics({ feedbacks, snapshots, catalog }, period, date),
    [feedbacks, snapshots, catalog, period, date],
  );

  return (
    <section className="flex flex-1 flex-col gap-2.5" data-testid="stats-view">
      {stats === null ? (
        <Card data-testid="stats-empty">
          <p className="text-sm text-anthracite-300">
            Tes statistiques apparaissent ici après ta première séance.
          </p>
        </Card>
      ) : (
        <>
          <ForceCard
            force={stats.force}
            period={period}
            measured={hasEnoughMeasures(snapshots, catalog, date)}
          />
          {stats.period === null ? (
            <Card data-testid="stats-no-session">
              <p className="text-sm text-anthracite-300">Pas de séance sur cette période.</p>
            </Card>
          ) : (
            <Tiles stats={stats} period={stats.period} catalog={catalog} />
          )}
        </>
      )}
      <PeriodBar
        period={period}
        onPeriodChange={setPeriod}
        from={stats?.from ?? today}
        date={date}
        firstDate={firstDate ?? today}
        today={today}
        onDateChange={setDate}
      />
    </section>
  );
}

function ForceCard({
  force,
  period,
  measured,
}: {
  readonly force: Statistics['force'];
  readonly period: StatsPeriod;
  /** Un exercice au moins a assez de séances mesurées. */
  readonly measured: boolean;
}) {
  // Comparé tel qu'affiché : « 0 % » n'est ni une hausse ni une baisse.
  const percent = force === null ? 0 : Math.round(force.percent);
  return (
    <Card className="flex flex-col gap-2" data-testid="stats-force">
      <h2 className="text-base font-medium text-white">
        <Concept topic="forceGlobale">Force globale</Concept>
      </h2>
      <p
        className={cn(
          'font-display text-7xl font-bold leading-none tracking-tight tabular-nums',
          percent > 0 ? 'text-emerald-500' : percent < 0 ? 'text-orange-500' : 'text-white',
        )}
      >
        {force === null ? (
          '—'
        ) : (
          <>
            {percent > 0 && '+'}
            {formatNumber(percent)}&nbsp;%
          </>
        )}
      </p>
      <p className="text-base text-anthracite-300">
        {force !== null
          ? `sur ${countLabel(force.exercises, 'exercice')}, ${periodText(period).phrase}`
          : measured
            ? 'pas de mesure sur cette période'
            : 'dès 4\u00a0séances sur un exercice'}
      </p>
    </Card>
  );
}

function Tiles({
  stats: { totalSessions, nextStep },
  period: p,
  catalog,
}: {
  readonly stats: Statistics;
  readonly period: PeriodStats;
  readonly catalog: Catalog;
}) {
  const brand = useGymBrand() ?? undefined;
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5">
        <Card className="flex flex-col items-center justify-center gap-3 text-center">
          <TotalRing value={totalSessions} total={nextStep} />
          <div>
            <p className="text-base font-semibold text-white">
              {totalSessions > 1 ? 'séances' : 'séance'} au total
            </p>
            <p className="text-sm text-anthracite-300">prochain cap&nbsp;: {nextStep}</p>
          </div>
        </Card>
        <div className="flex flex-col gap-2.5">
          <Figure value={average(p.sessionsPerWeek)} testId="stats-per-week">
            {p.sessionsPerWeek >= 2 ? 'séances' : 'séance'} par semaine
          </Figure>
          <Figure value={average(p.setsPerSession)} testId="stats-sets-per-session">
            {setsWord(p.setsPerSession)} par séance
          </Figure>
          <Figure value={average(p.exercisesPerSession)} testId="stats-exercises-per-session">
            {p.exercisesPerSession >= 2 ? 'exercices' : 'exercice'} par séance
          </Figure>
        </div>
      </div>

      <RepsLeftCard value={p.repsLeft} />

      <div className="grid grid-cols-2 gap-2.5">
        <Figure value={formatCount(p.sets)} testId="stats-sets">
          {p.sets > 1 ? 'séries' : 'série'}
        </Figure>
        <Figure value={formatCount(p.reps)} testId="stats-reps">
          {p.reps > 1 ? 'reps' : 'rep'}
        </Figure>
      </div>

      <WeekdaysCard weekdays={p.weekdays} top={p.topWeekday} />

      <div className="grid grid-cols-2 gap-2.5">
        {p.favorite !== null && (
          <Named
            label="Exercice préféré"
            name={exerciseNameById(catalog, p.favorite.exerciseId, brand)}
            testId="stats-favorite"
          >
            {countLabel(p.favorite.sessions, 'séance')}
          </Named>
        )}
        {p.topMuscle !== null && (
          <Named
            label="Muscle le plus travaillé"
            name={muscleLabel(p.topMuscle.muscle)}
            testId="stats-muscle"
          >
            {average(p.topMuscle.sets)} {setsWord(p.topMuscle.sets)}
          </Named>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <Figure value={formatCount(p.repsPerSet)} small testId="stats-reps-per-set">
          reps par série
        </Figure>
        <Figure value={String(p.differentExercises)} small testId="stats-different">
          {p.differentExercises > 1 ? 'exercices différents' : 'exercice différent'}
        </Figure>
        <Figure value={String(p.biggestSession)} small testId="stats-biggest">
          {p.biggestSession > 1 ? 'séries' : 'série'}, ta plus grosse séance
        </Figure>
      </div>
    </>
  );
}

function Figure({
  value,
  small = false,
  testId,
  children,
}: {
  readonly value: string;
  readonly small?: boolean;
  readonly testId: string;
  readonly children: ReactNode;
}) {
  return (
    <Card
      padded={false}
      className={cn('flex flex-1 flex-col gap-1.5 px-3 py-2.5', !small && 'justify-center')}
      data-testid={testId}
    >
      <span
        className={cn(
          'font-display font-bold leading-none tabular-nums text-white',
          small ? 'text-3xl' : 'text-4xl',
        )}
      >
        {value}
      </span>
      <span className="text-sm leading-tight text-anthracite-300">{children}</span>
    </Card>
  );
}

function Named({
  label,
  name,
  testId,
  children,
}: {
  readonly label: string;
  readonly name: string;
  readonly testId: string;
  readonly children: ReactNode;
}) {
  return (
    <Card
      padded={false}
      className="flex flex-col justify-between gap-2 px-3.5 py-3"
      data-testid={testId}
    >
      <span className="text-sm leading-tight text-anthracite-300">{label}</span>
      <span>
        <span className="block text-lg font-semibold leading-tight text-white">{name}</span>
        <span className="text-sm tabular-nums text-anthracite-300">{children}</span>
      </span>
    </Card>
  );
}

/** Le total de séances, qui avance vers le prochain palier. */
function TotalRing({ value, total }: { readonly value: number; readonly total: number }) {
  return (
    <div className="relative h-32 w-32" data-testid="stats-total">
      <svg viewBox="0 0 100 100" aria-hidden="true" className="-rotate-90 fill-none">
        <circle cx="50" cy="50" r="44" strokeWidth="9" className="stroke-anthracite-600" />
        <circle
          cx="50"
          cy="50"
          r="44"
          strokeWidth="9"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${(100 * value) / total} 100`}
          className="stroke-sang-500"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-display text-4xl font-bold tabular-nums text-white">
        {formatCount(value)}
      </span>
    </div>
  );
}

/** Même sens et mêmes teintes que le curseur de la séance : 4+ à gauche, 0 à droite. */
function RepsLeftCard({ value }: { readonly value: number }) {
  const left = `${100 - 25 * value}%`;
  return (
    <Card className="flex flex-col gap-3" data-testid="stats-reps-left">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-medium text-white">
            <Concept topic="reserve">Reps encore possibles</Concept>
          </h2>
          <p className="text-sm text-anthracite-300">à la fin d'une série, en moyenne</p>
        </div>
        <span className="font-display text-4xl font-bold leading-none tabular-nums text-white">
          {average(value)}
        </span>
      </div>
      <div className="px-2.5" aria-hidden="true">
        <div className="relative h-3 rounded-full border border-anthracite-700 bg-gradient-to-r from-sang-900 to-sang-500">
          <span
            className="absolute inset-y-0 right-0 rounded-r-full bg-anthracite-800"
            style={{ left }}
          />
          <span
            className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sang-600 bg-white"
            style={{ left }}
          />
        </div>
        <div className="mt-2 flex justify-between text-sm tabular-nums text-anthracite-300">
          {['4+', '3', '2', '1', '0'].map((tick) => (
            <span key={tick} className="flex w-0 justify-center">
              {tick}
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}

function WeekdaysCard({
  weekdays,
  top,
}: {
  readonly weekdays: readonly number[];
  readonly top: number | null;
}) {
  const most = Math.max(...weekdays);
  return (
    <Card className="flex flex-col gap-3" data-testid="stats-weekdays">
      <h2 className="text-base font-medium text-white">
        {top === null ? "Tes jours d'entraînement" : `Tu t'entraînes surtout le ${WEEKDAYS[top]}`}
      </h2>
      <ul className="grid grid-cols-7 items-end gap-1.5">
        {weekdays.map((n, i) => (
          <li
            key={WEEKDAYS[i]}
            aria-label={`${WEEKDAYS[i]}\u00a0: ${countLabel(n, 'séance')}`}
            className={cn(
              'flex flex-col items-center gap-1.5 text-sm tabular-nums',
              i === top ? 'font-semibold text-white' : 'text-anthracite-300',
            )}
          >
            {n}
            <span
              className={cn('w-full rounded-md', i === top ? 'bg-sang-500' : 'bg-anthracite-600')}
              style={{ height: 6 + (44 * n) / most }}
            />
            {WEEKDAYS[i]![0]!.toUpperCase()}
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface PeriodBarProps {
  readonly period: StatsPeriod;
  readonly onPeriodChange: (period: StatsPeriod) => void;
  /** Premier et dernier jours comptés. */
  readonly from: string;
  readonly date: string;
  /** Bornes du curseur. */
  readonly firstDate: string;
  readonly today: string;
  readonly onDateChange: (date: string) => void;
}

function PeriodBar({
  period,
  onPeriodChange,
  from,
  date,
  firstDate,
  today,
  onDateChange,
}: PeriodBarProps) {
  const last = daysBetween(firstDate, today);
  const range = formatPeriod(from, date, today);
  return (
    // Collée au bas de l'écran, marges de la page comprises.
    <div
      className="sticky -bottom-4 z-[1] -mx-5 -mb-4 mt-auto border-t border-anthracite-700 bg-graphite-900 px-5 pt-2"
      data-testid="stats-period"
    >
      <div className="flex gap-1 rounded-xl bg-anthracite-900 p-1">
        {STATS_PERIODS.map((p) => (
          <button
            key={p ?? 'all'}
            type="button"
            aria-pressed={p === period}
            data-testid={`stats-period-${p ?? 'all'}`}
            onClick={() => onPeriodChange(p)}
            className={cn(
              'min-h-10 flex-1 rounded-lg text-sm font-medium transition',
              p === period
                ? 'bg-anthracite-600 text-white'
                : 'text-anthracite-300 hover:text-white',
            )}
          >
            {periodText(p).button}
          </button>
        ))}
      </div>
      <p
        className="mt-1.5 text-center text-sm tabular-nums text-anthracite-300"
        data-testid="stats-range"
      >
        {range}
      </p>
      <input
        type="range"
        className="time-slider"
        min={0}
        max={last}
        value={daysBetween(firstDate, date)}
        disabled={last === 0}
        onChange={(e) => onDateChange(addDaysToKey(firstDate, Number(e.target.value)))}
        aria-label="Remonter dans le temps"
        aria-valuetext={range}
        data-testid="stats-slider"
      />
    </div>
  );
}
