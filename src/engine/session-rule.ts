/**
 * La règle qui compose la séance du jour.
 *
 * Référence : recherche/22_sans_cycles.md, §3, et `algo_simplifie.cjs`, dont ce
 * module est la traduction (les tests vérifient que les séances sont les mêmes).
 *
 *   1. Reprendre, parmi les dernières séances, celle dont les muscles en ont le
 *      plus besoin aujourd'hui.
 *   2. Y échanger ce qui est en avance contre les muscles en retard sur 7 jours.
 *   3. Remplir le temps du jour, série par série, au muscle prioritaire.
 *
 * Module pur : même passé, même temps, même séance. Il ne modifie rien, et il ne
 * connaît ni semaine ni cycle.
 */

import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import type { Catalog } from './catalog';
import { daysBetween } from './cycle-week';
import { exercisePrimaires, type Muscle, type UserState } from './models';
import { minutesPerSet, setupMinutes, type ExerciseSets } from './session-duration';
import { orderSession, targetsOf, type Target } from './session-order';

// =============================================================================
// Réglages
// =============================================================================

/** Jours glissants sur lesquels on compte les séries. */
export const WINDOW_DAYS = 7;
/** Un muscle à entretenir paraît 1,5 fois plus rempli : « développer » passe devant. */
const MAINTAIN_LEAN = 1.5;
/** Jours sans rien : le muscle passe en tête, pour ne jamais dépasser deux semaines. */
const FORGOTTEN_DAYS = 10;
/** Séries reçues la veille à partir desquelles un muscle se repose. */
export const TIRED_SETS = 3;
/** Séries par exercice : au moins, au départ, au plus. */
export const MIN_SETS = 2;
const OPENING_SETS = 3;
export const MAX_SETS = 4;
/** Exercices par muscle et par séance. */
const EXERCISES_TO_DEVELOP = 2;
const EXERCISES_TO_MAINTAIN = 1;
/** Un demi-repère : ce qu'on donne à un muscle avant de passer au suivant, et l'écart qui justifie un échange. */
const HALF_MARK = 0.5;
/** Dernières séances : on y choisit la base, on y lit les habitudes. */
const RECENT_SESSIONS = 6;
/** Fois proposé de suite sans être fait : l'exercice devient facultatif. */
const REFUSALS = 3;
/** Après « Garder mes objectifs » : ni question, ni muscle qui devient facultatif. */
export const KEEP_DAYS = 56;
/** On remplit 95 % du temps annoncé. */
const TIME_MARGIN = 0.95;
/** Le temps prérempli est celui du milieu des 5 dernières réponses. */
const ANSWERS = 5;
/** Exercices facultatifs, au plus. */
export const MAX_EXTRAS = 3;

/** Les temps qu'on peut choisir pour une séance. */
export const SESSION_MINUTES = [30, 45, 60, 75, 90] as const;
/** Temps prérempli quand rien ne permet d'en estimer un. */
const DEFAULT_MINUTES = 60;

// =============================================================================
// Types
// =============================================================================

export type RuleState = Pick<UserState, 'muscle_goals' | 'volume_min' | 'favorite_exercise_ids'>;

/** Une séance passée, telle que la règle la lit. */
export interface PastSession {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  /** Exercices proposés ce jour-là. Vide pour une séance antérieure à la règle, ou d'un programme. */
  readonly proposed: readonly string[];
  readonly done: readonly ExerciseSets[];
  /** Temps annoncé ce jour-là, `null` s'il n'a pas été demandé. */
  readonly minutes: number | null;
}

/** Dernière décision de l'utilisateur sur ses objectifs. */
export interface GoalsDecision {
  readonly date: string;
  /** Vrai s'il a répondu « Garder » ; faux s'il a changé ses objectifs. */
  readonly kept: boolean;
}

export interface RuleInput {
  readonly state: RuleState;
  readonly catalog: Catalog;
  readonly history: readonly PastSession[];
  /** Un exercice écarté jusqu'à ce jour inclus ne compte plus comme refusé. */
  readonly decision: GoalsDecision | null;
}

export interface ComposedExercise extends ExerciseSets {
  /** Muscle pour lequel l'exercice est proposé. */
  readonly muscle: Muscle;
}

