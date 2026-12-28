import { hasFinishedOnboarding } from '@/lib/session-proposal';
import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Card } from '@/components/Card';
import { useCoachOsStore } from '@/store';
import { useDemoMode, useGymBrand, useToday } from '@/store/selectors';
import {
  buildCalendarMatrix,
  computeStreak,
  dateKey,
  isCycleFinished,
  plannedCycleSessions,
  type CalendarDay,
} from '@/lib/dashboard';
import {
  buildMusclesOf,
  computeCycleVolume,
  cycleVolumeInput,
  lastRecord,
  weekVolumeSummary,
} from '@/lib/progress';
import { displayExerciseName } from '@/lib/catalog-filter';
import { weekOfCycle } from '@/engine/cycle-week';
import { CondensedCalendar } from './CondensedCalendar';
import { PlanDaySheet } from './PlanDaySheet';
import { WelcomeBanner } from './WelcomeBanner';
import { Widgets } from './Widgets';

/**
 * Onglet Programme — Dashboard Coach OS.
 *
 * Composition :
 * 1. 4 tuiles (régularité, cycle, volume hebdo, dernier record) ; la tuile
 *    du cycle devient l'entrée du bilan quand le cycle est terminé.
 * 2. Calendrier condensé 5 sem × 7 jours avec badges intégrés.
 * 3. Sheet "Planifier" sur tap d'une case (stub 5a — démarrage en 5b).
 */
