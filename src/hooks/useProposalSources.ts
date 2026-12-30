import { useMemo } from 'react';
import type { ProposalSources } from '@/lib/session-proposal';
import { useCoachOsStore } from '@/store';

/** Ce que lit la séance du jour (`lib/session-proposal`). `null` avant le chargement. */
export function useProposalSources(): ProposalSources | null {
  const state = useCoachOsStore((s) => s.userState);
  const catalog = useCoachOsStore((s) => s.catalog);
  const rows = useCoachOsStore((s) => s.history.feedbacks);
  return useMemo(() => {
    if (state === null || catalog === null) return null;
    return { state, catalog, feedbacks: rows.map((r) => r.feedback) };
  }, [state, catalog, rows]);
}
