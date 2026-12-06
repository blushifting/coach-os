/**
 * « Nouvelle séance » et jours notés (recherche/17, §7, E-3) : un jour noté est
 * une séance prévue sans exercice ; la séance du jour se remplit à l'ouverture ;
 * une séance déjà ouverte garde son contenu.
 */

import { describe, expect, it } from 'vitest';
import {
  bootstrap,
  cancelPlannedSession,
  noteDay,
  openTodaySession,
  refreshHistory,
  setCurrentSessionItems,
  setFavoriteExercises,
  startUser,
  setCurrentCyclePlan,
} from '@/hooks/useEngine';
import { hasFinishedOnboarding } from '@/lib/session-proposal';
import { getDb } from '@/db';
import { txSaveSessionPlan } from '@/db/transactions';
import { generateSession } from '@/engine/engine';
import { addDays, dateKey } from '@/lib/dashboard';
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

  it('noter un jour enregistre une séance prévue, sans exercice ni nom', async () => {
    await newUser();
    const date = dateKey(addDays(new Date(), 2));
    const id = await noteDay(date);
    const row = (await getDb().sessions.get(id))!;
    expect(row.status).toBe('planned');
    expect(row.plan.items).toEqual([]);
    expect(row.plan.label).toBe('');
    expect(useCoachOsStore.getState().history.sessions.some((s) => s.id === id)).toBe(true);

    await cancelPlannedSession(id);
    expect(await getDb().sessions.get(id)).toBeUndefined();
  });

  it('la séance du jour se remplit, sans nom, et reprend le jour noté', async () => {
    await newUser();
    const noted = await noteDay(today());
    const { plan, sessionId } = await openTodaySession(today());
    expect(sessionId).toBe(noted);
    expect(plan.label).toBe('');
    expect(plan.items.length).toBeGreaterThan(0);
    expect(await plannedRows()).toHaveLength(1);
    expect(useCoachOsStore.getState().currentSessionId).toBe(noted);
  });

  it("une séance programmée par une ancienne version : seule sa date compte", async () => {
    await newUser();
    const state = useCoachOsStore.getState().userState!;
    const legacy = generateSession(structuredClone(state), useCoachOsStore.getState().catalog!, 0, today());
    const id = await txSaveSessionPlan({ ...legacy, label: 'Full A' }, state);
    await refreshHistory();
    const { plan, sessionId } = await openTodaySession(today());
    expect(sessionId).toBe(id);
    expect(plan.label).toBe('');
  });

  it('une séance déjà ouverte garde son contenu après une relance', async () => {
    await newUser();
    const first = await openTodaySession(today());
    await setCurrentSessionItems([{ exerciseId: first.plan.items[0]!.exercise_id, nSets: 4 }]);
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

  it('une séance programmée avec son contenu le garde', async () => {
    await newUser('manual');
    const state = useCoachOsStore.getState().userState!;
    const catalog = useCoachOsStore.getState().catalog!;
    const lastDay = state.current_cycle_plan!.days.length - 1;
    const programmed = generateSession(structuredClone(state), catalog, lastDay, today());
    const id = await txSaveSessionPlan(programmed, state);
    await refreshHistory();
    const { plan, sessionId } = await openTodaySession(today());
    expect(sessionId).toBe(id);
    expect(plan.label).toBe(programmed.label);
  });
});
