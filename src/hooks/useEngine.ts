/**
 * `useEngine` — façade React entre l'UI et le moteur Coach OS.
 *
 * Pattern de chaque action :
 *   1. Cloner `userState` du store (structuredClone — gère Set/Map).
 *   2. Appeler la fonction du moteur (qui mute le clone).
 *   3. Persister atomiquement (tables blob + dérivées) via `db/transactions`.
 *   4. Mettre à jour le store + recharger les vues d'historique si pertinent.
 *
 * Ce hook est l'unique chemin d'écriture autorisé sur `userState`. L'UI ne
 * doit JAMAIS appeler `setUserState` directement.
 */

import { useMemo } from 'react';
import { Catalog, loadExercises } from '@/engine/catalog';
import {
  exerciseFromDict,
  makePlannedExercise,
  type ExerciseDict,
  type Exercise,
} from '@/engine/models';
import {
  addUserExercise as dbAddUserExercise,
  deleteUserExercise as dbDeleteUserExercise,
  listUserExercises,
} from '@/db/repositories/userAddedExercises.repo';
import * as engine from '@/engine/engine';
import { mergeEquivalentExercisesInPlan } from '@/engine/plan-merge';
import { carryOverManualPlan } from '@/lib/manual-plan';
import {
  isKotshMode,
  keepsContent,
  proposeToday,
  type ProposalSources,
} from '@/lib/session-proposal';
import {
  appendSetToItem,
  buildSessionFeedback,
  countDoneSets,
  entriesFromDraft,
  toSessionDraft,
  type SessionEntries,
} from '@/lib/session-runner';
import { latestPlafonds } from '@/lib/calibration-status';
import { dateKey } from '@/lib/dashboard';
import {
  alignWeeksOnDates,
  CYCLE_WEEKS,
  cycleStartOf,
  weekOfCycle,
} from '@/engine/cycle-week';
import {
  initialGrowthThresholds,
} from '@/engine/volume';
import { SuggestedAction, PLAFOND_MODEL_VERSION } from '@/engine/models';
import type {
  EquipmentOverride,
  MuscleGoal,
  Profile,
  RepRangeKey,
  SessionFeedback,
  SessionPlan,
  UserState,
  WeeklyTemplate,
} from '@/engine/models';
import {
  deleteOverride as dbDeleteOverride,
  upsertOverride as dbUpsertOverride,
} from '@/db/repositories/equipmentOverrides.repo';
import { getDb, resetDbInstance, type SessionDraft, type SessionRow } from '@/db';
import { loadUserState } from '@/db/repositories/userState.repo';
import {
  txCancelSession,
  txSkipSession,
  txCommitManualE1rm,
  txResetE1rm,
  txCommitSessionFeedback,
  txReplacePlafonds,
  txEndOfCycle,
  txEndOfWeek,
  txInitUser,
  txSaveSessionDraft,
  txSaveSessionPlan,
  txSaveUserStateOnly,
  txUpdateSessionPlan,
} from '@/db/transactions';
import { effectiveLoadForE1rm } from '@/engine/prescription';
import { buildPrescriptions } from '@/engine/progression';
import { replayPlafonds } from '@/engine/plafond-replay';
import { clearLocalBackupFlags, requestBackup } from '@/lib/backup';
import {
  importFromJsonString,
  importPayload,
  parseExportPayload,
} from '@/io/import';
import { useCoachOsStore, type HistorySnapshot } from '@/store';

function cloneState(s: UserState): UserState {
  return structuredClone(s);
}

function requireUserState(): UserState {
  const s = useCoachOsStore.getState().userState;
  if (s === null) {
    throw new Error('userState non initialisé : appeler startUser() ou bootstrap() d\'abord.');
  }
  return cloneState(s);
}

function requireCatalog(): Catalog {
  const c = useCoachOsStore.getState().catalog;
  if (c === null) throw new Error('catalog non chargé : appeler bootstrap() d\'abord.');
  return c;
}

// =============================================================================
// Bootstrap (au démarrage de l'app)
// =============================================================================

async function loadHistorySnapshot(): Promise<HistorySnapshot> {
  const db = getDb();
  const [sessions, feedbacks, e1rmSnapshots, cycles] = await Promise.all([
    db.sessions.orderBy('seance_date').toArray(),
    db.feedbacks.orderBy('seance_date').toArray(),
    db.e1rmSnapshots.orderBy('date').toArray(),
    db.cycles.orderBy('cycle_index').toArray(),
  ]);
  return alignHistoryOnDates({ sessions, feedbacks, e1rmSnapshots, cycles });
}

// =============================================================================
// La semaine se lit sur la date
// =============================================================================

/**
 * Migration à la lecture : `week_in_cycle` est recalculé depuis la date de
 * chaque séance, feedback et instantané. Répare les séances programmées
 * d'avance (qui portaient la semaine du jour de leur création) et suit le
 * ré-ancrage du début de cycle sur la première séance. Rien n'est réécrit en
 * base : la date reste la seule source.
 */
function alignHistoryOnDates(h: HistorySnapshot): HistorySnapshot {
  const { cycles } = h;
  return {
    ...h,
    sessions: alignWeeksOnDates(
      h.sessions,
      cycles,
      (r) => r.seance_date,
      (r, week) => ({ plan: { ...r.plan, week_in_cycle: week } }),
    ),
    feedbacks: alignWeeksOnDates(
      h.feedbacks,
      cycles,
      (r) => r.seance_date,
      (r, week) => ({ feedback: { ...r.feedback, week_in_cycle: week } }),
    ),
    e1rmSnapshots: alignWeeksOnDates(h.e1rmSnapshots, cycles, (r) => r.date),
  };
}

/**
 * Même réalignement pour l'historique porté par `userState` (moteur), et Plafonds
 * remis sur le dernier point de leur courbe : une ancienne version pouvait les
 * remonter après une séance trop facile, sans créer de point.
 */
function alignStateOnDates(
  state: UserState | null,
  history: Pick<HistorySnapshot, 'cycles' | 'e1rmSnapshots'>,
): UserState | null {
  if (state === null) return null;
  return {
    ...state,
    e1rm: { ...state.e1rm, ...latestPlafonds(history.e1rmSnapshots) },
    history: alignWeeksOnDates(state.history, history.cycles, (f) => f.seance_date),
  };
}

/**
 * Semaine du cycle courant qui contient `seanceDate` : c'est elle qui fixe le
 * nombre de séries d'une séance programmée d'avance, pas la semaine du jour où
 * on la programme.
 */
function weekForDate(seanceDate: string): number {
  const store = useCoachOsStore.getState();
  const state = store.userState;
  if (state === null) return 1;
  const start = cycleStartOf(store.history.cycles, state.cycle_index);
  if (start === null) return state.current_week_in_cycle;
  return weekOfCycle(seanceDate, start);
}

/**
 * Construit un `Catalog` qui fusionne le catalogue par défaut
 * (JSON embarqué) et les exos custom ajoutés par l'utilisateur (table
 * `userAddedExercises`). Sans cette fusion, les exos custom n'existeraient
 * que dans la DB et seraient invisibles pour `selection`, `buildPrescriptions`,
 * `computeCoverageThisWeek`, etc.
 *
 * Idempotent côté Catalog (le constructeur reconstruit les index) — on
 * peut appeler ce helper à chaque ajout/suppression d'un exo custom.
 */
async function buildFullCatalog(): Promise<{
  catalog: Catalog;
  customIds: ReadonlySet<string>;
}> {
  const defaults = loadExercises();
  const customRows = await listUserExercises();
  const customs: Exercise[] = customRows.map((r) =>
    exerciseFromDict(r.exercise_dict),
  );
  // On filtre les éventuels customs dont l'id collisionne avec le catalogue
  // par défaut (cas d'import JSON migré, ou exo défaut renommé) — priorité
  // au défaut, l'user devra renommer son custom pour le récupérer.
  const defaultIds = new Set(defaults.map((e) => e.id));
  const filteredCustoms = customs.filter((e) => !defaultIds.has(e.id));
  const customIds = new Set(filteredCustoms.map((e) => e.id));
  return {
    catalog: new Catalog([...defaults, ...filteredCustoms]),
    customIds,
  };
}

