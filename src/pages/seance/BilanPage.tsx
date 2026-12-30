import { useMemo } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { repRangeSuggestion, type RepRangeSuggestion } from '@/engine/progression';
import { useProposalSources } from '@/hooks/useProposalSources';
import { sessionDisplayName } from '@/lib/session-label';
import { sessionReport } from '@/lib/session-report';
import { useCoachOsStore } from '@/store';
import { SessionSummary } from './SessionSummary';

/**
 * Bilan de la séance d'un jour — route `/programme/bilan/:date`. Ouvert à la fin
 * d'une séance, par le grand bouton de l'accueil ou par un jour du calendrier.
 */
export default function BilanPage() {
  const { date = '' } = useParams();
  const { state: navigation } = useLocation();
  const justDone = (navigation as { justDone?: boolean } | null)?.justDone === true;
  const sources = useProposalSources();
  const snapshots = useCoachOsStore((s) => s.history.e1rmSnapshots);

  const report = useMemo(
    () => (sources === null ? null : sessionReport({ ...sources, snapshots }, date)),
    [sources, snapshots, date],
  );
  if (sources === null || report === null) return <Navigate to="/programme" replace />;

  const { state, catalog, feedbacks } = sources;
  const session = feedbacks.find((f) => f.seance_date === date);
  const name = session === undefined ? '' : sessionDisplayName(session);
  // Fourchettes trop étroites pour les crans : une suite à la séance qu'on vient de faire.
  const rangeSuggestions = !justDone
    ? []
    : report.exercises.flatMap(({ exerciseId }): RepRangeSuggestion[] => {
        const suggestion = catalog.has(exerciseId)
          ? repRangeSuggestion(state, catalog.get(exerciseId))
          : null;
        return suggestion === null ? [] : [suggestion];
      });
  return (
    <SessionSummary
      report={report}
      catalog={catalog}
      name={name === '' ? null : `Séance ${name}`}
      justDone={justDone}
      firstSession={feedbacks.length === 1}
      rangeSuggestions={rangeSuggestions}
    />
  );
}
