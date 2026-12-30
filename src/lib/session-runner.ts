/**
 * Sélecteurs et helpers purs pour l'exécution d'une séance.
 *
 * Tout est pur : prend `SessionPlan` + saisie locale, retourne du dérivé.
 */

import type {
  Exercise,
  SessionFeedback,
  SessionItem,
  SessionPlan,
  SetFeedback,
  UserState,
} from '@/engine/models';
import {
  firstDayNext,
  isNewExercise,
  nextSetTarget,
  progressesByReps,
  type FirstDayNext,
} from '@/engine/progression';
import type { SessionDraft } from '@/db/schema';

// =============================================================================
// Formats d'affichage UI
// =============================================================================

/**
 * Formate un temps de repos en secondes vers une chaîne lisible :
 * - < 60 s   → `45 s`
 * - 60 s     → `1 min`
 * - multiple → `2 min`
 * - sinon    → `1 min 30 s`
 */
export function formatRest(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  if (s === 0) return `${m} min`;
  // Pas de « s » après les secondes en format composite : « 1 min 30 »
  // est déjà clair et le « s » orphelin passait à la ligne. Le « s » reste sur
  // le format secondes seules (« 45 s ») où il lève l'ambiguïté.
  return `${m} min ${s}`;
}

// =============================================================================
// État local UI : saisie set par set
// =============================================================================

/**
 * Réserve enregistrée quand on n'a pas touché au curseur : « 4+ », que le Plafond
 * ignore. À l'écran, elle reste inconnue (`rpe: null`, « ? »).
 */
export const DEFAULT_RPE = 6;

export interface SetEntry {
  /**
   * `null` = champ vidé par l'utilisateur (input vide affiché tel quel).
   * Permet d'éviter le default à 0 qui force des "07"/"08" quand on reprend
   * la saisie. La coche est bloquée tant que c'est `null`.
   *
   * Le premier jour d'un exercice, `reps` est vide au départ : un nombre écrit
   * deviendrait la consigne.
   */
  readonly reps: number | null;
  /** Idem `reps` : `null` = à choisir. 0 reste une valeur valide (poids du corps). */
  readonly load_kg: number | null;
  /** Réserve perçue (RPE interne) ; `null` = curseur jamais touché. */
  readonly rpe: number | null;
  /** L'user a marqué cette série comme "faite" (= elle ira au feedback). */
  readonly done: boolean;
  /**
   * Qui a écrit cette charge : `true`, l'app en cours de séance ; `false`, la
   * personne, et l'app n'y touche plus ; absent, la prescription d'origine.
   */
  readonly loadAuto?: boolean;
  /** Même rôle que `loadAuto`, pour les reps à viser. */
  readonly repsAuto?: boolean;
}

export type SessionEntries = ReadonlyArray<ReadonlyArray<SetEntry>>;

/** Saisies de départ d'un exercice : ses consignes, rien de coché, Réserve inconnue. */
export function entriesForItem(item: SessionItem): SetEntry[] {
  return item.sets.map((s) => ({ reps: s.reps, load_kg: s.load_kg, rpe: null, done: false }));
}

/** Saisies de départ d'une séance (par exercice, par série). */
export function initEntries(plan: SessionPlan): SessionEntries {
  return plan.items.map(entriesForItem);
}

export function updateSetEntry(
  entries: SessionEntries,
  itemIdx: number,
  setIdx: number,
  patch: Partial<SetEntry>,
): SessionEntries {
  // Une édition explicite de la charge ou des reps (sans flag explicite) est
  // forcément le fait de l'user → on coupe le pilotage algo de cette valeur.
  const effectivePatch: Partial<SetEntry> = {
    ...('load_kg' in patch ? { loadAuto: false } : {}),
    ...('reps' in patch ? { repsAuto: false } : {}),
    ...patch,
  };
  return entries.map((sets, i) => {
    if (i !== itemIdx) return sets;
    return sets.map((s, j) => (j === setIdx ? { ...s, ...effectivePatch } : s));
  });
}

/** Index de la dernière série cochée, ou −1. */
function lastDoneIndex(row: ReadonlyArray<SetEntry>): number {
  return row.reduce((last, e, j) => (e.done ? j : last), -1);
}

/** Ce que les séries faites aujourd'hui disent de la suivante ; `null` : rien encore, ou pas de charge. */
export function firstDayResult(
  row: ReadonlyArray<SetEntry>,
  state: UserState,
  exercise: Exercise,
): FirstDayNext | null {
  if (progressesByReps(state, exercise)) return null;
  const sets = row.flatMap(({ done, reps, load_kg, rpe }) =>
    done && reps !== null && reps > 0 && load_kg !== null
      ? [{ reps, load_kg, rpe: rpe ?? DEFAULT_RPE }]
      : [],
  );
  return sets.length === 0 ? null : firstDayNext({ state, exercise, sets });
}

