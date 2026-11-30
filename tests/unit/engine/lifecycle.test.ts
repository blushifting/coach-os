/**
 * Tests du lifecycle (port de prototype/tests/test_lifecycle.py).
 */

import { describe, expect, it } from 'vitest';
import { developGoals } from '@/test-utils/fixtures';
import { Catalog } from '@/engine/catalog';
import { applyUserActionAfterCycle, generateCycleReview } from '@/engine/lifecycle';
import {
  endOfCycle,
  generateSession,
  startUser,
} from '@/engine/engine';
import { VOLUME_HIGH_MARK } from '@/engine/volume';
import { autoGenerateCyclePlanV3 } from '@/engine/cycle_planner';
import { MuscleIntention, SuggestedAction } from '@/engine/models';
import type { Profile, SessionFeedback, UserState } from '@/engine/models';
import { profile } from './_helpers';

const catalog = new Catalog();

function profileTest(): Profile {
  return profile();
}

function stateWithPlan(): UserState {
  const p = profileTest();
  const goals = developGoals([
    'pectoraux', 'dos_largeur', 'quadriceps', 'ischios',
  ]);
  const state = startUser(p, catalog, { muscleGoals: goals });
  state.current_cycle_plan = autoGenerateCyclePlanV3(state, catalog);
  return state;
}

// =============================================================================
// 1. generateCycleReview
// =============================================================================

describe('generateCycleReview', () => {
  it('historique vide', () => {
    const state = stateWithPlan();
    const review = generateCycleReview(state, catalog);
    expect(review.cycle_index).toBe(state.cycle_index);
    expect(review.adherence_pct).toBe(0);
    expect(review.muscles_undertrained).toEqual([]);
    expect(review.muscles_overshoot).toEqual([]);
    expect(review.PRs).toEqual([]);
  });

  it('quelques sessions → adhérence > 0', () => {
    const state = stateWithPlan();
    for (let i = 0; i < 3; i++) {
      const sf: SessionFeedback = {
        seance_date: `2026-01-0${5 + i}`,
        week_in_cycle: 1,
        cycle_index: state.cycle_index,
        rpe_target: 7.0,
        sets: [{
          exercise_id: 'bench_bb',
          reps_done: 5,
          load_kg: 80,
          rpe_perceived: 8,
        }],
        label: '',
      };
      state.history.push(sf);
      state.e1rm['bench_bb'] = 100;
    }
    const review = generateCycleReview(state, catalog);
    expect(review.adherence_pct).toBeGreaterThan(0);
    expect(review.volume_total_kg).toBeGreaterThan(0);
  });

  it('volume_total_kg en charge totale (poids du corps compris)', () => {
    const state = stateWithPlan();
    const bw = state.profile.bodyweight_kg;
    const sf: SessionFeedback = {
      seance_date: '2026-01-05',
      week_in_cycle: 1,
      cycle_index: state.cycle_index,
      rpe_target: 8,
      sets: [{ exercise_id: 'pullup', reps_done: 5, load_kg: 10, rpe_perceived: 8 }],
      label: '',
    };
    state.history.push(sf);
    const review = generateCycleReview(state, catalog);
    expect(review.volume_total_kg).toBeCloseTo(5 * (10 + bw), 6);
  });
});

// =============================================================================
// 2. Bornes de volume — plus aucune mutation en fin de cycle (Conv #76)
// =============================================================================

describe('fin de cycle et bornes de volume', () => {
  it('un bilan ne touche pas aux seuils de croissance (volume_min)', () => {
    const state = stateWithPlan();
    // Un cycle bien rempli : c'est le cas qui déclenchait `overshoot` (et donc
    // +2 sur V_max) à tous les coups avant la suppression de l'ajustement.
    for (let w = 1; w <= 4; w++) {
      for (let d = 0; d < 3; d++) {
        state.history.push({
          seance_date: `2026-01-${String(w * 7 + d).padStart(2, '0')}`,
          week_in_cycle: w,
          cycle_index: state.cycle_index,
          rpe_target: 8,
          sets: Array.from({ length: 4 }, () => ({
            exercise_id: 'bench_bb',
            reps_done: 8,
            load_kg: 80,
            rpe_perceived: 8,
          })),
          label: '',
        });
      }
    }
    state.e1rm['bench_bb'] = 100;
    const vMinBefore = { ...state.volume_min };

    endOfCycle(state, catalog);

    expect(state.volume_min).toEqual(vMinBefore);
  });

  it('plus de warning « Plafond en baisse » par exercice', () => {
    const state = stateWithPlan();
    state.history.push({
      seance_date: '2026-01-05',
      week_in_cycle: 1,
      cycle_index: state.cycle_index,
      rpe_target: 8,
      sets: [{ exercise_id: 'bench_bb', reps_done: 5, load_kg: 100, rpe_perceived: 9 }],
      label: '',
    });
    // Plafond courant très inférieur à la mesure d'ouverture ⇒ forte baisse.
    state.e1rm['bench_bb'] = 50;
    const review = generateCycleReview(state, catalog);
    expect(review.warnings).toEqual([]);
  });
});

// =============================================================================
// 3. classifyMusclesOutcome — unité et bornes (Conv #76)
// =============================================================================

