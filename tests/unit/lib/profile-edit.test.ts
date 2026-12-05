/**
 * Tests purs sur `src/lib/profile-edit.ts` — sélecteurs de l'onglet Profil.
 */

import { describe, expect, it } from 'vitest';
import {
  DurationCategory,
  EquipmentPreference,
  GymBrand,
  Level,
  MuscleIntention,
  makeMuscleGoal,
  makeProfile,
  makeUserState,
  type UserState,
} from '@/engine/models';
import { applyProfileDraft, goalsDraftFromState, profileDraftOf } from '@/lib/profile-edit';

function fixtureUserState(): UserState {
  const profile = makeProfile({
    level: Level.INTERMEDIAIRE,
    sessions_per_week: 4,
    bodyweight_kg: 78,
    available_equip: new Set(['bb_oly', 'rack', 'db']),
    duration_category: DurationCategory.LONG,
    equipment_preference: EquipmentPreference.MACHINES,
  });
  const state = makeUserState(profile);
  state.muscle_goals = {
    pectoraux: makeMuscleGoal({
      muscle: 'pectoraux',
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: 2,
    }),
    dos_largeur: makeMuscleGoal({
      muscle: 'dos_largeur',
      intention: MuscleIntention.DEVELOPPER,
      priority_rank: 1,
    }),
    biceps: makeMuscleGoal({ muscle: 'biceps', intention: MuscleIntention.ENTRETENIR }),
  };
  return state;
}

describe('profileDraftOf', () => {
  it('expose le poids et la marque des machines (aucune par défaut)', () => {
    expect(profileDraftOf(fixtureUserState().profile)).toEqual({
      bodyweightKg: 78,
      gymBrand: GymBrand.NONE,
    });
  });
});

describe('goalsDraftFromState', () => {
  it("renvoie les muscles à développer dans l'ordre de MUSCLES, sans tenir compte du rang", () => {
    const draft = goalsDraftFromState(fixtureUserState());
    expect(draft.develop).toEqual(['pectoraux', 'dos_largeur']);
  });

  it('expose les muscles à entretenir à part', () => {
    const draft = goalsDraftFromState(fixtureUserState());
    expect([...draft.maintenance]).toEqual(['biceps']);
  });
});

describe('applyProfileDraft', () => {
  it('change le poids sans effacer les autres réglages (durée, préférence de matériel…)', () => {
    const before = fixtureUserState().profile;
    const after = applyProfileDraft(before, { ...profileDraftOf(before), bodyweightKg: 80 });
    expect(after).toEqual({ ...before, bodyweight_kg: 80, gym_brand: GymBrand.NONE });
    expect(after.duration_category).toBe(DurationCategory.LONG);
    expect(after.equipment_preference).toBe(EquipmentPreference.MACHINES);
  });

  it('refuse un poids invalide', () => {
    const { profile } = fixtureUserState();
    expect(() => applyProfileDraft(profile, { ...profileDraftOf(profile), bodyweightKg: 0 })).toThrow();
  });
});
