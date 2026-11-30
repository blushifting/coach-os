/**
 * Tests bout-en-bout du moteur (port de prototype/tests/test_engine_v2_e2e.py).
 */

import { describe, expect, it } from 'vitest';
import { developGoals } from '@/test-utils/fixtures';
import { Catalog } from '@/engine/catalog';
import {
  buildCustomSessionPlan,
  endOfCycle,
  endOfWeek,
  generateSession,
  recordFeedback,
  replaceSessionItem,
  startUser,
} from '@/engine/engine';
import { autoGenerateCyclePlanV3 } from '@/engine/cycle_planner';
import { applyUserActionAfterCycle } from '@/engine/lifecycle';
import { SuggestedAction } from '@/engine/models';
import type {
  SessionFeedback,
  SessionPlan,
  SetFeedback,
} from '@/engine/models';
import { profile } from './_helpers';

const catalog = new Catalog();

function faithfulFeedbackFromPlan(plan: SessionPlan): SessionFeedback {
  const fbSets: SetFeedback[] = [];
  for (const item of plan.items) {
    for (const sp of item.sets) {
      fbSets.push({
        exercise_id: sp.exercise_id,
        reps_done: sp.reps,
        load_kg: sp.load_kg,
        rpe_perceived: sp.rpe_target,
      });
    }
  }
  return {
    seance_date: plan.seance_date,
    week_in_cycle: plan.week_in_cycle,
    cycle_index: plan.cycle_index,
    rpe_target: plan.rpe_target,
    sets: fbSets,
    label: plan.label,
  };
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('Engine e2e', () => {
  it('1 cycle complet (5 semaines × 4 séances) sans crash', () => {
    const p = profile();
    const goals = developGoals([
      'pectoraux', 'dos_largeur', 'quadriceps', 'ischios',
    ]);
    const state = startUser(p, catalog, { muscleGoals: goals });
    state.current_cycle_plan = autoGenerateCyclePlanV3(state, catalog);

    let curDate = '2026-01-05';
    for (let week = 0; week < 5; week++) {
      for (let dayIdx = 0; dayIdx < p.sessions_per_week; dayIdx++) {
        const plan = generateSession(state, catalog, dayIdx, curDate);
        const sf = faithfulFeedbackFromPlan(plan);
        recordFeedback(state, catalog, sf);
        curDate = addDays(curDate, 1);
      }
      endOfWeek(state);
    }

    expect([1, 5]).toContain(state.current_week_in_cycle);
    expect(state.history).toHaveLength(20);
  });

  it('endOfCycle + applyUserActionAfterCycle(CONTINUER) → nouveau plan', () => {
    const p = profile();
    const goals = developGoals([
      'pectoraux', 'dos_largeur', 'quadriceps', 'ischios',
    ]);
    const state = startUser(p, catalog, { muscleGoals: goals });
    state.current_cycle_plan = autoGenerateCyclePlanV3(state, catalog);

    let curDate = '2026-01-05';
    for (let week = 0; week < 5; week++) {
      for (let dayIdx = 0; dayIdx < p.sessions_per_week; dayIdx++) {
        const plan = generateSession(state, catalog, dayIdx, curDate);
        const sf = faithfulFeedbackFromPlan(plan);
        recordFeedback(state, catalog, sf);
        curDate = addDays(curDate, 1);
      }
      endOfWeek(state);
    }

    endOfCycle(state, catalog);
    const cycleAvant = state.cycle_index;
    applyUserActionAfterCycle(state, catalog, SuggestedAction.CONTINUER_PAREIL);
    expect(state.cycle_index).toBe(cycleAvant + 1);
    expect(state.current_cycle_plan).not.toBeNull();
    expect(state.current_week_in_cycle).toBe(1);
  });
});

describe('toutes les semaines et toutes les séances suivent la même règle', () => {
  function withPlan() {
    const state = startUser(profile(), catalog, {
      muscleGoals: developGoals(['pectoraux', 'dos_largeur', 'quadriceps']),
    });
    state.current_cycle_plan = autoGenerateCyclePlanV3(state, catalog);
    return state;
  }

  it('mêmes exercices, séries, charges et reps de la semaine 1 à la semaine 6', () => {
    const state = withPlan();
    const items = [1, 2, 3, 4, 5, 6].map(
      (week) => generateSession(state, catalog, 0, '2026-02-02', week).items,
    );
    for (const other of items) expect(other).toEqual(items[0]);
  });

  it('un ancien programme garde son nombre de séries : sa semaine 5 réduite est ignorée', () => {
    const state = withPlan();
    const expected = generateSession(state, catalog, 0, '2026-02-02', 5).items;
    for (const day of state.current_cycle_plan!.days) {
      // Champ des programmes enregistrés avant la 2.5.5.
      for (const ex of day.exercises) Object.assign(ex, { progression: [3, 3, 3, 3, 1] });
    }
    expect(generateSession(state, catalog, 0, '2026-02-02', 5).items).toEqual(expected);
  });

  it('semaine 5 : le Plafond se mesure comme les autres semaines, à la hausse et à la baisse', () => {
    const measure = (week: number, load: number) => {
      const state = withPlan();
      state.e1rm['bench_bb'] = 100;
      recordFeedback(state, catalog, {
        seance_date: '2026-02-02',
        week_in_cycle: week,
        cycle_index: 1,
        rpe_target: 9,
        label: 'A',
        sets: [{ exercise_id: 'bench_bb', reps_done: 8, load_kg: load, rpe_perceived: 9 }],
      });
      return state.e1rm['bench_bb']!;
    };
    expect(measure(5, 100)).toBe(measure(2, 100));
    expect(measure(5, 100)).toBeGreaterThan(100);
    expect(measure(5, 50)).toBe(measure(2, 50));
    expect(measure(5, 50)).toBeLessThan(100);
  });

  it('séance libre et séance du programme se suivent sans différence', () => {
    const state = withPlan();
    const { exercise_id, sets } = generateSession(state, catalog, 0, '2026-02-02').items[0]!;
    recordFeedback(state, catalog, {
      seance_date: '2026-02-02',
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 9,
      label: 'Séance libre',
      sets: sets.map((_, i) => ({
        exercise_id,
        reps_done: 9 - i,
        load_kg: 40,
        rpe_perceived: 9,
      })),
    });
    const program = generateSession(state, catalog, 0, '2026-02-04').items[0]!;
    const custom = buildCustomSessionPlan(state, catalog, {
      seanceDate: '2026-02-04',
      slots: [{ exerciseId: exercise_id, nSets: sets.length }],
    }).items[0]!;
    expect(custom).toEqual(program);
    expect(program.sets[0]!.load_kg).toBe(40);
  });
});

// =============================================================================
// Conv #10d — replaceSessionItem
// =============================================================================

describe('replaceSessionItem', () => {
  it('remplace l\'exo à l\'index donné en conservant le nombre de séries', () => {
    const p = profile();
    const goals = developGoals([
      'pectoraux', 'dos_largeur', 'quadriceps', 'ischios',
    ]);
    const state = startUser(p, catalog, { muscleGoals: goals });
    state.current_cycle_plan = autoGenerateCyclePlanV3(state, catalog);

    const plan = generateSession(state, catalog, 0, '2026-01-05');
    const oldItem = plan.items[0]!;
    const nSets = oldItem.sets.length;
    const replacementId = oldItem.exercise_id === 'bench_bb' ? 'bench_db' : 'bench_bb';

    const newPlan = replaceSessionItem(plan, 0, replacementId, state, catalog);
    expect(newPlan.items[0]!.exercise_id).toBe(replacementId);
    expect(newPlan.items[0]!.sets.length).toBe(nSets);
    // Les autres items sont inchangés
    for (let i = 1; i < plan.items.length; i++) {
      expect(newPlan.items[i]!.exercise_id).toBe(plan.items[i]!.exercise_id);
    }
    // L'ancien plan n'a pas muté (retour d'un NOUVEAU plan).
    expect(plan.items[0]!.exercise_id).toBe(oldItem.exercise_id);
  });

  it('lève si itemIndex hors plage', () => {
    const p = profile();
    const goals = developGoals(['pectoraux']);
    const state = startUser(p, catalog, { muscleGoals: goals });
    state.current_cycle_plan = autoGenerateCyclePlanV3(state, catalog);
    const plan = generateSession(state, catalog, 0, '2026-01-05');
    expect(() => replaceSessionItem(plan, 999, 'bench_bb', state, catalog)).toThrow();
  });
});

// =============================================================================
// Bloc L — recordFeedback transmet la charge préconisée (anti-rétrogradation)
// =============================================================================
