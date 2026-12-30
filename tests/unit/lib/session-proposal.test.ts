/**
 * La séance du jour, dans les deux modes (`src/lib/session-proposal.ts`).
 */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import { startUser } from '@/engine/engine';
import {
  makePlannedExercise,
  type SessionFeedback,
  type UserState,
} from '@/engine/models';
import { estimateRhythms } from '@/engine/rhythm-estimate';
import { sessionMinutes } from '@/engine/session-duration';
import { muscleListInSentence } from '@/lib/progress';
import {
  lastGoalsDecision,
  proposeToday,
  reviewGoals,
  toPastSession,
  type ProposalSources,
} from '@/lib/session-proposal';
import { goalsQuestionText } from '@/lib/goals-question';
import { addDaysToKey } from '@/engine/dates';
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

function sources(state: UserState, extra: Partial<ProposalSources> = {}): ProposalSources {
  return { state, catalog, feedbacks: [], decision: null, ...extra };
}

describe('mode Kotsh', () => {
  const minutesOf = (p: { exercises: readonly { exercise_id: string; sets: number }[] }) =>
    sessionMinutes(p.exercises, catalog);

  it('la séance tient dans le temps choisi', () => {
    const src = sources(kotshState());
    const short = proposeToday(src, TODAY, 30);
    const long = proposeToday(src, TODAY, 75);
    expect(short.minutes).toBe(30);
    expect(minutesOf(short)).toBeLessThanOrEqual(30);
    expect(minutesOf(long)).toBeGreaterThan(minutesOf(short));
    expect(long.day).toBeNull();
  });

  it('sans choix : l’estimation au départ, puis le temps habituel', () => {
    const state = kotshState();
    const starting = estimateRhythms(state, catalog)[0]!.minutes;
    expect(proposeToday(sources(state), TODAY).minutes).toBe(starting);
    const feedbacks = ['01', '02', '03', '04', '05'].map((d) => ({
      ...done(`2026-12-${d}`, '', 'bench_bb'),
      minutes: 90,
    }));
    expect(proposeToday(sources(state, { feedbacks }), TODAY).minutes).toBe(90);
  });

  it('muscles travaillés hier : écartés et nommés', () => {
    const feedbacks = [done('2026-12-06', '', 'bench_bb')];
    const p = proposeToday(sources(kotshState(), { feedbacks }), TODAY);
    expect(p.resting).toContain('pectoraux');
    expect(p.exercises.map((e) => e.exercise_id)).not.toContain('bench_bb');
  });

  it('relit une séance enregistrée, avec ou sans ce qui a été proposé', () => {
    const old = done('2026-12-06', 'Full A', 'bench_bb');
    expect(toPastSession(old)).toEqual({
      date: '2026-12-06',
      proposed: [],
      done: [{ exercise_id: 'bench_bb', sets: 3 }],
      minutes: null,
    });
    expect(toPastSession({ ...old, proposed: ['pullup'], minutes: 45 })).toMatchObject({
      proposed: ['pullup'],
      minutes: 45,
    });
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

  it('la rotation ne s’arrête jamais, d’un ancien cycle à l’autre', () => {
    const feedbacks = [done('2026-12-02', 'B', 'squat_bb', 1), done('2026-12-04', 'C', 'pullup', 1)];
    const state = { ...programmeState(), cycle_index: 2 };
    expect(proposeToday(sources(state, { feedbacks }), TODAY).day?.label).toBe('A');
  });

  it('ni temps, ni exercices facultatifs', () => {
    const p = proposeToday(sources(programmeState()), TODAY, 30);
    expect([p.minutes, p.extras]).toEqual([null, []]);
    expect(p.exercises).toEqual([{ exercise_id: 'bench_bb', sets: 4 }]);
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

describe('lastGoalsDecision', () => {
  const row = { cycle_index: 1, start_date: '2026-11-02', end_date: null, review: null };

  it('la décision enregistrée d’abord', () => {
    const decision = { date: '2026-12-01', kept: true };
    expect(lastGoalsDecision([{ ...row, cycle_index: 3, goals_decision: decision }], 3)).toBe(decision);
  });

  it('avant la 3.1 : le début du dernier cycle, sauf le premier', () => {
    expect(lastGoalsDecision([row, { ...row, cycle_index: 2, start_date: '2026-12-10' }], 2)).toEqual({
      date: '2026-12-10',
      kept: false,
    });
    expect(lastGoalsDecision([row], 1)).toBeNull();
    expect(lastGoalsDecision([], 1)).toBeNull();
  });
});

describe('reviewGoals : la question sur les objectifs', () => {
  /** Trois séances où l'exercice proposé pour les biceps n'a pas été fait. */
  const skipping = ['2026-11-30', '2026-12-02', '2026-12-04'].map((date) => ({
    ...done(date, '', 'bench_bb'),
    proposed: ['bench_bb', 'bb_curl'],
    minutes: 60,
  }));
  function curlState(): UserState {
    const state = kotshState();
    state.favorite_exercise_ids = ['bb_curl'];
    return state;
  }

  it('muscle toujours sauté : il est nommé, et « Garder » le remet dans la séance', () => {
    const src = sources(curlState(), { feedbacks: skipping });
    const review = reviewGoals(src, TODAY)!;
    expect(review.question).toEqual({ reason: 'skipped', muscles: ['biceps'] });
    expect(goalsQuestionText(review, 4)).toEqual({
      title: 'Biceps\u00a0: toujours un objectif\u00a0?',
      body: "Tes biceps ont été sautés 3\u00a0fois de suite. Kotsh ne les propose plus que s'il te reste du temps.",
      keep: 'Oui, les reproposer',
    });
    const ids = (s: ProposalSources) => proposeToday(s, TODAY, 90).exercises.map((e) => e.exercise_id);
    expect(ids(src)).not.toContain('bb_curl');
    const kept = { ...src, decision: { date: TODAY, kept: true } };
    expect(reviewGoals(kept, TODAY)).toBeNull();
    expect(ids(kept)).toContain('bb_curl');
  });

  it('pas assez de temps : ce qu’il faudrait compter par semaine', () => {
    const feedbacks = Array.from({ length: 6 }, (_, i) =>
      done(addDaysToKey(TODAY, -35 + i * 6), '', 'bench_bb'),
    );
    const review = reviewGoals(sources(kotshState(), { feedbacks }), TODAY)!;
    expect(review.question.reason).toBe('time');
    const { title, body } = goalsQuestionText(review, 4);
    expect(title).toBe('Garder les mêmes objectifs\u00a0?');
    expect(body).toMatch(/^Depuis 4\u00a0semaines, .+ ont eu moins de la moitié de leurs séries\. /);
    expect(body).toMatch(/compte environ \d\u00a0séances de \d\d\u00a0min/);
  });

  it('jamais en mode programme', () => {
    const state = { ...programmeState(), favorite_exercise_ids: ['bb_curl'] };
    expect(reviewGoals(sources(state, { feedbacks: skipping }), TODAY)).toBeNull();
  });
});

describe('goalsQuestionText', () => {
  const text = (reason: 'time' | 'skipped', muscles: string[], rhythms = [{ sessions: 3, minutes: 60 }, { sessions: 4, minutes: 45 }]) =>
    goalsQuestionText({ question: { reason, muscles: muscles as never }, rhythms }, 5);

  it('pas assez de temps : les muscles sont dans la phrase, comptés au-delà de trois', () => {
    const start = (muscles: string[]) => text('time', muscles).body.split('. ')[0];
    expect(start(['biceps', 'abdos'])).toBe(
      'Depuis 4\u00a0semaines, tes biceps et tes abdominaux ont eu moins de la moitié de leurs séries',
    );
    expect(start(['dos_largeur'])).toBe(
      'Depuis 4\u00a0semaines, ton grand dorsal a eu moins de la moitié de ses séries',
    );
    expect(start(['biceps', 'abdos', 'triceps', 'mollets'])).toContain('4\u00a0muscles sur 5 ont eu');
    expect(start(['biceps', 'abdos', 'triceps', 'mollets', 'ischios'])).toContain('tous tes muscles ont eu');
    expect(text('time', ['biceps']).body).toMatch(
      / Pour tout remplir, compte environ 3\u00a0séances de 60\u00a0min ou 4\u00a0de 45\u00a0min par semaine\.$/,
    );
    expect(text('time', ['biceps'], []).body).toMatch(/leurs séries\.$/);
  });

  it('muscles sautés : accordés, et nommés', () => {
    expect(text('skipped', ['biceps', 'abdos'])).toEqual({
      title: 'Toujours des objectifs\u00a0?',
      body: "Tes biceps et tes abdominaux ont été sautés 3\u00a0fois de suite. Kotsh ne les propose plus que s'il te reste du temps.",
      keep: 'Oui, les reproposer',
    });
    expect(text('skipped', ['dos_largeur'])).toEqual({
      title: 'Grand dorsal\u00a0: toujours un objectif\u00a0?',
      body: "Ton grand dorsal a été sauté 3\u00a0fois de suite. Kotsh ne le propose plus que s'il te reste du temps.",
      keep: 'Oui, le reproposer',
    });
  });
});
