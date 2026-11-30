/**
 * **Une seule règle de progression : la double progression dans la fourchette de
 * l'exercice, série par série.**
 *
 * Conception : `Kotsh/recherche/14_progression_charge.md`.
 *
 * Les cibles partent de la **dernière séance réelle** de l'exercice, lue dans
 * l'historique ; rien d'autre n'est mémorisé. Elles se calculent à l'ouverture de
 * la séance. Une cible qui n'a pas été suivie n'a donc aucune suite.
 *   - au moins une série au HAUT et aucune sous le MILIEU → cran suivant
 *     (`stepsUp`) ;
 *   - aucune série au BAS → cran inférieur ;
 *   - sinon → même charge, une rep de plus à chaque série. La fatigue d'une série
 *     à l'autre est ainsi suivie sans être modélisée.
 * Après un changement de cran, les reps faites sont converties à la nouvelle
 * charge (`convertReps`). La Réserve n'entre pas dans le calcul.
 *
 * En séance, la charge ne monte jamais d'elle-même : la fatigue des séries
 * suivantes n'est pas encore connue. Elle baisse après une série sous le bas, et
 * une charge choisie par l'utilisateur est reportée (`nextSetTarget`).
 *
 * Les **crans** sont les charges déjà saisies sur l'exercice (ce que la machine
 * offre vraiment) ; au-delà de la plus lourde, on ajoute l'écart habituel entre
 * les charges connues proches, à défaut l'incrément du catalogue.
 *
 * Le Plafond ne sert qu'à la charge d'un exercice jamais fait.
 */

import type {
  Exercise,
  SessionFeedback,
  SetFeedback,
  RepRangeKey,
  SetPrescription,
  UserState,
} from './models';
import { ChargeType } from './models';
import {
  slopeFor,
  effectiveIncrement,
  effectiveLoadForE1rm,
  effectivePdcOnly,
  externalLoadFromE1rm,
  roundToIncrement,
  targetLoad,
} from './prescription';

// =============================================================================
// 1. Constantes
// =============================================================================

/**
 * Effort de référence des calculs internes (RPE 9, une rep en réserve). N'est
 * jamais affiché : il sert à estimer la charge d'un exercice jamais fait.
 */
export const INTERNAL_RPE = 9;

/**
 * Au poids du corps, au-delà de ce nombre de reps on cesse d'en viser une de
 * plus : l'écran invite (sans obliger) au lest ou à une variante plus dure.
 */
export const BODYWEIGHT_REPS_CAP = 30;

const EPS = 1e-6;

// =============================================================================
// 2. Familles d'exercices
// =============================================================================

/**
 * L'exercice progresse-t-il en reps seulement (aucune charge externe) ? Poids du
 * corps pur, ou exercice lestable que l'utilisateur fait au poids du corps : il
 * y reste tant qu'il n'a pas choisi d'ajouter du lest (#63, rappelé en #82).
 */
export function progressesByReps(state: UserState, exercise: Exercise): boolean {
  if (effectivePdcOnly(state, exercise)) return true;
  return exercise.charge === ChargeType.BODYWEIGHT;
}

/**
 * Charge = assistance (machine à dips ou tractions assistée) : le cran « plus
 * dur » est une charge PLUS FAIBLE.
 */
function isAssisted(exercise: Exercise): boolean {
  return exercise.charge === ChargeType.BODYWEIGHT_ASSISTED;
}

// =============================================================================
// 3. Fourchette de reps
// =============================================================================

export interface RepRange {
  readonly low: number;
  readonly high: number;
}

/** Milieu de la fourchette (arrondi au-dessus) : 8, 11 ou 13. */
export function rangeMiddle(range: RepRange): number {
  return Math.round((range.low + range.high) / 2);
}

function clampToRange(reps: number, range: RepRange): number {
  return Math.max(range.low, Math.min(range.high, reps));
}

/**
 * Les trois fourchettes (conv #82, doc 14 §6 ter). Largeurs progressives (4, 5,
 * 6) : plus les crans d'une machine sont gros par rapport à la charge, plus un
 * cran coûte de reps, plus la fourchette doit être large pour qu'on y retombe
 * après une montée. Jamais au-delà de 16 : le Plafond se mesure mal plus haut.
 */
