import { describe, it, expect } from 'vitest';
import { txSaveUserStateOnly } from '@/db/transactions';
import { loadUserState } from '@/db/repositories/userState.repo';
import { upsertOverride } from '@/db/repositories/equipmentOverrides.repo';
import {
  addUserExercise,
  listUserExercises,
} from '@/db/repositories/userAddedExercises.repo';
import { startUser } from '@/engine/engine';
import { Catalog } from '@/engine/catalog';
import { makeTestProfile } from '@/test-utils/fixtures';
import type { ExerciseDict } from '@/engine/models';
import { loadOverridesAsRecord } from './lire';

describe('userState.repo', () => {
  it('save puis load restaure le state', async () => {
    const state = startUser(makeTestProfile(), new Catalog());
    state.e1rm['bench_barbell'] = 100;
    await txSaveUserStateOnly(state);

    const loaded = await loadUserState();
    expect(loaded).not.toBeNull();
    expect(loaded?.e1rm['bench_barbell']).toBe(100);
    expect(loaded?.profile.available_equip.has('bb_oly')).toBe(true);
  });

  it('load retourne null si vide', async () => {
    expect(await loadUserState()).toBeNull();
  });
});

describe('equipmentOverrides.repo', () => {
  it('upsertOverride + loadOverridesAsRecord', async () => {
    await upsertOverride('bench_barbell', {
      inc_kg: 1,
      min_load_kg: 20,
      max_load_kg: 200,
      pdc_only: null,
    });
    const rec = await loadOverridesAsRecord();
    expect(rec['bench_barbell']?.inc_kg).toBe(1);
  });
});

describe('userAddedExercises.repo', () => {
  it('addUserExercise + listUserExercises', async () => {
    const dict: ExerciseDict = {
      id: 'home_pushup_diamant',
      nom_fr: 'Pompes diamant',
      pattern: 'push_h',
      type: 'compound',
      charge: 'bodyweight',
      muscles: { triceps: 1.0, pectoraux: 0.5 },
      subst: 'pompes',
      inc_kg: 0,
      reps_hyp: [8, 12],
      repos_s: 90,
      dif: 'moyen',
    };
    await addUserExercise(dict);
    const list = await listUserExercises();
    expect(list).toHaveLength(1);
    expect(list[0]?.exercise_id).toBe('home_pushup_diamant');
  });
});