export default function ProgrammePage() {
  const userState = useCoachOsStore((s) => s.userState);
  const history = useCoachOsStore((s) => s.history);
  const catalog = useCoachOsStore((s) => s.catalog);
  const brand = useGymBrand() ?? undefined;
  const demoActive = useDemoMode();
  const today = useToday();
  const currentSessionPlan = useCoachOsStore((s) => s.currentSessionPlan);
  const currentSessionId = useCoachOsStore((s) => s.currentSessionId);
  const navigate = useNavigate();
  const [openDay, setOpenDay] = useState<CalendarDay | null>(null);

  // Si l'utilisateur clique sur la case du jour ET qu'une
  // séance est déjà en cours pour cette date, on saute la sheet "Démarrer"
  // et on rouvre direct la séance (entries du store déjà préservés).
  function handleDayClick(day: CalendarDay) {
    if (
      !demoActive &&
      currentSessionPlan !== null &&
      currentSessionId !== null &&
      currentSessionPlan.seance_date === day.date
    ) {
      navigate('/seance/runner');
      return;
    }
    setOpenDay(day);
  }

  const dashboard = useMemo(() => {
    if (userState === null || catalog === null) return null;
    // En mode démo, "now" est ancré sur la date du snapshot Alex
    // plutôt que sur la vraie date système : sinon le marqueur "today" du
    // calendrier tombe à la date réelle alors que le tour dit « Alex est mardi ».
    // Cet ancrage vivait ici, en local. L'onglet Progrès ne l'avait
    // pas et affichait 0 partout dès que le snapshot dépassait 8 semaines d'âge.
    // Il passe donc par `useToday`, partagé par tous les écrans.
    const now = today;
    // Alignement streak sur les semaines du programme.
    const currentCycle = history.cycles.find(
      (c) => c.cycle_index === userState.cycle_index,
    );
    const cycleStart = currentCycle?.start_date ?? null;
    const todayKey = dateKey(now);
    // Volume de la semaine : le même calcul que Progrès › Volume.
    const volume =
      currentCycle === undefined
        ? null
        : computeCycleVolume(
            userState,
            history.feedbacks,
            buildMusclesOf(catalog),
            cycleVolumeInput(currentCycle, history.cycles, userState, history.feedbacks, now),
            todayKey,
          );
    const record = lastRecord(history.feedbacks, catalog, userState.profile.bodyweight_kg);
    return {
      streak: computeStreak(history.feedbacks, now, cycleStart),
      cycleSessions: history.feedbacks.filter((f) => f.cycle_index === userState.cycle_index)
        .length,
      cyclePlanned: plannedCycleSessions(userState, catalog),
      cycleFinished: isCycleFinished(userState, history.feedbacks, history.cycles, now),
      week:
        volume === null || cycleStart === null
          ? { tracked: 0, reached: 0, cells: [] }
          : weekVolumeSummary(volume, weekOfCycle(todayKey, cycleStart)),
      record:
        record === null
          ? null
          : {
              exerciseId: record.exerciseId,
              name: displayExerciseName(catalog.get(record.exerciseId), brand),
              date: record.date,
            },
      todayKey,
      matrix: buildCalendarMatrix(
        userState,
        history.cycles,
        history.sessions,
        history.feedbacks,
        now,
      ),
    };
  }, [userState, catalog, brand, history, today]);

  // Une séance d'un autre jour vient d'être enregistrée : la feuille de ce jour
  // s'ouvre. L'état de navigation ne sert qu'une fois.
  const location = useLocation();
  const dayToOpen = (location.state as { openDay?: string } | null)?.openDay;
  const matrix = dashboard?.matrix ?? null;
  useEffect(() => {
    if (dayToOpen === undefined || matrix === null) return;
    setOpenDay(matrix.weeks.flat().find((d) => d.date === dayToOpen) ?? null);
    navigate('.', { replace: true, state: null });
  }, [dayToOpen, matrix, navigate]);

  if (userState === null) {
    return <Navigate to="/welcome" replace />;
  }
  if (!hasFinishedOnboarding(userState)) {
    return <Navigate to="/onboarding" replace />;
  }
  if (dashboard === null) return null;

  return (
    <section className="flex flex-1 flex-col" data-testid="programme-page">
      {/* Rythme vertical (accueil, conv #68) : le contenu occupe la hauteur
          restante et l'espace libre se répartit via des cales flexibles — pas
          en gaps égaux mais pondérés (2 en haut, 3 au milieu et en bas), pour
          que la respiration du haut soit plus discrète que celle du bas (elle
          jouxte le header et perturbe plus le regard). Sur écran rempli (carte de
          bienvenue), les cales retombent à leur minimum : entre les tuiles et le
          calendrier, le même écart qu'à l'intérieur d'un groupe. */}
      <div className="flex flex-1 flex-col">
        <div aria-hidden className="flex-[1]" />
        <div className="flex flex-col gap-5">
          <WelcomeBanner feedbackCount={history.feedbacks.length} />

          <Widgets
            streak={dashboard.streak}
            cycleSessions={dashboard.cycleSessions}
            cyclePlanned={dashboard.cyclePlanned}
            cycleFinished={dashboard.cycleFinished}
            week={dashboard.week}
            record={dashboard.record}
            today={dashboard.todayKey}
          />
        </div>

        <div aria-hidden className="min-h-5 flex-[2]" />

        <div className="flex flex-col gap-5">
          {dashboard.matrix === null ? (
            <Card data-testid="no-cycle-card">
              <p className="text-sm text-anthracite-300">
                Ton cycle n'est pas encore prêt. Termine la configuration pour démarrer.
              </p>
            </Card>
          ) : (
            <CondensedCalendar
              matrix={dashboard.matrix}
              currentWeekInCycle={userState.current_week_in_cycle}
              // Calendrier non-interactif en mode démo, sinon
              // l'utilisateur peut ouvrir la PlanDaySheet d'Alex et bloquer
              // le tour guidé (la sheet masque le bandeau démo).
              onDayClick={demoActive ? () => undefined : handleDayClick}
            />
          )}
        </div>

        <div aria-hidden className="flex-[2]" />
      </div>

      <PlanDaySheet
        open={openDay !== null}
        day={openDay}
        cyclePlan={userState.current_cycle_plan}
        onClose={() => setOpenDay(null)}
      />
    </section>
  );
}