export const REP_RANGES: Readonly<Record<RepRangeKey, RepRange>> = {
  heavy: { low: 6, high: 10 },
  medium: { low: 8, high: 13 },
  light: { low: 10, high: 16 },
};

/** Ordre de la plus étroite à la plus large. */
export const REP_RANGE_KEYS: readonly RepRangeKey[] = ['heavy', 'medium', 'light'];

/** « 8–13 » : fourchette telle qu'affichée. */
export function repRangeLabel(key: RepRangeKey): string {
  const r = REP_RANGES[key];
  return `${r.low}–${r.high}`;
}

/** Vrai si `v` est une clé de fourchette connue (lecture tolérante). */
export function isRepRangeKey(v: unknown): v is RepRangeKey {
  return v === 'heavy' || v === 'medium' || v === 'light';
}

/**
 * Fourchette conseillée par le catalogue : celle des trois dont le milieu est le
 * plus proche du milieu de `reps_hyp` (à égalité, la plus large).
 */
export function catalogRepRangeKey(exercise: Exercise): RepRangeKey {
  const [a, b] = exercise.reps_hyp;
  const mid = (a + b) / 2;
  let best: RepRangeKey = 'light';
  let bestDist = Infinity;
  for (const key of REP_RANGE_KEYS) {
    const r = REP_RANGES[key];
    const dist = Math.abs((r.low + r.high) / 2 - mid);
    if (dist <= bestDist) {
      best = key;
      bestDist = dist;
    }
  }
  return best;
}

/** Fourchette en vigueur : le choix de l'utilisateur, sinon celle conseillée. */
export function repRangeKeyOf(state: UserState | null, exercise: Exercise): RepRangeKey {
  const chosen = state?.rep_ranges[exercise.id];
  return chosen !== undefined && isRepRangeKey(chosen) ? chosen : catalogRepRangeKey(exercise);
}

/** Fourchette de reps en vigueur pour cet exercice. */
export function repRangeOf(state: UserState | null, exercise: Exercise): RepRange {
  return REP_RANGES[repRangeKeyOf(state, exercise)];
}

// =============================================================================
// 4. Historique : dernière séance et charges connues
// =============================================================================

/** Séries valides (au moins une rep) de cet exercice dans une séance. */
function setsOf(session: SessionFeedback, exerciseId: string): SetFeedback[] {
  return session.sets.filter((s) => s.exercise_id === exerciseId && s.reps_done > 0);
}

/** Séances de l'historique contenant l'exercice, de la plus récente à la plus ancienne. */
function sessionsWith(
  history: readonly SessionFeedback[],
  exerciseId: string,
): SessionFeedback[] {
  return history
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => setsOf(s, exerciseId).length > 0)
    .sort((a, b) =>
      a.s.seance_date === b.s.seance_date
        ? b.i - a.i
        : a.s.seance_date < b.s.seance_date
          ? 1
          : -1,
    )
    .map(({ s }) => s);
}

/**
 * Séries de la dernière séance de l'exercice, ou `null` s'il n'a jamais été
 * fait. Séance du programme ou séance libre : aucune différence.
 */
export function lastSessionSets(
  history: readonly SessionFeedback[],
  exerciseId: string,
): SetFeedback[] | null {
  const last = sessionsWith(history, exerciseId)[0];
  return last === undefined ? null : setsOf(last, exerciseId);
}

/** Charges déjà saisies sur l'exercice, triées, sans doublon. */
export function knownLoads(
  history: readonly SessionFeedback[],
  exerciseId: string,
  extra: readonly number[] = [],
): number[] {
  const all: number[] = [...extra];
  for (const s of history) for (const f of setsOf(s, exerciseId)) all.push(f.load_kg);
  const sorted = all.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) if (out.length === 0 || v - out[out.length - 1]! > EPS) out.push(v);
  return out;
}

// =============================================================================
// 5. Crans
// =============================================================================

