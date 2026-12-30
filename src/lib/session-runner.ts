/**
 * Sélecteurs et helpers purs pour l'exécution d'une séance.
 *
 * Tout est pur : prend `SessionPlan` + saisie locale, retourne du dérivé.
 */

import type {
  Exercise,
  SessionFeedback,
  SessionPlan,
  SetFeedback,
  UserState,
} from '@/engine/models';
import type { Catalog } from '@/engine/catalog';
import {
  effectiveLoadForE1rm,
  externalLoadFromE1rm,
  slopeFor,
  roundToIncrement,
  targetLoad,
} from '@/engine/prescription';
import {
  aggregateE1rmWeighted,
  RPE_RESERVE_FLOOR,
} from '@/engine/feedback';
import { nextSetTarget } from '@/engine/progression';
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
 * Réserve présélectionnée par défaut à **« 4+ »** (RPE 6, le
 * plancher de l'échelle). Chaque série démarre « facile » et l'utilisateur ne
 * fait que glisser vers plus d'effort — plus motivant et plus rapide que de
 * partir d'un état vide qu'il fallait toucher pour valider. Remplace l'ancien
 * `rpe = null` (biais d'ancrage) : la réserve n'étant pas une mesure
 * de précision comme la charge, un défaut assumé sert mieux l'UX.
 */
export const DEFAULT_RPE = 6;

export interface SetEntry {
  /**
   * `null` = champ vidé par l'utilisateur (input vide affiché tel quel).
   * Permet d'éviter le default à 0 qui force des "07"/"08" quand on reprend
   * la saisie. La coche est bloquée tant que c'est `null`.
   *
   * En mode calibration (1re séance d'un exo), `reps` est `null` dès l'init
   * pour ne pas biaiser le user — il doit aller chercher un vrai effort.
   */
  readonly reps: number | null;
  /** Idem `reps` : `null` = champ vidé. 0 reste une valeur valide (poids du corps). */
  readonly load_kg: number | null;
  /**
   * Réserve perçue (RPE interne). Bloc I — présélectionnée à
   * `DEFAULT_RPE` (« 4+ ») à l'init, plus `null`. Reste `number | null` pour
   * tolérer d'anciennes séances persistées et le vidage explicite.
   */
  readonly rpe: number | null;
  /** L'user a marqué cette série comme "faite" (= elle ira au feedback). */
  readonly done: boolean;
  /**
   * `true` quand la `load_kg` courante a été posée par le
   * recalibrage intra-séance (algo), pas par l'user. Permet à un recalibrage
   * ultérieur (ex. après décoche/recoche corrigée d'une série) de re-piloter
   * cette charge, alors que l'heuristique « load == prescription » la voyait
   * comme « touchée par l'user » dès le 1er ajustement et la figeait. Une
   * édition manuelle de la charge (via le stepper) repasse ce flag à `false`.
   */
  readonly loadAuto?: boolean;
  /** Même rôle que `loadAuto`, pour les reps à viser. */
  readonly repsAuto?: boolean;
}

export type SessionEntries = ReadonlyArray<ReadonlyArray<SetEntry>>;

export interface InitEntriesOptions {
  /**
   * Ensemble des `exercise_id` à initialiser en mode calibration : `reps`
   * vide (sinon = cible programme), `load_kg` reste la prescription bootstrap.
   * En mode normal (hors de cet ensemble), `reps` est pré-remplie avec la
   * cible programme. Dans tous les cas, `rpe` démarre à `DEFAULT_RPE` (« 4+ »,
   * cf. SetEntry.rpe).
   */
  readonly calibrationExoIds?: ReadonlySet<string> | null;
}

/**
 * Initialise la matrice d'entrées (par exo, par set) à partir des consignes du
 * `SessionPlan`. `done = false` par défaut — l'user "valide" ses séries au fur
 * et à mesure.
 */
export function initEntries(
  plan: SessionPlan,
  options: InitEntriesOptions = {},
): SessionEntries {
  const calib = options.calibrationExoIds ?? null;
  return plan.items.map((item) => {
    const isCalibration = calib !== null && calib.has(item.exercise_id);
    return item.sets.map((s) => ({
      reps: isCalibration ? null : s.reps,
      load_kg: s.load_kg,
      rpe: DEFAULT_RPE,
      done: false,
    }));
  });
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

/**
 * Calcule le plafond "live" d'un exo en cours de séance, par moyenne pondérée
 * des séries cochées (Epley étendu, cohérent avec `updateE1rmForExercise` — pas
 * de filtre EMA ici car la baseline bootstrap n'est pas une vraie mesure).
 *
 * Par défaut on prend TOUTES les séries valides (sert au recalibrage
 * intra-séance, qui doit aussi propager depuis une série lourde faite en 4+).
 * `informativeOnly` ne garde que les séries à effort réel (RPE > 4+) → sert au
 * bandeau « Plafond appris » pour ne pas l'afficher depuis une séance trop facile.
 *
 * `null` si aucune série exploitable.
 */
export function computeLiveE1rmFromEntries(
  exercise: Exercise,
  bodyweightKg: number,
  entries: ReadonlyArray<SetEntry>,
  options: { informativeOnly?: boolean } = {},
): number | null {
  const sets = entries.flatMap((e) => {
    if (!e.done) return [];
    if (e.reps === null || e.reps <= 0) return [];
    if (e.load_kg === null) return [];
    if (e.rpe === null) return [];
    if (options.informativeOnly && e.rpe <= RPE_RESERVE_FLOOR) return [];
    return [{ load_kg: e.load_kg, reps: e.reps, rpe: e.rpe }];
  });
  return aggregateE1rmWeighted(sets, exercise, bodyweightKg);
}

/**
 * La dernière série cochée était-elle « trop facile » (réserve 4+, RPE ≤ plancher) ?
 * Sert à afficher un message correctif + une charge suggérée plus lourde dans le
 * bandeau de calibration (Bloc R — critère 4+).
 */
export function lastCheckedSetTooEasy(entries: ReadonlyArray<SetEntry>): {
  reps: number;
  rpe: number;
  load_kg: number;
} | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (!e.done) continue;
    if (e.reps === null || e.rpe === null || e.load_kg === null) return null;
    if (e.rpe <= RPE_RESERVE_FLOOR) {
      return { reps: e.reps, rpe: e.rpe, load_kg: e.load_kg };
    }
    return null;
  }
  return null;
}

/**
 * Quand la dernière série est « trop facile » (réserve 4+), propose une charge
 * plus lourde pour la suivante : on extrapole un plafond depuis la série puis on
 * cible ~5 reps à RPE 7,5 (un vrai effort). Retourne `null` si impossible.
 */
export function suggestNextLoadAfterTooEasy(args: {
  exercise: Exercise;
  bodyweightKg: number;
  reps: number;
  rpe: number;
  load_kg: number;
}): number | null {
  const { exercise, bodyweightKg, reps, rpe, load_kg } = args;
  if (reps <= 0 || load_kg < 0) return null;
  // Extrapole un plafond approximatif depuis cette série (même formule Epley
  // que e1rmObserved, mais accepté quel que soit n_équiv puisqu'on n'a que ça).
  const totalLoad = effectiveLoadForE1rm(load_kg, exercise, bodyweightKg);
  if (totalLoad <= 0) return null;
  const k = slopeFor(exercise);
  const extrapolatedE1rm = totalLoad * (1 + k * (reps + (10 - rpe)));
  // Cible : ~5 reps à RPE 7.5 → bonne calibration.
  const targetTotal = targetLoad(extrapolatedE1rm, 5, 7.5, k);
  const extLoad = externalLoadFromE1rm(targetTotal, exercise, bodyweightKg);
  const inc = exercise.inc_kg > 0 ? exercise.inc_kg : 1.25;
  const rounded = roundToIncrement(extLoad, inc);
  return rounded > 0 ? rounded : null;
}

/**
 * Conv #15 vague 2, refondu Conv #16, corrigé chantier E — recalibrage continu
 * des exos EN CALIBRATION en cours de séance (le bootstrap est souvent très faux).
 *
 * **Périmètre** : appelé uniquement pour les exos en mode calibration (= pas
 * encore de snapshot e1RM en base, donc 1re séance de cet exo). Le caller
 * (SessionRunner) gate l'appel par `confidence !== 'measured'`.
 *
 * Deux voies (point 2 — le bandeau et les cases doivent afficher la MÊME charge) :
 *  - **Voie 1** — au moins une série INFORMATIVE (vrai effort) cochée fournit un
 *    e1RM live (`computeLiveE1rmFromEntries`, `informativeOnly`) : on RE-DÉRIVE la
 *    charge de chaque série suivante encore pilotée par l'algo, exactement comme
 *    `buildPrescriptions` : `targetLoad(e1rm, reps, rpe)` décline le plafond estimé
 *    au % de 1RM visé (reps + RPE cibles de CHAQUE série du plan),
 *    `externalLoadFromE1rm` retire le poids du corps, puis arrondi au cran.
 *  - **Voie 2** — pas encore de série informative mais la dernière cochée est
 *    « trop facile » : on aligne les séries suivantes sur la charge de calibration
 *    du bandeau (`suggestNextLoadAfterTooEasy`, ~5 reps à un vrai effort), donc le
 *    « essaie autour de X » et la case concordent exactement.
 *
 * Ça ne dépend d'AUCUNE baseline (fini le « gel de calibration » et les valeurs
 * bâtardes issues d'un ratio) : ça se déclenche dès qu'une série est cochée, dans
 * les deux sens (charge trop basse → on monte ; trop haute → on descend).
 *
 * On pré-remplit aussi les `reps` des séries non-cochées encore vides avec la
 * cible du plan.
 *
 * Garde-fous :
 *  - On ne re-pilote qu'une série encore « algo » : charge = prescription
 *    d'origine OU déjà posée par un recalibrage (`loadAuto`). Une série ajustée
 *    à la main (`loadAuto:false`, charge ≠ prescription) est préservée.
 *  - Séries déjà cochées (`done`) intactes.
 *  - Aucune mutation : retourne une nouvelle `SessionEntries`.
 */
export function recalibrateUpcomingSets(args: {
  entries: SessionEntries;
  plan: SessionPlan;
  catalog: Catalog;
  bodyweightKg: number;
  itemIdx: number;
}): SessionEntries {
  const { entries, plan, catalog, bodyweightKg, itemIdx } = args;
  const item = plan.items[itemIdx];
  if (item === undefined) return entries;
  if (!catalog.has(item.exercise_id)) return entries;
  const exo = catalog.get(item.exercise_id);

  const exoEntries = entries[itemIdx] ?? [];
  const inc = exo.inc_kg > 0 ? exo.inc_kg : 1.25;

  // Voie 1 — au moins une série INFORMATIVE (vrai effort, RPE > 4+) cochée : on
  // a un Plafond live, on re-dérive la charge de chaque série suivante à ses
  // reps/RPE de plan.
  const liveE1rm = computeLiveE1rmFromEntries(exo, bodyweightKg, exoEntries, {
    informativeOnly: true,
  });

  // Voie 2 (point 2) — pas encore de série informative mais la dernière cochée est
  // « trop facile » : on aligne les cases suivantes sur la MÊME charge de
  // calibration que le bandeau (`suggestNextLoadAfterTooEasy`, ~5 reps à un vrai
  // effort). Concordance garantie bandeau ↔ cases. Sinon (aucune donnée
  // exploitable), on ne touche à rien.
  let calibrationLoad: number | null = null;
  if (liveE1rm === null || liveE1rm <= 0) {
    const tooEasy = lastCheckedSetTooEasy(exoEntries);
    if (tooEasy !== null) {
      calibrationLoad = suggestNextLoadAfterTooEasy({
        exercise: exo,
        bodyweightKg,
        reps: tooEasy.reps,
        rpe: tooEasy.rpe,
        load_kg: tooEasy.load_kg,
      });
    }
    if (calibrationLoad === null) return entries;
  }

  return entries.map((sets, i) => {
    if (i !== itemIdx) return sets;
    return sets.map((s, j) => {
      if (s.done) return s;
      const planSet = item.sets[j];
      const planLoad = planSet?.load_kg ?? null;
      const planReps = planSet?.reps ?? null;
      const planRpe = planSet?.rpe_target ?? null;

      // On ne re-pilote qu'une série encore « algo » : charge = prescription
      // d'origine OU déjà posée par un recalibrage (`loadAuto`). Une série
      // ajustée à la main par l'user est préservée.
      let nextLoad = s.load_kg;
      let nextLoadAuto = s.loadAuto ?? false;
      const algoOwned = s.load_kg === planLoad || s.loadAuto === true;
      if (algoOwned) {
        let target: number | null = null;
        if (liveE1rm !== null && liveE1rm > 0) {
          // Voie 1 : cible re-dérivée du Plafond live aux reps/RPE de la série.
          if (
            planReps !== null &&
            planReps > 0 &&
            planRpe !== null &&
            planRpe >= 0.5 &&
            planRpe <= 10
          ) {
            target = roundToIncrement(
              externalLoadFromE1rm(
                targetLoad(liveE1rm, planReps, planRpe, slopeFor(exo)),
                exo,
                bodyweightKg,
              ),
              inc,
            );
          }
        } else {
          // Voie 2 : même charge de calibration que le bandeau.
          target = calibrationLoad;
        }
        if (target !== null && target !== s.load_kg) {
          nextLoad = target;
          nextLoadAuto = true;
        }
      }
      // Pré-remplissage reps : on n'écrit que sur les séries encore vides.
      const nextReps = s.reps === null && planReps !== null ? planReps : s.reps;

      if (
        nextLoad === s.load_kg &&
        nextReps === s.reps &&
        nextLoadAuto === (s.loadAuto ?? false)
      ) {
        return s;
      }
      return { ...s, load_kg: nextLoad, reps: nextReps, loadAuto: nextLoadAuto };
    });
  });
}

/**
 * La règle de progression appliquée **série après série**
 * (exercices déjà mesurés ; la calibration garde `recalibrateUpcomingSets`).
 *
 * Après la série `fromSetIdx` :
 *  - sous le bas → cran inférieur, reps converties à la nouvelle charge ;
 *  - sinon → la charge de la série faite. Si l'utilisateur l'avait changée, les
 *    suivantes la prennent, avec les reps qu'il vient de faire.
 * Les reps ne changent qu'avec la charge. Au poids du corps, rien ne change.
 *
 * Garde-fous : seules les séries suivantes non cochées et encore « pilotées par
 * l'algo » (charge = prescription d'origine, ou déjà posée automatiquement)
 * bougent ; les reps ne sont réécrites que si elles valent encore la cible du
 * plan (ou ont été posées avec la charge). Aucune mutation.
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
      const planSet = item.sets[j];
      const planLoad = planSet?.load_kg ?? null;
      const planReps = planSet?.reps ?? null;
      const algoOwned = s.load_kg === planLoad || s.loadAuto === true;
      if (!algoOwned) return s;
      if (s.load_kg === target.load_kg) return s;
      changed = true;
      const repsOwned = s.reps === null || s.reps === planReps || s.repsAuto === true;
      return {
        ...s,
        load_kg: target.load_kg,
        loadAuto: true,
        ...(repsOwned ? { reps: target.reps, repsAuto: true } : {}),
      };
    });
  });
  return changed ? next : entries;
}

/**
 * Ajoute une série à l'exercice `itemIdx` de la séance en
 * cours (plan et saisie s'allongent ensemble, sinon les indices se décalent).
 *
 * La série ajoutée suit la même prescription que les autres :
 *  - dernière série pas encore faite → copie conforme (elle porte déjà la
 *    prescription à jour) ;
 *  - dernière série faite, exercice déjà mesuré → cible de la dernière série
 *    prévue, puis `applyProgressionToUpcomingSets` (charge changée en cours de
 *    route, ou série sous le bas) ;
 *  - dernière série faite, exercice en calibration → charge et reps de cette
 *    série (le plan n'a pas encore de reps fiables) ; la calibration reprendra
 *    la main à la coche.
 *
 * Pas de retrait : une série non cochée ne compte pas. Aucune mutation.
 * `null` si l'exercice n'existe pas ou n'a aucune série.
 */
export function appendSetToItem(args: {
  plan: SessionPlan;
  entries: SessionEntries;
  itemIdx: number;
  measured: boolean;
  state: UserState | null;
  exercise: Exercise | null;
}): { plan: SessionPlan; entries: SessionEntries } | null {
  const { plan, entries, itemIdx, measured, state, exercise } = args;
  const item = plan.items[itemIdx];
  const lastPlan = item?.sets[item.sets.length - 1];
  if (item === undefined || lastPlan === undefined) return null;
  const row = entries[itemIdx] ?? [];
  const last = row[row.length - 1];

  const added: SetEntry =
    last !== undefined && !last.done
      ? { ...last, rpe: DEFAULT_RPE }
      : {
          reps: measured || last === undefined ? lastPlan.reps : last.reps,
          load_kg: measured || last === undefined ? lastPlan.load_kg : last.load_kg,
          rpe: DEFAULT_RPE,
          done: false,
          loadAuto: true,
          repsAuto: true,
        };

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

  let lastDone = -1;
  row.forEach((e, j) => {
    if (e.done) lastDone = j;
  });
  if (measured && state !== null && exercise !== null && lastDone >= 0) {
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
    return item.sets.map(
      (s, j) =>
        saved[j] ?? { reps: s.reps, load_kg: s.load_kg, rpe: DEFAULT_RPE, done: false },
    );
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
      if (s.rpe === null) continue;
      sets.push({
        exercise_id: item.exercise_id,
        reps_done: s.reps,
        load_kg: s.load_kg,
        rpe_perceived: s.rpe,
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
