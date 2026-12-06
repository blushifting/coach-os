/**
 * Repère hebdomadaire d'un muscle selon son objectif (`volumeMark`).
 */

import { describe, expect, it } from 'vitest';

import { MuscleIntention, type MuscleGoal, type UserState } from '@/engine/models';
import { volumeMark } from '@/engine/volume';

import { profileIntermediaireH, startUserStub } from './_helpers';

function prio(muscle: string, rank = 1): MuscleGoal {
  return { muscle, intention: MuscleIntention.DEVELOPPER, priority_rank: rank };
}

function suggested(muscle: string): MuscleGoal {
  return { muscle, intention: MuscleIntention.ENTRETENIR, priority_rank: 99 };
}

function stateInterH4x(): UserState {
  return startUserStub(profileIntermediaireH());
}

describe('volumeMark', () => {
  // Dump 2.4 (D2) — sans objectif, on compte les séries, sans repère.
  it('sans objectif → aucun repère', () => {
    const state = stateInterH4x();
    expect(volumeMark(state, 'pectoraux')).toBeNull();
  });

  it('Développer → le seuil de croissance', () => {
    const state = stateInterH4x();
    state.muscle_goals.pectoraux = prio('pectoraux');
    expect(volumeMark(state, 'pectoraux')).toBe(state.volume_min.pectoraux);
  });

  // Conv #29 — plancher d'entretien = 0,4 × seuil, au moins 2 séries.
  it('Entretenir → le plancher d’entretien (40 % du seuil, au moins 2)', () => {
    const state = stateInterH4x();
    state.muscle_goals.abdos = suggested('abdos');
    const seuil = state.volume_min.abdos!;
    expect(volumeMark(state, 'abdos')).toBeCloseTo(Math.max(2, seuil * 0.4), 6);
  });

  it('muscle inconnu des repères → aucun repère', () => {
    const state = stateInterH4x();
    state.muscle_goals.inconnu = prio('inconnu');
    expect(volumeMark(state, 'inconnu')).toBeNull();
  });
});
