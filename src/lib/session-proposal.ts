/**
 * Séance du jour et contenu prévisionnel des jours notés, pour les deux modes.
 *
 * Référence : recherche/17_programme_jour_le_jour.md, §1 et §7 (E-3).
 *
 * - Mode « Kotsh compose tes séances » (`build_mode` 'auto') : la règle de
 *   `engine/session-fill`, qui ne lit que les séances faites, les intentions,
 *   les favoris et les jours notés.
 * - Mode « Je construis mon programme » ('manual') : la séance suivante de la
 *   rotation de son programme (`suggestNextSession`).
 *
 * Un jour noté au calendrier est une séance `planned` sans exercice. Une séance
 * programmée par une ancienne version garde son contenu en mode programme ; en
 * mode Kotsh, seule sa date compte. Module pur : il ne modifie rien.
 */

import type { Catalog } from '@/engine/catalog';
import { cycleStartOf } from '@/engine/cycle-week';
import type { DayTemplate, Muscle, SessionFeedback, SessionPlan, UserState } from '@/engine/models';
import {
  forecastSessions,
  proposeSession,
  type FillInput,
  type SessionProposal,
} from '@/engine/session-fill';
import type { SessionRow } from '@/db/schema';
import { suggestNextSession, type RecentSession } from './session-suggestion';

/** Un exercice proposé et son nombre de séries. */
export interface ProposedItem {
  readonly exercise_id: string;
  readonly sets: number;
}

export interface DayProposal {
  readonly exercises: readonly ProposedItem[];
  /** Mode Kotsh : muscles sous leur repère, gardés parce qu'ils ont travaillé la veille. */
  readonly resting: readonly Muscle[];
  /** Mode Kotsh : tous les repères de la semaine sont atteints. */
  readonly marksReached: boolean;
  /** Mode programme : le jour du programme proposé. */
  readonly day: DayTemplate | null;
  /** Mode programme : séances enchaînées juste avant, quand un repos est conseillé. */
  readonly restAfter: readonly string[] | null;
}

type PlannedRow = Pick<SessionRow, 'id' | 'seance_date' | 'status' | 'plan'>;

export interface ProposalSources {
  readonly state: UserState;
  readonly catalog: Catalog;
  readonly feedbacks: readonly SessionFeedback[];
  readonly sessions: readonly PlannedRow[];
  readonly cycles: readonly { readonly cycle_index: number; readonly start_date: string }[];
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

/**
 * Une séance programmée dont on garde les exercices : en mode programme, toute
 * séance qui en a ; en mode Kotsh, seulement une séance ouverte par cette version
 * (sans nom). Les autres ne valent que par leur date : ce sont des jours notés.
 */
export function keepsContent(plan: Pick<SessionPlan, 'items' | 'label'>, kotsh: boolean): boolean {
  return plan.items.length > 0 && (!kotsh || plan.label === '');
}

/** Séances `planned` datées à partir de `from`, une seule par date. */
function plannedFrom(sessions: readonly PlannedRow[], from: string): PlannedRow[] {
  const byDate = new Map<string, PlannedRow>();
  for (const row of sessions) {
    if (row.status !== 'planned' || row.seance_date < from) continue;
    if (!byDate.has(row.seance_date)) byDate.set(row.seance_date, row);
  }
  return [...byDate.values()].sort((a, b) => (a.seance_date < b.seance_date ? -1 : 1));
}

/** Dates notées au calendrier à partir de `from`, celles dont le contenu sera recalculé. */
export function notedDates(src: ProposalSources, from: string): string[] {
  const kotsh = isKotshMode(src.state);
  return plannedFrom(src.sessions, from)
    .filter((row) => !keepsContent(row.plan, kotsh))
    .map((row) => row.seance_date);
}

// =============================================================================
// Mode Kotsh
// =============================================================================

function fillInput(src: ProposalSources, today: string): FillInput {
  const { state, catalog, feedbacks } = src;
  // Tant qu'aucune séance du cycle n'est faite, la semaine commence avec la
  // séance proposée (le début du cycle se recale sur la première séance).
  const started = feedbacks.some((f) => f.cycle_index === state.cycle_index);
  return {
    state,
    catalog,
    history: feedbacks,
    cycleStart: started ? cycleStartOf(src.cycles, state.cycle_index) : null,
    notedDates: notedDates(src, today),
  };
}

function fromRule(p: SessionProposal): DayProposal {
  return {
    exercises: p.exercises.map(({ exercise_id, sets }) => ({ exercise_id, sets })),
    resting: p.resting,
    marksReached: p.marksReached,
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
    resting: [],
    marksReached: false,
    day,
    restAfter,
  };
}

/** Séance suivante de la rotation au jour `date`, d'après les séances `recent`. */
function rotationDay(
  state: UserState,
  date: string,
  recent: readonly RecentSession[],
): DayProposal {
  const days = state.current_cycle_plan?.days ?? [];
  if (days.length === 0) return fromDay(null, null);
  const labels = days.map((d) => d.label);
  const suggestion = suggestNextSession(date, labels, recent, state.profile.sessions_per_week);
  if (suggestion === null) return fromDay(days[0]!, null);
  if (suggestion.kind === 'session') return fromDay(days[suggestion.dayIndex]!, null);
  // Repos conseillé : la séance reste la suivante de la rotation.
  const last = suggestion.recentLabels[suggestion.recentLabels.length - 1];
  const index = last === undefined ? -1 : labels.indexOf(last);
  return fromDay(days[(index + 1) % days.length]!, suggestion.recentLabels);
}

/** Séances faites, puis séances programmées gardées telles quelles. */
function recentSessions(src: ProposalSources, today: string): RecentSession[] {
  const recent: RecentSession[] = src.feedbacks.map((f) => ({ date: f.seance_date, label: f.label }));
  for (const row of plannedFrom(src.sessions, today)) {
    if (keepsContent(row.plan, false) && row.plan.label !== '') {
      recent.push({ date: row.seance_date, label: row.plan.label });
    }
  }
  return recent;
}

// =============================================================================
// Points d'entrée
// =============================================================================

/** La séance à proposer le jour `date` (aujourd'hui). Rien n'est recalculé ensuite. */
export function proposeToday(src: ProposalSources, date: string): DayProposal {
  if (isKotshMode(src.state)) return fromRule(proposeSession(fillInput(src, date), date));
  return rotationDay(src.state, date, recentSessions(src, date));
}

/**
 * Contenu prévisionnel des jours notés à partir de `today`, en supposant chacun
 * fait comme prévu. Affichage seulement : tout est recalculé à l'ouverture.
 */
export function forecastNotedDays(
  src: ProposalSources,
  today: string,
): ReadonlyMap<string, DayProposal> {
  const out = new Map<string, DayProposal>();
  if (isKotshMode(src.state)) {
    for (const [date, p] of forecastSessions(fillInput(src, today), today)) out.set(date, fromRule(p));
    return out;
  }
  const recent = recentSessions(src, today);
  for (const date of notedDates(src, today)) {
    const proposal = rotationDay(src.state, date, recent);
    out.set(date, proposal);
    if (proposal.day !== null) recent.push({ date, label: proposal.day.label });
  }
  return out;
}
