import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ProposedExerciseList } from '@/components/ProposedExerciseList';
import { Sheet } from '@/components/Sheet';
import { useEngine } from '@/hooks/useEngine';
import { useProposalSources } from '@/hooks/useProposalSources';
import { cn } from '@/lib/cn';
import { dateKey, type CalendarDay } from '@/lib/dashboard';
import { muscleListInSentence } from '@/lib/progress';
import { dayDisplayName, formatLongDate, sessionDisplayName } from '@/lib/session-label';
import {
  countsToday,
  forecastNotedDays,
  isKotshMode,
  keepsContent,
  proposeToday,
  type DayProposal,
  type ProposedItem,
} from '@/lib/session-proposal';
import { useCoachOsStore } from '@/store';
import type { Catalog } from '@/engine/catalog';
import type { SessionFeedback, SetFeedback, WeeklyTemplate } from '@/engine/models';
import { displayExerciseName } from '@/lib/catalog-filter';
import { formatDecimal } from '@/lib/format';
import { useGymBrand, useToday } from '@/store/selectors';

interface PlanDaySheetProps {
  readonly open: boolean;
  readonly day: CalendarDay | null;
  readonly cyclePlan: WeeklyTemplate | null;
  readonly onClose: () => void;
}

/**
 * Feuille d'un jour du calendrier.
 *
 *  - **Aujourd'hui** : la séance proposée, puis « Commencer » (et « Ne plus
 *    prévoir ce jour » s'il était noté). Une séance déjà ouverte se reprend.
 *  - **Jour libre à venir** : « Prévoir une séance » note le jour, sans exercice.
 *  - **Jour noté** : son contenu prévisionnel (la règle, ou la rotation du
 *    programme, appliquée jour noté après jour noté), recalculé à l'ouverture.
 *    Une séance programmée par une ancienne version garde son contenu en mode
 *    programme.
 *  - **Séance faite** : ce qui a été fait.
 *
 * Le statut se relit dans le store : noter un jour ou ne plus le prévoir met la
 * feuille à jour sans la fermer.
 */
