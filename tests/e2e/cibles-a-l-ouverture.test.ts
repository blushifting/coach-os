/**
 * Les charges et les reps d'une séance se calculent à son ouverture, pas quand
 * elle est programmée : une séance faite entre-temps compte. Une séance déjà
 * ouverte ne bouge plus.
 */

import { describe, it, expect } from 'vitest';
import {
  bootstrap,
  loadPlannedSessionForRunner,
  refreshHistory,
  startUser,
  setCurrentCyclePlan,
} from '@/hooks/useEngine';
import { getDb } from '@/db';
import type { SessionFeedback, SessionPlan, UserState } from '@/engine/models';
import { generateSession, refreshSessionTargets } from '@/engine/engine';
import { txSaveSessionPlan } from '@/db/transactions';
import { useCoachOsStore } from '@/store';
import { addDays, dateKey } from '@/lib/dashboard';
import { makeTestMuscleGoals, makeTestPlan, makeTestProfile } from '@/test-utils/fixtures';

/** Une séance faite hier, où chaque exercice de `plan` a donné 9 puis 8 reps à 40 kg. */
function doneYesterday(plan: SessionPlan): SessionFeedback {
  return {
    seance_date: dateKey(addDays(new Date(), -1)),
    week_in_cycle: 1,
    cycle_index: plan.cycle_index,
    rpe_target: 9,
    label: 'A',
    sets: plan.items.flatMap((it) =>
      [9, 8].map((reps_done) => ({
        exercise_id: it.exercise_id,
        reps_done,
        load_kg: 40,
        rpe_perceived: 9,
      })),
    ),
  };
}

function withHistory(history: SessionFeedback[]): UserState {
  const state = { ...useCoachOsStore.getState().userState!, history };
  useCoachOsStore.setState({ userState: state });
  return state;
}

describe('e2e — cibles calculées à l’ouverture', () => {
  it('une séance faite après la programmation est prise en compte, exercices et séries gardés', async () => {
    await bootstrap();
    await startUser({ profile: makeTestProfile(), muscleGoals: makeTestMuscleGoals() });
    await setCurrentCyclePlan(makeTestPlan());
    // Séance programmée d'avance par une ancienne version (mode programme).
    const before = useCoachOsStore.getState().userState!;
    const planned = generateSession(
      structuredClone(before),
      useCoachOsStore.getState().catalog!,
      0,
      dateKey(new Date()),
    );
    const sessionId = await txSaveSessionPlan(planned, before);
    await refreshHistory();

    const state = withHistory([doneYesterday(planned)]);
    const catalog = useCoachOsStore.getState().catalog!;
    const { plan: opened } = await loadPlannedSessionForRunner(sessionId);

    expect(opened).not.toEqual(planned);
    expect(opened).toEqual(refreshSessionTargets(planned, state, catalog));
    expect(opened.items.map((it) => [it.exercise_id, it.sets.length])).toEqual(
      planned.items.map((it) => [it.exercise_id, it.sets.length]),
    );
    expect((await getDb().sessions.get(sessionId))!.plan).toEqual(opened);

    // Déjà ouverte : rien ne bouge, même si l'historique change.
    withHistory([]);
    const { plan: reopened } = await loadPlannedSessionForRunner(sessionId);
    expect(reopened).toBe(opened);
  });
});
