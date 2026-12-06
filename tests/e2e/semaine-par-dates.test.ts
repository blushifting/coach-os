/**
 * Dump 2.4, étape 1 — la semaine d'une séance est celle de sa date.
 *
 * N° 2 : les séances programmées d'avance gardaient la semaine du jour où on
 * les programmait ; le compteur et le bilan de séance les rangeaient dans la
 * mauvaise semaine.
 */

import { describe, it, expect } from 'vitest';
import {
  bootstrap,
  noteDay,
  refreshHistory,
  startUser,
  setCurrentCyclePlan,
} from '@/hooks/useEngine';
import { getDb } from '@/db';
import { txSaveSessionPlan } from '@/db/transactions';
import { useCoachOsStore } from '@/store';
import { addDays, dateKey } from '@/lib/dashboard';
import { makeTestMuscleGoals, makeTestPlan, makeTestProfile } from '@/test-utils/fixtures';

/** Démarre un utilisateur dont le cycle a commencé il y a `daysAgo` jours. */
async function userWithCycleStartedDaysAgo(daysAgo: number): Promise<string> {
  await bootstrap();
  await startUser({ profile: makeTestProfile(), muscleGoals: makeTestMuscleGoals() });
  await setCurrentCyclePlan(makeTestPlan());
  const start = dateKey(addDays(new Date(), -daysAgo));
  const state = useCoachOsStore.getState().userState!;
  await getDb().cycles.update(state.cycle_index, { start_date: start });
  await refreshHistory();
  return start;
}

describe('e2e — semaine par dates (dump 2.4, étape 1)', () => {
  it("un jour noté d'avance prend la semaine de sa date", async () => {
    const start = await userWithCycleStartedDaysAgo(0);
    const inTenDays = dateKey(addDays(new Date(start + 'T00:00:00'), 10));
    const sessionId = await noteDay(inTenDays);
    expect((await getDb().sessions.get(sessionId))!.plan.week_in_cycle).toBe(2);
  });

  it('un ancien numéro enregistré est recalé sur la date à la lecture', async () => {
    const start = await userWithCycleStartedDaysAgo(0);
    const state = useCoachOsStore.getState().userState!;
    const inNineDays = dateKey(addDays(new Date(start + 'T00:00:00'), 9));
    // Ligne écrite comme avant le correctif : semaine du jour de programmation.
    await txSaveSessionPlan(
      {
        seance_date: inNineDays,
        week_in_cycle: 1,
        cycle_index: state.cycle_index,
        rpe_target: 8,
        items: [],
        label: 'Séance libre',
      },
      state,
    );
    await refreshHistory();
    const row = useCoachOsStore
      .getState()
      .history.sessions.find((s) => s.seance_date === inNineDays)!;
    expect(row.week_in_cycle).toBe(2);
    expect(row.plan.week_in_cycle).toBe(2);
  });
});
