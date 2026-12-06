/**
 * Remplissage d'une séance au jour le jour.
 *
 * Référence : recherche/17_programme_jour_le_jour.md, §3.
 *
 * Rien n'est planifié ni enregistré. À chaque séance, on recalcule ce qui manque
 * pour atteindre les repères de la semaine, à partir des séances **réellement
 * faites**, et on ne propose que la part du jour :
 *   - les intentions décident des muscles ;
 *   - les habitudes décident du reste (exercices, rythme, longueur des séances).
 *
 * Il n'y a pas d'ordre de priorité entre muscles : à égalité, l'ordre de
 * `MUSCLES` départage, le même pour tous.
 *
 * Module pur : mêmes données, même séance. Il ne modifie rien.
 */

import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import type { Catalog } from './catalog';
import { addDaysToKey, daysBetween } from './cycle-week';
import {
  ChargeType,
  exercisePrimaires,
  ExType,
  MUSCLES,
  MuscleIntention,
  type Exercise,
  type Muscle,
  type SessionFeedback,
  type UserState,
} from './models';
import { displayMark, SETS_EPSILON, volumeMark } from './volume';

// =============================================================================
// Réglages
// =============================================================================

/** Séries de référence par exercice, et minimum proposé. */
export const REFERENCE_SETS = 3;
/** Séries au plus pour un muscle qui n'a qu'un exercice en rotation. */
export const MAX_SETS_ONE_EXERCISE = 5;
/** Au-delà, un muscle qui a deux exercices en rotation passe à deux exercices. */
const MAX_SETS_BEFORE_SPLIT = 4;
/** Séries au plus pour un muscle dans une séance (deux exercices de 3). */
export const MAX_SETS_PER_MUSCLE = 6;

/** Jours pris en compte pour la rotation des exercices (5 semaines). */
export const ROTATION_WINDOW_DAYS = 35;
/** Séances, dans cette fenêtre, pour qu'un exercice non favori entre en rotation. */
export const ADOPTION_SESSIONS = 3;
/**
 * Séance fictive ajoutée à chaque exercice : deux exercices choisis partent à
 * égalité et alternent. Sans elle, un écart d'une seule séance au début suffit
 * à installer une alternance de deux pour un.
 */
const ROTATION_HEAD_START = 1;

/** Longueur d'une séance, en exercices, tant que l'habitude n'est pas connue. */
export const DEFAULT_SESSION_EXERCISES = 5;
/** Séances non vides à partir desquelles on connaît l'habitude, et nombre gardé. */
const HABIT_MIN_SESSIONS = 3;
const HABIT_SESSIONS = 5;

/** Bornes de l'estimation du rythme, avant la première semaine complète. */
const MIN_STARTING_RHYTHM = 2;
const MAX_STARTING_RHYTHM = 4;
/** Rythme supposé pour compter les exercices d'une semaine type. */
const REFERENCE_RHYTHM = 3;
/** Semaines actives utilisées pour apprendre le rythme. */
const RHYTHM_WEEKS = 4;

// =============================================================================
// Types
// =============================================================================

/** Ce que la règle lit d'une séance faite. */
export type DoneSession = Pick<SessionFeedback, 'seance_date'> & {
  readonly sets: readonly { readonly exercise_id: string }[];
};

export type FillState = Pick<UserState, 'muscle_goals' | 'volume_min' | 'favorite_exercise_ids'>;

export interface FillInput {
  readonly state: FillState;
  readonly catalog: Catalog;
  readonly history: readonly DoneSession[];
  /**
   * Début du cycle (`YYYY-MM-DD`), qui fixe les semaines. `null` si aucune séance
   * du cycle n'a encore été faite : la semaine commence alors avec la première
   * séance proposée.
   */
  readonly cycleStart: string | null;
  /** Jours notés au calendrier et pas encore faits. Les dates passées sont ignorées. */
  readonly notedDates?: readonly string[];
}

