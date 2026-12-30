/**
 * La séance en cours est enregistrée en entier à chaque changement : fermer
 * l'app, ou la mettre à jour en pleine séance, ne perd aucune série cochée.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  addExerciseToCurrentSession,
  addSetToCurrentSessionItem,
  bootstrap,
  cancelPlannedSession,
  findUnfinishedSession,
  finishUnfinishedSession,
  resumeStartedSession,
  openTodaySession,
  recordFeedbackAndCommit,
  moveSessionExercise,
  removeExerciseFromCurrentSession,
  replaceSessionExercise,
  setCurrentSessionItems,
  startUser,
  updateSessionCollapsed,
  updateSessionEntries,
} from '@/hooks/useEngine';
import { getDb, resetDbInstance } from '@/db';
import { buildExportPayload } from '@/io/export';
import { importPayload, parseExportPayload } from '@/io/import';
import { addDaysToKey } from '@/engine/dates';
import { dateKey } from '@/lib/dashboard';
import {
  applyFirstDayToUpcomingSets,
  applyProgressionToUpcomingSets,
  buildSessionFeedback,
  initEntries,
  updateSetEntry,
  type SetEntry,
} from '@/lib/session-runner';
import { useCoachOsStore } from '@/store';
import { makeTestMuscleGoals, makeTestProfile } from '@/test-utils/fixtures';

const today = () => dateKey(new Date());
const daysAgo = (n: number) => addDaysToKey(dateKey(new Date()), -n);
const store = () => useCoachOsStore.getState();

/** L'app est fermée puis relancée : il ne reste que la base. */
async function relaunch(): Promise<void> {
  resetDbInstance();
  store().resetAll();
  await bootstrap();
}

/** Une séance ouverte aujourd'hui, avec trois exercices choisis. */
async function openSession(): Promise<number> {
  const { sessionId } = await openTodaySession(today());
  await setCurrentSessionItems(
    ['bench_bb', 'pec_deck', 'leg_extension'].map((exerciseId) => ({ exerciseId, nSets: 3 })),
  );
  await updateSessionEntries(initEntries(store().currentSessionPlan!));
  return sessionId;
}

async function edit(item: number, set: number, patch: Partial<SetEntry>): Promise<void> {
  await updateSessionEntries(updateSetEntry(store().currentSessionEntries!, item, set, patch));
}

const onScreen = () => {
  const s = store();
  return {
    id: s.currentSessionId,
    plan: s.currentSessionPlan,
    entries: s.currentSessionEntries,
    collapsed: s.currentSessionCollapsed,
  };
};

/** Déplace la séance en base : c'est ce qu'il reste d'elle les jours suivants. */
async function pretendStartedOn(sessionId: number, date: string): Promise<void> {
  const row = (await getDb().sessions.get(sessionId))!;
  await getDb().sessions.put({ ...row, seance_date: date, plan: { ...row.plan, seance_date: date } });
}

beforeEach(async () => {
  await bootstrap();
  await startUser({ profile: makeTestProfile(), muscleGoals: makeTestMuscleGoals() });
});

