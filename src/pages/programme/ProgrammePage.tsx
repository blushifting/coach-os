import { useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { SessionFeedback } from '@/engine/models';
import { useProposalSources } from '@/hooks/useProposalSources';
import { bestProgress, hasEnoughMeasures } from '@/lib/best-progress';
import { displayExerciseName } from '@/lib/catalog-filter';
import { dateKey } from '@/lib/dashboard';
import { countLabel } from '@/lib/format';
import { buildMusclesOf, rollingSets, volumeSummary } from '@/lib/progress';
import { hasFinishedOnboarding, proposeToday, type DayProposal } from '@/lib/session-proposal';
import { countDoneSets, countPlannedSets } from '@/lib/session-runner';
import { useCoachOsStore } from '@/store';
import { useGymBrand, useToday } from '@/store/selectors';
import { HomeGuide } from './HomeGuide';
import { HomeTiles } from './HomeTiles';
import { MonthCalendar } from './MonthCalendar';
import { SessionButton } from './SessionButton';
import { SessionSheet, sessionTitle } from './SessionSheet';

/** Accueil : la séance du jour, deux tuiles, le calendrier du mois. */
export default function ProgrammePage() {
  const navigate = useNavigate();
  const userState = useCoachOsStore((s) => s.userState);
  const snapshots = useCoachOsStore((s) => s.history.e1rmSnapshots);
  const openPlan = useCoachOsStore((s) => s.currentSessionPlan);
  const openEntries = useCoachOsStore((s) => s.currentSessionEntries);
  const brand = useGymBrand() ?? undefined;
  const sources = useProposalSources();
  const today = dateKey(useToday());
  const [sheetOpen, setSheetOpen] = useState(false);

  const doneDates = useMemo(
    () => new Set((sources?.feedbacks ?? []).map((f) => f.seance_date)),
    [sources],
  );
  const doneToday = doneDates.has(today);

  const proposal = useMemo(
    () =>
      sources === null || doneToday || !hasFinishedOnboarding(sources.state)
        ? null
        : proposeToday(sources, today),
    [sources, today, doneToday],
  );
  const volume = useMemo(() => {
    if (sources === null) return null;
    const { state, catalog, feedbacks } = sources;
    return volumeSummary(state, rollingSets(feedbacks, buildMusclesOf(catalog), today));
  }, [sources, today]);
  const progress = useMemo(() => {
    if (sources === null) return null;
    const { catalog } = sources;
    const best = bestProgress(snapshots, catalog, today);
    if (best === null) return hasEnoughMeasures(snapshots, catalog, today) ? 'none' : 'too-early';
    return {
      exerciseId: best.exercise_id,
      name: displayExerciseName(catalog.get(best.exercise_id), brand),
      percent: best.percent,
      days: best.days,
    };
  }, [sources, snapshots, today, brand]);

  if (userState === null) return <Navigate to="/welcome" replace />;
  if (!hasFinishedOnboarding(userState)) return <Navigate to="/onboarding" replace />;
  if (sources === null || volume === null || progress === null) return null;

  const first = doneDates.size === 0;
  return (
    <section className="relative flex flex-1 flex-col gap-3" data-testid="programme-page">
      {openPlan !== null ? (
        <SessionButton
          title="Reprendre la séance"
          detail={`${countLabel(countDoneSets(openEntries ?? []), 'série')} sur ${
            openEntries === null
              ? openPlan.items.reduce((n, it) => n + it.sets.length, 0)
              : countPlannedSets(openEntries)
          }`}
          onClick={() => navigate('/seance/runner')}
        />
      ) : proposal === null ? (
        <SessionButton
          done
          title="Séance faite"
          detail={doneDetail(sources.feedbacks.filter((f) => f.seance_date === today))}
          onClick={() => navigate(`/programme/bilan/${today}`)}
        />
      ) : (
        <SessionButton
          title={first && proposal.day === null ? 'Ma première séance' : sessionTitle(proposal)}
          detail={proposalDetail(proposal)}
          onClick={() => setSheetOpen(true)}
        />
      )}

      <HomeTiles volume={volume} progress={progress} />
      <MonthCalendar doneDates={doneDates} today={today} />
      <HomeGuide sessionsDone={doneDates.size} />

      <SessionSheet
        open={sheetOpen}
        sources={sources}
        today={today}
        onClose={() => setSheetOpen(false)}
      />
    </section>
  );
}

function doneDetail(sessions: readonly SessionFeedback[]): string {
  const sets = sessions.flatMap((f) => f.sets);
  const exercises = new Set(sets.map((s) => s.exercise_id)).size;
  return `${countLabel(exercises, 'exercice')}, ${countLabel(sets.length, 'série')}. Voir le bilan`;
}

function proposalDetail({ exercises, minutes }: DayProposal): string {
  if (exercises.length === 0) return "Aucun exercice aujourd'hui";
  const count = countLabel(exercises.length, 'exercice');
  return minutes === null ? count : `${count}, environ ${minutes}\u00a0min`;
}
