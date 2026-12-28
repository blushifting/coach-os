/**
 * Séance du jour et jours notés, dans les deux modes (`src/lib/session-proposal.ts`,
 * recherche/17, §7, E-3).
 */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import { startUser } from '@/engine/engine';
import {
  makePlannedExercise,
  type SessionFeedback,
  type SessionPlan,
  type UserState,
} from '@/engine/models';
import { proposeSession } from '@/engine/session-fill';
import { muscleListInSentence } from '@/lib/progress';
import {
  countsToday,
  forecastNotedDays,
  keepsContent,
  notedDates,
  proposeToday,
  type ProposalSources,
} from '@/lib/session-proposal';
import { developGoals } from '@/test-utils/fixtures';
import { profile } from '../engine/_helpers';

const catalog = new Catalog();
const TODAY = '2026-12-07';

function kotshState(): UserState {
  return startUser(profile(), catalog, {
    muscleGoals: developGoals(['pectoraux', 'dos_largeur', 'quadriceps', 'biceps']),
  });
}

/** Mode programme : trois jours A, B, C d'un exercice chacun. */
function programmeState(sessionsPerWeek = 3): UserState {
  const state = kotshState();
  state.build_mode = 'manual';
  state.profile = { ...state.profile, sessions_per_week: sessionsPerWeek };
  const day = (day_index: number, label: string, exercise_id: string) => ({
    day_index,
    label,
    target_muscles_focus: [],
    exercises: [makePlannedExercise({ exercise_id, base_sets: 4 })],
    custom_name: null,
  });
  state.current_cycle_plan = {
    cycle_index: state.cycle_index,
    rationale: '',
    warnings: [],
    days: [day(0, 'A', 'bench_bb'), day(1, 'B', 'squat_bb'), day(2, 'C', 'pullup')],
  };
  return state;
}

function done(date: string, label: string, exercise_id: string, cycle_index = 1): SessionFeedback {
  return {
    seance_date: date,
    week_in_cycle: 1,
    cycle_index,
    rpe_target: 8,
    label,
    sets: [1, 2, 3].map(() => ({ exercise_id, reps_done: 8, load_kg: 40, rpe_perceived: 8 })),
  };
}

function planned(id: number, date: string, plan: Partial<SessionPlan> = {}) {
  return {
    id,
    seance_date: date,
    status: 'planned' as const,
    plan: {
      seance_date: date,
      week_in_cycle: 1,
      cycle_index: 1,
      rpe_target: 8,
      items: [],
      label: '',
      ...plan,
    },
  };
}

function sources(state: UserState, extra: Partial<ProposalSources> = {}): ProposalSources {
  return { state, catalog, feedbacks: [], sessions: [], cycles: [], ...extra };
}

const someItems = [{ exercise_id: 'bench_bb', sets: [] }];

describe('keepsContent : ce qu’on garde d’une séance programmée', () => {
  it('mode Kotsh : seulement une séance sans nom qui a des exercices (déjà ouverte)', () => {
    expect(keepsContent({ items: someItems, label: '' }, true)).toBe(true);
    expect(keepsContent({ items: someItems, label: 'Full A' }, true)).toBe(false);
    expect(keepsContent({ items: [], label: '' }, true)).toBe(false);
  });

  it('mode programme : toute séance qui a des exercices', () => {
    expect(keepsContent({ items: someItems, label: 'Full A' }, false)).toBe(true);
    expect(keepsContent({ items: [], label: '' }, false)).toBe(false);
  });
});

