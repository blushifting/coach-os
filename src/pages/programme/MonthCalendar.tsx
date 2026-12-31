import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/Card';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { cn } from '@/lib/cn';
import { buildMonth, monthOf, shiftMonth, type MonthDay } from '@/lib/month-calendar';
import { formatLongDate, formatMonth } from '@/lib/session-label';

interface MonthCalendarProps {
  /** Jours où une séance est enregistrée, `YYYY-MM-DD`. */
  readonly doneDates: ReadonlySet<string>;
  readonly today: string;
}

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

/**
 * Le mois en cours et les précédents, jusqu'à la première séance. Un jour fait ouvre
 * son bilan. La carte prend le reste de l'écran, ni plus ni moins : les cases
 * s'étirent ou se tassent, et changer de mois ne déplace rien.
 */
export function MonthCalendar({ doneDates, today }: MonthCalendarProps) {
  const current = monthOf(today);
  const oldest = useMemo(
    () => [...doneDates].reduce((min, d) => (d < min ? d : min), today).slice(0, 7),
    [doneDates, today],
  );
  const [month, setMonth] = useState(current);
  const { blanks, days } = buildMonth(month, doneDates, today);
  return (
    <Card
      data-testid="month-calendar"
      className="flex flex-[8_0_14rem] flex-col gap-1 court:py-2.5"
    >
      <header className="-mx-2 -mt-2 flex court:-my-1 items-center justify-between">
        <MonthButton
          label="Mois précédent"
          disabled={month <= oldest}
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <ChevronLeft className="h-5 w-5" />
        </MonthButton>
        <h2 className="text-lg font-semibold text-white" aria-live="polite">
          {formatMonth(month)}
        </h2>
        <MonthButton
          label="Mois suivant"
          disabled={month >= current}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <ChevronRight className="h-5 w-5" />
        </MonthButton>
      </header>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((d, i) => (
          <span key={i} aria-hidden="true" className="text-sm leading-tight text-anthracite-400">
            {d}
          </span>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 [grid-auto-rows:minmax(0,1fr)] gap-1 text-center">
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`vide-${i}`} />
        ))}
        {days.map((day) => (
          <Day key={day.date} day={day} />
        ))}
      </div>
    </Card>
  );
}

function MonthButton({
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
      className="flex h-11 w-11 items-center justify-center rounded-xl text-anthracite-100 transition hover:bg-anthracite-700 disabled:pointer-events-none disabled:opacity-25"
    >
      {children}
    </button>
  );
}

function Day({ day: { date, dayOfMonth, done, isToday, isFuture } }: { readonly day: MonthDay }) {
  const className = cn(
    'flex min-h-0 items-center justify-center rounded-lg border text-base leading-none tabular-nums',
    done
      ? 'border-emerald-500 bg-emerald-700/70 font-semibold text-white transition active:scale-95'
      : cn('border-transparent', isFuture ? 'text-anthracite-500' : 'text-anthracite-300'),
    isToday && 'text-white ring-2 ring-sang-500',
  );
  const status = done ? 'done' : isFuture ? 'future' : 'past';
  if (!done) {
    return (
      <span
        className={className}
        data-testid={`day-${date}`}
        data-status={status}
        aria-current={isToday ? 'date' : undefined}
      >
        {dayOfMonth}
      </span>
    );
  }
  return (
    <Link
      to={`/programme/bilan/${date}`}
      className={className}
      data-testid={`day-${date}`}
      data-status={status}
      aria-current={isToday ? 'date' : undefined}
      aria-label={`${formatLongDate(date)}, séance faite, voir le bilan`}
    >
      {dayOfMonth}
    </Link>
  );
}
