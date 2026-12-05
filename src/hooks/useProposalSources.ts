import { useMemo } from 'react';
import type { ProposalSources } from '@/lib/session-proposal';
import { useCoachOsStore } from '@/store';

/**
 * Ce que lit la séance du jour (`lib/session-proposal`) : état, catalogue,
 * séances faites, séances programmées et cycles. `null` avant le chargement.
 */
export function useProposalSources(): ProposalSources | null {
  const state = useCoachOsStore((s) => s.userState);
  const catalog = useCoachOsStore((s) => s.catalog);
  const history = useCoachOsStore((s) => s.history);
  return useMemo(() => {
    if (state === null || catalog === null) return null;
    return {
      state,
      catalog,
      feedbacks: history.feedbacks.map((r) => r.feedback),
      sessions: history.sessions,
      cycles: history.cycles,
    };
  }, [state, catalog, history]);
}