/**
 * Le premier jour d'un exercice, quand une série vient d'être cochée ou décochée :
 * les séries suivantes prennent la charge calculée (une suggestion ne vaut que
 * pour la prochaine, les autres restent vides), jamais de reps. Tout se redéduit
 * des séries faites. Une valeur saisie à la main ne bouge pas. Aucune mutation.
 */
export function applyFirstDayToUpcomingSets(args: {
  entries: SessionEntries;
  itemIdx: number;
  state: UserState;
  exercise: Exercise;
}): SessionEntries {
  const { entries, itemIdx, state, exercise } = args;
  const row = entries[itemIdx] ?? [];
  const next = firstDayResult(row, state, exercise);
  const last = lastDoneIndex(row);
  const bodyweight = progressesByReps(state, exercise);
  return entries.map((sets, i) => {
    if (i !== itemIdx) return sets;
    return sets.map((s, j) => {
      if (j <= last || s.done) return s;
      const known = next !== null && (!next.suggestion || j === last + 1);
      const load = bodyweight ? 0 : known ? next.load_kg : null;
      return {
        ...s,
        ...(s.loadAuto === false ? {} : { load_kg: load, loadAuto: true }),
        ...(s.repsAuto === false ? {} : { reps: null }),
      };
    });
  });
}

/**
 * La règle de progression appliquée **série après série**, pour un exercice déjà
 * fait (le premier jour a la sienne : `applyFirstDayToUpcomingSets`).
 *
 * Après la série `fromSetIdx` :
 *  - sous le bas → cran inférieur, reps converties à la nouvelle charge ;
 *  - sinon → la charge de la série faite. Si l'utilisateur l'avait changée, les
 *    suivantes la prennent, avec les reps qu'il vient de faire ;
 *  - à la charge prévue, jamais plus de reps que la série qu'on vient de faire.
 * Au poids du corps, rien ne change.
 *
 * Seules bougent les séries suivantes, non cochées ; une charge ou des reps
 * saisies à la main ne sont jamais remplacées. Aucune mutation.
 */
export function applyProgressionToUpcomingSets(args: {
  entries: SessionEntries;
  plan: SessionPlan;
  itemIdx: number;
  fromSetIdx: number;
  state: UserState;
  exercise: Exercise;
}): SessionEntries {
  const { entries, plan, itemIdx, fromSetIdx, state, exercise } = args;
  const item = plan.items[itemIdx];
  if (item === undefined) return entries;
  const row = entries[itemIdx] ?? [];
  const src = row[fromSetIdx];
  if (src === undefined || !src.done) return entries;
  if (src.load_kg === null || src.reps === null || src.reps <= 0) return entries;
  const sessionLoads = row.flatMap((e) => (e.done && e.load_kg !== null ? [e.load_kg] : []));
  const target = nextSetTarget({
    state,
    exercise,
    load_kg: src.load_kg,
    reps: src.reps,
    sessionLoads,
  });
  if (target === null) return entries;

  let changed = false;
  const next = entries.map((sets, i) => {
    if (i !== itemIdx) return sets;
    return sets.map((s, j) => {
      if (j <= fromSetIdx || s.done) return s;
      if (s.loadAuto === false && s.load_kg !== target.load_kg) return s;
      const planned = item.sets[j];
      // La charge ne change pas : la fatigue est déjà dans le plan, on n'en demande pas plus.
      const ceiling =
        planned?.load_kg === target.load_kg ? planned.reps : s.load_kg === target.load_kg ? s.reps : null;
      const reps = s.repsAuto === false && s.reps !== null ? s.reps : Math.min(target.reps, ceiling ?? target.reps);
      if (s.load_kg === target.load_kg && s.reps === reps) return s;
      changed = true;
      return {
        ...s,
        ...(s.load_kg === target.load_kg ? {} : { load_kg: target.load_kg, loadAuto: true }),
        ...(s.reps === reps ? {} : { reps, repsAuto: true }),
      };
    });
  });
  return changed ? next : entries;
}

/**
 * Ajoute une série à l'exercice `itemIdx` de la séance en
 * cours (plan et saisie s'allongent ensemble, sinon les indices se décalent).
 *
 * Elle copie la dernière série si celle-ci n'est pas faite ; sinon elle part de la
 * cible prévue, et suit la même règle que les autres.
 *
 * Pas de retrait : une série non cochée ne compte pas. Aucune mutation.
 * `null` si l'exercice n'existe pas ou n'a aucune série.
 */