/**
 * À appeler au mount de l'app : charge le catalog, lit l'état persisté
 * (userState + history) et hydrate le store. Idempotent.
 *
 * Appelle aussi `tickWeekIfNeeded` après l'hydratation pour
 * rattraper les transitions de semaine quand l'app n'a pas été ouverte
 * pendant ≥ 7 jours. Sans ça, `current_week_in_cycle` reste figé sur la
 * semaine de la dernière session active, et tous les compteurs hebdo
 * (séances, volume, dette) ne se réinitialisent jamais.
 *
 * Charge aussi les exos custom (userAddedExercises) et les
 * fusionne dans le Catalog en mémoire.
 */
export async function bootstrap(): Promise<void> {
  const store = useCoachOsStore.getState();
  if (store.bootstrapped) return;
  const [{ catalog, customIds }, loadedState, loadedHistory] = await Promise.all([
    buildFullCatalog(),
    loadUserState(),
    loadHistorySnapshot(),
  ]);
  const { userState, history } = await migratePlafondModel(catalog, loadedState, loadedHistory);
  useCoachOsStore.setState({
    catalog,
    customExerciseIds: customIds,
    userState: alignStateOnDates(userState, history),
    history,
  });
  // Avant le premier écran : une séance rechargée en plein milieu reste ouverte.
  resumeTodaySession();
  useCoachOsStore.setState({ bootstrapped: true });
  await tickWeekIfNeeded();
}

/**
 * Un historique mesuré avec un ancien calcul des Plafonds
 * (base locale d'avant la 2.3.4, ancien export, ancienne sauvegarde en ligne)
 * est recalculé une fois depuis ses séries, puis marqué à la version courante.
 * Les séances ne sont pas touchées.
 */
async function migratePlafondModel(
  catalog: Catalog,
  userState: UserState | null,
  history: HistorySnapshot,
): Promise<{ userState: UserState | null; history: HistorySnapshot }> {
  if (userState === null || userState.plafond_model >= PLAFOND_MODEL_VERSION) {
    return { userState, history };
  }
  const result = replayPlafonds({
    state: userState,
    catalog,
    feedbacks: history.feedbacks,
    snapshots: history.e1rmSnapshots,
  });
  const next: UserState = { ...userState, e1rm: result.e1rm, plafond_model: PLAFOND_MODEL_VERSION };
  await txReplacePlafonds({ state: next, snapshots: result.snapshots });
  requestBackup();
  return { userState: next, history: await loadHistorySnapshot() };
}

/**
 * Ajoute un exo custom (créé via le formulaire UI) à la table
 * `userAddedExercises` et reconstruit le Catalog en store pour qu'il soit
 * immédiatement disponible partout (Catalogue, sélecteur séance, etc.).
 */
export async function addCustomExercise(dict: ExerciseDict): Promise<void> {
  await dbAddUserExercise(dict);
  const { catalog, customIds } = await buildFullCatalog();
  useCoachOsStore.setState({ catalog, customExerciseIds: customIds });
  requestBackup();
}

/**
 * Supprime un exo custom et reconstruit le Catalog. Note : si
 * des feedbacks référencent cet exo, les `nom_fr` afficheront l'id brut
 * (catalog.get jette). C'est acceptable : on ne va pas supprimer
 * rétroactivement les feedbacks historiques.
 *
 * La suppression part aussi dans la sauvegarde en ligne.
 * Sans ça, la sauvegarde gardait l'exercice jusqu'à la séance suivante, et
 * une restauration entre-temps le faisait revenir.
 */
export async function removeCustomExercise(exerciseId: string): Promise<void> {
  await dbDeleteUserExercise(exerciseId);
  const { catalog, customIds } = await buildFullCatalog();
  useCoachOsStore.setState({ catalog, customExerciseIds: customIds });
  requestBackup();
}

/**
 * Rattrape les transitions hebdo manquées depuis la dernière
 * session active. Si `now` correspond à la semaine N du cycle alors que
 * `current_week_in_cycle` est resté à K < N, on déclenche `endOfWeek()`
 * autant de fois que nécessaire pour arriver à `min(N, 5)`.
 *
 * Plafonne à la semaine 5 : la transition S5 → cycle suivant reste manuelle
 * via le flux Bilan de cycle (sinon on régénérerait un cycle plan sans le
 * consentement explicite du user).
 *
 * Idempotent : ne fait rien si `state.current_week_in_cycle` est déjà à
 * la bonne valeur ou plus avancé. Skip aussi en mode démo (la démo a son
 * propre snapshot temporel figé).
 */
export async function tickWeekIfNeeded(now: Date = new Date()): Promise<void> {
  const store = useCoachOsStore.getState();
  if (store.demoMode) return;
  const state = store.userState;
  if (state === null) return;
  const cycle = store.history.cycles.find(
    (c) => c.cycle_index === state.cycle_index,
  );
  if (cycle === undefined) return;
  // Tant qu'aucune séance n'a été faite dans ce cycle, la grille
  // n'a pas vraiment démarré : on n'avance pas les semaines (start_date est
  // encore le placeholder onboarding/bilan, ré-ancré sur la 1re séance via
  // `recordFeedbackAndCommit`). Évite de « perdre » des jours si l'utilisateur
  // lance l'app plusieurs jours avant sa 1re séance.
  const cycleStarted = store.history.feedbacks.some(
    (f) => f.cycle_index === state.cycle_index,
  );
  if (!cycleStarted) return;
  const expectedWeek = Math.min(
    CYCLE_WEEKS,
    weekOfCycle(dateKey(now), cycle.start_date),
  );
  let safety = 0;
  while (safety < 5) {
    const cur = useCoachOsStore.getState().userState;
    if (cur === null) return;
    if (cur.current_week_in_cycle >= expectedWeek) return;
    await endOfWeek();
    safety += 1;
  }
}

/**
 * Une PWA reste ouverte en arrière-plan d'un jour
 * sur l'autre : sans ce rattrapage au retour au premier plan, la semaine
 * courante restait celle de la veille tant que l'app n'était pas relancée.
 */
