/**
 * Miroir TS de prototype/tests/test_volume.py.
 * Couvre : seuils de croissance initiaux, cible du générateur, progression hebdo legacy, advanceWeek,
 * détection plateau anticipé.
 */

import { describe, expect, it } from 'vitest';

import {
  Level,
  MuscleIntention,
  makeProfile,
  type SessionFeedback,
  type WeeklyTemplate,
} from '@/engine/models';
import {
  advanceWeek,
  cycleAdherence,
  displayMark,
  effectiveCycleTargetVolume,
  initialGrowthThresholds,
} from '@/engine/volume';

import { startUserStub } from './_helpers';

function profile(level: Level = Level.INTERMEDIAIRE) {
  return makeProfile({ level, sessions_per_week: 4, bodyweight_kg: 80 });
}

// =============================================================================
// initialGrowthThresholds
// =============================================================================

describe('initialGrowthThresholds', () => {
  it('intermédiaire : pec 10 ; quad 10 ; tri 8', () => {
    const vMin = initialGrowthThresholds(profile());
    expect(vMin['pectoraux']).toBe(10);
    expect(vMin['quadriceps']).toBe(10);
    expect(vMin['triceps']).toBe(8);
  });

});

// =============================================================================
// effectiveCycleTargetVolume (dump 2.4, étape 3 : cible inchangée)
// =============================================================================

describe('displayMark', () => {
  it('arrondit le repère au supérieur, sans epsilon parasite', () => {
    expect(displayMark(2.4)).toBe(3);
    expect(displayMark(4.8)).toBe(5);
    expect(displayMark(10)).toBe(10);
    expect(displayMark(6.0000001)).toBe(6);
    expect(displayMark(null)).toBeNull();
  });
});

describe('effectiveCycleTargetVolume', () => {
  it('Développer → seuil × 1,16 ; Entretenir → plancher ; sans objectif → 0', () => {
    const state = startUserStub(profile());
    state.muscle_goals.pectoraux = { muscle: 'pectoraux', intention: MuscleIntention.DEVELOPPER, priority_rank: 1 };
    state.muscle_goals.abdos = { muscle: 'abdos', intention: MuscleIntention.ENTRETENIR, priority_rank: 99 };
    expect(effectiveCycleTargetVolume(state, 'pectoraux')).toBeCloseTo(11.6, 6);
    expect(effectiveCycleTargetVolume(state, 'abdos')).toBeCloseTo(3.2, 6);
    expect(effectiveCycleTargetVolume(state, 'biceps')).toBe(0);
  });
});

// =============================================================================
// advanceWeek
// =============================================================================

describe('advanceWeek', () => {
  it('progression normale 1 → 2 → 3', () => {
    const state = startUserStub(profile());
    advanceWeek(state);
    expect(state.current_week_in_cycle).toBe(2);
    advanceWeek(state);
    expect(state.current_week_in_cycle).toBe(3);
  });

  it('semaine 5 → no-op (bascule de cycle gérée par endOfCycle)', () => {
    // Conv A (plan 11) — la branche w=5 est retirée : advanceWeek ne bascule
    // plus le cycle. `tickWeekIfNeeded` plafonne à 5, cette branche n'est
    // jamais atteinte en flux réel.
    const state = startUserStub(profile());
    state.current_week_in_cycle = 5;
    state.cycle_index = 1;
    const ev = advanceWeek(state);
    expect(state.current_week_in_cycle).toBe(5);
    expect(state.cycle_index).toBe(1);
    expect(ev).toBe('semaine_5_stable');
  });

  it('w=4 → semaine 5, comme les autres', () => {
    const state = startUserStub(profile());
    state.current_week_in_cycle = 4;
    expect(advanceWeek(state)).toBe('semaine_suivante_5');
    expect(state.current_week_in_cycle).toBe(5);
  });
});

// =============================================================================
// cycleAdherence (Conv A, plan 11) — assiduité unifiée
// =============================================================================

describe('cycleAdherence', () => {
  function sf(cycleIndex: number, week: number): SessionFeedback {
    return {
      seance_date: '2026-05-01',
      week_in_cycle: week,
      cycle_index: cycleIndex,
      rpe_target: 8,
      sets: [],
      label: 'X',
    };
  }
  const plan3: WeeklyTemplate = {
    cycle_index: 1,
    rationale: '',
    days: [0, 1, 2].map((i) => ({
      day_index: i,
      label: `J${i}`,
      target_muscles_focus: [],
      exercises: [],
    })),
    warnings: [],
  };

  it('0 si plan absent', () => {
    const state = startUserStub(profile());
    state.current_cycle_plan = null;
    expect(cycleAdherence(state)).toBe(0);
  });

  it('séances du cycle courant, jusqu’à la semaine 5 comprise, sur 5 semaines prévues', () => {
    const state = startUserStub(profile());
    state.cycle_index = 2;
    state.current_cycle_plan = plan3;
    state.history = [
      sf(2, 1),
      sf(2, 2),
      sf(2, 5), // cycle courant, sem ≤ 5 → comptent
      sf(2, 6), // après la fin prévue → ignorée
      sf(1, 1), // autre cycle → ignorée
    ];
    // prévu = 3 jours × 5 = 15 ; faites = 3 → 0,2
    expect(cycleAdherence(state)).toBeCloseTo(3 / 15, 5);
  });

  it('les séances libres peuvent pousser la valeur brute au-dessus de 1', () => {
    const state = startUserStub(profile());
    state.cycle_index = 1;
    state.current_cycle_plan = plan3;
    // prévu = 3 × 5 = 15 ; 18 séances faites → 1,2
    state.history = Array.from({ length: 18 }, () => sf(1, 1));
    expect(cycleAdherence(state)).toBeCloseTo(18 / 15, 5);
  });
});
