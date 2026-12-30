/** Démarrer, composer une séance, enregistrer ce qui a été fait. */

import { describe, expect, it } from 'vitest';
import { developGoals } from '@/test-utils/fixtures';
import { Catalog } from '@/engine/catalog';
import {
  buildSessionPlan,
  recordFeedback,
  replaceSessionItem,
  startUser,
} from '@/engine/engine';
import { makeTestPlan } from '@/test-utils/fixtures';
import { MuscleIntention } from '@/engine/models';
import type {
  SessionFeedback,
  SessionPlan,
  SetFeedback,
  UserState,
} from '@/engine/models';
import { addDaysToKey } from '@/engine/dates';
import { profile } from './_helpers';

const catalog = new Catalog();

function faithfulFeedbackFromPlan(plan: SessionPlan): SessionFeedback {
  const fbSets: SetFeedback[] = [];
  for (const item of plan.items) {
    for (const sp of item.sets) {
      fbSets.push({
        exercise_id: sp.exercise_id,
        // Exercice jamais fait : la personne choisit.
        reps_done: sp.reps ?? 10,
        load_kg: sp.load_kg ?? 40,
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

/** La séance d'un jour du programme. */
function sessionOfDay(state: UserState, dayIndex: number, seanceDate: string): SessionPlan {
  const day = state.current_cycle_plan!.days[dayIndex]!;
  return buildSessionPlan(state, catalog, {
    seanceDate,
    label: day.label,
    slots: day.exercises.map((e) => ({ exerciseId: e.exercise_id, nSets: e.base_sets })),
  });
}

function withPlan(): UserState {
  const state = startUser(profile(), catalog, {
    muscleGoals: developGoals(['pectoraux', 'dos_largeur', 'quadriceps', 'ischios']),
  });
  state.current_cycle_plan = makeTestPlan();
  return state;
}

describe('startUser', () => {
  it('garde les intentions choisies, sans en ajouter', () => {
    const state = startUser(profile(), catalog, { muscleGoals: developGoals(['pectoraux']) });
    expect(Object.keys(state.muscle_goals)).toEqual(['pectoraux']);
    expect(state.muscle_goals['pectoraux']!.intention).toBe(MuscleIntention.DEVELOPPER);
  });

  it('sans objectif : aucun', () => {
    expect(startUser(profile(), catalog).muscle_goals).toEqual({});
  });
});

describe('buildSessionPlan et recordFeedback', () => {
  it('huit semaines de séances suivies à la lettre : rien ne s’arrête, les numéros de cycle restent figés', () => {
    const state = withPlan();
    let date = '2026-01-05';
    for (let i = 0; i < 32; i++) {
      const plan = sessionOfDay(state, i % 4, date);
      expect([plan.cycle_index, plan.week_in_cycle]).toEqual([1, 1]);
      recordFeedback(state, catalog, faithfulFeedbackFromPlan(plan));
      date = addDaysToKey(date, i % 4 === 3 ? 4 : 1);
    }
    expect(state.history).toHaveLength(32);
    expect([state.cycle_index, state.current_week_in_cycle]).toEqual([1, 1]);
  });
});

describe('replaceSessionItem', () => {
  it('remplace l\'exo à l\'index donné en conservant le nombre de séries', () => {
    const state = withPlan();
    const plan = sessionOfDay(state, 0, '2026-01-05');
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
    const state = withPlan();
    const plan = sessionOfDay(state, 0, '2026-01-05');
    expect(() => replaceSessionItem(plan, 999, 'bench_bb', state, catalog)).toThrow();
  });
});
