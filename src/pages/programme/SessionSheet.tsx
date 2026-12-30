import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ProposedExerciseList } from '@/components/ProposedExerciseList';
import { Sheet } from '@/components/Sheet';
import type { WeeklyTemplate } from '@/engine/models';
import { SESSION_MINUTES } from '@/engine/session-rule';
import { useEngine } from '@/hooks/useEngine';
import { cn } from '@/lib/cn';
import { muscleListInSentence } from '@/lib/progress';
import { dayDisplayName, sessionDisplayName } from '@/lib/session-label';
import { proposeToday, type DayProposal, type ProposalSources } from '@/lib/session-proposal';

interface SessionSheetProps {
  readonly open: boolean;
  readonly sources: ProposalSources;
  /** `YYYY-MM-DD`. */
  readonly today: string;
  readonly onClose: () => void;
}

/** Nom de la séance proposée : celle du programme, sinon « Séance du jour ». */
export function sessionTitle({ day }: DayProposal): string {
  return day === null ? 'Séance du jour' : `Séance ${sessionDisplayName(day)}`;
}

/**
 * Feuille de la séance du jour. En mode Kotsh, une seule question, le temps, déjà
 * remplie : le changer recalcule la liste. Une fois la séance commencée, elle ne
 * bouge plus toute seule.
 */
export function SessionSheet({ open, sources, today, onClose }: SessionSheetProps) {
  const engine = useEngine();
  const navigate = useNavigate();
  const [asked, setAsked] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const proposal = useMemo(() => proposeToday(sources, today, asked), [sources, today, asked]);
  const { exercises, minutes, resting, day, restAfter } = proposal;

  function close() {
    setAsked(null);
    setError(null);
    onClose();
  }

  async function start() {
    setPending(true);
    setError(null);
    try {
      await engine.openTodaySession(today, minutes);
      navigate('/seance/runner');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPending(false);
    }
  }

  return (
    <Sheet open={open} onClose={close} title={sessionTitle(proposal)}>
      <div className="flex flex-col gap-4" data-testid="session-sheet">
        {minutes !== null && <TimePicker value={minutes} onChange={setAsked} />}
        {restAfter !== null && (
          <RestSuggestion recentLabels={restAfter} program={sources.state.current_cycle_plan} />
        )}
        {exercises.length > 0 && (
          <ProposedExerciseList
            items={exercises}
            catalog={sources.catalog}
            testId="session-exercises"
          />
        )}
        {(exercises.length === 0 || resting.length > 0) && (
          <p className="text-sm leading-relaxed text-anthracite-200" data-testid="session-resting">
            {exercises.length === 0 && (day === null ? "Aucun exercice aujourd'hui. " : 'Aucun exercice.')}
            {resting.length > 0 && (
              <>
                Travaillés hier, gardés pour une prochaine séance&nbsp;:{' '}
                {muscleListInSentence(resting)}.
              </>
            )}
          </p>
        )}
        <Button
          size="lg"
          fullWidth
          disabled={pending}
          data-testid="btn-start-session"
          onClick={() => void start()}
        >
          {pending ? 'Ouverture…' : 'Commencer'}
        </Button>
        {error !== null && (
          <p role="alert" className="text-sm text-sang-500">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

function TimePicker({
  value,
  onChange,
}: {
  readonly value: number;
  readonly onChange: (minutes: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-white" id="session-time">
        Combien de temps as-tu&nbsp;?
      </span>
      <div className="grid grid-cols-5 gap-1.5" role="group" aria-labelledby="session-time">
        {SESSION_MINUTES.map((minutes) => (
          <button
            key={minutes}
            type="button"
            aria-pressed={minutes === value}
            data-testid={`time-${minutes}`}
            onClick={() => onChange(minutes)}
            className={cn(
              'h-12 rounded-xl border text-sm font-semibold tabular-nums text-white transition active:scale-95',
              minutes === value
                ? 'border-sang-400 bg-sang-600'
                : 'border-anthracite-600 bg-anthracite-800',
            )}
          >
            {minutes}&nbsp;min
          </button>
        ))}
      </div>
    </div>
  );
}

/** Mode programme : un conseil, pas une alerte. La séance se lance quand même. */
function RestSuggestion({
  recentLabels,
  program,
}: {
  readonly recentLabels: readonly string[];
  readonly program: WeeklyTemplate | null;
}) {
  const labels = recentLabels.map((l) => dayDisplayName(l, program));
  const last = labels.at(-1) ?? '';
  const before = labels.slice(0, -1).join(', ');
  return (
    <Card className="border-anthracite-700 bg-anthracite-900/60" data-testid="rest-suggestion">
      <p className="text-sm text-anthracite-100">
        <strong>Repos conseillé.</strong> {before.length > 0 ? 'Tu as enchaîné' : 'Tu viens de faire'}{' '}
        <strong className="text-white">{before.length > 0 ? `${before} puis ${last}` : last}</strong>
        &nbsp;: une pause aiderait tes muscles à récupérer. Tu peux quand même commencer.
      </p>
    </Card>
  );
}