describe('séance en cours — reprise après une fermeture', () => {
  it('cochée, décochée, corrigée, recochée : la base suit toujours l’écran', async () => {
    await openSession();
    await edit(0, 0, { reps: 8, load_kg: 60, rpe: 8, done: true });
    await edit(0, 0, { done: false });
    await relaunch();
    expect(store().currentSessionEntries![0]![0]).toMatchObject({ reps: 8, done: false });

    await edit(0, 0, { reps: 10 });
    await edit(0, 0, { done: true });
    await updateSessionCollapsed({ bench_bb: false });
    const before = onScreen();
    await relaunch();
    expect(onScreen()).toEqual(before);
    expect(store().currentSessionEntries![0]![0]).toMatchObject({ reps: 10, load_kg: 60, done: true });
  });

  it('exercice déplacé : ses séries le suivent, et l’ordre revient', async () => {
    await openSession();
    await edit(0, 0, { reps: 8, load_kg: 60, rpe: 8, done: true });
    await moveSessionExercise(0, 2);
    const { plan, entries } = onScreen();
    expect(plan!.items.map((it) => it.exercise_id)).toEqual(['pec_deck', 'leg_extension', 'bench_bb']);
    expect(entries!.map((sets) => sets.filter((e) => e.done).length)).toEqual([0, 0, 1]);
    const before = onScreen();
    await relaunch();
    expect(onScreen()).toEqual(before);
  });

  it('série ajoutée, exercice ajouté, remplacé ou retiré : tout revient', async () => {
    await openSession();
    await edit(1, 0, { reps: 12, load_kg: 45, done: true });
    await addSetToCurrentSessionItem(1);
    await addExerciseToCurrentSession('bb_curl');
    await removeExerciseFromCurrentSession(0);
    const before = onScreen();
    await relaunch();
    expect(onScreen()).toEqual(before);
    expect(store().currentSessionEntries!.map((r) => r.length)).toEqual([4, 3, 3]);

    // App fermée juste après un remplacement, avant que l'écran ait refait ses
    // lignes : les autres exercices gardent leurs coches.
    await replaceSessionExercise({ itemIndex: 1, newExerciseId: 'squat_bb_high' });
    await relaunch();
    expect(store().currentSessionEntries![0]![0]).toMatchObject({ reps: 12, load_kg: 45, done: true });
    expect(store().currentSessionEntries![1]!.every((s) => !s.done)).toBe(true);
  });

  it('les cibles ne sont pas recalculées, et rien ne compte avant « Terminer »', async () => {
    const id = await openSession();
    await edit(0, 0, { reps: 8, load_kg: 60, rpe: 8, done: true });
    const plan = store().currentSessionPlan;
    await relaunch();
    expect(store().currentSessionPlan).toEqual(plan);
    expect((await openTodaySession(today())).sessionId).toBe(id);
    expect(store().history.feedbacks).toHaveLength(0);
    expect(store().history.e1rmSnapshots).toHaveLength(0);

    await recordFeedbackAndCommit(
      buildSessionFeedback(store().currentSessionPlan!, store().currentSessionEntries!)!,
    );
    const row = (await getDb().sessions.get(id))!;
    expect(row.status).toBe('completed');
    expect(row.in_progress).toBeUndefined();
    await relaunch();
    expect(store().currentSessionPlan).toBeNull();
  });

  it('erreur de saisie qui a baissé la charge des séries suivantes, corrigée après une relance', async () => {
    await openSession();
    const exercise = store().catalog!.get('pec_deck');
    const plan0 = store().currentSessionPlan!;
    // Cible connue : 66 kg × 12, crans 52 / 59 / 66 déjà utilisés.
    const plan = {
      ...plan0,
      items: plan0.items.map((it) =>
        it.exercise_id === 'pec_deck'
          ? { ...it, sets: it.sets.map((s) => ({ ...s, load_kg: 66, reps: 12 })) }
          : it,
      ),
    };
    await getDb().sessions.update(store().currentSessionId!, { plan });
    useCoachOsStore.setState({ currentSessionPlan: plan });
    await updateSessionEntries(initEntries(plan));
    /** Ce que fait l'écran quand on coche (`SessionRunner`). */
    const check = async (reps: number) => {
      const entries = updateSetEntry(store().currentSessionEntries!, 1, 0, { reps, done: true });
      await updateSessionEntries(
        applyProgressionToUpcomingSets({
          entries,
          plan,
          itemIdx: 1,
          fromSetIdx: 0,
          state: store().userState!,
          exercise,
        }),
      );
    };
    await check(2); // « 2 » au lieu de « 12 » : la charge baisse
    expect(store().currentSessionEntries![1]![1]!.load_kg).toBeLessThan(66);
    await relaunch();
    await edit(1, 0, { done: false });
    await check(12);
    expect(store().currentSessionEntries![1]!.map((s) => [s.load_kg, s.reps])).toEqual([
      [66, 12],
      [66, 12],
      [66, 12],
    ]);
  });
});