export function watchWeekOnResume(): () => void {
  if (typeof document === 'undefined') return () => {};
  const onVisible = () => {
    if (document.visibilityState === 'visible') void tickWeekIfNeeded();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => document.removeEventListener('visibilitychange', onVisible);
}

export async function refreshHistory(): Promise<void> {
  const history = await loadHistorySnapshot();
  const userState = alignStateOnDates(useCoachOsStore.getState().userState, history);
  useCoachOsStore.setState({ history, userState });
}

// =============================================================================
// Init utilisateur (Onboarding terminé)
// =============================================================================

export interface StartUserArgs {
  profile: Profile;
  muscleGoals?: Record<string, MuscleGoal> | null;
  /** 'auto' (moteur) ou 'manual' (grille à la main). Default 'auto'. */
  buildMode?: 'auto' | 'manual';
}

export async function startUser(args: StartUserArgs): Promise<UserState> {
  const catalog = requireCatalog();
  const newState = engine.startUser(args.profile, catalog, {
    muscleGoals: args.muscleGoals ?? null,
  });
  newState.build_mode = args.buildMode ?? 'auto';
  await txInitUser(newState);
  await refreshHistory();
  useCoachOsStore.setState({ userState: newState });
  return newState;
}

/**
 * Remplace les favoris (`favorite_exercise_ids`) : fin de l'onboarding en mode
 * Kotsh, où les exercices choisis pour chaque muscle deviennent des favoris.
 */
export async function setFavoriteExercises(ids: readonly string[]): Promise<UserState> {
  const next = requireUserState();
  next.favorite_exercise_ids = [...ids];
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/**
 * Bascule un exo dans/hors des favoris unifiés
 * (`favorite_exercise_ids`). Source : l'étoile du Catalogue / de la fiche exo.
 */
export async function toggleFavorite(exerciseId: string): Promise<UserState> {
  const next = requireUserState();
  const ids = next.favorite_exercise_ids ?? [];
  next.favorite_exercise_ids = ids.includes(exerciseId)
    ? ids.filter((id) => id !== exerciseId)
    : [...ids, exerciseId];
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/**
 * Choisit la fourchette de reps d'un exercice (fiche, ou
 * réponse à la proposition de fin de séance). Un choix explicite, même identique
 * à la fourchette conseillée, coupe les propositions de changement.
 */
export async function setRepRange(exerciseId: string, key: RepRangeKey): Promise<UserState> {
  const next = requireUserState();
  next.rep_ranges = { ...next.rep_ranges, [exerciseId]: key };
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/**
 * Enregistre la note d'un exercice (fiche du catalogue ou
 * bouton « i » en séance). Une note vide ou blanche est retirée.
 */
export async function setExerciseNote(exerciseId: string, note: string): Promise<UserState> {
  const next = requireUserState();
  const { [exerciseId]: _old, ...rest } = next.exercise_notes;
  const trimmed = note.trim();
  next.exercise_notes = trimmed.length > 0 ? { ...rest, [exerciseId]: trimmed } : rest;
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

// =============================================================================
// Séance du jour et jours notés
// =============================================================================

function proposalSources(): ProposalSources {
  const store = useCoachOsStore.getState();
  return {
    state: requireUserState(),
    catalog: requireCatalog(),
    feedbacks: store.history.feedbacks.map((r) => r.feedback),
    sessions: store.history.sessions,
    cycles: store.history.cycles,
  };
}

/**
 * Note un jour au calendrier : une séance `planned` sans exercice ni nom. Son
 * contenu se calcule à l'ouverture (lisible tel quel par les anciennes versions).
 */
export async function noteDay(seanceDate: string): Promise<number> {
  const next = requireUserState();
  const plan = engine.buildSessionPlan(next, requireCatalog(), {
    seanceDate,
    slots: [],
    weekInCycle: weekForDate(seanceDate),
  });
  const sessionId = await txSaveSessionPlan(plan, next);
  await refreshHistory();
  return sessionId;
}

/**
 * « Nouvelle séance » (aujourd'hui, `today` = `YYYY-MM-DD`). Une séance déjà
 * ouverte est reprise telle quelle ; sinon la séance du jour est proposée
 * (`lib/session-proposal`) : la règle en mode Kotsh, la séance suivante de la
 * rotation en mode programme. Un jour noté aujourd'hui reçoit ce contenu.
 */
export async function openTodaySession(
  today: string,
): Promise<{ plan: SessionPlan; sessionId: number }> {
  const store = useCoachOsStore.getState();
  if (
    store.currentSessionPlan !== null &&
    store.currentSessionId !== null &&
    store.currentSessionPlan.seance_date === today
  ) {
    return { plan: store.currentSessionPlan, sessionId: store.currentSessionId };
  }
  const src = proposalSources();
  const kotsh = isKotshMode(src.state);
  const todays = store.history.sessions.filter(
    (r) => r.status === 'planned' && r.seance_date === today && r.id !== undefined,
  );
  const kept = todays.find((r) => r.in_progress !== undefined || keepsContent(r.plan, kotsh));
  if (kept !== undefined) return loadPlannedSessionForRunner(kept.id!);

  const proposal = proposeToday(src, today);
  const next = requireUserState();
  const plan = engine.buildSessionPlan(next, src.catalog, {
    seanceDate: today,
    slots: proposal.exercises
      .filter((e) => src.catalog.has(e.exercise_id))
      .map((e) => ({ exerciseId: e.exercise_id, nSets: e.sets })),
    label: proposal.day?.label ?? '',
    customName: proposal.day?.custom_name ?? null,
    weekInCycle: weekForDate(today),
  });
  const noted = todays[0]?.id;
  let sessionId: number;
  if (noted !== undefined) {
    await txUpdateSessionPlan(noted, plan, next);
    sessionId = noted;
  } else {
    sessionId = await txSaveSessionPlan(plan, next);
  }
  useCoachOsStore.setState({
    userState: next,
    currentSessionPlan: plan,
    currentSessionId: sessionId,
    currentSessionEntries: null,
    currentSessionCollapsed: {},
  });
  await refreshHistory();
  return { plan, sessionId };
}

// =============================================================================
// Séance en cours : enregistrée à chaque changement
// =============================================================================

/**
 * Écrit en base l'état de la séance en cours. Tout l'état, pas l'événement : une
 * série décochée, corrigée puis recochée est suivie sans cas particulier. Les
 * écritures se font dans l'ordre des appels (transactions Dexie).
 */
async function saveCurrentDraft(): Promise<void> {
  const s = useCoachOsStore.getState();
  if (s.demoMode || s.currentSessionId === null) return;
  if (s.currentSessionPlan === null || s.currentSessionEntries === null) return;
  await txSaveSessionDraft(
    s.currentSessionId,
    toSessionDraft(s.currentSessionPlan, s.currentSessionEntries, s.currentSessionCollapsed),
  );
}

/** Coche, saisie, Réserve : l'écran change tout de suite, la base suit. */
export async function updateSessionEntries(entries: SessionEntries): Promise<void> {
  useCoachOsStore.getState().setCurrentSessionEntries(entries);
  await saveCurrentDraft();
}

/** Carte d'exercice repliée ou dépliée. */
export async function updateSessionCollapsed(collapsed: Record<string, boolean>): Promise<void> {
  useCoachOsStore.getState().setCurrentSessionCollapsed(collapsed);
  await saveCurrentDraft();
}

/** L'enregistrement qui accompagne un plan modifié ; `null` = saisies à reconstruire. */
function draftFor(plan: SessionPlan, entries: SessionEntries | null): SessionDraft | null {
  if (entries === null) return null;
  return toSessionDraft(plan, entries, useCoachOsStore.getState().currentSessionCollapsed);
}

/** Remet en mémoire une séance commencée, exactement comme elle a été laissée. */
function resumeSession(row: SessionRow, draft: SessionDraft): SessionPlan {
  const plan: SessionPlan = { ...row.plan, week_in_cycle: weekForDate(row.seance_date) };
  useCoachOsStore.setState({
    currentSessionPlan: plan,
    currentSessionId: row.id!,
    currentSessionEntries: entriesFromDraft(plan, draft),
    currentSessionCollapsed: { ...draft.collapsed },
  });
  return plan;
}

/**
 * Au démarrage : la séance d'aujourd'hui, si elle est commencée, revient en
 * mémoire. L'app se retrouve comme avant sa fermeture (ou sa mise à jour).
 */
function resumeTodaySession(): void {
  const today = dateKey(new Date());
  const row = useCoachOsStore
    .getState()
    .history.sessions.find(
      (r) => r.status === 'planned' && r.seance_date === today && r.in_progress !== undefined,
    );
  if (row?.id !== undefined) resumeSession(row, row.in_progress!);
}

/** Une séance commencée un autre jour et jamais terminée. */
export interface UnfinishedSession {
  readonly sessionId: number;
  readonly seanceDate: string;
  readonly doneSets: number;
}

/**
 * La plus ancienne séance d'un jour passé restée en cours, avec au moins une
 * série cochée. Lue en base : l'app a pu rester ouverte depuis la veille. Sans
 * série cochée, il n'y a rien à sauver ni à demander.
 */
export async function findUnfinishedSession(today: string): Promise<UnfinishedSession | null> {
  if (useCoachOsStore.getState().demoMode) return null;
  const rows = await getDb().sessions.where('seance_date').below(today).sortBy('seance_date');
  for (const row of rows) {
    if (row.status !== 'planned' || row.in_progress === undefined) continue;
    const doneSets = countDoneSets(entriesFromDraft(row.plan, row.in_progress));
    if (doneSets > 0) return { sessionId: row.id!, seanceDate: row.seance_date, doneSets };
  }
  return null;
}

/** Termine à sa date une séance restée en cours, avec ses séries cochées. */
export async function finishUnfinishedSession(sessionId: number): Promise<void> {
  const row = await getDb().sessions.get(sessionId);
  if (row?.in_progress === undefined) throw new Error(`Séance ${sessionId} pas en cours.`);
  const plan = resumeSession(row, row.in_progress);
  const feedback = buildSessionFeedback(plan, entriesFromDraft(plan, row.in_progress));
  if (feedback === null) throw new Error('Aucune série cochée à enregistrer.');
  await recordFeedbackAndCommit(feedback);
  // Première séance du cycle : c'est elle qui fixe son début, donc la semaine courante.
  await tickWeekIfNeeded();
}

/**
 * Charge une séance déjà planifiée (`status='planned'`) dans le runner. Refuse
 * si `seance_date` ≠ date du jour, sauf pour une séance déjà commencée : elle se
 * reprend telle quelle, même après minuit.
 *
 * Les charges et les reps se calculent ici, pas quand la séance est programmée :
 * elles partent de la dernière fois où chaque exercice a été fait. Une séance déjà
 * ouverte ne bouge plus.
 *
 * Retourne `{plan, sessionId}` ; si la date diffère, lève une `Error` avec un
 * message FR clair pour qu'on puisse l'afficher dans l'UI si besoin.
 */
export async function loadPlannedSessionForRunner(
  sessionId: number,
): Promise<{ plan: SessionPlan; sessionId: number }> {
  // Si on rouvre la session déjà en cours, ne pas
  // ré-écrire le plan (sinon la ref change et SeancePage re-init les entries
  // via son useEffect, perdant les coches en cours).
  const store = useCoachOsStore.getState();
  if (store.currentSessionId === sessionId && store.currentSessionPlan !== null) {
    return { plan: store.currentSessionPlan, sessionId };
  }
  const todayKey = dateKey(new Date());
  const row = await getDb().sessions.get(sessionId);
  if (row === undefined) {
    throw new Error(`Séance ${sessionId} introuvable.`);
  }
  if (row.status === 'planned' && row.in_progress !== undefined) {
    return { plan: resumeSession(row, row.in_progress), sessionId };
  }
  if (row.seance_date !== todayKey) {
    throw new Error(
      `Cette séance est prévue le ${row.seance_date}, on est le ${todayKey}. ` +
      `Tu pourras la démarrer le jour prévu.`,
    );
  }
  // Une séance programmée avant ce correctif porte la
  // semaine du jour où elle a été programmée ; le feedback en hérite. On la
  // recale sur sa date avant de la jouer.
  const week = weekForDate(row.seance_date);
  const catalog = requireCatalog();
  const next = requireUserState();
  const plan = engine.refreshSessionTargets(
    { ...row.plan, week_in_cycle: week },
    next,
    catalog,
  );
  await txUpdateSessionPlan(sessionId, plan, next);
  useCoachOsStore.setState({
    currentSessionPlan: plan,
    currentSessionId: sessionId,
    currentSessionEntries: null,
    currentSessionCollapsed: {},
  });
  return { plan, sessionId };
}

// =============================================================================
// Remplacement d'un exo pendant la séance en cours.
// =============================================================================

export interface ReplaceSessionExerciseArgs {
  readonly itemIndex: number;
  readonly newExerciseId: string;
}

export async function replaceSessionExercise(
  args: ReplaceSessionExerciseArgs,
): Promise<SessionPlan> {
  const catalog = requireCatalog();
  const store = useCoachOsStore.getState();
  const plan = store.currentSessionPlan;
  const sessionId = store.currentSessionId;
  if (plan === null) {
    throw new Error('Aucune séance en cours : currentSessionPlan est null.');
  }
  const next = requireUserState();
  const newPlan = engine.replaceSessionItem(
    plan,
    args.itemIndex,
    args.newExerciseId,
    next,
    catalog,
  );
  if (sessionId !== null) {
    await txUpdateSessionPlan(sessionId, newPlan, next);
  } else {
    await txSaveUserStateOnly(next);
  }
  useCoachOsStore.setState({
    userState: next,
    currentSessionPlan: newPlan,
  });
  await refreshHistory();
  return newPlan;
}

// =============================================================================
// Annulation d'une séance planifiée (pas encore commencée).
// =============================================================================

export async function cancelPlannedSession(sessionId: number): Promise<void> {
  const store = useCoachOsStore.getState();
  await txCancelSession(sessionId);
  // Si on annule la séance actuellement en cours dans le store, on la déconnecte.
  if (store.currentSessionId === sessionId) {
    useCoachOsStore.setState({
      currentSessionPlan: null,
      currentSessionId: null,
      currentSessionEntries: null,
    });
  }
  await refreshHistory();
}

/**
 * 3 — Marque la séance actuellement en cours comme sautée. La ligne
 * session passe en `status='skipped'` (vs delete pour `cancel`), et le store
 * libère `currentSessionPlan` / `currentSessionId`. La case calendrier
 * correspondante apparaîtra alors comme "sautée".
 */
export async function skipCurrentSession(): Promise<void> {
  const store = useCoachOsStore.getState();
  const sessionId = store.currentSessionId;
  if (sessionId === null) {
    throw new Error('Aucune séance en cours à sauter.');
  }
  await txSkipSession(sessionId);
  useCoachOsStore.setState({
    currentSessionPlan: null,
    currentSessionId: null,
    currentSessionEntries: null,
  });
  await refreshHistory();
}

// =============================================================================
// Ajout/retrait d'un exo en cours de séance
// =============================================================================

/**
 * Ajoute un exo à la séance en cours. `nSets` par défaut = 3 séries, valeurs
 * pré-remplies par `buildPrescriptions` à partir du plafond connu (ou bootstrap
 * heuristique si pas encore mesuré).
 *
 * Effets : étend `currentSessionPlan.items` ET `currentSessionEntries` de la
 * même longueur (sinon les indices se désynchronisent dans le runner).
 *
 * Cas d'usage : envie d'un exo bonus, machine prise donc on bascule sur un
 * substitut, ou complétion d'une séance vidée.
 */
export async function addExerciseToCurrentSession(
  exerciseId: string,
  nSets: number = 3,
): Promise<void> {
  const catalog = requireCatalog();
  const store = useCoachOsStore.getState();
  const plan = store.currentSessionPlan;
  const sessionId = store.currentSessionId;
  const entries = store.currentSessionEntries;
  if (plan === null || sessionId === null) {
    throw new Error('Pas de séance en cours.');
  }
  const next = requireUserState();
  const exercise = catalog.get(exerciseId);
  // bootstrap transitoire (pas de persistance), juste pour
  // poser une prescription cohérente sur le nouvel exo.
  const e1rmTotal = engine.bootstrapE1rmIfMissing(next, exercise);
  const safeSets = Math.max(1, Math.min(10, nSets));
  const newItem = {
    exercise_id: exerciseId,
    sets: buildPrescriptions(next, exercise, e1rmTotal, safeSets),
  };
  const newPlan: SessionPlan = { ...plan, items: [...plan.items, newItem] };
  const newRow = newItem.sets.map((s) => ({
    reps: s.reps,
    load_kg: s.load_kg,
    rpe: null,
    done: false,
  }));
  const newEntries =
    entries === null ? null : [...entries, newRow];
  await txUpdateSessionPlan(sessionId, newPlan, next, draftFor(newPlan, newEntries));
  useCoachOsStore.setState({
    userState: next,
    currentSessionPlan: newPlan,
    currentSessionEntries: newEntries,
  });
}

/**
 * Retire un exo de la séance en cours (par son `itemIndex` dans
 * `plan.items`). Met à jour `currentSessionEntries` du même indice. Si
 * aucun item ne reste, le plan devient vide mais la session reste — l'user
 * peut soit ajouter un nouvel exo, soit annuler/terminer.
 */
export async function removeExerciseFromCurrentSession(
  itemIndex: number,
): Promise<void> {
  const store = useCoachOsStore.getState();
  const plan = store.currentSessionPlan;
  const sessionId = store.currentSessionId;
  const entries = store.currentSessionEntries;
  if (plan === null || sessionId === null) {
    throw new Error('Pas de séance en cours.');
  }
  if (itemIndex < 0 || itemIndex >= plan.items.length) {
    throw new Error(`Index ${itemIndex} hors plan (${plan.items.length} items).`);
  }
  const next = requireUserState();
  const newItems = plan.items.filter((_, i) => i !== itemIndex);
  const newPlan: SessionPlan = { ...plan, items: newItems };
  const newEntries =
    entries === null ? null : entries.filter((_, i) => i !== itemIndex);
  await txUpdateSessionPlan(sessionId, newPlan, next, draftFor(newPlan, newEntries));
  useCoachOsStore.setState({
    currentSessionPlan: newPlan,
    currentSessionEntries: newEntries,
  });
}

/**
 * Ajoute une série à un exercice de la séance en cours, pour
 * cette séance seulement (le programme ne change pas). Prescription : voir
 * `appendSetToItem`. `measured` = l'exercice n'est pas en calibration.
 */
export async function addSetToCurrentSessionItem(
  itemIndex: number,
  measured: boolean,
): Promise<void> {
  const catalog = requireCatalog();
  const store = useCoachOsStore.getState();
  const plan = store.currentSessionPlan;
  const sessionId = store.currentSessionId;
  if (plan === null || sessionId === null) {
    throw new Error('Pas de séance en cours.');
  }
  const next = requireUserState();
  const exId = plan.items[itemIndex]?.exercise_id;
  const result = appendSetToItem({
    plan,
    entries: store.currentSessionEntries ?? entriesFromPlan(plan),
    itemIdx: itemIndex,
    measured,
    state: next,
    exercise: exId !== undefined && catalog.has(exId) ? catalog.get(exId) : null,
  });
  if (result === null) return;
  await txUpdateSessionPlan(sessionId, result.plan, next, draftFor(result.plan, result.entries));
  useCoachOsStore.setState({
    currentSessionPlan: result.plan,
    currentSessionEntries: result.entries,
  });
}

/** Construit les `currentSessionEntries` (coches) à la bonne forme depuis un plan. */
function entriesFromPlan(plan: SessionPlan) {
  return plan.items.map((it) =>
    it.sets.map((s) => ({ reps: s.reps, load_kg: s.load_kg, rpe: null, done: false })),
  );
}

/**
 * Remplace tous les exercices de la séance en cours : « Tout retirer » (liste
 * vide), « Remettre les exercices suggérés », favoris cochés dans une séance
 * vide. Les saisies sont remises à zéro : `SeancePage` les reconstruit (avec la
 * calibration) dès que leur forme ne correspond plus au plan.
 */
export async function setCurrentSessionItems(
  slots: readonly { readonly exerciseId: string; readonly nSets: number }[],
): Promise<void> {
  const catalog = requireCatalog();
  const store = useCoachOsStore.getState();
  const plan = store.currentSessionPlan;
  const sessionId = store.currentSessionId;
  if (plan === null || sessionId === null) {
    throw new Error('Pas de séance en cours.');
  }
  const next = requireUserState();
  const { items } = engine.buildSessionPlan(next, catalog, {
    seanceDate: plan.seance_date,
    slots: slots.filter((s) => catalog.has(s.exerciseId)),
    weekInCycle: plan.week_in_cycle,
  });
  const newPlan: SessionPlan = { ...plan, items };
  await txUpdateSessionPlan(sessionId, newPlan, next, null);
  useCoachOsStore.setState({
    currentSessionPlan: newPlan,
    currentSessionEntries: null,
    currentSessionCollapsed: {},
  });
}

// =============================================================================
// Édition chirurgicale du cycle EN COURS (juste les exos /
// le nom). On patche `current_cycle_plan` en place et on
// persiste : e1RM / historique intacts.
// =============================================================================

/** Renomme un jour du cycle en cours (nom affiché). `label` (rotation) inchangé. */
export async function renameCycleDay(dayIndex: number, name: string): Promise<UserState> {
  const next = requireUserState();
  const plan = next.current_cycle_plan;
  if (plan === null) throw new Error('Aucun programme en cours.');
  const day = plan.days[dayIndex];
  if (day === undefined) throw new Error(`Jour ${dayIndex} introuvable.`);
  const trimmed = name.trim();
  day.custom_name = trimmed.length > 0 ? trimmed : null;
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/**
 * Ajoute un exo à un jour du cycle en cours, puis fusionne d'éventuels doublons
 * équivalents. Avertit-mais-ne-contraint-pas : aucune validation d'équilibre ici.
 */
export async function addExerciseToCycleDay(
  dayIndex: number,
  exerciseId: string,
  nSets = 3,
): Promise<UserState> {
  const catalog = requireCatalog();
  const next = requireUserState();
  const plan = next.current_cycle_plan;
  if (plan === null) throw new Error('Aucun programme en cours.');
  const day = plan.days[dayIndex];
  if (day === undefined) throw new Error(`Jour ${dayIndex} introuvable.`);
  const n = Math.max(1, Math.min(10, Math.round(nSets)));
  day.exercises.push(
    makePlannedExercise({
      exercise_id: exerciseId,
      base_sets: n,
    }),
  );
  mergeEquivalentExercisesInPlan(plan, catalog);
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/** Retire un exo d'un jour du cycle en cours (par index de slot). */
export async function removeExerciseFromCycleDay(
  dayIndex: number,
  slotIndex: number,
): Promise<UserState> {
  const next = requireUserState();
  const plan = next.current_cycle_plan;
  if (plan === null) throw new Error('Aucun programme en cours.');
  const day = plan.days[dayIndex];
  if (day === undefined) throw new Error(`Jour ${dayIndex} introuvable.`);
  if (slotIndex < 0 || slotIndex >= day.exercises.length) {
    throw new Error(`Slot ${slotIndex} hors plage (${day.exercises.length}).`);
  }
  day.exercises.splice(slotIndex, 1);
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/**
 * Change le nombre de séries d'un exo d'un jour du cycle en
 * cours (édition chirurgicale ; toutes les semaines changent, historique
 * conservé). Bornes 1–10, identiques à l'ajout.
 */
export async function setCycleDayExerciseSets(
  dayIndex: number,
  slotIndex: number,
  nSets: number,
): Promise<UserState> {
  const next = requireUserState();
  const plan = next.current_cycle_plan;
  if (plan === null) throw new Error('Aucun programme en cours.');
  const day = plan.days[dayIndex];
  if (day === undefined) throw new Error(`Jour ${dayIndex} introuvable.`);
  const planned = day.exercises[slotIndex];
  if (planned === undefined) {
    throw new Error(`Slot ${slotIndex} hors plage (${day.exercises.length}).`);
  }
  const n = Math.max(1, Math.min(10, Math.round(nSets)));
  planned.base_sets = n;
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/**
 * Remplace `current_cycle_plan` par un template déjà édité
 * (récap d'onboarding : swaps + ajouts/retraits + renommages appliqués sur un
 * snapshot). Fusionne les doublons équivalents avant de persister, pour qu'on
 * enregistre exactement ce que l'utilisateur a vu et validé.
 */
export async function setCurrentCyclePlan(template: WeeklyTemplate): Promise<UserState> {
  const catalog = requireCatalog();
  const next = requireUserState();
  const plan = structuredClone(template);
  mergeEquivalentExercisesInPlan(plan, catalog);
  next.current_cycle_plan = plan;
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  return next;
}

// =============================================================================
// Saisie manuelle d'un plafond
// =============================================================================

export interface SetManualE1rmArgs {
  /** id de l'exo */
  readonly exerciseId: string;
  /** Exercice du catalog (pour effectiveLoadForE1rm — BW loaded/assisted). */
  readonly exercise: Exercise;
  /** Charge à 1 rep telle que saisie par l'user (interface externe : kg ajoutés). */
  readonly loadKg: number;
}

/**
 * Pose un plafond `e1rm[exoId]` à partir d'une charge à 1 rep saisie par
 * l'utilisateur (path "Je connais mon plafond" depuis le banner de calibration).
 *
 * Insère un snapshot daté pour que `e1rmConfidenceFor` bascule en `'measured'`
 * et que le banner disparaisse. Le 1RM = charge totale soulevée selon
 * `effectiveLoadForE1rm` (inclut le bodyweight pour BW loaded/assisted).
 */
export async function setManualE1rm(args: SetManualE1rmArgs): Promise<UserState> {
  const next = requireUserState();
  const e1rmTotal = effectiveLoadForE1rm(
    args.loadKg,
    args.exercise,
    next.profile.bodyweight_kg,
  );
  if (!Number.isFinite(e1rmTotal) || e1rmTotal <= 0) {
    throw new Error(`e1RM invalide : ${e1rmTotal}`);
  }
  next.e1rm[args.exerciseId] = e1rmTotal;
  const today = new Date();
  const dateStr =
    today.getFullYear() +
    '-' +
    String(today.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(today.getDate()).padStart(2, '0');
  await txCommitManualE1rm({
    state: next,
    exerciseId: args.exerciseId,
    e1rmTotal,
    date: dateStr,
    cycleIndex: next.cycle_index,
    weekInCycle: next.current_week_in_cycle,
  });

  // Si une séance est en cours et contient cet exo, recale les
  // charges des sets non-cochés à partir du nouveau plafond. Sinon l'exo
  // reste "coincé" sur les charges issues du bootstrap heuristique alors
  // que la confidence est passée à 'measured' (banner disparu mais charges
  // pas mises à jour → impression d'état intermédiaire).
  const store = useCoachOsStore.getState();
  const plan = store.currentSessionPlan;
  const sessionId = store.currentSessionId;
  const touched =
    plan !== null && plan.items.some((it) => it.exercise_id === args.exerciseId);
  if (plan !== null && sessionId !== null && touched) {
    const newItems = plan.items.map((it) =>
      it.exercise_id === args.exerciseId
        ? {
            exercise_id: it.exercise_id,
            sets: buildPrescriptions(next, args.exercise, e1rmTotal, it.sets.length),
          }
        : it,
    );
    const newPlan: SessionPlan = { ...plan, items: newItems };
    const entries = store.currentSessionEntries;
    const newEntries =
      entries === null
        ? entries
        : entries.map((row, i) => {
            const item = newItems[i];
            if (!item || item.exercise_id !== args.exerciseId) return row;
            return row.map((s, j) => {
              if (s.done) return s;
              const planSet = item.sets[j];
              if (!planSet) return s;
              const nextReps = s.reps === null ? planSet.reps : s.reps;
              return { ...s, load_kg: planSet.load_kg, reps: nextReps };
            });
          });
    await txUpdateSessionPlan(sessionId, newPlan, next, draftFor(newPlan, newEntries));
    useCoachOsStore.setState({
      userState: next,
      currentSessionPlan: newPlan,
      currentSessionEntries: newEntries,
    });
  } else {
    useCoachOsStore.setState({ userState: next });
  }
  await refreshHistory();
  return next;
}

/**
 * Réinitialise le plafond d'un exo : efface `state.e1rm[exo]` + tous
 * ses snapshots → l'exo repart en calibration (bootstrap reseed à la prochaine
 * séance), comme jamais fait. Déclenché depuis la fiche catalogue, et réutilisé
 * au changement d'objectif inter-cycle (cf. `endOfCycle`).
 */
export async function resetE1rm(exerciseId: string): Promise<UserState> {
  const next = requireUserState();
  delete next.e1rm[exerciseId];
  await txResetE1rm({ state: next, exerciseId });
  useCoachOsStore.setState({ userState: next });
  await refreshHistory();
  return next;
}

// =============================================================================
// Enregistrement d'un feedback
// =============================================================================

export async function recordFeedbackAndCommit(
  feedback: SessionFeedback,
): Promise<engine.RecordFeedbackResult> {
  const catalog = requireCatalog();
  const next = requireUserState();
  // On identifie les exos déjà calibrés (= au moins un snapshot
  // e1RM en BDD avant cette séance) pour distinguer "1re séance" (skipEma)
  // de "séances suivantes" (EMA standard).
  const snapshots = useCoachOsStore.getState().history.e1rmSnapshots;
  const calibratedExoIds = new Set(snapshots.map((s) => s.exercise_id));
  // 1re séance réelle du cycle ? (avant commit, l'historique reflète
  // encore l'état pré-feedback). Si oui, on (ré)ancre cycle.start_date dessus.
  const isFirstFeedbackOfCycle = !useCoachOsStore
    .getState()
    .history.feedbacks.some((f) => f.cycle_index === feedback.cycle_index);
  const summary = engine.recordFeedback(next, catalog, feedback, { calibratedExoIds });
  // Ne snapshote (→ confidence 'measured') que les MAJ DÉFINITIVES :
  // une séance tout-4+ ne marque pas l'exo
  // comme calibré (sinon le bandeau de calibration disparaîtrait à tort).
  const definitiveExoIds = new Set(
    Object.entries(summary)
      .filter(([, u]) => u !== null && u.definitive)
      .map(([id]) => id),
  );
  const sessionId = useCoachOsStore.getState().currentSessionId;
  await txCommitSessionFeedback({
    feedback,
    state: next,
    sessionId,
    anchorStartDate: isFirstFeedbackOfCycle,
    definitiveExoIds,
  });
  useCoachOsStore.setState({
    userState: next,
    currentSessionPlan: null,
    currentSessionId: null,
    currentSessionEntries: null,
  });
  await refreshHistory();
  // Sauvegarde cloud aux moments qui comptent. Jamais attendue,
  // jamais bloquante : `requestBackup` pose un drapeau et lance l'envoi en
  // arrière-plan (inerte sans compte, en démo ou hors ligne).
  requestBackup();
  return summary;
}

// =============================================================================
// Fin de semaine / fin de cycle
// =============================================================================

export async function endOfWeek(): Promise<engine.EndOfWeekResult> {
  const next = requireUserState();
  const result = engine.endOfWeek(next);
  await txEndOfWeek(next);
  useCoachOsStore.setState({
    userState: next,
    lastEndOfWeekReview: { event: result.event, cycle_index: result.cycle_index },
  });
  return result;
}

export interface EndOfCycleArgs {
  /**
   * Action choisie par l'utilisateur sur le bilan (ou imposée par un flux
   * "fin prématurée"). Défaut : `CONTINUER_PAREIL` (rétro-compat Conv #5a).
   */
  action?: SuggestedAction;
  /**
   * Mode de construction du nouveau cycle ('auto'|'manual'). Utilisé
   * par le restart d'onboarding. Si omis, on garde le mode courant.
   */
  nextBuildMode?: 'auto' | 'manual';
  /**
   * Pour `AJUSTER_OBJECTIFS` : nouveaux `muscle_goals` (les SUGGERE seront
   * recomposés via R1-R4). Si omis, on garde les goals actuels.
   */
  newMuscleGoals?: Record<string, MuscleGoal> | null;
}

// =============================================================================
// Édition du profil
// =============================================================================

/**
 * Remplace le `Profile` courant.
 *
 * Remet `volume_min` (seuils de croissance) à ses valeurs de départ
 * (`initialGrowthThresholds`). Tout le reste (e1rm, history, muscle_goals,
 * current_cycle_plan, équipement overrides…) est conservé : le programme
 * n'est pas refait.
 */
export async function updateProfile(profile: Profile): Promise<UserState> {
  const next = requireUserState();
  next.profile = profile;
  next.volume_min = initialGrowthThresholds();
  await txSaveUserStateOnly(next);
  useCoachOsStore.setState({ userState: next });
  requestBackup();
  return next;
}

// =============================================================================
// Override d'équipement par exo
// =============================================================================

/**
 * Pose ou met à jour un `EquipmentOverride` pour un exercice (inc_kg /
 * min_load_kg / max_load_kg). Utilisé quand le matériel local diffère du
 * catalogue (haltères qui s'incrémentent par 2 kg au lieu de 2.5,
 * cable stack capé à 80 kg…). Mis en cache dans `state.equipment_overrides`
 * ET persisté dans la table dédiée (idempotent).
 */
export async function setEquipmentOverride(
  exerciseId: string,
  override: EquipmentOverride,
): Promise<UserState> {
  const next = requireUserState();
  next.equipment_overrides[exerciseId] = override;
  await txSaveUserStateOnly(next);
  await dbUpsertOverride(exerciseId, override);
  useCoachOsStore.setState({ userState: next });
  return next;
}

/** Supprime l'override pour un exo (retour au catalogue par défaut). */
export async function clearEquipmentOverride(exerciseId: string): Promise<UserState> {
  const next = requireUserState();
  delete next.equipment_overrides[exerciseId];
  await txSaveUserStateOnly(next);
  await dbDeleteOverride(exerciseId);
  useCoachOsStore.setState({ userState: next });
  return next;
}

// =============================================================================
// Reset complet (Conv #6c — bouton "Réinitialiser l'app")
// =============================================================================

/**
 * Efface la DB IndexedDB de Coach OS + reset le store. Le catalogue reste
 * en mémoire pour pouvoir relancer l'onboarding immédiatement — ramené à ses
 * exos par défaut (C-1, cf. plus bas).
 *
 * Après appel, `useCoachOsStore.getState().userState === null` et
 * `bootstrapped === true` (DB en état propre et vide) — l'app peut router
 * vers `/welcome` sans repasser par le splash.
 *
 * Note : on garde volontairement `bootstrapped: true`. Mettre
 * `bootstrapped: false` ici déclenchait le `SplashScreen` d'`AppShell`,
 * mais `bootstrap()` n'y est appelé qu'au mount initial (deps `[]`) — donc
 * le splash restait figé jusqu'à un rafraîchissement complet de la page.
 */
export async function resetApp(): Promise<void> {
  await getDb().delete();
  resetDbInstance();
  // Le catalogue en mémoire est ramené aux exos par défaut. Il
  // portait jusqu'ici les exos custom du compte effacé : sur un téléphone
  // passé à quelqu'un d'autre (le cas même de la déconnexion), le suivant les
  // voyait dans son Catalogue alors qu'ils n'existent plus en base.
  const catalog = new Catalog(loadExercises());
  useCoachOsStore.setState({
    customExerciseIds: new Set<string>(),
    userState: null,
    currentSessionPlan: null,
    currentSessionId: null,
    currentSessionEntries: null,
    history: { sessions: [], feedbacks: [], e1rmSnapshots: [], cycles: [] },
    bootstrapped: true,
    lastEndOfWeekReview: null,
    lastCycleReview: null,
    catalog,
  });
  // Reset des dismissals LS de la démo. Sans ça, un user
  // qui reset l'app après avoir déjà vu la welcome overlay (via Profil >
  // Aide) skiperait l'intro lors du prochain onboarding auto-launch.
  try {
    localStorage.removeItem('coach-os.demo-welcome-seen');
    localStorage.removeItem('coach-os.welcome-dismissed');
  } catch {
    /* ignore */
  }
  // L'app repart vierge : on ne veut surtout pas qu'un drapeau
  // « à envoyer » survivant pousse cet état vide par-dessus le cloud.
  clearLocalBackupFlags();
}

// =============================================================================
// Import JSON (Conv #6c — bouton "Importer mes données")
// =============================================================================

/**
 * Importe un fichier JSON d'export Coach OS, remplace toute la DB, puis
 * recharge le store depuis la DB. Lance `ImportValidationError` si invalide.
 */
export async function importDataFromJson(json: string): Promise<void> {
  await importFromJsonString(json);
  await reloadStoreAfterImport();
}

/**
 * Même chemin, mais depuis un objet déjà désérialisé : le
 * `payload` `jsonb` d'un snapshot cloud arrive de PostgREST en JavaScript, il
 * serait absurde de le re-sérialiser pour le re-parser.
 *
 * La validation zod est **identique** à celle d'un fichier importé à la main
 * (`parseExportPayload`) : une sauvegarde cloud corrompue ou trop ancienne est
 * refusée avec la même `ImportValidationError`, et la DB n'est pas touchée.
 */
export async function importDataFromPayload(raw: unknown): Promise<void> {
  await importPayload(parseExportPayload(raw));
  await reloadStoreAfterImport();
}

/**
 * Recharge le store depuis la DB après un remplacement complet.
 *
 * Le **catalogue est rebâti**, pas seulement l'état : un import
 * remplace la table `userAddedExercises`, donc les exos custom du payload
 * n'existaient que dans Dexie et restaient absents du `Catalog` en mémoire
 * jusqu'au prochain démarrage de l'app. Symptôme après une restauration
 * cloud : les exos custom « disparaissent » (invisibles au Catalogue, et les
 * séances qui les référencent pointent vers un exo inconnu).
 */
async function reloadStoreAfterImport(): Promise<void> {
  const [{ catalog, customIds }, loadedState, loadedHistory] = await Promise.all([
    buildFullCatalog(),
    loadUserState(),
    loadHistorySnapshot(),
  ]);
  const { userState, history } = await migratePlafondModel(catalog, loadedState, loadedHistory);
  useCoachOsStore.setState({
    catalog,
    customExerciseIds: customIds,
    userState: alignStateOnDates(userState, history),
    history,
    bootstrapped: true,
    currentSessionPlan: null,
    currentSessionId: null,
    currentSessionEntries: null,
    lastEndOfWeekReview: null,
    lastCycleReview: null,
  });
}

/**
 * Termine le cycle en cours et démarre le suivant.
 *
 * Étapes :
 *   1. Génère le `CycleReview` du cycle clos (`engine.endOfCycle`).
 *   2. Applique les changements liés à `args.action` :
 *      - `AJUSTER_OBJECTIFS` : remplace `muscle_goals` (R1-R4 par-dessus).
 *      - `CONTINUER_PAREIL` (défaut) : rien à modifier.
 *   3. Bump `cycle_index += 1`, reset `current_week_in_cycle = 1`.
 *   4. Reconduit `current_cycle_plan` s'il existe (`carryOverManualPlan`) :
 *      c'est le programme du mode programme ; en mode Kotsh, l'ancien programme
 *      n'est plus lu mais reste écrit, pour que la 2.5.6 relise les données.
 *   5. Persiste (cycle clos archivé avec end_date=today, nouveau cycle créé).
 *
 * Utilisable aussi pour une **fin prématurée** (item Conv #18) : on archive
 * le cycle en cours même s'il n'a pas toutes ses séances faites, et on
 * démarre un nouveau cycle avec les paramètres modifiés.
 */
export async function endOfCycle(args: EndOfCycleArgs = {}) {
  const catalog = requireCatalog();
  const before = useCoachOsStore.getState().userState;
  if (before === null) throw new Error('userState non initialisé');
  const closedCycleIndex = before.cycle_index;
  const next = cloneState(before);

  // 1. Bilan du cycle qui se ferme.
  const review = engine.endOfCycle(next, catalog);

  // 2. Applique les changements demandés AVANT régénération du plan.
  // `newMuscleGoals` est appliqué dès qu'il est fourni, quelle
  // que soit l'action. Cas typique : l'onboarding partiel peut changer
  // les priorités musculaires ET le mode de construction en un seul flux ;
  // les deux modifs doivent tomber dans l'état.
  // Les intentions sont prises telles quelles : la fenêtre
  // « Équilibre » a déjà proposé les muscles à entretenir, rien n'est ajouté.
  if (args.newMuscleGoals) {
    next.muscle_goals = { ...args.newMuscleGoals };
  }

  // Plus aucune remise à zéro de Plafond ni de courbe
  // quand une intention change : le Plafond mesure, il ne dépend d'aucune cible.
  if (args.nextBuildMode !== undefined) {
    next.build_mode = args.nextBuildMode;
  }
  // 3. Bump cycle_index + reset state hebdo. On bump explicitement à
  //    `closedCycleIndex+1` (plutôt que `+= 1`) : la bascule de cycle passe
  //    exclusivement par ici — `advanceWeek` ne touche plus jamais au
  //    `cycle_index` (Conv A, plan 11 : branche w=5 retirée).
  next.cycle_index = closedCycleIndex + 1;
  next.current_week_in_cycle = 1;

  // 4. Reconduit le programme (mêmes exercices et séries) ; les charges
  //    montent via la recalibration appliquée à l'étape 1. Aucun programme
  //    n'est plus généré.
  if (before.current_cycle_plan !== null) {
    next.current_cycle_plan = carryOverManualPlan(
      before.current_cycle_plan,
      next.cycle_index,
    );
  }

  // 5. Persiste (cycle clos + nouveau cycle).
  await txEndOfCycle({
    state: next,
    review,
    closedCycleIndex,
  });
  await refreshHistory();
  useCoachOsStore.setState({
    userState: next,
    lastCycleReview: review,
    // Un nouveau cycle invalide toute séance en cours : sa ligne
    // DB `planned` vient d'être supprimée par `txEndOfCycle`, mais le store
    // gardait le `currentSessionPlan` → une séance « commencée » résiduelle
    // s'affichait sur aujourd'hui au lieu de laisser l'user planifier sa 1re
    // séance du cycle. On vide l'état de séance en cours.
    currentSessionPlan: null,
    currentSessionId: null,
    currentSessionEntries: null,
  });
  requestBackup();
  return review;
}

// =============================================================================
// Hook (objet stable d'API) — pour usage dans composants React
// =============================================================================

export interface EngineApi {
  bootstrap: typeof bootstrap;
  refreshHistory: typeof refreshHistory;
  startUser: typeof startUser;
  /** Remplace les favoris (fin de l'onboarding). */
  setFavoriteExercises: typeof setFavoriteExercises;
  /** Bascule un favori unifié (étoile catalogue/fiche). */
  toggleFavorite: typeof toggleFavorite;
  setRepRange: typeof setRepRange;
  /** Note libre par exercice. */
  setExerciseNote: typeof setExerciseNote;
  setManualE1rm: typeof setManualE1rm;
  resetE1rm: typeof resetE1rm;
  /** « Nouvelle séance » : la séance du jour, proposée ou reprise. */
  openTodaySession: typeof openTodaySession;
  /** Ouvre une séance prévue, ou reprend une séance commencée. */
  loadPlannedSessionForRunner: typeof loadPlannedSessionForRunner;
  /** Séance en cours : saisies et cartes, enregistrées à chaque changement. */
  updateSessionEntries: typeof updateSessionEntries;
  updateSessionCollapsed: typeof updateSessionCollapsed;
  /** Séance d'un autre jour restée en cours : la trouver, la terminer à sa date. */
  findUnfinishedSession: typeof findUnfinishedSession;
  finishUnfinishedSession: typeof finishUnfinishedSession;
  /** Note un jour au calendrier (séance prévue, sans exercice). */
  noteDay: typeof noteDay;
  replaceSessionExercise: typeof replaceSessionExercise;
  cancelPlannedSession: typeof cancelPlannedSession;
  skipCurrentSession: typeof skipCurrentSession;
  recordFeedbackAndCommit: typeof recordFeedbackAndCommit;
  endOfWeek: typeof endOfWeek;
  endOfCycle: typeof endOfCycle;
  updateProfile: typeof updateProfile;
  setEquipmentOverride: typeof setEquipmentOverride;
  clearEquipmentOverride: typeof clearEquipmentOverride;
  resetApp: typeof resetApp;
  importDataFromJson: typeof importDataFromJson;
  /** Restauration depuis un snapshot cloud déjà désérialisé. */
  importDataFromPayload: typeof importDataFromPayload;
  /** Gestion des exos custom (table userAddedExercises). */
  addCustomExercise: typeof addCustomExercise;
  removeCustomExercise: typeof removeCustomExercise;
  /** Flexibilité runtime (ajout/retrait exos en séance). */
  addExerciseToCurrentSession: typeof addExerciseToCurrentSession;
  removeExerciseFromCurrentSession: typeof removeExerciseFromCurrentSession;
  /** Remplace tous les exercices de la séance (Tout retirer, Remettre, favoris cochés). */
  setCurrentSessionItems: typeof setCurrentSessionItems;
  /** Une série de plus sur un exercice de la séance. */
  addSetToCurrentSessionItem: typeof addSetToCurrentSessionItem;
  /** Édition chirurgicale du cycle en cours (exos / nom). */
  renameCycleDay: typeof renameCycleDay;
  addExerciseToCycleDay: typeof addExerciseToCycleDay;
  removeExerciseFromCycleDay: typeof removeExerciseFromCycleDay;
  /** Change le nombre de séries d'un exo du cycle en cours. */
  setCycleDayExerciseSets: typeof setCycleDayExerciseSets;
  /** Persiste le template édité du récap d'onboarding. */
  setCurrentCyclePlan: typeof setCurrentCyclePlan;
}

export function useEngine(): EngineApi {
  return useMemo<EngineApi>(
    () => ({
      bootstrap,
      refreshHistory,
      startUser,
      setFavoriteExercises,
      toggleFavorite,
      setRepRange,
      setExerciseNote,
      setManualE1rm,
      resetE1rm,
      openTodaySession,
      loadPlannedSessionForRunner,
      updateSessionEntries,
      updateSessionCollapsed,
      findUnfinishedSession,
      finishUnfinishedSession,
      noteDay,
      replaceSessionExercise,
      cancelPlannedSession,
      skipCurrentSession,
      recordFeedbackAndCommit,
      endOfWeek,
      endOfCycle,
      updateProfile,
      setEquipmentOverride,
      clearEquipmentOverride,
      resetApp,
      importDataFromJson,
      importDataFromPayload,
      addCustomExercise,
      removeCustomExercise,
      addExerciseToCurrentSession,
      removeExerciseFromCurrentSession,
      setCurrentSessionItems,
      addSetToCurrentSessionItem,
      renameCycleDay,
      addExerciseToCycleDay,
      removeExerciseFromCycleDay,
      setCycleDayExerciseSets,
      setCurrentCyclePlan,
    }),
    [],
  );
}
