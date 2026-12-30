import { useMemo } from 'react';
import { proposalSourcesOf, type ProposalSources } from '@/lib/session-proposal';
import { useCoachOsStore } from '@/store';

/** Ce que lit la séance du jour (`lib/session-proposal`). `null` avant le chargement. */
export function useProposalSources(): ProposalSources | null {
  const state = useCoachOsStore((s) => s.userState);
  const catalog = useCoachOsStore((s) => s.catalog);
  const history = useCoachOsStore((s) => s.history);
  return useMemo(
    () => (state === null || catalog === null ? null : proposalSourcesOf(state, catalog, history)),
    [state, catalog, history],
  );
}