/** Seules les charges proches comptent pour estimer le cran (± 25 %). */
const NEARBY_RATIO = 0.25;

/**
 * Cran habituel de la machine autour de `load` : le plus grand écart entre deux
 * charges connues proches. Le plus grand, parce qu'un cran intermédiaire qui
 * existe aurait été utilisé avant de sauter au-dessus (raisonnement d'Azur,
 * conv #82) ; une charge isolée (54 kg sur une pile 52 / 59 / 66) ne doit pas
 * faire inventer un 64. À défaut : l'incrément du catalogue.
 */
export function usualStep(known: readonly number[], load: number, inc: number): number {
  const near = known.filter((v) => Math.abs(v - load) <= load * NEARBY_RATIO + EPS);
  let gap = 0;
  for (let i = 1; i < near.length; i++) gap = Math.max(gap, near[i]! - near[i - 1]!);
  if (gap > EPS) return gap;
  return inc > 0 ? inc : 1;
}

/** Charge connue juste au-dessus de `load`, sinon `load` + cran habituel. */
export function nextLoadUp(known: readonly number[], load: number, inc: number): number {
  const above = known.find((v) => v > load + EPS);
  if (above !== undefined) return above;
  return round2(load + usualStep(known, load, inc));
}

/** Charge connue juste en dessous de `load`, sinon `load` − cran habituel (≥ 0). */
export function nextLoadDown(known: readonly number[], load: number, inc: number): number {
  for (let i = known.length - 1; i >= 0; i--) {
    if (known[i]! < load - EPS) return known[i]!;
  }
  return Math.max(0, round2(load - usualStep(known, load, inc)));
}

/** Cran plus dur (plus lourd ; moins d'assistance pour un exercice assisté). */
function harder(exercise: Exercise, known: readonly number[], load: number, inc: number): number {
  return isAssisted(exercise) ? nextLoadDown(known, load, inc) : nextLoadUp(known, load, inc);
}

