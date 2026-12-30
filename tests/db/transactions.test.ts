import { describe, it, expect } from 'vitest';
import { Catalog } from '@/engine/catalog';
import { startUser } from '@/engine/engine';
import { getDb } from '@/db';
import {
  txCommitSessionFeedback,
  txInitUser,
  txSaveGoals,
  txSaveSessionPlan,
} from '@/db/transactions';
import { loadUserState } from '@/db/repositories/userState.repo';
import {
  listAllCycles,
  listAllFeedbacks,
  listAllSnapshots,
  listSessionsByCycle,
  loadOverridesAsRecord,
} from './lire';
import { makeTestMuscleGoals, makeTestProfile } from '@/test-utils/fixtures';
import type { SessionFeedback, SessionPlan } from '@/engine/models';

describe('transactions.ts — atomicité blob ↔ tables dérivées', () => {
  it('txInitUser sauve userState + cycle 1 + overrides', async () => {
    const state = startUser(makeTestProfile(), new Catalog(), {
      muscleGoals: makeTestMuscleGoals(),
    });
    state.equipment_overrides['bench_barbell'] = {
      inc_kg: 1,
      min_load_kg: 20,
      max_load_kg: 200,
      pdc_only: null,
    };
    await txInitUser(state);

    expect(await loadUserState()).not.toBeNull();
    const cycles = await listAllCycles();
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.cycle_index).toBe(1);
    const ov = await loadOverridesAsRecord();
    expect(ov['bench_barbell']?.inc_kg).toBe(1);
  });

  it('txSaveSessionPlan insert session + sauve userState dans la même tx', async () => {
    const state = startUser(makeTestProfile(), new Catalog());
    await txInitUser(state);

    const plan: SessionPlan = {
      seance_date: '2026-05-10',
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 7,
      label: 'A',
      items: [],
    };
    state.last_used_for_muscle['pectoraux'] = 'bench_barbell';
    const id = await txSaveSessionPlan(plan, state);
    expect(id).toBeGreaterThan(0);

    const sessions = await listSessionsByCycle(1);
    expect(sessions[0]?.status).toBe('planned');

    const reloaded = await loadUserState();
    expect(reloaded?.last_used_for_muscle['pectoraux']).toBe('bench_barbell');
  });

  it('txCommitSessionFeedback insère feedback + snapshots + marque session completed', async () => {
    const state = startUser(makeTestProfile(), new Catalog());
    await txInitUser(state);

    const plan: SessionPlan = {
      seance_date: '2026-05-10',
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 7,
      label: 'A',
      items: [],
    };
    const sessionId = await txSaveSessionPlan(plan, state);

    state.e1rm['bench_barbell'] = 100;
    state.e1rm['squat_barbell'] = 140;
    const feedback: SessionFeedback = {
      seance_date: '2026-05-10',
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 7,
      label: 'A',
      sets: [
        { exercise_id: 'bench_barbell', reps_done: 8, load_kg: 80, rpe_perceived: 8 },
      ],
    };
    await txCommitSessionFeedback({ feedback, state, sessionId });

    const fbs = await listAllFeedbacks();
    expect(fbs).toHaveLength(1);
    const sessions = await listSessionsByCycle(1);
    expect(sessions[0]?.status).toBe('completed');
    const snaps = await listAllSnapshots();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]?.exercise_id).toBe('bench_barbell');
    expect(snaps[0]?.e1rm).toBe(100);
  });

  it('txSaveGoals date la décision sur le cycle ouvert, sans toucher aux autres', async () => {
    const state = startUser(makeTestProfile(), new Catalog());
    await txInitUser(state);
    const closed = (await getDb().cycles.get(1))!;
    state.cycle_index = 2;
    await getDb().cycles.put({ cycle_index: 2, start_date: '2026-11-01', end_date: null, review: null });

    await txSaveGoals(state, { date: '2026-12-30', kept: true });
    const [first, open] = await listAllCycles();
    expect(first).toEqual(closed);
    expect(open).toEqual({
      cycle_index: 2,
      start_date: '2026-11-01',
      end_date: null,
      review: null,
      goals_decision: { date: '2026-12-30', kept: true },
    });

    // Mêmes objectifs (changement de mode) : la date ne bouge pas.
    state.build_mode = 'manual';
    await txSaveGoals(state, null);
    expect((await loadUserState())?.build_mode).toBe('manual');
    expect((await listAllCycles())[1]?.goals_decision?.date).toBe('2026-12-30');
  });

  it('rollback : si une étape échoue dans la transaction, rien n\'est commit', async () => {
    const state = startUser(makeTestProfile(), new Catalog());
    await txInitUser(state);

    const db = getDb();
    let threw = false;
    try {
      await db.transaction('rw', [db.userState, db.feedbacks], async () => {
        await db.feedbacks.add({
          session_id: null,
          seance_date: '2026-05-10',
          cycle_index: 1,
          week_in_cycle: 1,
          feedback: {
            seance_date: '2026-05-10',
            week_in_cycle: 1,
            cycle_index: 1,
            rpe_target: 7,
            label: '',
            sets: [],
          },
          created_at: new Date().toISOString(),
        });
        throw new Error('rollback test');
      });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
    expect(await listAllFeedbacks()).toHaveLength(0);
  });
});