export interface ProposedExercise {
  readonly exercise_id: string;
  readonly sets: number;
  /** Muscle pour lequel l'exercice est proposé. */
  readonly muscle: Muscle;
}

export interface SessionProposal {
  readonly exercises: readonly ProposedExercise[];
  /**
   * Muscles encore sous leur repère, écartés aujourd'hui parce qu'ils ont été
   * travaillés la veille (ou plus tôt dans la journée).
   */
  readonly resting: readonly Muscle[];
  /** Vrai quand tous les repères de la semaine étaient déjà atteints. */
  readonly marksReached: boolean;
  /** Séances estimées d'ici la fin de la semaine, celle-ci comprise. */
  readonly sessionsLeft: number;
}

interface Target {
  readonly muscle: Muscle;
  readonly mark: number;
  readonly develop: boolean;
  /** Position parmi les muscles suivis : à développer d'abord, puis l'ordre de `MUSCLES`. */
  readonly rank: number;
}

/** Une séance ramenée à ce dont la règle a besoin. */
interface SessionLog {
  readonly date: string;
  readonly setsByExercise: ReadonlyMap<string, number>;
}

/** Ce qu'il reste à faire pour un muscle d'ici la fin de la semaine. */
interface Need {
  readonly target: Target;
  /** Séances de la semaine où travailler ce muscle, celle-ci comprise. */
  readonly sessions: number;
  readonly exercisesPerSession: 1 | 2;
  readonly sets: number;
}

type Rotation = (muscle: Muscle) => readonly Exercise[];

// =============================================================================
// Outils
// =============================================================================

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Muscles suivis : à développer, puis à entretenir, chacun dans l'ordre de
 * `MUSCLES`. Le rang choisi autrefois à l'onboarding (`priority_rank`) n'est plus lu.
 */
function targetsOf(state: FillState): Target[] {
  const goals = MUSCLES.flatMap((muscle) => {
    const goal = state.muscle_goals[muscle];
    const mark = displayMark(volumeMark(state, muscle));
    if (goal === undefined || mark === null) return [];
    return [{ muscle, mark, develop: goal.intention === MuscleIntention.DEVELOPPER }];
  });
  return goals
    .sort((a, b) => Number(b.develop) - Number(a.develop))
    .map((goal, rank) => ({ ...goal, rank }));
}

/** Gainage : en fin de séance, pour ne pas fatiguer les muscles qui stabilisent le tronc. */
const CORE: ReadonlySet<string> = new Set(['abdos', 'obliques', 'lombaires']);

/**
 * Ordre des exercices dans la séance : le gainage à la fin ; avant lui, les
 * muscles à développer, puis à entretenir ; dans chaque groupe, les
 * polyarticulaires avant l'isolation.
 */
function sessionOrder(catalog: Catalog, target: Target, exerciseId: string): readonly number[] {
  const compound = catalog.get(exerciseId).type === ExType.COMPOUND;
  return [Number(CORE.has(target.muscle)), Number(!target.develop), Number(!compound), target.rank];
}

/** Les machines qui servent à plusieurs exercices : le catalogue ne le dit pas. */
const SHARED_MACHINES: Readonly<Record<string, string>> = {
  pec_deck: 'pec_deck',
  reverse_pec_deck: 'pec_deck',
  pullup_assisted: 'machine_assistee',
  dips_assisted: 'machine_assistee',
  hip_abductor_machine: 'abducteurs_adducteurs',
  hip_adductor_machine: 'abducteurs_adducteurs',
};

/**
 * Poste d'un exercice : le matériel qu'on garde en passant à l'exercice suivant.
 * Tous les haltères, toutes les poulies, la barre olympique, la Smith, et les
 * quelques machines partagées. `null` : un poste qui ne sert qu'à lui.
 */
export function posteOf(exercise: Exercise): string | null {
  const machine = SHARED_MACHINES[exercise.id];
  if (machine !== undefined) return machine;
  if (exercise.equip.includes('smith')) return 'smith';
  if (exercise.charge === ChargeType.DUMBBELL) return 'halteres';
  if (exercise.charge === ChargeType.CABLE) return 'poulie';
  if (exercise.charge === ChargeType.BARBELL && exercise.equip.includes('bb_oly')) return 'barre';
  return null;
}