/** Cran plus facile. */
function easier(exercise: Exercise, known: readonly number[], load: number, inc: number): number {
  return isAssisted(exercise) ? nextLoadUp(known, load, inc) : nextLoadDown(known, load, inc);
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

// =============================================================================
// 6. Reps équivalentes à une autre charge
// =============================================================================

/**
 * Reps attendues à `toLoad` quand on en a fait `reps` à `fromLoad`, à Réserve
 * égale, bornées à la fourchette. C'est la relation reps–charge du Plafond
 * (`slopeFor`), appliquée à la série elle-même et non au Plafond lissé : elle
 * garde la fatigue propre à chaque série. Sur l'export d'Azur du 30/11, elle se
 * trompe de 1,9 rep après une montée d'une séance à l'autre, contre 2,6 depuis le
 * Plafond et 3,1 en repartant du bas.
 */
export function convertReps(
  exercise: Exercise,
  reps: number,
  fromLoad: number,
  toLoad: number,
  bodyweightKg: number,
  range: RepRange,
): number {
  const from = effectiveLoadForE1rm(fromLoad, exercise, bodyweightKg);
  const to = effectiveLoadForE1rm(toLoad, exercise, bodyweightKg);
  if (!(to > 0)) return range.high;
  const k = slopeFor(exercise);
  return clampToRange(Math.round(((1 + k * reps) * (from / to) - 1) / k), range);
}

// =============================================================================
// 7. Prescription d'une séance
// =============================================================================

export interface ProgressionTarget {
  readonly load_kg: number;
  readonly reps: number;
}

/** Charge tenue lors d'une séance et reps des séries faites à cette charge. */
export interface SessionReference {
  readonly load_kg: number;
  /** De la plus haute à la plus basse, jamais vide. */
  readonly reps: readonly number[];
}

/** Vrai si `a` est plus dur que `b` (moins d'assistance, pour un exercice assisté). */
function isHarder(exercise: Exercise, a: number, b: number): boolean {
  return isAssisted(exercise) ? a < b - EPS : a > b + EPS;
}

function sameLoad(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS;
}

/**
 * Référence d'une séance : la charge la plus dure à laquelle une série a atteint
 * le bas de la fourchette (à défaut, la plus dure utilisée). Une charge plus dure
 * essayée sur une seule série, entre deux séries plus légères, ne compte pas :
 * l'utilisateur en est revenu.
 */
export function referenceOf(
  exercise: Exercise,
  sets: readonly SetFeedback[],
  range: RepRange,
): SessionReference | null {
  if (sets.length === 0) return null;
  const inRange = sets.filter((s) => s.reps_done >= range.low);
  const pool = inRange.length > 0 ? inRange : sets;
  const load = pool.reduce(
    (acc, s) => (isHarder(exercise, s.load_kg, acc) ? s.load_kg : acc),
    pool[0]!.load_kg,
  );

  const at = sets.flatMap((s, i) => (sameLoad(s.load_kg, load) ? [i] : []));
  const before = sets[at[0]! - 1];
  const after = sets[at[0]! + 1];
  const abandoned =
    at.length === 1 &&
    before !== undefined &&
    after !== undefined &&
    isHarder(exercise, load, before.load_kg) &&
    isHarder(exercise, load, after.load_kg);
  if (abandoned) {
    const others = sets.filter((_, i) => i !== at[0]);
    if (others.some((s) => s.reps_done >= range.low)) return referenceOf(exercise, others, range);
  }

  return { load_kg: load, reps: at.map((i) => sets[i]!.reps_done).sort((a, b) => b - a) };
}

/**
 * Cette séance mérite-t-elle le cran suivant ? Oui si, à la charge de référence,
 * au moins une série a atteint le haut de la fourchette et si, à partir de la
 * première série à cette charge, aucune n'est passée sous le milieu ni à une
 * charge plus légère. Il en faut au moins deux, sauf si l'exercice n'en a eu
 * qu'une : une seule bonne série ne dit rien de la fatigue. Les séries plus
 * légères du début (montée en charge) ne comptent pas.
 */
export function stepsUp(
  exercise: Exercise,
  sets: readonly SetFeedback[],
  range: RepRange,
): boolean {
  const ref = referenceOf(exercise, sets, range);
  if (ref === null || ref.reps[0]! < range.high) return false;
  const held = sets.slice(sets.findIndex((s) => sameLoad(s.load_kg, ref.load_kg)));
  if (held.length < 2 && sets.length > 1) return false;
  const middle = rangeMiddle(range);
  return held.every(
    (s) => !isHarder(exercise, ref.load_kg, s.load_kg) && s.reps_done >= middle,
  );
}

export interface SessionTargetsArgs {
  readonly state: UserState;
  readonly exercise: Exercise;
  /** Plafond (charge totale), utile seulement pour un exercice jamais fait. */
  readonly e1rmTotal: number;
  /** Nombre de séries prévues. */
  readonly nSets: number;
}

/**
 * Charge et reps de chaque série de la prochaine séance, de la plus haute à la
 * plus basse. Les séries ajoutées depuis la dernière fois reprennent la cible de
 * la dernière.
 */
export function sessionTargets(args: SessionTargetsArgs): ProgressionTarget[] {
  const { state, exercise, e1rmTotal, nSets } = args;
  const range = repRangeOf(state, exercise);
  const bw = state.profile.bodyweight_kg;
  const last = lastSessionSets(state.history, exercise.id);

  /** Une cible par série, d'après les reps faites (de la plus haute à la plus basse). */
  const perSet = (
    load_kg: number,
    done: readonly number[],
    next: (reps: number) => number,
  ): ProgressionTarget[] =>
    Array.from({ length: nSets }, (_, i) => ({
      load_kg,
      reps: next(done[Math.min(i, done.length - 1)]!),
    }));

  // Poids du corps : seules les reps progressent.
  if (progressesByReps(state, exercise)) {
    if (last === null) {
      return perSet(0, [firstBodyweightReps(state, exercise, e1rmTotal, range)], (r) => r);
    }
    const done = last.map((s) => s.reps_done).sort((a, b) => b - a);
    return perSet(0, done, (r) => Math.min(BODYWEIGHT_REPS_CAP, r + 1));
  }

  const inc = effectiveIncrement(state, exercise);
  const ref = last === null ? null : referenceOf(exercise, last, range);

  if (last === null || ref === null) {
    // Exercice jamais fait : charge estimée depuis le Plafond, au milieu de la fourchette.
    const reps = rangeMiddle(range);
    const total = targetLoad(e1rmTotal, reps, INTERNAL_RPE, slopeFor(exercise));
    const load = Math.max(0, roundToIncrement(externalLoadFromE1rm(total, exercise, bw), inc));
    return perSet(load, [reps], (r) => r);
  }

  const known = knownLoads(state.history, exercise.id);
  let load = ref.load_kg;
  if (stepsUp(exercise, last, range)) load = harder(exercise, known, load, inc);
  else if (ref.reps[0]! < range.low) load = easier(exercise, known, load, inc);
  return sameLoad(load, ref.load_kg)
    ? perSet(load, ref.reps, (r) => clampToRange(r + 1, range))
    : perSet(load, ref.reps, (r) => convertReps(exercise, r, ref.load_kg, load, bw, range));
}

/**
 * Reps de départ d'un exercice au poids du corps jamais fait : depuis un Plafond
 * réellement mesuré si l'exercice a été fait lesté avant, sinon le bas de la
 * fourchette.
 */
function firstBodyweightReps(
  state: UserState,
  exercise: Exercise,
  e1rmTotal: number,
  range: RepRange,
): number {
  const bw = state.profile.bodyweight_kg;
  if (state.e1rm[exercise.id] === undefined || !(bw > 0)) return range.low;
  const ratio = e1rmTotal / bw;
  if (ratio <= 1) return range.low;
  const reps = Math.round((ratio - 1) / slopeFor(exercise) - (10 - INTERNAL_RPE));
  return Math.max(1, Math.min(BODYWEIGHT_REPS_CAP, reps));
}

// =============================================================================
// 7 bis. Fourchette trop étroite pour les crans : proposition de changement
// =============================================================================

/** Une montée d'un cran, et les reps de la première série à la nouvelle charge. */
export interface RangeAttempt {
  /** Charge et meilleures reps avant de monter. */
  readonly fromLoad: number;
  readonly fromReps: number;
  readonly toLoad: number;
  readonly toReps: number;
}

/**
 * La montée d'un cran tentée dans une séance, ou `null` : soit dès la première
 * série, après une séance qui la méritait (`previous`), soit en cours de séance
 * par choix de l'utilisateur, juste après une série au haut de la fourchette.
 * Seule la première série à la nouvelle charge compte : les reps perdues ensuite
 * disent la fatigue, pas la taille du cran.
 */
export function rangeAttemptIn(
  exercise: Exercise,
  sets: readonly SetFeedback[],
  previous: readonly SetFeedback[] | null,
  range: RepRange,
): RangeAttempt | null {
  const first = sets[0];
  if (first !== undefined && previous !== null && stepsUp(exercise, previous, range)) {
    const ref = referenceOf(exercise, previous, range)!;
    if (isHarder(exercise, first.load_kg, ref.load_kg)) {
      return {
        fromLoad: ref.load_kg,
        fromReps: ref.reps[0]!,
        toLoad: first.load_kg,
        toReps: first.reps_done,
      };
    }
  }
  for (let i = 1; i < sets.length; i++) {
    const a = sets[i - 1]!;
    const b = sets[i]!;
    if (a.reps_done >= range.high && isHarder(exercise, b.load_kg, a.load_kg)) {
      return { fromLoad: a.load_kg, fromReps: a.reps_done, toLoad: b.load_kg, toReps: b.reps_done };
    }
  }
  return null;
}

/** Nombre de montées ratées de suite avant de proposer. */
export const RANGE_TRAP_ATTEMPTS = 2;

export interface RepRangeSuggestion {
  readonly exercise_id: string;
  readonly from: RepRangeKey;
  readonly to: RepRangeKey;
  /** La dernière montée ratée, pour l'expliquer. */
  readonly trap: RangeAttempt;
}

/**
 * Faut-il proposer une fourchette plus large pour cet exercice ? Oui quand les
 * deux dernières montées tentées sont tombées sous le bas, la dernière dans la
 * séance la plus récente (le problème vient d'être constaté). Les séances entre
 * deux montées ne comptent pas : après un échec, il en faut au moins une pour
 * mériter de remonter. Rien si l'utilisateur a déjà choisi sa fourchette (même
 * « garder » coupe les propositions) ou si elle est déjà la plus large.
 */
export function repRangeSuggestion(state: UserState, exercise: Exercise): RepRangeSuggestion | null {
  if (progressesByReps(state, exercise)) return null;
  if (state.rep_ranges[exercise.id] !== undefined) return null;
  const from = repRangeKeyOf(state, exercise);
  const idx = REP_RANGE_KEYS.indexOf(from);
  if (idx < 0 || idx >= REP_RANGE_KEYS.length - 1) return null;
  const range = REP_RANGES[from];
  const sessions = sessionsWith(state.history, exercise.id).map((s) => setsOf(s, exercise.id));

  const failed: RangeAttempt[] = [];
  for (let i = 0; i < sessions.length && failed.length < RANGE_TRAP_ATTEMPTS; i++) {
    const attempt = rangeAttemptIn(exercise, sessions[i]!, sessions[i + 1] ?? null, range);
    if (attempt === null) {
      if (i === 0) return null;
      continue;
    }
    if (attempt.toReps >= range.low) return null;
    failed.push(attempt);
  }
  if (failed.length < RANGE_TRAP_ATTEMPTS) return null;
  return { exercise_id: exercise.id, from, to: REP_RANGE_KEYS[idx + 1]!, trap: failed[0]! };
}

// =============================================================================
// 8. En séance : ce qu'une série change pour les suivantes
// =============================================================================

/**
 * Charge des séries suivantes après une série faite à `load_kg` pour `reps` reps,
 * et reps à viser **si cette charge n'est pas celle qu'elles portaient déjà**
 * (sinon leurs reps ne bougent pas : la fatigue y est déjà comptée).
 *   - série sous le bas → cran inférieur, reps converties à la nouvelle charge ;
 *   - sinon → la charge de la série, pour autant de reps. Elle ne diffère de la
 *     charge prévue que si l'utilisateur l'a changée. Répéter les reps qu'il vient
 *     de faire est la prévision la plus juste (0,8 rep d'erreur sur l'export
 *     d'Azur du 30/11).
 * `null` = ne rien changer (poids du corps).
 */
export function nextSetTarget(args: {
  readonly state: UserState;
  readonly exercise: Exercise;
  readonly load_kg: number;
  readonly reps: number;
  /** Charges déjà saisies dans la séance en cours (elles comptent comme connues). */
  readonly sessionLoads?: readonly number[];
}): ProgressionTarget | null {
  const { state, exercise, load_kg, reps } = args;
  if (progressesByReps(state, exercise)) return null;
  const range = repRangeOf(state, exercise);
  if (reps >= range.low) return { load_kg, reps: clampToRange(reps, range) };
  const inc = effectiveIncrement(state, exercise);
  const known = knownLoads(state.history, exercise.id, [...(args.sessionLoads ?? []), load_kg]);
  const load = easier(exercise, known, load_kg, inc);
  const bw = state.profile.bodyweight_kg;
  return { load_kg: load, reps: convertReps(exercise, reps, load_kg, load, bw, range) };
}

// =============================================================================
// 9. Construction des SetPrescription
// =============================================================================

/**
 * Prescription de chaque série de cet exercice. `e1rmTotal` : Plafond en charge
 * totale (poids du corps inclus pour un exercice lesté), mesuré ou estimé.
 */
export function buildPrescriptions(
  state: UserState,
  exercise: Exercise,
  e1rmTotal: number,
  nSets: number,
): SetPrescription[] {
  return sessionTargets({ state, exercise, e1rmTotal, nSets }).map((target) => ({
    exercise_id: exercise.id,
    reps: target.reps,
    load_kg: target.load_kg,
    rpe_target: INTERNAL_RPE,
    rest_s: exercise.repos_s,
  }));
}
