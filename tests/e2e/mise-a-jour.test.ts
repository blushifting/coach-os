/**
 * Passage de la 3.0 à la 3.1 : plus de cycles. Ce que l'app relit d'une base ou d'un
 * export écrits par la 3.0.6, et ce qu'elle lui laisse relire.
 */

import { describe, expect, it } from 'vitest';
import {
  bootstrap,
  changeGoals,
  importDataFromJson,
  keepGoals,
  openTodaySession,
  recordFeedbackAndCommit,
  setCurrentCyclePlan,
  startUser,
  updateSessionEntries,
} from '@/hooks/useEngine';
import { getDb, resetDbInstance } from '@/db';
import { addDaysToKey } from '@/engine/dates';
import { MuscleIntention, type SessionFeedback } from '@/engine/models';
import { exportToJsonString } from '@/io/export';
import { dateKey } from '@/lib/dashboard';
import { proposalSourcesOf, proposeToday } from '@/lib/session-proposal';
import { buildSessionFeedback, initEntries } from '@/lib/session-runner';
import { useCoachOsStore } from '@/store';
import { makeTestMuscleGoals, makeTestPlan, makeTestProfile } from '@/test-utils/fixtures';

const today = dateKey(new Date());
const ago = (days: number) => addDaysToKey(today, -days);
const store = () => useCoachOsStore.getState();

function feedback(date: string, cycle: number, week: number, label = ''): SessionFeedback {
  return {
    seance_date: date,
    week_in_cycle: week,
    cycle_index: cycle,
    rpe_target: 9,
    label,
    sets: [1, 2, 3].map(() => ({
      exercise_id: 'bench_bb',
      reps_done: 8,
      load_kg: 60,
      rpe_perceived: 9,
    })),
  };
}

/** Une base de la 3.0.6 : premier cycle clos avec son bilan, second ouvert il y a `openDays` jours. */
async function legacyUser(openDays: number, buildMode: 'auto' | 'manual' = 'auto') {
  await bootstrap();
  await startUser({ profile: makeTestProfile(), muscleGoals: makeTestMuscleGoals(), buildMode });
  await setCurrentCyclePlan(makeTestPlan(2));
  const db = getDb();
  const row = (await db.userState.get(1))!;
  const rows = [
    feedback(ago(openDays + 20), 1, 1),
    feedback(ago(openDays), 2, 1, 'Upper A'),
    feedback(ago(2), 2, Math.floor((openDays - 2) / 7) + 1, 'Lower B'),
  ];
  await db.userState.put({
    ...row,
    state: { ...row.state, cycle_index: 2, current_week_in_cycle: 5, history: rows },
  });
  await db.cycles.bulkPut([
    {
      cycle_index: 1,
      start_date: ago(openDays + 20),
      end_date: ago(openDays),
      review: {
        cycle_index: 1,
        muscles_undertrained: ['quadriceps'],
        muscles_overshoot: [],
        adherence_pct: 0.5,
        volume_total_kg: 1000,
        PRs: [],
        warnings: [],
      },
    },
    { cycle_index: 2, start_date: ago(openDays), end_date: null, review: null },
  ]);
  await db.feedbacks.bulkAdd(
    rows.map((f) => ({
      session_id: null,
      seance_date: f.seance_date,
      cycle_index: f.cycle_index,
      week_in_cycle: f.week_in_cycle,
      feedback: f,
      created_at: f.seance_date,
    })),
  );
}

/** Ferme l'app et la rouvre, comme après une mise à jour. */
async function restart() {
  resetDbInstance();
  store().resetAll();
  await bootstrap();
}

const proposal = () =>
  proposeToday(proposalSourcesOf(store().userState!, store().catalog!, store().history), today);

async function finishToday() {
  const { plan } = await openTodaySession(today);
  const entries = initEntries(plan, { calibrationExoIds: new Set() }).map((row) =>
    row.map((s) => ({ ...s, reps: 8, load_kg: s.load_kg ?? 20, rpe: 9, done: true })),
  );
  await recordFeedbackAndCommit(buildSessionFeedback(plan, entries)!);
}