describe('mode Kotsh', () => {
  it('la séance du jour est celle de la règle, semaine commençant avec elle tant que le cycle n’a pas de séance', () => {
    const state = kotshState();
    const src = sources(state);
    const rule = proposeSession(
      { state, catalog, history: [], cycleStart: null, notedDates: [] },
      TODAY,
    );
    const p = proposeToday(src, TODAY);
    expect(p.exercises).toEqual(rule.exercises.map(({ exercise_id, sets }) => ({ exercise_id, sets })));
    expect(p.exercises.length).toBeGreaterThan(0);
    expect(p.day).toBeNull();
  });

  it('une séance programmée par une ancienne version ne vaut que par sa date', () => {
    const state = kotshState();
    const legacy = planned(1, '2026-12-09', { label: 'Full A', items: someItems as never });
    const src = sources(state, { sessions: [legacy] });
    expect(notedDates(src, TODAY)).toEqual(['2026-12-09']);
    expect(forecastNotedDays(src, TODAY).has('2026-12-09')).toBe(true);
  });

  it('les jours notés passés, faits ou sautés ne comptent pas', () => {
    const state = kotshState();
    const src = sources(state, {
      sessions: [
        planned(1, '2026-12-05'),
        { ...planned(2, '2026-12-08'), status: 'skipped' as const },
        planned(3, '2026-12-10'),
      ],
    });
    expect(notedDates(src, TODAY)).toEqual(['2026-12-10']);
  });

  it('un jour noté réduit la séance du jour (le travail se répartit)', () => {
    const state = kotshState();
    const alone = proposeToday(sources(state), TODAY);
    const shared = proposeToday(
      sources(state, { sessions: [planned(1, '2026-12-08'), planned(2, '2026-12-09')] }),
      TODAY,
    );
    const sets = (p: typeof alone) => p.exercises.reduce((sum, e) => sum + e.sets, 0);
    expect(sets(shared)).toBeLessThanOrEqual(sets(alone));
  });

  it('la prévision du lendemain compte la séance du jour comme faite', () => {
    const state = kotshState();
    const src = sources(state, { sessions: [planned(1, '2026-12-08')] });
    const todays = proposeToday(src, TODAY).exercises;
    const tomorrow = forecastNotedDays(src, TODAY).get('2026-12-08')!;
    expect(countsToday(src, TODAY)).toBe(true);
    expect(tomorrow.exercises).not.toEqual(todays);
    const worked = new Set(todays.map((e) => e.exercise_id));
    expect(tomorrow.exercises.some((e) => worked.has(e.exercise_id))).toBe(false);
  });

  it('la prévision part de la séance ouverte, pas de la proposition', () => {
    const state = kotshState();
    const opened = planned(1, TODAY, {
      label: '',
      items: [{ exercise_id: 'bench_bb', sets: [{}, {}, {}] }] as never,
    });
    const src = sources(state, { sessions: [opened, planned(2, '2026-12-08')] });
    const asDone = sources(state, {
      feedbacks: [done(TODAY, '', 'bench_bb')],
      cycles: [{ cycle_index: 1, start_date: TODAY }],
      sessions: [planned(2, '2026-12-08')],
    });
    expect(countsToday(asDone, TODAY)).toBe(false);
    expect(forecastNotedDays(src, TODAY).get('2026-12-08')!.resting).toEqual(
      forecastNotedDays(asDone, TODAY).get('2026-12-08')!.resting,
    );
  });

  it('muscles travaillés hier : écartés et nommés', () => {
    const state = kotshState();
    const src = sources(state, {
      feedbacks: [done('2026-12-06', '', 'bench_bb')],
      cycles: [{ cycle_index: 1, start_date: '2026-12-06' }],
    });
    const p = proposeToday(src, TODAY);
    expect(p.resting).toContain('pectoraux');
    expect(p.exercises.map((e) => e.exercise_id)).not.toContain('bench_bb');
  });
});

describe('mode programme', () => {
  it('la séance du jour est la suivante de la rotation', () => {
    const state = programmeState();
    const p = proposeToday(sources(state, { feedbacks: [done('2026-12-04', 'A', 'bench_bb')] }), TODAY);
    expect(p.day?.label).toBe('B');
    expect(p.exercises).toEqual([{ exercise_id: 'squat_bb', sets: 4 }]);
    expect(p.restAfter).toBeNull();
  });

  it('sans historique : la première séance du programme', () => {
    expect(proposeToday(sources(programmeState()), TODAY).day?.label).toBe('A');
  });

  it('repos conseillé : la séance reste la suivante, avec le conseil', () => {
    const state = programmeState(3);
    const p = proposeToday(sources(state, { feedbacks: [done('2026-12-06', 'A', 'bench_bb')] }), TODAY);
    expect(p.restAfter).toEqual(['A']);
    expect(p.day?.label).toBe('B');
  });

  it('les jours notés suivent la rotation, jour après jour', () => {
    const state = programmeState();
    const src = sources(state, {
      feedbacks: [done('2026-12-04', 'A', 'bench_bb')],
      sessions: [planned(1, '2026-12-08'), planned(2, '2026-12-10')],
    });
    // Aujourd'hui : B, supposée faite.
    const forecast = forecastNotedDays(src, TODAY);
    expect(forecast.get('2026-12-08')?.day?.label).toBe('C');
    expect(forecast.get('2026-12-10')?.day?.label).toBe('A');
  });

  it('une séance programmée avec son contenu le garde et compte dans la rotation', () => {
    const state = programmeState();
    const kept = planned(1, '2026-12-08', { label: 'B', items: someItems as never });
    const src = sources(state, {
      feedbacks: [done('2026-12-04', 'A', 'bench_bb')],
      sessions: [kept, planned(2, '2026-12-10')],
    });
    expect(notedDates(src, TODAY)).toEqual(['2026-12-10']);
    expect(forecastNotedDays(src, TODAY).get('2026-12-10')?.day?.label).toBe('C');
  });
});

describe('muscleListInSentence', () => {
  it('en minuscules, le dernier relié par « et »', () => {
    expect(muscleListInSentence(['pectoraux'])).toBe('pectoraux');
    expect(muscleListInSentence(['pectoraux', 'triceps', 'dos_largeur'])).toBe(
      'pectoraux, triceps et grand dorsal',
    );
  });
});