export function appendSetToItem(args: {
  plan: SessionPlan;
  entries: SessionEntries;
  itemIdx: number;
  state: UserState;
  exercise: Exercise | null;
}): { plan: SessionPlan; entries: SessionEntries } | null {
  const { plan, entries, itemIdx, state, exercise } = args;
  const item = plan.items[itemIdx];
  const lastPlan = item?.sets[item.sets.length - 1];
  if (item === undefined || lastPlan === undefined) return null;
  const row = entries[itemIdx] ?? [];
  const last = row[row.length - 1];
  const isNew = exercise !== null && isNewExercise(state, exercise.id);

  const added: SetEntry =
    last !== undefined && !last.done && !isNew
      ? { ...last, rpe: null }
      : { reps: lastPlan.reps, load_kg: lastPlan.load_kg, rpe: null, done: false };

  const nextPlan: SessionPlan = {
    ...plan,
    items: plan.items.map((it, i) =>
      i === itemIdx ? { ...it, sets: [...it.sets, { ...lastPlan }] } : it,
    ),
  };
  let nextEntries: SessionEntries = plan.items.map((_, i) => {
    const r = entries[i] ?? [];
    return i === itemIdx ? [...r, added] : r;
  });

  const lastDone = lastDoneIndex(row);
  if (exercise !== null && isNew) {
    nextEntries = applyFirstDayToUpcomingSets({ entries: nextEntries, itemIdx, state, exercise });
  } else if (exercise !== null && lastDone >= 0) {
    nextEntries = applyProgressionToUpcomingSets({
      entries: nextEntries,
      plan: nextPlan,
      itemIdx,
      fromSetIdx: lastDone,
      state,
      exercise,
    });
  }
  return { plan: nextPlan, entries: nextEntries };
}

/**
 * La carte d'un exercice est-elle repliée ? Le choix de l'utilisateur prime ;
 * sinon, seul un exercice commencé et pas fini est ouvert. Tout est donc replié
 * au début de la séance, et une séance reprise rouvre l'exercice en cours.
 */
export function isExerciseCollapsed(
  override: boolean | undefined,
  sets: ReadonlyArray<SetEntry>,
): boolean {
  if (override !== undefined) return override;
  const doneCount = sets.filter((s) => s.done).length;
  return doneCount === 0 || doneCount === sets.length;
}

// =============================================================================
// Séance en cours, enregistrée en base (`SessionRow.in_progress`)
// =============================================================================

/** L'état à enregistrer : tout ce qui est à l'écran. */
export function toSessionDraft(
  plan: SessionPlan,
  entries: SessionEntries,
  collapsed: Readonly<Record<string, boolean>>,
): SessionDraft {
  return {
    exercises: plan.items.map((item, i) => ({
      exercise_id: item.exercise_id,
      sets: entries[i] ?? [],
    })),
    collapsed,
  };
}

/**
 * Les saisies d'une séance reprise, à la forme de son plan. Chaque exercice
 * retrouve ses séries par son identifiant ; une série que l'enregistrement n'a
 * pas (app arrêtée pendant un ajout) prend la cible du plan, non cochée.
 */
export function entriesFromDraft(plan: SessionPlan, draft: SessionDraft): SessionEntries {
  const left = [...draft.exercises];
  return plan.items.map((item) => {
    const at = left.findIndex((e) => e.exercise_id === item.exercise_id);
    const saved = at < 0 ? [] : left.splice(at, 1)[0]!.sets;
    return entriesForItem(item).map((s, j) => saved[j] ?? s);
  });
}

/** Nombre de séries marquées "done", tous exos confondus. */
export function countDoneSets(entries: SessionEntries): number {
  let n = 0;
  for (const sets of entries) for (const s of sets) if (s.done) n++;
  return n;
}

/** Nombre total de séries planifiées. */
export function countPlannedSets(entries: SessionEntries): number {
  return entries.reduce((acc, sets) => acc + sets.length, 0);
}

// =============================================================================
// Construction du SessionFeedback à envoyer au moteur
// =============================================================================

/**
 * Construit le `SessionFeedback` à passer à `recordFeedbackAndCommit`.
 *
 * Ne garde que les séries marquées `done`. Si une série a 0 reps elle est
 * exclue (équivaut à un "skip"). Au moins 1 set doit être présent pour que
 * le feedback ait un sens — sinon retourne `null`.
 */
export function buildSessionFeedback(
  plan: SessionPlan,
  entries: SessionEntries,
): SessionFeedback | null {
  const sets: SetFeedback[] = [];
  plan.items.forEach((item, i) => {
    const entry = entries[i];
    if (entry === undefined) return;
    for (const s of entry) {
      if (!s.done) continue;
      if (s.reps === null || s.reps <= 0) continue;
      if (s.load_kg === null) continue;
      sets.push({
        exercise_id: item.exercise_id,
        reps_done: s.reps,
        load_kg: s.load_kg,
        rpe_perceived: s.rpe ?? DEFAULT_RPE,
      });
    }
  });
  if (sets.length === 0) return null;
  return {
    seance_date: plan.seance_date,
    week_in_cycle: plan.week_in_cycle,
    cycle_index: plan.cycle_index,
    rpe_target: plan.rpe_target,
    sets,
    label: plan.label,
    custom_name: plan.custom_name ?? null,
    ...(plan.proposed === undefined ? {} : { proposed: plan.proposed }),
    ...(plan.minutes === undefined ? {} : { minutes: plan.minutes }),
  };
}