export function PlanDaySheet({ open, day, cyclePlan, onClose }: PlanDaySheetProps) {
  const engine = useEngine();
  const navigate = useNavigate();
  const catalog = useCoachOsStore((s) => s.catalog);
  const feedbacks = useCoachOsStore((s) => s.history.feedbacks);
  const sessions = useCoachOsStore((s) => s.history.sessions);
  const sources = useProposalSources();
  const today = useToday();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todayKey = dateKey(today);
  const date = day?.date ?? todayKey;
  const isToday = date === todayKey;
  const isPast = date < todayKey;
  const kotsh = sources === null || isKotshMode(sources.state);

  const feedback = useMemo(
    () => feedbacks.find((f) => f.feedback.seance_date === date)?.feedback ?? null,
    [feedbacks, date],
  );
  const planned = useMemo(
    () => sessions.find((s) => s.status === 'planned' && s.seance_date === date) ?? null,
    [sessions, date],
  );
  const kept = planned !== null && keepsContent(planned.plan, kotsh) ? planned.plan : null;

  // Contenu à montrer : celui d'une séance gardée telle quelle, sinon la séance
  // proposée (aujourd'hui) ou prévue (jour noté).
  const proposal = useMemo<DayProposal | null>(() => {
    if (sources === null || day === null || isPast || kept !== null) return null;
    if (isToday) return proposeToday(sources, todayKey);
    if (planned === null) return null;
    return forecastNotedDays(sources, todayKey).get(date) ?? null;
  }, [sources, day, isPast, kept, isToday, todayKey, planned, date]);

  if (day === null) return null;
  const completed = day.status === 'completed' || feedback !== null;

  async function run(action: () => Promise<unknown>, then?: () => void) {
    setPending(true);
    setError(null);
    try {
      await action();
      then?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }

  const unnote =
    planned?.id === undefined
      ? null
      : () => void run(() => engine.cancelPlannedSession(planned.id!));

  let content: ReactNode;
  if (completed) {
    content = (
      <CompletedSessionBlock day={day} feedback={feedback} catalog={catalog} cyclePlan={cyclePlan} />
    );
  } else if (isToday) {
    content = (
      <>
        {kept !== null ? (
          <KeptContent plan={kept} catalog={catalog} />
        ) : (
          proposal !== null && <DayContent proposal={proposal} catalog={catalog} cyclePlan={cyclePlan} />
        )}
        <Button
          size="lg"
          fullWidth
          disabled={pending}
          data-testid="btn-new-session"
          onClick={() =>
            void run(
              () => engine.openTodaySession(todayKey),
              () => {
                onClose();
                navigate('/seance/runner');
              },
            )
          }
        >
          {pending ? 'Ouverture…' : 'Commencer'}
        </Button>
        {unnote !== null && (
          <Button variant="ghost" fullWidth disabled={pending} onClick={unnote} data-testid="btn-unnote-day">
            Ne plus prévoir ce jour
          </Button>
        )}
      </>
    );
  } else if (isPast) {
    content = (
      <p className="text-sm text-anthracite-200" data-testid="day-status-text">
        Pas de séance ce jour-là.
      </p>
    );
  } else if (planned !== null) {
    content = (
      <>
        <Pill className="border-blue-500 bg-blue-800/60 text-white">Séance prévue</Pill>
        {kept !== null ? (
          <KeptContent plan={kept} catalog={catalog} />
        ) : (
          proposal !== null && (
            <div className="flex flex-col gap-2" data-testid="day-forecast">
              <span className="text-sm font-semibold text-white">Contenu prévisionnel</span>
              <DayContent proposal={proposal} catalog={catalog} cyclePlan={cyclePlan} />
              <p className="text-xs leading-relaxed text-anthracite-300">
                {countsToday(sources!, todayKey) && "En comptant ta séance d'aujourd'hui. "}
                Il changera selon tes séances d'ici là.
              </p>
            </div>
          )
        )}
        <Button variant="secondary" fullWidth disabled={pending} onClick={unnote ?? undefined} data-testid="btn-unnote-day">
          Ne plus prévoir ce jour
        </Button>
      </>
    );
  } else {
    content = (
      <Button
        size="lg"
        fullWidth
        disabled={pending}
        data-testid="btn-note-day"
        onClick={() => void run(() => engine.noteDay(date))}
      >
        Prévoir une séance
      </Button>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title={formatLongDate(date)}>
      <div className="flex flex-col gap-4" data-testid="plan-day-sheet-content">
        {content}
        {error !== null && (
          <p role="alert" data-testid="plan-day-error" className="text-sm text-sang-500">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

function Pill({ className, children }: { readonly className: string; readonly children: ReactNode }) {
  return (
    <span className={cn('self-start rounded-full border px-2.5 py-1 text-xs font-medium', className)}>
      {children}
    </span>
  );
}

/** Séance proposée ou prévue : ses exercices, ou pourquoi il n'y en a pas. */
function DayContent({
  proposal,
  catalog,
  cyclePlan,
}: {
  readonly proposal: DayProposal;
  readonly catalog: Catalog | null;
  readonly cyclePlan: WeeklyTemplate | null;
}) {
  const { day, restAfter } = proposal;
  return (
    <div className="flex flex-col gap-2">
      {restAfter !== null && <RestSuggestion recentLabels={restAfter} cyclePlan={cyclePlan} />}
      {day !== null && (
        <span className="text-sm text-anthracite-100">
          Séance <strong className="text-white">{sessionDisplayName(day)}</strong>
        </span>
      )}
      {proposal.exercises.length > 0 ? (
        <ProposedExerciseList items={proposal.exercises} catalog={catalog} testId="day-exercises" />
      ) : (
        <p className="text-sm leading-relaxed text-anthracite-200" data-testid="day-no-exercise">
          {proposal.marksReached
            ? 'Aucun exercice : tes objectifs de la semaine seront atteints.'
            : proposal.resting.length > 0
              ? `Aucun exercice : ces muscles auront travaillé la veille : ${muscleListInSentence(proposal.resting)}.`
              : 'Aucun exercice.'}
        </p>
      )}
    </div>
  );
}

/** Séance gardée telle quelle (déjà ouverte, ou programmée en mode programme). */
function KeptContent({
  plan,
  catalog,
}: {
  readonly plan: { readonly label: string; readonly custom_name?: string | null; readonly items: readonly { readonly exercise_id: string; readonly sets: readonly unknown[] }[] };
  readonly catalog: Catalog | null;
}) {
  const name = sessionDisplayName(plan);
  const items: ProposedItem[] = plan.items.map((it) => ({
    exercise_id: it.exercise_id,
    sets: it.sets.length,
  }));
  return (
    <div className="flex flex-col gap-2">
      {name.length > 0 && (
        <span className="text-sm text-anthracite-100">
          Séance <strong className="text-white">{name}</strong>
        </span>
      )}
      <ProposedExerciseList items={items} catalog={catalog} testId="day-exercises" />
    </div>
  );
}

// =============================================================================
// Séance faite : ce qui a été fait
// =============================================================================

interface ExerciseRollup {
  readonly exerciseId: string;
  readonly setsDone: number;
  readonly repsTotal: number;
  readonly avgLoadKg: number;
  readonly avgRpe: number;
}

function rollupByExercise(sets: ReadonlyArray<SetFeedback>): ExerciseRollup[] {
  // Conserve l'ordre d'apparition des exos dans la séance.
  const buckets = new Map<
    string,
    { sets: number; reps: number; loadSum: number; rpeSum: number }
  >();
  const order: string[] = [];
  for (const s of sets) {
    if (s.reps_done <= 0) continue;
    let b = buckets.get(s.exercise_id);
    if (b === undefined) {
      b = { sets: 0, reps: 0, loadSum: 0, rpeSum: 0 };
      buckets.set(s.exercise_id, b);
      order.push(s.exercise_id);
    }
    b.sets += 1;
    b.reps += s.reps_done;
    b.loadSum += s.load_kg;
    b.rpeSum += s.rpe_perceived;
  }
  return order.map((id) => {
    const b = buckets.get(id)!;
    return {
      exerciseId: id,
      setsDone: b.sets,
      repsTotal: b.reps,
      avgLoadKg: b.loadSum / b.sets,
      avgRpe: b.rpeSum / b.sets,
    };
  });
}

function totalVolumeKg(sets: ReadonlyArray<SetFeedback>): number {
  let v = 0;
  for (const s of sets) {
    if (s.reps_done <= 0) continue;
    v += s.load_kg * s.reps_done;
  }
  return v;
}

function CompletedSessionBlock({
  day,
  feedback,
  catalog,
  cyclePlan,
}: {
  readonly day: CalendarDay;
  readonly feedback: SessionFeedback | null;
  readonly catalog: Catalog | null;
  readonly cyclePlan: WeeklyTemplate | null;
}) {
  const brand = useGymBrand();
  if (feedback === null) {
    return (
      <p className="text-sm text-anthracite-300" data-testid="day-status-text">
        La séance{' '}
        {day.sessionLabel !== null && day.sessionLabel !== '' && (
          <>
            <strong className="text-white">{dayDisplayName(day.sessionLabel, cyclePlan)}</strong>{' '}
          </>
        )}
        est faite.
      </p>
    );
  }
  const rollups = rollupByExercise(feedback.sets);
  const volume = totalVolumeKg(feedback.sets);
  const name = sessionDisplayName(feedback);
  return (
    <div className="flex flex-col gap-3" data-testid="day-status-text">
      {name.length > 0 ? (
        <p className="text-sm text-anthracite-100">
          La séance <strong className="text-white">{name}</strong> est faite.
        </p>
      ) : (
        <Pill className="border-emerald-500 bg-emerald-700/70 text-white">Séance faite</Pill>
      )}
      {rollups.length > 0 && (
        <Card className="flex flex-col gap-1.5" data-testid="completed-session-rollup">
          <span className="text-xs uppercase tracking-wide text-anthracite-300">
            Exercices faits
          </span>
          <ul className="flex flex-col gap-1 text-sm text-anthracite-100">
            {rollups.map((r) => {
              const ex = catalog !== null && catalog.has(r.exerciseId)
                ? catalog.get(r.exerciseId)
                : null;
              const name = ex !== null ? displayExerciseName(ex, brand ?? undefined) : r.exerciseId;
              const repsPerSet = Math.round(r.repsTotal / r.setsDone);
              return (
                <li
                  key={r.exerciseId}
                  className="flex items-center justify-between gap-3"
                  data-testid={`completed-exo-${r.exerciseId}`}
                >
                  <span className="min-w-0 truncate">{name}</span>
                  <span className="shrink-0 tabular-nums text-anthracite-300">
                    {r.setsDone}×{repsPerSet} @ {formatDecimal(r.avgLoadKg).replace(/,0$/, '')}&nbsp;kg ·
                    réserve {formatDecimal(10 - r.avgRpe).replace(/,0$/, '')}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <div
        className="flex items-baseline justify-between text-xs text-anthracite-300"
        data-testid="completed-session-totals"
      >
        <span>Volume total</span>
        <span className="font-display text-sm font-semibold tabular-nums text-white">
          {Math.round(volume).toLocaleString('fr-FR')} kg
        </span>
      </div>
    </div>
  );
}

/**
 * Suggestion de repos quand les dernières séances consécutives ont
 * déjà couvert les muscles à venir. Ton calme (conseil, pas alerte) ; l'user
 * reste libre de lancer une séance via les boutons en dessous.
 */
function RestSuggestion({
  recentLabels,
  cyclePlan,
}: {
  readonly recentLabels: readonly string[];
  readonly cyclePlan: WeeklyTemplate | null;
}) {
  const labels = recentLabels.map((l) => dayDisplayName(l, cyclePlan));
  const multiple = labels.length >= 2;
  const enchaine = multiple
    ? `${labels.slice(0, -1).join(', ')} puis ${labels[labels.length - 1]}`
    : labels[0] ?? '';
  return (
    <Card
      className="border-anthracite-700 bg-anthracite-900/60"
      data-testid="rest-suggestion"
    >
      <p className="text-sm text-anthracite-100">
        <strong>Repos conseillé.</strong> {multiple ? 'Tu as enchaîné' : 'Tu viens de faire'}{' '}
        <strong className="text-white">{enchaine}</strong>&nbsp;: une pause aiderait
        tes muscles à récupérer. Tu peux quand même lancer une séance si tu te
        sens en forme.
      </p>
    </Card>
  );
}
