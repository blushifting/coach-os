import { useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useProposalSources } from '@/hooks/useProposalSources';
import { bestProgress, hasEnoughMeasures } from '@/lib/best-progress';
import { displayExerciseName } from '@/lib/catalog-filter';
import { dateKey } from '@/lib/dashboard';
import { countLabel } from '@/lib/format';
import { buildMusclesOf, rollingSets, volumeSummary } from '@/lib/progress';
import {
  hasFinishedOnboarding,
  proposeToday,
  reviewGoals,
} from '@/lib/session-proposal';
import { countDoneSets, countPlannedSets } from '@/lib/session-runner';
import { useCoachOsStore } from '@/store';
import { useGymBrand, useToday } from '@/store/selectors';
import { GoalsQuestionCard } from './GoalsQuestionCard';
import { HomeGuide } from './HomeGuide';
import { HomeTiles } from './HomeTiles';
import { MonthCalendar } from './MonthCalendar';
import { SessionButton } from './SessionButton';
import { SessionSheet, sessionTitle } from './SessionSheet';

/**
 * Accueil : la séance du jour, deux tuiles, le calendrier du mois. Les trois se
 * partagent la hauteur de l'écran, la même pour tous les mois.
 */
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
  // Avant une séance seulement : jamais pendant, ni une fois celle du jour faite.
  const goalsReview = useMemo(
    () =>
      sources === null || proposal === null || openPlan !== null
        ? null
        : reviewGoals(sources, today),
    [sources, proposal, openPlan, today],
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
          detail="Voir le bilan"
          onClick={() => navigate(`/programme/bilan/${today}`)}
        />
      ) : (
        <SessionButton
          title={first && proposal.day === null ? 'Ma première séance' : sessionTitle(proposal)}
          onClick={() => setSheetOpen(true)}
        />
      )}

      {/* La question prend la place des tuiles, par-dessus : rien ne se décale. */}
      <div className="relative z-[1] flex flex-[1_0_auto] flex-col">
        <HomeTiles volume={volume} progress={progress} hidden={goalsReview !== null} />
        {goalsReview !== null && (
          <GoalsQuestionCard review={goalsReview} tracked={volume.tracked} today={today} />
        )}
      </div>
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