describe('surcharge de volume (muscles_overshoot)', () => {
  /** Remplit `n` séries de développé couché par semaine, sur les 5 semaines. */
  function fillCycle(state: UserState, setsPerWeek: number): void {
    for (let w = 1; w <= 5; w++) {
      state.history.push({
        seance_date: `2026-02-0${w}`,
        week_in_cycle: w,
        cycle_index: state.cycle_index,
        rpe_target: 8,
        sets: Array.from({ length: setsPerWeek }, () => ({
          exercise_id: 'bench_bb',
          reps_done: 8,
          load_kg: 80,
          rpe_perceived: 8,
        })),
        label: '',
      });
    }
    state.e1rm['bench_bb'] = 100;
  }

  // Dump 2.4, étape 3 — la surcharge se lit sur la zone haute commune (20).
  it('un volume sous la zone haute ne déclenche pas la surcharge', () => {
    const state = stateWithPlan();
    fillCycle(state, VOLUME_HIGH_MARK - 2);
    const review = generateCycleReview(state, catalog);
    expect(review.muscles_overshoot).not.toContain('pectoraux');
  });

  it('toutes les semaines comptent : la semaine 5, et celles qui débordent du cycle', () => {
    // Quatre semaines juste sous la zone haute ; c'est la dernière qui décide.
    const overshoot = (lastWeek: number, sets: number) => {
      const state = stateWithPlan();
      fillCycle(state, VOLUME_HIGH_MARK - 1);
      state.history = state.history.filter((s) => s.week_in_cycle <= 4);
      const model = state.history[0]!;
      state.history.push({
        ...model,
        week_in_cycle: lastWeek,
        sets: Array.from({ length: sets }, () => model.sets[0]!),
      });
      return generateCycleReview(state, catalog).muscles_overshoot.includes('pectoraux');
    };
    // (4 × 19 + 30) ÷ 5 = 21,2 ; ÷ 6 = 17,7.
    expect(overshoot(5, VOLUME_HIGH_MARK + 10)).toBe(true);
    expect(overshoot(6, VOLUME_HIGH_MARK + 10)).toBe(false);
  });

  it('un volume hebdo au-delà de la zone haute la déclenche', () => {
    const state = stateWithPlan();
    fillCycle(state, VOLUME_HIGH_MARK + 4);
    const review = generateCycleReview(state, catalog);
    expect(review.muscles_overshoot).toContain('pectoraux');
  });

  it('un exercice fait une seule fois, donc sans progression à comparer, compte quand même', () => {
    const state = stateWithPlan();
    state.history.push({
      seance_date: '2026-02-01',
      week_in_cycle: 1,
      cycle_index: state.cycle_index,
      rpe_target: 8,
      sets: [{ exercise_id: 'bench_bb', reps_done: 8, load_kg: 80, rpe_perceived: 8 }],
      label: '',
    });
    expect(generateCycleReview(state, catalog).muscles_undertrained).toContain('pectoraux');
  });
});

// =============================================================================
// 4. applyUserActionAfterCycle
// =============================================================================

describe('applyUserActionAfterCycle', () => {
  it('CONTINUER → cycle++ et plan régénéré', () => {
    const state = stateWithPlan();
    const cycleAvant = state.cycle_index;
    applyUserActionAfterCycle(state, catalog, SuggestedAction.CONTINUER_PAREIL);
    expect(state.cycle_index).toBe(cycleAvant + 1);
    expect(state.current_week_in_cycle).toBe(1);
    expect(state.current_cycle_plan).not.toBeNull();
  });

  it('AJUSTER → pas de regen automatique', () => {
    const state = stateWithPlan();
    const planAvant = state.current_cycle_plan;
    applyUserActionAfterCycle(state, catalog, SuggestedAction.AJUSTER_OBJECTIFS);
    expect(state.current_cycle_plan).toBe(planAvant);
    expect(state.cycle_index).toBeGreaterThanOrEqual(1);
  });
});

// =============================================================================
// 5. generateSession (lit current_cycle_plan)
// =============================================================================

describe('generateSession', () => {
  it('lit current_cycle_plan.days[day_index]', () => {
    const state = stateWithPlan();
    const plan = generateSession(state, catalog, 0, '2026-01-05');
    expect(plan.label).toBe(state.current_cycle_plan!.days[0].label);
    expect(plan.items.length).toBeGreaterThanOrEqual(1);
  });

  it('sans plan → throw', () => {
    const p = profileTest();
    const state = startUser(p, catalog);
    expect(state.current_cycle_plan).toBeNull();
    expect(() => generateSession(state, catalog, 0, '2026-01-05')).toThrow();
  });
});

// =============================================================================
// 6. startUser — intentions prises telles quelles (dump 2.4, D2)
// =============================================================================

describe('startUser et intentions', () => {
  it('startUser garde les intentions choisies, sans en ajouter (plus de « suggéré » imposé)', () => {
    const goals = developGoals(['pectoraux']);
    const state = startUser(profileTest(), catalog, { muscleGoals: goals });
    expect(Object.keys(state.muscle_goals)).toEqual(['pectoraux']);
    expect(state.muscle_goals['pectoraux']!.intention).toBe(MuscleIntention.DEVELOPPER);
  });

  it('startUser sans muscle_goals → dict vide', () => {
    const state = startUser(profileTest(), catalog);
    expect(state.muscle_goals).toEqual({});
  });
});