describe('mise à jour depuis la 3.0.6', () => {
  it.each([
    ['au milieu d’un cycle', 12],
    ['cycle fini, bilan jamais ouvert', 60],
  ])('%s : la séance du jour se compose, se fait, et aucun cycle ne s’ouvre', async (_cas, days) => {
    await legacyUser(days);
    await restart();
    expect(proposal().exercises.length).toBeGreaterThan(0);
    await finishToday();
    expect(store().history.feedbacks).toHaveLength(4);
    expect(store().history.cycles.map((c) => [c.cycle_index, c.end_date])).toEqual([
      [1, ago(days)],
      [2, null],
    ]);
    // L'ancien bilan reste, pour les Statistiques.
    expect(store().history.cycles[0]!.review?.muscles_undertrained).toEqual(['quadriceps']);
  });

  it('une séance ouverte pendant la mise à jour revient telle quelle', async () => {
    await legacyUser(12);
    await restart();
    const { plan, sessionId } = await openTodaySession(today, 30);
    await updateSessionEntries(initEntries(plan, { calibrationExoIds: new Set() }));
    await restart();
    expect(store().currentSessionId).toBe(sessionId);
    expect(store().currentSessionPlan!.items).toEqual(plan.items);
  });

  it('mode programme, cycle fini : la rotation continue', async () => {
    await legacyUser(60, 'manual');
    await restart();
    expect(proposal().day?.label).toBe('Upper C');
  });

  it('un export de la 3.0.6 s’importe, sans date de décision', async () => {
    await legacyUser(12);
    await importDataFromJson(await exportToJsonString());
    expect(store().history.feedbacks).toHaveLength(3);
    expect(store().history.cycles[1]).not.toHaveProperty('goals_decision');
  });
});

describe('changer d’objectifs ne redémarre rien', () => {
  const lessGoals = () => {
    const { quadriceps: _q, ...rest } = makeTestMuscleGoals();
    return rest;
  };

  it('effet dès la séance suivante ; cycle, programme et Plafonds gardés', async () => {
    await legacyUser(12);
    await restart();
    const before = store().userState!;
    const quads = (p = proposal()) =>
      p.exercises.some((e) => (store().catalog!.get(e.exercise_id).muscles.quadriceps ?? 0) >= 1);
    expect(quads()).toBe(true);
    await changeGoals({ profile: before.profile, muscleGoals: lessGoals(), buildMode: 'auto', today });
    expect(quads()).toBe(false);
    const after = store().userState!;
    expect(after.cycle_index).toBe(2);
    expect(after.current_cycle_plan).toEqual(before.current_cycle_plan);
    expect(after.e1rm).toEqual(before.e1rm);
    expect(store().history.cycles).toHaveLength(2);
    expect(store().history.cycles[1]!.goals_decision).toEqual({ date: today, kept: false });
  });

  it('une séance déjà ouverte ne bouge pas', async () => {
    await legacyUser(12);
    await restart();
    const { plan } = await openTodaySession(today, 60);
    const { profile } = store().userState!;
    await changeGoals({ profile, muscleGoals: lessGoals(), buildMode: 'auto', today });
    expect(store().currentSessionPlan).toBe(plan);
    expect((await openTodaySession(today)).plan.items).toEqual(plan.items);
  });

  it('changer de mode seulement : la date de décision ne bouge pas', async () => {
    await legacyUser(12);
    await restart();
    const { profile, muscle_goals } = store().userState!;
    await changeGoals({ profile, muscleGoals: muscle_goals, buildMode: 'manual', today });
    expect(store().userState!.build_mode).toBe('manual');
    expect(store().history.cycles[1]).not.toHaveProperty('goals_decision');
  });

  it('« Garder » et un nouvel objectif survivent à un export et à un import', async () => {
    await legacyUser(12);
    await restart();
    await keepGoals(today);
    const json = await exportToJsonString();
    // La 3.0.6 refuse tout champ inconnu dans l'état : la date n'y est pas.
    expect(json).toContain('goals_decision');
    expect(JSON.stringify(JSON.parse(json).data.userState)).not.toContain('goals_decision');
    await importDataFromJson(json);
    expect(store().history.cycles[1]!.goals_decision).toEqual({ date: today, kept: true });
    expect(store().userState!.muscle_goals['quadriceps']!.intention).toBe(MuscleIntention.DEVELOPPER);
  });
});