export interface ComposedSession {
  /** Dans l'ordre où les faire. */
  readonly exercises: readonly ComposedExercise[];
  /** « S'il te reste du temps » : trois exercices au plus, le plus utile d'abord. */
  readonly extras: readonly string[];
  /** Muscles dont tous les exercices se reposent, parce qu'ils ont travaillé la veille. */
  readonly resting: readonly Muscle[];
}

// =============================================================================
// Lecture du passé
// =============================================================================

/**
 * Séances où quelque chose a été fait, jusqu'au jour `date` inclus, de la plus
 * ancienne à la plus récente. Les exercices absents du catalogue sont ignorés.
 */
export function readPast(
  history: readonly PastSession[],
  catalog: Catalog,
  date: string,
): PastSession[] {
  return history
    .filter((session) => session.date <= date)
    .map((session) => ({
      ...session,
      proposed: session.proposed.filter((id) => catalog.has(id)),
      done: session.done.filter(({ exercise_id, sets }) => sets > 0 && catalog.has(exercise_id)),
    }))
    .filter((session) => session.done.length > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Séries reçues par un muscle, comptées selon sa part dans chaque exercice. */
export function setsFor(muscle: string, done: readonly ExerciseSets[], catalog: Catalog): number {
  return done.reduce(
    (sum, { exercise_id, sets }) => sum + (catalog.get(exercise_id).muscles[muscle] ?? 0) * sets,
    0,
  );
}

/** Vrai pendant les 56 jours qui suivent « Garder mes objectifs ». */
export function isKeeping(decision: GoalsDecision | null, date: string): boolean {
  return decision !== null && decision.kept && daysBetween(decision.date, date) < KEEP_DAYS;
}

/** Exercices proposés plusieurs fois de suite sans être faits, depuis la dernière décision. */
export function refusedExercises(
  past: readonly PastSession[],
  decision: GoalsDecision | null,
): ReadonlySet<string> {
  const refusals = new Map<string, number>();
  for (const { date, proposed, done } of past) {
    if (decision !== null && date <= decision.date) continue;
    for (const id of proposed) refusals.set(id, (refusals.get(id) ?? 0) + 1);
    for (const { exercise_id } of done) refusals.set(exercise_id, 0);
  }
  return new Set([...refusals].filter(([, count]) => count >= REFUSALS).map(([id]) => id));
}

/**
 * Exercices possibles pour chaque muscle : ceux que l'utilisateur a choisis, et
 * ceux de ses dernières séances. Le plus fait récemment d'abord, puis l'ordre de
 * ses choix. Un muscle sans aucun exercice reçoit le plus courant.
 */
export function usualExercises(
  { state, catalog }: Pick<RuleInput, 'state' | 'catalog'>,
  past: readonly PastSession[],
): (muscle: Muscle) => readonly string[] {
  const times = new Map<string, number>();
  for (const { done } of past.slice(-RECENT_SESSIONS)) {
    for (const id of new Set(done.map((x) => x.exercise_id))) times.set(id, (times.get(id) ?? 0) + 1);
  }
  const known = [...new Set([...(state.favorite_exercise_ids ?? []), ...[...times.keys()].sort()])]
    .filter((id) => catalog.has(id))
    .sort((a, b) => (times.get(b) ?? 0) - (times.get(a) ?? 0));

  const cache = new Map<Muscle, readonly string[]>();
  return (muscle) => {
    let list = cache.get(muscle);
    if (list === undefined) {
      list = known.filter((id) => (catalog.get(id).muscles[muscle] ?? 0) >= 1);
      if (list.length === 0) list = EXERCISE_CHOICES[muscle].slice(0, 1).filter((id) => catalog.has(id));
      cache.set(muscle, list);
    }
    return list;
  };
}

// =============================================================================
// Le temps
// =============================================================================

/**
 * Temps prérempli : la médiane des 5 dernières réponses. Au départ, et pour les
 * séances où rien n'a été demandé, `starting` (la durée de l'estimation, calculée
 * seulement si elle sert). L'app ne devine rien d'après la durée des séances faites.
 */
export function usualMinutes(
  history: readonly PastSession[],
  starting: () => number | null,
): number {
  const answers = [...history]
    .filter(({ done }) => done.length > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map(({ minutes }) => minutes);
  // Trois réponses fictives au départ : une seule séance écourtée ne change rien.
  const last = [null, null, null, ...answers].slice(-ANSWERS);
  const first = last.includes(null) ? (starting() ?? DEFAULT_MINUTES) : 0;
  const sorted = last.map((m) => m ?? first).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

// =============================================================================
// La séance
// =============================================================================

/** Un exercice de la séance en construction. */
interface Slot {
  readonly exercise_id: string;
  readonly target: Target;
  sets: number;
}

/** Compose la séance du jour `date`, pour quelqu'un qui a `minutes` minutes. */
export function composeSession(input: RuleInput, date: string, minutes: number): ComposedSession {
  const { state, catalog, decision } = input;
  const targets = targetsOf(state);
  const past = readPast(input.history, catalog, date);
  const exercisesOf = usualExercises(input, past);
  const refused = new Set(refusedExercises(past, decision));
  if (isKeeping(decision, date)) {
    // Il vient de confirmer ses objectifs : aucun muscle ne devient facultatif.
    for (const { muscle } of targets) {
      const exercises = exercisesOf(muscle);
      if (exercises.every((id) => refused.has(id))) exercises.forEach((id) => refused.delete(id));
    }
  }
  const budget = TIME_MARGIN * minutes;

  // --- Où en est chaque muscle ----------------------------------------------
  const lastWeek = past.filter((s) => daysBetween(s.date, date) < WINDOW_DAYS);
  const sinceYesterday = past.filter((s) => daysBetween(s.date, date) <= 1);
  const total = (sessions: readonly PastSession[], muscle: string) =>
    sessions.reduce((sum, { done }) => sum + setsFor(muscle, done, catalog), 0);

  const received = new Map<Target, number>();
  const daysWithout = new Map<Target, number>();
  for (const target of targets) {
    received.set(target, total(lastWeek, target.muscle));
    // Jamais travaillé : on compte depuis la première séance.
    const worked = past.filter(({ done }) => setsFor(target.muscle, done, catalog) >= 1);
    const last = worked.at(-1) ?? past[0];
    daysWithout.set(target, last === undefined ? 0 : daysBetween(last.date, date));
  }
  const today = new Map<Target, number>(targets.map((target) => [target, 0]));

  const session: Slot[] = [];
  let time = 0;

  const setsNow = (t: Target) => received.get(t)! + today.get(t)!;
  /** Part du repère déjà remplie, séance en construction comprise. */
  const filled = (t: Target) => (setsNow(t) / t.mark) * (t.develop ? 1 : MAINTAIN_LEAN);
  const isForgotten = (t: Target) => daysWithout.get(t)! >= FORGOTTEN_DAYS && today.get(t)! < 1;
  /** Muscle entamé aujourd'hui : on lui donne un demi-repère avant de passer au suivant. */
  const isUnderway = (t: Target) =>
    session.some((slot) => slot.target === t) &&
    today.get(t)! < HALF_MARK * t.mark &&
    setsNow(t) < t.mark;
  const byPriority = (a: Target, b: Target): number =>
    Number(isForgotten(b)) - Number(isForgotten(a)) ||
    Number(isUnderway(b)) - Number(isUnderway(a)) ||
    filled(a) - filled(b) ||
    Number(b.develop) - Number(a.develop) ||
    daysWithout.get(b)! - daysWithout.get(a)! ||
    a.rank - b.rank;

  // --- Les exercices possibles ----------------------------------------------
  const isRested = (id: string) =>
    exercisePrimaires(catalog.get(id)).every((m) => total(sinceYesterday, m) < TIRED_SETS);
  const isPicked = (id: string) => session.some((slot) => slot.exercise_id === id);
  const maxExercises = (t: Target) => (t.develop ? EXERCISES_TO_DEVELOP : EXERCISES_TO_MAINTAIN);
  const hasRoom = (t: Target) =>
    session.filter((slot) => slot.target === t).length < maxExercises(t);
  const nextExercise = (t: Target): string | undefined =>
    hasRoom(t)
      ? exercisesOf(t.muscle).find((id) => isRested(id) && !refused.has(id) && !isPicked(id))
      : undefined;

  function addSets(slot: Slot, sets: number): void {
    const exercise = catalog.get(slot.exercise_id);
    slot.sets += sets;
    time += sets * minutesPerSet(exercise);
    for (const t of targets) today.set(t, today.get(t)! + sets * (exercise.muscles[t.muscle] ?? 0));
  }

  /** Ouvre un exercice, à 3 séries ou à 2 si le temps manque. Faux s'il ne tient pas. */
  function open(id: string, target: Target): boolean {
    const exercise = catalog.get(id);
    const fits = (sets: number) =>
      time + setupMinutes(exercise) + sets * minutesPerSet(exercise) <= budget;
    let sets = OPENING_SETS;
    while (sets >= MIN_SETS && !fits(sets)) sets--;
    if (sets < MIN_SETS) return false;
    const slot: Slot = { exercise_id: id, target, sets: 0 };
    session.push(slot);
    time += setupMinutes(exercise);
    addSets(slot, sets);
    return true;
  }

  // --- 1. Les muscles oubliés -------------------------------------------------
  const forgotten = targets
    .filter(isForgotten)
    .sort((a, b) => daysWithout.get(b)! - daysWithout.get(a)!);
  for (const target of forgotten) {
    // Un exercice ouvert pour le précédent a pu le servir aussi.
    const id = isForgotten(target) ? nextExercise(target) : undefined;
    if (id !== undefined) open(id, target);
  }

  // --- 2. La base et ses échanges -----------------------------------------------
  interface BaseExercise {
    readonly id: string;
    readonly target: Target;
    /** 1 pour le premier exercice du muscle dans la séance, 2 pour le second. */
    readonly turn: number;
    readonly usable: boolean;
  }
  let base: BaseExercise[] = [];
  let bestNeed = Infinity;
  for (const { done } of past.slice(-RECENT_SESSIONS).reverse()) {
    const turns = new Map<Target, number>();
    const exercises: BaseExercise[] = [];
    for (const id of new Set(done.map((x) => x.exercise_id))) {
      // Un exercice à plusieurs muscles principaux sert le moins rempli.
      const target = exercisePrimaires(catalog.get(id))
        .flatMap((m) => targets.find((t) => t.muscle === m) ?? [])
        .sort((a, b) => filled(a) - filled(b))[0];
      if (target === undefined) continue;
      const turn = (turns.get(target) ?? 0) + 1;
      turns.set(target, turn);
      const usable = isRested(id) && !refused.has(id) && turn <= maxExercises(target);
      exercises.push({ id, target, turn, usable });
    }
    if (exercises.length === 0) continue;
    // Ce qu'on ne peut pas reprendre compte comme déjà rempli deux fois.
    const need =
      exercises.reduce((sum, x) => sum + (x.usable ? filled(x.target) : 2), 0) / exercises.length;
    if (need < bestNeed - 1e-9) {
      bestNeed = need;
      base = exercises;
    }
  }
  base = base.filter((x) => x.usable && !isPicked(x.id) && hasRoom(x.target));

  const late = targets
    .filter((t) => !base.some((x) => x.target === t) && nextExercise(t) !== undefined)
    .map(filled)
    .sort((a, b) => a - b);
  for (const lateFilled of late) {
    const ahead = base.reduce<BaseExercise | null>(
      (best, x) => (best === null || filled(x.target) >= filled(best.target) ? x : best),
      null,
    );
    if (ahead !== null && filled(ahead.target) > lateFilled + HALF_MARK) {
      base = base.filter((x) => x !== ahead);
    }
  }
  base.sort((a, b) => a.turn - b.turn || byPriority(a.target, b.target));
  for (const { id, target } of base) open(id, target);

  // --- 3. Le reste du temps, série par série --------------------------------------
  const full = new Set<Target>();
  for (;;) {
    const target = targets.filter((t) => !full.has(t)).sort(byPriority)[0];
    if (target === undefined) break;
    const slot = session.find((x) => x.target === target && x.sets < MAX_SETS);
    if (slot !== undefined) {
      if (time + minutesPerSet(catalog.get(slot.exercise_id)) <= budget) addSets(slot, 1);
      else full.add(target);
      continue;
    }
    const id = nextExercise(target);
    if (id === undefined || !open(id, target)) full.add(target);
  }

  // --- S'il te reste du temps -------------------------------------------------------
  const extras: string[] = [];
  for (const { muscle } of [...targets].sort(byPriority)) {
    if (extras.length === MAX_EXTRAS) break;
    const id = exercisesOf(muscle).find((x) => !isPicked(x) && !extras.includes(x) && isRested(x));
    if (id !== undefined) extras.push(id);
  }

  return {
    exercises: orderSession(session, catalog).map(({ exercise_id, sets, target }) => ({
      exercise_id,
      sets,
      muscle: target.muscle,
    })),
    extras,
    resting: targets
      .filter(({ muscle }) => !exercisesOf(muscle).some(isRested))
      .map(({ muscle }) => muscle),
  };
}
