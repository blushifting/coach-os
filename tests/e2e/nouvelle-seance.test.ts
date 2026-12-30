/**
 * La séance du jour : composée à l'ouverture pour le temps choisi, reprise telle
 * quelle ensuite. Ce qui a été proposé et le temps annoncé restent enregistrés.
 */

import { describe, expect, it } from 'vitest';
import {
  bootstrap,
  recordFeedbackAndCommit,
  removeExerciseFromCurrentSession,
  updateSessionEntries,
  openTodaySession,
  refreshHistory,
  setCurrentSessionItems,
  setFavoriteExercises,
  startUser,
  setCurrentCyclePlan,
} from '@/hooks/useEngine';
import { hasFinishedOnboarding } from '@/lib/session-proposal';
import { buildSessionFeedback, initEntries } from '@/lib/session-runner';
import { getDb } from '@/db';
import { txSaveSessionPlan } from '@/db/transactions';
import { buildSessionPlan } from '@/engine/engine';
import { dateKey } from '@/lib/dashboard';
import { useCoachOsStore } from '@/store';
import { makeTestMuscleGoals, makeTestPlan, makeTestProfile } from '@/test-utils/fixtures';

const today = () => dateKey(new Date());

async function newUser(buildMode: 'auto' | 'manual' = 'auto') {
  await bootstrap();
  await startUser({ profile: makeTestProfile(), muscleGoals: makeTestMuscleGoals(), buildMode });
  await setCurrentCyclePlan(makeTestPlan());
}

/** Simule une relance de l'app : la séance ouverte n'est plus en mémoire. */
function forgetOpenSession() {
  useCoachOsStore.setState({
    currentSessionPlan: null,
    currentSessionId: null,
    currentSessionEntries: null,
  });
}

async function plannedRows() {
  return (await getDb().sessions.toArray()).filter((r) => r.status === 'planned');
}

describe('e2e — Nouvelle séance (mode Kotsh)', () => {
  it('un compte créé par l’onboarding en mode Kotsh n’a pas de programme, et sa séance part de ses favoris', async () => {
    await bootstrap();
    await startUser({ profile: makeTestProfile(), muscleGoals: makeTestMuscleGoals(), buildMode: 'auto' });
    await setFavoriteExercises(['pec_deck']);
    const state = useCoachOsStore.getState().userState!;
    expect(state.current_cycle_plan).toBeNull();
    expect(hasFinishedOnboarding(state)).toBe(true);
    const { plan } = await openTodaySession(today());
    expect(plan.items.length).toBeGreaterThan(0);
    expect(plan.items.map((it) => it.exercise_id)).toContain('pec_deck');
  });

  it('le temps choisi, les exercices proposés et les facultatifs restent avec la séance', async () => {
    await newUser();
    const { plan } = await openTodaySession(today(), 30);
    expect(plan.minutes).toBe(30);
    expect(plan.proposed).toEqual(plan.items.map((it) => it.exercise_id));
    expect(plan.extras!.length).toBeGreaterThan(0);
  });

  it('un exercice retiré compte encore comme proposé dans la séance enregistrée', async () => {
    await newUser();
    const { plan } = await openTodaySession(today(), 60);
    const removed = plan.items[0]!.exercise_id;
    await removeExerciseFromCurrentSession(0);
    const left = useCoachOsStore.getState().currentSessionPlan!;
    const entries = initEntries(left, { calibrationExoIds: new Set() }).map((row) =>
      row.map((s) => ({ ...s, reps: 8, done: true })),
    );
    await recordFeedbackAndCommit(buildSessionFeedback(left, entries)!);
    const { feedback } = useCoachOsStore.getState().history.feedbacks[0]!;
    expect(feedback.sets.some((s) => s.exercise_id === removed)).toBe(false);
    expect(feedback.proposed).toContain(removed);
    expect(feedback.minutes).toBe(60);
  });

  it('un jour prévu par une ancienne version : sa ligne sert, son contenu est ignoré', async () => {
    await newUser();
    const state = useCoachOsStore.getState().userState!;
    const catalog = useCoachOsStore.getState().catalog!;
    const legacy = buildSessionPlan(structuredClone(state), catalog, {
      seanceDate: today(),
      slots: [{ exerciseId: 'bb_curl', nSets: 3 }],
    });
    const id = await txSaveSessionPlan({ ...legacy, label: 'Full A' }, state);
    await refreshHistory();
    const { plan, sessionId } = await openTodaySession(today());
    expect(sessionId).toBe(id);
    expect(plan.label).toBe('');
    expect(plan.proposed).toBeDefined();
    expect(await plannedRows()).toHaveLength(1);
  });

  it('une séance commencée garde son contenu après une relance', async () => {
    await newUser();
    const first = await openTodaySession(today());
    await setCurrentSessionItems([{ exerciseId: first.plan.items[0]!.exercise_id, nSets: 4 }]);
    const plan = useCoachOsStore.getState().currentSessionPlan!;
    await updateSessionEntries(initEntries(plan, { calibrationExoIds: new Set() }));
    forgetOpenSession();
    await refreshHistory();
    const again = await openTodaySession(today());
    expect(again.sessionId).toBe(first.sessionId);
    expect(again.plan.items.map((it) => [it.exercise_id, it.sets.length])).toEqual([
      [first.plan.items[0]!.exercise_id, 4],
    ]);
  });

  it('« Tout retirer » vide la séance, sans la supprimer', async () => {
    await newUser();
    const { sessionId } = await openTodaySession(today());
    await setCurrentSessionItems([]);
    expect(useCoachOsStore.getState().currentSessionPlan!.items).toEqual([]);
    expect((await getDb().sessions.get(sessionId))!.plan.items).toEqual([]);
  });
});

describe('e2e — Nouvelle séance (mode programme)', () => {
  it('la séance du jour est la suivante de la rotation, avec le nom de son jour', async () => {
    await newUser('manual');
    const days = useCoachOsStore.getState().userState!.current_cycle_plan!.days;
    const { plan } = await openTodaySession(today());
    expect(plan.label).toBe(days[0]!.label);
    expect(plan.items.map((it) => it.exercise_id)).toEqual(
      days[0]!.exercises.map((e) => e.exercise_id),
    );
  });
});