/**
 * Rapproche les exercices d'un même poste, sur une séance déjà rangée par
 * `sessionOrder` : une isolation remonte juste après le premier exercice de son
 * poste, quitte à passer devant des polyarticulaires. Un polyarticulaire garde
 * sa place, et le gainage reste à la fin.
 */
function groupByPoste<T extends { readonly exercise_id: string; readonly order: readonly number[] }>(
  sorted: readonly T[],
  catalog: Catalog,
): T[] {
  const isCore = (item: T) => item.order[0] === 1;
  const movable = (item: T) =>
    !isCore(item) && catalog.get(item.exercise_id).type !== ExType.COMPOUND;
  const rest = [...sorted];
  const out: T[] = [];
  while (rest.length > 0) {
    const head = rest.shift()!;
    out.push(head);
    const poste = posteOf(catalog.get(head.exercise_id));
    if (poste === null || isCore(head)) continue;
    for (let i = 0; i < rest.length; ) {
      const item = rest[i]!;
      if (movable(item) && posteOf(catalog.get(item.exercise_id)) === poste) {
        out.push(item);
        rest.splice(i, 1);
      } else {
        i++;
      }
    }
  }
  return out;
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

function toLog(session: DoneSession): SessionLog {
  const setsByExercise = new Map<string, number>();
  for (const { exercise_id } of session.sets) {
    setsByExercise.set(exercise_id, (setsByExercise.get(exercise_id) ?? 0) + 1);
  }
  return { date: session.seance_date, setsByExercise };
}

function addVolume(volume: Map<string, number>, exercise: Exercise, sets: number): void {
  for (const [muscle, coef] of Object.entries(exercise.muscles)) {
    volume.set(muscle, (volume.get(muscle) ?? 0) + coef * sets);
  }
}

/** Volume pondéré. Un exercice absent du catalogue est ignoré. */
function volumeOf(sessions: readonly SessionLog[], catalog: Catalog): Map<string, number> {
  const volume = new Map<string, number>();
  for (const session of sessions) {
    for (const [id, sets] of session.setsByExercise) {
      if (catalog.has(id)) addVolume(volume, catalog.get(id), sets);
    }
  }
  return volume;
}

/** Muscles travaillés comme muscles principaux dans une séance. */
function primariesOf(session: SessionLog, catalog: Catalog): Set<string> {
  const muscles = new Set<string>();
  for (const id of session.setsByExercise.keys()) {
    if (!catalog.has(id)) continue;
    for (const muscle of exercisePrimaires(catalog.get(id))) muscles.add(muscle);
  }
  return muscles;
}

/** Premier jour de la semaine de 7 jours qui contient `date`. */
function weekStartOf(date: string, anchor: string): string {
  return addDaysToKey(anchor, Math.floor(daysBetween(anchor, date) / 7) * 7);
}

// =============================================================================
// Rotation des exercices
// =============================================================================

/**
 * Exercices en rotation pour chaque muscle au jour `date`, le prochain d'abord.
 *
 * Sont en rotation : un favori jamais fait ou fait dans les 5 dernières
 * semaines, et un autre exercice fait au moins 3 fois sur cette période (un
 * simple essai ne compte pas). Si aucun ne l'est : les favoris du muscle, sinon
 * ce qui a été fait récemment, sinon le choix le plus courant.
 *
 * Chacun revient **au rythme où il est fait**. Prendre le moins récent écarterait
 * justement l'exercice que l'utilisateur fait presque à chaque séance.
 */
function buildRotation(
  state: FillState,
  catalog: Catalog,
  logs: readonly SessionLog[],
  date: string,
): Rotation {
  const lastDone = new Map<string, string>();
  const recentSessions = new Map<string, number>();
  for (const log of logs) {
    const recent = daysBetween(log.date, date) <= ROTATION_WINDOW_DAYS;
    for (const id of log.setsByExercise.keys()) {
      const last = lastDone.get(id);
      if (last === undefined || last < log.date) lastDone.set(id, log.date);
      if (recent) recentSessions.set(id, (recentSessions.get(id) ?? 0) + 1);
    }
  }
  const favorites = new Set(state.favorite_exercise_ids ?? []);
  const countOf = (id: string) => recentSessions.get(id) ?? 0;
  const isActive = ({ id }: Exercise): boolean =>
    countOf(id) >= ADOPTION_SESSIONS ||
    (favorites.has(id) && (countOf(id) > 0 || !lastDone.has(id)));
  const waiting = ({ id }: Exercise): number => {
    const last = lastDone.get(id);
    const days = last === undefined ? ROTATION_WINDOW_DAYS : daysBetween(last, date);
    return days * (countOf(id) + ROTATION_HEAD_START);
  };

  const cache = new Map<Muscle, readonly Exercise[]>();
  return (muscle) => {
    const known = cache.get(muscle);
    if (known !== undefined) return known;
    const exercises = catalog.for_muscle_primary(muscle);
    const fallback = EXERCISE_CHOICES[muscle][0];
    const pools = [
      exercises.filter(isActive),
      exercises.filter(({ id }) => favorites.has(id)),
      exercises.filter(({ id }) => countOf(id) > 0),
      exercises.filter(({ id }) => id === fallback),
    ];
    const pool = pools.find((p) => p.length > 0) ?? [];
    // À égalité : le plus pratiqué, puis l'ordre des choix proposés pour le muscle.
    const choiceRank = ({ id }: Exercise): number => {
      const index = EXERCISE_CHOICES[muscle].indexOf(id);
      return index === -1 ? EXERCISE_CHOICES[muscle].length : index;
    };
    const sorted = [...pool].sort(
      (a, b) =>
        waiting(b) - waiting(a) || countOf(b.id) - countOf(a.id) || choiceRank(a) - choiceRank(b),
    );
    cache.set(muscle, sorted);
    return sorted;
  };
}

// =============================================================================
// Ce qui manque d'ici la fin de la semaine
// =============================================================================

/**
 * Séances au plus où un muscle est travaillé dans une semaine de
 * `sessionsInWeek` séances : toutes jusqu'à 3, une sur deux au-delà, pour lui
 * laisser un jour de repos.
 */
function maxSessionsPerMuscle(sessionsInWeek: number): number {
  return sessionsInWeek <= 3 ? sessionsInWeek : Math.ceil(sessionsInWeek / 2);
}

/**
 * Le repère est un minimum : le moindre manque donne au moins 3 séries. Les
 * muscles à développer passent d'abord, puis, à égalité, ceux dont l'exercice
 * en sert le plus d'autres : cet apport est déduit des suivants.
 */
function computeNeeds(
  targets: readonly Target[],
  week: readonly SessionLog[],
  sessionsLeft: number,
  catalog: Catalog,
  rotation: Rotation,
): Need[] {
  const planned = volumeOf(week, catalog);
  const primaries = week.map((session) => primariesOf(session, catalog));
  const maxPerWeek = maxSessionsPerMuscle(week.length + sessionsLeft);
  const reach = ({ muscle }: Target): number =>
    Object.values(rotation(muscle)[0]?.muscles ?? {}).reduce((sum, coef) => sum + coef, 0);

  const needs: Need[] = [];
  const ordered = [...targets].sort(
    (a, b) => Number(b.develop) - Number(a.develop) || reach(b) - reach(a) || a.rank - b.rank,
  );
  for (const target of ordered) {
    const exercises = rotation(target.muscle);
    const next = exercises[0];
    const missing = target.mark - (planned.get(target.muscle) ?? 0);
    if (next === undefined || missing <= SETS_EPSILON) continue;

    const alreadyWorked = primaries.filter((p) => p.has(target.muscle)).length;
    const available = Math.max(1, Math.min(sessionsLeft, maxPerWeek - alreadyWorked));
    const sessions = clamp(Math.round(missing / REFERENCE_SETS), 1, available);
    const dose = clamp(
      Math.ceil(missing / sessions - SETS_EPSILON),
      REFERENCE_SETS,
      MAX_SETS_PER_MUSCLE,
    );
    const exercisesPerSession = dose > MAX_SETS_BEFORE_SPLIT && exercises.length > 1 ? 2 : 1;
    const sets = exercisesPerSession === 2 ? REFERENCE_SETS : Math.min(MAX_SETS_ONE_EXERCISE, dose);
    needs.push({ target, sessions, exercisesPerSession, sets });
    addVolume(planned, next, sets * exercisesPerSession * sessions);
  }
  return needs;
}

function countExercises(needs: readonly Need[]): number {
  return needs.reduce((sum, need) => sum + need.sessions * need.exercisesPerSession, 0);
}

// =============================================================================
// Rythme et longueur des séances
// =============================================================================

export interface WeekEstimate {
  /** Exercices nécessaires pour atteindre tous les repères dans une semaine vide. */
  readonly exercises: number;
  /** Séances par semaine conseillées, de 2 à 4. */
  readonly sessions: number;
}

/**
 * Estimation annoncée en fin d'onboarding. Elle sert aussi de rythme tant
 * qu'aucune semaine complète n'a été faite. Ce n'est pas un réglage : elle se
 * recalcule et n'est pas enregistrée.
 */
export function estimateWeek(state: FillState, catalog: Catalog): WeekEstimate {
  // Sans historique, la date n'a aucun effet sur la rotation.
  const rotation = buildRotation(state, catalog, [], '2000-01-01');
  const needs = computeNeeds(targetsOf(state), [], REFERENCE_RHYTHM, catalog, rotation);
  const exercises = countExercises(needs);
  const sessions = clamp(
    Math.round(exercises / DEFAULT_SESSION_EXERCISES),
    MIN_STARTING_RHYTHM,
    MAX_STARTING_RHYTHM,
  );
  return { exercises, sessions };
}

/**
 * Rythme : médiane des 4 dernières semaines **actives** (une semaine sans séance
 * est une pause, elle ne compte pas). Sans semaine passée, l'estimation.
 */
function learnedRhythm(
  logs: readonly SessionLog[],
  weekStart: string,
  fallback: () => number,
): number {
  const perWeek = new Map<number, number>();
  for (const { date } of logs) {
    if (date >= weekStart) continue;
    const weeksAgo = Math.ceil(daysBetween(date, weekStart) / 7);
    perWeek.set(weeksAgo, (perWeek.get(weeksAgo) ?? 0) + 1);
  }
  const latest = [...perWeek]
    .sort(([a], [b]) => a - b)
    .slice(0, RHYTHM_WEEKS)
    .map(([, sessions]) => sessions);
  return latest.length === 0 ? fallback() : Math.round(median(latest));
}

/** Nombre d'exercices habituel d'une séance. */
function usualLength(logs: readonly SessionLog[]): number {
  const lengths = logs
    .map(({ setsByExercise }) => setsByExercise.size)
    .filter((length) => length > 0)
    .slice(-HABIT_SESSIONS);
  return lengths.length < HABIT_MIN_SESSIONS
    ? DEFAULT_SESSION_EXERCISES
    : Math.round(median(lengths));
}

// =============================================================================
// Séance du jour et prévisions
// =============================================================================

function propose(
  input: FillInput,
  logs: readonly SessionLog[],
  date: string,
  anchor: string,
): SessionProposal {
  const { state, catalog } = input;
  const targets = targetsOf(state);
  const rotation = buildRotation(state, catalog, logs, date);
  const weekStart = weekStartOf(date, anchor);
  const weekEnd = addDaysToKey(weekStart, 6);
  const week = logs.filter((log) => log.date >= weekStart);

  const rhythm = learnedRhythm(logs, weekStart, () => estimateWeek(state, catalog).sessions);
  // Les jours notés plus tard ne comptent pas : la séance du jour ne dépend que
  // de ce qui a été fait, ce sont les séances suivantes qui s'adaptent.
  const daysLeft = daysBetween(date, weekEnd) + 1;
  const sessionsLeft = clamp(rhythm - week.length, 1, daysLeft);

  const needs = computeNeeds(targets, week, sessionsLeft, catalog, rotation);
  // Au plus un exercice de plus que d'habitude : un retard ne gonfle pas la séance.
  const length = Math.min(Math.ceil(countExercises(needs) / sessionsLeft), usualLength(logs) + 1);

  const done = volumeOf(week, catalog);
  const fillRatio = ({ muscle, mark }: Target) => (done.get(muscle) ?? 0) / mark;
  // D'abord ce qui demande le plus de séances, puis à développer, puis la barre
  // la moins remplie.
  const ordered = [...needs].sort(
    (a, b) =>
      b.sessions - a.sessions ||
      Number(b.target.develop) - Number(a.target.develop) ||
      fillRatio(a.target) - fillRatio(b.target) ||
      a.target.rank - b.target.rank,
  );

  const tired = new Set(
    logs
      .filter((log) => daysBetween(log.date, date) <= 1)
      .flatMap((log) => [...primariesOf(log, catalog)]),
  );
  const isRested = (exercise: Exercise) =>
    !exercisePrimaires(exercise).some((muscle) => tired.has(muscle));

  const picked = new Set<string>();
  const chosen: (ProposedExercise & { readonly order: readonly number[] })[] = [];
  const resting: Muscle[] = [];
  for (const { target, exercisesPerSession, sets } of ordered) {
    const { muscle } = target;
    const rested = rotation(muscle).filter(isRested);
    if (rested.length === 0) {
      resting.push(muscle);
      continue;
    }
    const free = rested.filter(({ id }) => !picked.has(id)).slice(0, exercisesPerSession);
    for (const { id } of free) {
      if (chosen.length >= length) break;
      picked.add(id);
      chosen.push({ exercise_id: id, sets, muscle, order: sessionOrder(catalog, target, id) });
    }
  }
  chosen.sort((a, b) => compareKeys(a.order, b.order));
  return {
    exercises: groupByPoste(chosen, catalog).map(({ exercise_id, sets, muscle }) => ({
      exercise_id,
      sets,
      muscle,
    })),
    resting,
    marksReached: needs.length === 0,
    sessionsLeft,
  };
}

/** Séances faites jusqu'au jour `date` inclus, de la plus ancienne à la plus récente. */
function logsUntil(history: readonly DoneSession[], date: string): SessionLog[] {
  return history
    .filter((session) => session.seance_date <= date)
    .map(toLog)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * La séance à proposer le jour `date`. Les séances datées après ce jour sont
 * ignorées ; celles du jour même comptent (seconde séance de la journée).
 */
export function proposeSession(input: FillInput, date: string): SessionProposal {
  return propose(input, logsUntil(input.history, date), date, input.cycleStart ?? date);
}

/**
 * Contenu prévisionnel des jours notés, date par date, en supposant que chacun
 * est fait comme prévu. Sert à l'affichage seulement : tout est recalculé à
 * l'ouverture réelle de la séance.
 */
export function forecastSessions(
  input: FillInput,
  today: string,
): ReadonlyMap<string, SessionProposal> {
  const forecast = new Map<string, SessionProposal>();
  const dates = [...new Set(input.notedDates ?? [])].filter((d) => d >= today).sort();
  const first = dates[0];
  if (first === undefined) return forecast;

  const anchor = input.cycleStart ?? first;
  const logs = logsUntil(input.history, today);
  for (const date of dates) {
    const proposal = propose(input, logs, date, anchor);
    forecast.set(date, proposal);
    logs.push({
      date,
      setsByExercise: new Map(proposal.exercises.map((e) => [e.exercise_id, e.sets])),
    });
  }
  return forecast;
}
