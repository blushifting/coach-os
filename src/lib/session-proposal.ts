/**
 * La séance à proposer aujourd'hui, pour les deux modes.
 *
 * - Mode « Kotsh compose tes séances » (`build_mode` 'auto') : la règle de
 *   `engine/session-rule`, d'après les séances faites, les objectifs, les favoris
 *   et le temps du jour.
 * - Mode « Je construis mon programme » ('manual') : la séance suivante de la
 *   rotation de son programme (`suggestNextSession`), sans question de temps.
 *
 * Module pur : il ne modifie rien. Les jours prévus par les anciennes versions
 * restent en base et sont ignorés.
 */

import type { Catalog } from '@/engine/catalog';
import type { DayTemplate, Muscle, SessionFeedback, UserState } from '@/engine/models';
import { estimateRhythms } from '@/engine/rhythm-estimate';
import type { ExerciseSets } from '@/engine/session-duration';
import {
  composeSession,
  usualMinutes,
  type PastSession,
  type RuleState,
} from '@/engine/session-rule';
import { suggestNextSession } from './session-suggestion';

export interface DayProposal {
  readonly exercises: readonly ExerciseSets[];
  /** Mode Kotsh : exercices facultatifs, « S'il te reste du temps ». */
  readonly extras: readonly string[];
  /** Mode Kotsh : muscles laissés de côté parce qu'ils ont travaillé la veille. */
  readonly resting: readonly Muscle[];
  /** Mode Kotsh : temps pour lequel la séance est composée. */
  readonly minutes: number | null;
  /** Mode programme : le jour du programme proposé. */
  readonly day: DayTemplate | null;
  /** Mode programme : séances enchaînées juste avant, quand un repos est conseillé. */
  readonly restAfter: readonly string[] | null;
}

export interface ProposalSources {
  readonly state: UserState;
  readonly catalog: Catalog;
  readonly feedbacks: readonly SessionFeedback[];
}

/** Mode « Kotsh compose tes séances » : le défaut, et le sens de 'auto'. */
export function isKotshMode(state: Pick<UserState, 'build_mode'>): boolean {
  return state.build_mode !== 'manual';
}

/**
 * Onboarding terminé : en mode Kotsh, il n'y a pas de programme ; en mode
 * programme, il faut le sien (sinon on n'a rien à faire tourner).
 */
export function hasFinishedOnboarding(
  state: Pick<UserState, 'build_mode' | 'current_cycle_plan'>,
): boolean {
  return isKotshMode(state) || state.current_cycle_plan !== null;
}

// =============================================================================
// Mode Kotsh
// =============================================================================

/** Une séance enregistrée, telle que la règle la lit. */
export function toPastSession(feedback: SessionFeedback): PastSession {
  const sets = new Map<string, number>();
  for (const { exercise_id } of feedback.sets) {
    sets.set(exercise_id, (sets.get(exercise_id) ?? 0) + 1);
  }
  return {
    date: feedback.seance_date,
    proposed: feedback.proposed ?? [],
    done: [...sets].map(([exercise_id, n]) => ({ exercise_id, sets: n })),
    minutes: feedback.minutes ?? null,
  };
}

let lastEstimate: { readonly key: string; readonly minutes: number | null } | null = null;

/**
 * Temps de départ : la durée du premier rythme estimé. L'estimation simule des
 * dizaines de séances : on garde la dernière, tant que rien n'a changé.
 */
function startingMinutes(state: RuleState, catalog: Catalog): number | null {
  const key = JSON.stringify([
    state.muscle_goals,
    state.volume_min,
    state.favorite_exercise_ids,
    catalog.length,
  ]);
  if (lastEstimate?.key !== key) {
    lastEstimate = { key, minutes: estimateRhythms(state, catalog)[0]?.minutes ?? null };
  }
  return lastEstimate.minutes;
}

function composeToday(src: ProposalSources, date: string, asked: number | null): DayProposal {
  const { state, catalog } = src;
  const history = src.feedbacks.map(toPastSession);
  const minutes = asked ?? usualMinutes(history, () => startingMinutes(state, catalog));
  const session = composeSession({ state, catalog, history, decision: null }, date, minutes);
  return {
    exercises: session.exercises.map(({ exercise_id, sets }) => ({ exercise_id, sets })),
    extras: session.extras,
    resting: session.resting,
    minutes,
    day: null,
    restAfter: null,
  };
}

// =============================================================================
// Mode programme
// =============================================================================

function fromDay(day: DayTemplate | null, restAfter: readonly string[] | null): DayProposal {
  return {
    exercises: (day?.exercises ?? []).map((e) => ({
      exercise_id: e.exercise_id,
      sets: Math.max(1, e.base_sets),
    })),
    extras: [],
    resting: [],
    minutes: null,
    day,
    restAfter,
  };
}

/** Séance suivante de la rotation, sans fin : après la dernière, la première. */
function rotationDay({ state, feedbacks }: ProposalSources, date: string): DayProposal {
  const days = state.current_cycle_plan?.days ?? [];
  if (days.length === 0) return fromDay(null, null);
  const labels = days.map((d) => d.label);
  const recent = feedbacks.map((f) => ({ date: f.seance_date, label: f.label }));
  const suggestion = suggestNextSession(date, labels, recent, state.profile.sessions_per_week);
  if (suggestion === null) return fromDay(days[0]!, null);
  if (suggestion.kind === 'session') return fromDay(days[suggestion.dayIndex]!, null);
  // Repos conseillé : la séance reste la suivante de la rotation.
  const last = suggestion.recentLabels[suggestion.recentLabels.length - 1];
  const index = last === undefined ? -1 : labels.indexOf(last);
  return fromDay(days[(index + 1) % days.length]!, suggestion.recentLabels);
}

/**
 * La séance à proposer le jour `date`. `minutes` : le temps choisi, `null` pour
 * le temps habituel (sans effet en mode programme).
 */
export function proposeToday(
  src: ProposalSources,
  date: string,
  minutes: number | null = null,
): DayProposal {
  return isKotshMode(src.state) ? composeToday(src, date, minutes) : rotationDay(src, date);
}