describe('séance en cours — retrouvée un autre jour', () => {
  async function leaveUnfinished(date: string): Promise<number> {
    const id = await openSession();
    await edit(0, 0, { reps: 8, load_kg: 60, rpe: 8, done: true });
    await edit(1, 2, { reps: 12, load_kg: 45, rpe: 9, done: true });
    await pretendStartedOn(id, date);
    await relaunch();
    return id;
  }

  it('elle ne revient pas toute seule, mais l’app la retrouve', async () => {
    const id = await leaveUnfinished(daysAgo(2));
    expect(store().currentSessionPlan).toBeNull();
    expect(await findUnfinishedSession(today())).toEqual({
      sessionId: id,
      seanceDate: daysAgo(2),
      doneSets: 2,
    });
  });

  it('enregistrée : à sa date, avec les seules séries cochées', async () => {
    const id = await leaveUnfinished(daysAgo(2));
    await finishUnfinishedSession(id);
    const [row] = store().history.feedbacks;
    expect(row!.seance_date).toBe(daysAgo(2));
    expect(row!.session_id).toBe(id);
    expect(row!.feedback.sets.map((s) => [s.exercise_id, s.reps_done, s.load_kg])).toEqual([
      ['bench_bb', 8, 60],
      ['pec_deck', 12, 45],
    ]);
    expect(store().currentSessionPlan).toBeNull();
    expect(await findUnfinishedSession(today())).toBeNull();
  });

  it('reprise (après minuit, par exemple) : l’écran revient tel quel, à la date d’origine', async () => {
    const id = await leaveUnfinished(daysAgo(1));
    const { plan } = await resumeStartedSession(id);
    expect(plan.seance_date).toBe(daysAgo(1));
    expect(store().currentSessionEntries![1]![2]).toMatchObject({ reps: 12, done: true });
  });

  it('supprimée : il n’en reste rien', async () => {
    const id = await leaveUnfinished(daysAgo(1));
    await cancelPlannedSession(id);
    expect(await getDb().sessions.get(id)).toBeUndefined();
    expect(await findUnfinishedSession(today())).toBeNull();
  });

  it('sans série cochée, l’app ne demande rien', async () => {
    const id = await openSession();
    await pretendStartedOn(id, daysAgo(1));
    expect(await findUnfinishedSession(today())).toBeNull();
  });
});

describe('séance en cours — exercice jamais fait', () => {
  it('sa charge vide survit à une fermeture, à l’export, et au « + série »', async () => {
    await openSession();
    expect(store().currentSessionPlan!.items[0]!.sets[0]).toMatchObject({ load_kg: null, reps: null });
    await addSetToCurrentSessionItem(0);
    const before = onScreen();
    await relaunch();
    expect(onScreen()).toEqual(before);
    expect(store().currentSessionEntries![0]![3]).toMatchObject({ load_kg: null, reps: null, rpe: null });

    const raw = JSON.parse(JSON.stringify(await buildExportPayload()));
    await importPayload(parseExportPayload(raw));
    const row = (await getDb().sessions.toArray())[0]!;
    expect(row.plan.items[0]!.sets[0]!.load_kg).toBeNull();
    expect(row.in_progress!.exercises[0]!.sets).toHaveLength(4);
  });

  it('une séance ouverte en 3.1.0 (charge devinée, « 4+ » d’avance) se reprend et s’enregistre', async () => {
    const id = await openSession();
    const row = (await getDb().sessions.get(id))!;
    const old = { reps: null, load_kg: 32, rpe: 6, done: false };
    await getDb().sessions.put({
      ...row,
      plan: {
        ...row.plan,
        items: row.plan.items.map((it) => ({
          ...it,
          sets: it.sets.map((s) => ({ ...s, reps: 11, load_kg: 32 })),
        })),
      },
      in_progress: {
        exercises: row.plan.items.map((it) => ({
          exercise_id: it.exercise_id,
          sets: it.sets.map(() => old),
        })),
        collapsed: {},
      },
    });
    await relaunch();
    expect(store().currentSessionEntries![1]![0]).toEqual(old);
    await edit(1, 0, { reps: 12, rpe: 9, done: true });
    const entries = applyFirstDayToUpcomingSets({
      entries: store().currentSessionEntries!,
      itemIdx: 1,
      state: store().userState!,
      exercise: store().catalog!.get('pec_deck'),
    });
    expect(entries[1]!.map((s) => [s.load_kg, s.reps])).toEqual([[32, 12], [32, null], [32, null]]);
    await recordFeedbackAndCommit(buildSessionFeedback(store().currentSessionPlan!, entries)!);
    expect(store().history.feedbacks[0]!.feedback.sets).toHaveLength(1);
  });
});

describe('séance en cours — export et import', () => {
  it('elle voyage avec l’export ; illisible, elle est ignorée sans bloquer l’import', async () => {
    const id = await openSession();
    await edit(0, 0, { reps: 8, load_kg: 60, rpe: 8, done: true });
    const draft = (await getDb().sessions.get(id))!.in_progress;
    const raw = JSON.parse(JSON.stringify(await buildExportPayload()));
    await importPayload(parseExportPayload(raw));
    expect((await getDb().sessions.toArray())[0]!.in_progress).toEqual(draft);

    raw.data.sessions[0].in_progress = { exercises: 'cassé' };
    expect(parseExportPayload(raw).data.sessions[0]!.in_progress).toBeUndefined();
    delete raw.data.sessions[0].in_progress; // export d'une version antérieure
    expect(() => parseExportPayload(raw)).not.toThrow();
  });
});
