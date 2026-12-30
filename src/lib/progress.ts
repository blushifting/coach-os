/**
 * Sélecteurs purs pour l'onglet Progrès.
 *
 * Volume : séries pondérées sur une fenêtre glissante, un seul repère par muscle
 * selon son objectif, une zone haute commune (20 séries par semaine), une échelle
 * commune par écran. Force : courbes de Plafond.
 *
 * Tout est pur : aucune dépendance au store ni à la DB.
 */

import type { Catalog } from '@/engine/catalog';
import type { E1rmSnapshotRow, FeedbackRow } from '@/db/schema';
import type { SessionFeedback, UserState } from '@/engine/models';
import { displayMark, SETS_EPSILON, VOLUME_HIGH_MARK, volumeMark } from '@/engine/volume';
import { addDaysToKey, daysBetween } from '@/engine/dates';
import { latestRepKg } from '@/engine/feedback';
import { PERIOD_DAYS } from '@/engine/goals-check';
import { dateKey, parseDateKey } from '@/lib/dashboard';

// =============================================================================
// Helpers communs
// =============================================================================

/**
 * Construit le mapping `exercise_id → { muscle: coef }` exploité par les
 * sélecteurs de volume.
 */
export function buildMusclesOf(
  catalog: Catalog,
): Readonly<Record<string, Readonly<Record<string, number>>>> {
  const out: Record<string, Record<string, number>> = {};
  for (const ex of catalog.all()) {
    out[ex.id] = { ...ex.muscles };
  }
  return out;
}

/**
 * Sommes par muscle des coefficients sur un sous-ensemble de feedbacks.
 * Une série compte autant que `muscles[m]` (1.0 si primaire, 0.5 si synergiste).
 */
export function sumMuscleSets(
  feedbacks: readonly SessionFeedback[],
  musclesOf: Readonly<Record<string, Readonly<Record<string, number>>>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const fb of feedbacks) {
    for (const set of fb.sets) {
      const muscles = musclesOf[set.exercise_id] ?? {};
      for (const [m, c] of Object.entries(muscles)) {
        out[m] = (out[m] ?? 0) + c;
      }
    }
  }
  return out;
}

// =============================================================================
// 1. Volume hebdo d'un muscle : repère, zone haute, statut
// =============================================================================

/**
 * Statut d'un volume hebdo (séries pondérées), dump 2.4 :
 * - `non_travaille` : aucune série ;
 * - `sous_repere` : sous le repère de l'intention (seuil de croissance pour un
 *   muscle à développer, plancher d'entretien pour un muscle à entretenir) ;
 * - `ok` : du repère jusqu'à la zone haute ;
 * - `eleve` : au-delà de la zone haute (20 séries), pour tous les muscles. Un
 *   constat (« beau total, tu peux t'arrêter là »), jamais un frein ;
 * - `sans_objectif` : muscle sans objectif, sous la zone haute : on compte les
 *   séries, sans repère ni alerte.
 */
export type CoverageStatus =
  | 'non_travaille'
  | 'sous_repere'
  | 'ok'
  | 'eleve'
  | 'sans_objectif';

type VolumeState = Pick<UserState, 'volume_min' | 'muscle_goals'>;
type MusclesOf = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** Repère hebdo affiché de ce muscle (cf. `volumeMark`), `null` sans objectif. */
export function weeklyMark(state: VolumeState, muscle: string): number | null {
  return displayMark(volumeMark(state, muscle));
}

/** Classe un volume (séries pondérées) par rapport au repère et à la zone haute. */
export function classifyVolume(sets: number, mark: number | null): CoverageStatus {
  if (sets < SETS_EPSILON) return 'non_travaille';
  if (sets > VOLUME_HIGH_MARK + SETS_EPSILON) return 'eleve';
  if (mark === null) return 'sans_objectif';
  if (sets < mark - SETS_EPSILON) return 'sous_repere';
  return 'ok';
}

/**
 * Échelle commune des barres d'un écran : la zone haute (20 séries), qui
 * fait le bout de la barre, allongée seulement si un muscle la dépasse. Deux
 * barres d'un même écran se comparent donc à l'œil.
 */
export function volumeScale(values: Iterable<number>): number {
  let max = VOLUME_HIGH_MARK;
  for (const v of values) if (v > max) max = v;
  return max;
}

export interface MuscleCoverage {
  readonly muscle: string;
  readonly sets: number;
  /** Repère affiché (seuil ou plancher), `null` sans objectif. */
  readonly mark: number | null;
  readonly status: CoverageStatus;
}

/** Jours glissants sur lesquels se compte le volume. */
export const VOLUME_DAYS = 7;

/** Séries pondérées par muscle sur les `days` jours qui finissent le jour `date`, inclus. */
export function rollingSets(
  feedbacks: readonly SessionFeedback[],
  musclesOf: MusclesOf,
  date: string,
  days = VOLUME_DAYS,
): Record<string, number> {
  const from = addDaysToKey(date, 1 - days);
  return sumMuscleSets(
    feedbacks.filter((f) => f.seance_date >= from && f.seance_date <= date),
    musclesOf,
  );
}

/** Progrès › Volume : les 7 derniers jours, ou la moyenne par semaine sur 4 semaines. */
export type VolumePeriod = typeof VOLUME_DAYS | typeof PERIOD_DAYS;
export const VOLUME_PERIODS: readonly VolumePeriod[] = [VOLUME_DAYS, PERIOD_DAYS];

export interface WeeklyVolume {
  /** Premier jour compté, `YYYY-MM-DD`. */
  readonly from: string;
  /** Séries pondérées par semaine, par muscle. */
  readonly sets: Readonly<Record<string, number>>;
}

/** Date de la première séance, `null` sans séance. */
export function firstSessionDate(feedbacks: readonly SessionFeedback[]): string | null {
  return feedbacks.reduce<string | null>(
    (first, f) => (first === null || f.seance_date < first ? f.seance_date : first),
    null,
  );
}

/**
 * Séries par semaine sur la période qui finit le jour `date`. Avec moins de quatre
 * semaines d'historique, la moyenne porte sur les jours écoulés depuis la première
 * séance (`firstDate`), 7 au moins.
 */
export function weeklyVolume(
  feedbacks: readonly SessionFeedback[],
  musclesOf: MusclesOf,
  date: string,
  period: VolumePeriod,
  firstDate: string | null,
): WeeklyVolume {
  const elapsed = firstDate === null ? 0 : daysBetween(firstDate, date) + 1;
  const days = Math.min(period, Math.max(VOLUME_DAYS, elapsed));
  const sets = rollingSets(feedbacks, musclesOf, date, days);
  return {
    from: addDaysToKey(date, 1 - days),
    sets: Object.fromEntries(
      Object.entries(sets).map(([muscle, n]) => [muscle, (n * VOLUME_DAYS) / days]),
    ),
  };
}

export type VolumeCell = 'eleve' | 'atteint' | 'commence' | 'rien';

export interface VolumeSummary {
  /** Muscles qui ont un objectif. */
  readonly tracked: number;
  /** Ceux dont l'objectif est atteint (volume élevé compris). */
  readonly reached: number;
  /** Une case par muscle suivi, de la plus remplie à la moins remplie. */
  readonly cells: readonly VolumeCell[];
}

const CELL_ORDER: readonly VolumeCell[] = ['eleve', 'atteint', 'commence', 'rien'];

/** Tuile « Volume » de l'accueil : où en est chaque muscle suivi, sur 7 jours. */
export function volumeSummary(
  state: VolumeState,
  sets: Readonly<Record<string, number>>,
): VolumeSummary {
  const cells = Object.keys(state.muscle_goals).flatMap((muscle): VolumeCell[] => {
    const mark = weeklyMark(state, muscle);
    if (mark === null) return [];
    const status = classifyVolume(sets[muscle] ?? 0, mark);
    if (status === 'eleve') return ['eleve'];
    if (status === 'ok') return ['atteint'];
    return [status === 'sous_repere' ? 'commence' : 'rien'];
  });
  cells.sort((a, b) => CELL_ORDER.indexOf(a) - CELL_ORDER.indexOf(b));
  return {
    tracked: cells.length,
    reached: cells.filter((c) => c === 'eleve' || c === 'atteint').length,
    cells,
  };
}

export interface AddedVolumeOvershoot {
  readonly muscle: string;
  /** Séries pondérées projetées après ajout. */
  readonly projected: number;
}

/**
 * Muscles qu'un exercice ajouté (`addedSets`
 * séries) ferait passer **au-delà de la zone haute** (20 séries pondérées), pour
 * tous les muscles, avec ou sans objectif.
 *
 * `recentSets` = séries pondérées déjà engagées en 7 jours, par
 * muscle. Sert à l'avertissement non bloquant « Volume élevé » à l'ajout d'un
 * exercice. Pur. Trié du plus chargé au moins chargé.
 */
export function addedVolumeOvershoot(
  exoMuscles: Readonly<Record<string, number>>,
  addedSets: number,
  recentSets: Readonly<Record<string, number>>,
): AddedVolumeOvershoot[] {
  const out: AddedVolumeOvershoot[] = [];
  for (const [muscle, coef] of Object.entries(exoMuscles)) {
    if (coef <= 0) continue;
    const projected = (recentSets[muscle] ?? 0) + addedSets * coef;
    if (projected > VOLUME_HIGH_MARK + SETS_EPSILON) {
      out.push({ muscle, projected });
    }
  }
  out.sort((a, b) => b.projected - a.projected);
  return out;
}

// =============================================================================
// 2. Formatages utilitaires (purs)
// =============================================================================

/**
 * Libellé court FR d'un muscle pour titres, listes et badges.
 *
 * Capitalize sans article ("Pectoraux", pas "les pectoraux"). Les noms
 * tordus du dictionnaire interne (`dos_largeur`, `trapezes_hauts`,
 * `deltos_lateraux`, ...) sont mappés vers leur nom français usuel.
 *
 * Pour une utilisation dans une phrase ("Cible les pectoraux"), `lib/
 * catalog-filter.ts` toLowercase puis insère sans article.
 */
const MUSCLE_LABEL_FR: Readonly<Record<string, string>> = {
  pectoraux: 'Pectoraux',
  // Terminologie anatomique : "Grand dorsal" plutôt que
  // "Dos en largeur", "Trapèzes / rhomboïdes" plutôt que "Dos en épaisseur".
  dos_largeur: 'Grand dorsal',
  dos_epaisseur: 'Trapèzes / rhomboïdes',
  trapezes_hauts: 'Trapèzes hauts',
  quadriceps: 'Quadriceps',
  ischios: 'Ischio-jambiers',
  fessiers: 'Fessiers',
  adducteurs: 'Adducteurs',
  mollets: 'Mollets',
  deltos_anterieurs: 'Deltoïdes antérieurs',
  deltos_lateraux: 'Deltoïdes latéraux',
  deltos_posterieurs: 'Deltoïdes postérieurs',
  biceps: 'Biceps',
  triceps: 'Triceps',
  abdos: 'Abdominaux',
  obliques: 'Obliques',
  lombaires: 'Lombaires',
};

export function muscleLabel(muscle: string): string {
  const known = MUSCLE_LABEL_FR[muscle];
  if (known !== undefined) return known;
  // Fallback Capitalize underscore-split (muscle inconnu du dictionnaire).
  return muscle
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

/** Muscles cités dans une phrase : « pectoraux, triceps et épaules ». */
export function muscleListInSentence(muscles: readonly string[]): string {
  return listInSentence(muscles.map(muscleInSentence));
}

/** « tes pectoraux et ton grand dorsal ». */
export function yourMusclesInSentence(muscles: readonly string[]): string {
  return listInSentence(
    muscles.map((m) => `${isSingularMuscle(m) ? 'ton' : 'tes'} ${muscleInSentence(m)}`),
  );
}

/** Tous les muscles se disent au pluriel, sauf le grand dorsal. */
export function isSingularMuscle(muscle: string): boolean {
  return muscle === 'dos_largeur';
}

function muscleInSentence(muscle: string): string {
  const label = muscleLabel(muscle);
  return label.charAt(0).toLowerCase() + label.slice(1);
}

function listInSentence(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
}

// =============================================================================
// 3. Courbe Force (onglet Progrès)
// =============================================================================

export interface E1rmPoint {
  /** seance_date au format YYYY-MM-DD (clé d'agrégation). */
  readonly date: string;
  /** Plafond après la séance de cette date. */
  readonly e1rm: number;
}

export interface ExerciseE1rmSeries {
  readonly exercise_id: string;
  readonly nom_fr: string;
  readonly points: ReadonlyArray<E1rmPoint>;
  /** Plafond actuel = dernier point. */
  readonly current: number;
  /** Plafond initial = premier point. Sert au calcul du delta %. */
  readonly initial: number;
  /** Pourcentage d'évolution (current/initial − 1) × 100. */
  readonly deltaPct: number;
  /** La même évolution en reps, pour sa couleur (`forceTrend`). */
  readonly deltaReps: number | null;
  /** Ce que vaut une rep de Plafond, à la charge de la dernière séance mesurée. */
  readonly repKg: number | null;
}

/**
 * Historique du Plafond (onglet Force) construit à partir des instantanés
 * persistés (`e1rmSnapshots`) : la valeur EXACTE du Plafond après chaque mesure
 * définitive, la même que le bilan de séance.
 *
 * Mises à jour provisoires (séance trop facile) : pas d'instantané, donc pas de
 * point. Un Plafond saisi à la main avant la 3.2 en a créé un.
 *
 * Ne renvoie que les exos avec ≥ 2 points. Tri par date de la dernière mesure
 * décroissante (B-1/B-2 du dump 2.2.0) ; aucune troncature, l'UI pagine.
 */
export function computeE1rmSeriesFromSnapshots(
  snapshots: ReadonlyArray<E1rmSnapshotRow>,
  catalog: Catalog,
  feedbacks: ReadonlyArray<FeedbackRow>,
  bodyweightKg: number,
): ExerciseE1rmSeries[] {
  // Un seul point par (exo, date) : le dernier instantané de la journée fait foi.
  const byExo = new Map<string, Map<string, number>>();
  for (const snap of snapshots) {
    if (!Number.isFinite(snap.e1rm) || snap.e1rm <= 0) continue;
    if (!catalog.has(snap.exercise_id)) continue;
    let inner = byExo.get(snap.exercise_id);
    if (inner === undefined) {
      inner = new Map<string, number>();
      byExo.set(snap.exercise_id, inner);
    }
    inner.set(snap.date, snap.e1rm);
  }

  const sessions = feedbacks.map((r) => r.feedback);
  const result: ExerciseE1rmSeries[] = [];
  for (const [exId, dateMap] of byExo) {
    if (dateMap.size < 2) continue;
    const exercise = catalog.get(exId);
    const points: E1rmPoint[] = [...dateMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, e1rm]) => ({ date, e1rm }));
    const repKg = latestRepKg(exercise, sessions, bodyweightKg);
    result.push(
      seriesOf({ exercise_id: exId, nom_fr: exercise.nom_fr, repKg }, points),
    );
  }

  result.sort((a, b) => {
    // Récence d'abord (dernière mesure la plus récente en tête).
    const lastA = a.points[a.points.length - 1]!.date;
    const lastB = b.points[b.points.length - 1]!.date;
    if (lastA !== lastB) return lastB.localeCompare(lastA);
    if (b.current !== a.current) return b.current - a.current;
    return a.exercise_id.localeCompare(b.exercise_id);
  });
  return result;
}

function seriesOf(
  { exercise_id, nom_fr, repKg }: Pick<
    ExerciseE1rmSeries,
    'exercise_id' | 'nom_fr' | 'repKg'
  >,
  points: E1rmPoint[],
): ExerciseE1rmSeries {
  const initial = points[0]!.e1rm;
  const current = points[points.length - 1]!.e1rm;
  return {
    exercise_id,
    nom_fr,
    points,
    current,
    initial,
    deltaPct: initial > 0 ? (current / initial - 1) * 100 : 0,
    deltaReps: repKg === null ? null : (current - initial) / repKg,
    repKg,
  };
}

/**
 * Périodes de l'onglet Force : en nombre de séances (propre à chaque exercice), en
 * mois (commune à toutes les cartes), ou tout l'historique.
 */
export const FORCE_WINDOW_DAYS = 91;
export const FORCE_WINDOW_SESSIONS = 12;

/** Garde les `count` dernières mesures de chaque série. */
export function lastForceSeries(
  series: ReadonlyArray<ExerciseE1rmSeries>,
  count: number,
): ExerciseE1rmSeries[] {
  return series.map((s) =>
    s.points.length <= count ? s : seriesOf(s, s.points.slice(-count)),
  );
}

/**
 * Restreint les séries aux mesures faites depuis `fromDate` (incluse). Une série
 * qui garde moins de deux points sort de la liste ; la variation en % se calcule
 * sur la période gardée.
 */
export function windowForceSeries(
  series: ReadonlyArray<ExerciseE1rmSeries>,
  fromDate: string,
): ExerciseE1rmSeries[] {
  const out: ExerciseE1rmSeries[] = [];
  for (const s of series) {
    const points = s.points.filter((p) => p.date >= fromDate);
    if (points.length < 2) continue;
    out.push(seriesOf(s, points));
  }
  return out;
}

/**
 * À partir de cet écart entre deux mesures, le
 * segment de courbe est dessiné en pointillé avec sa durée. Sur l'export d'Azur
 * du 11/11, 90 % des écarts entre deux mesures d'un exercice font moins de
 * 26 jours (médiane : 4) ; au-delà, c'est un exercice sorti du programme.
 */
export const FORCE_GAP_DAYS = 21;

export interface ForceChartLayout {
  /** Position horizontale de chaque point, de 0 (début de l'axe) à 1 (fin). */
  readonly xs: readonly number[];
  /** Segments longs : index du point d'arrivée et durée en semaines (arrondie). */
  readonly gaps: ReadonlyArray<{ readonly index: number; readonly weeks: number }>;
  /** Premiers du mois tombant sur l'axe, avec leur libellé court (« oct. »). */
  readonly monthTicks: ReadonlyArray<{ readonly x: number; readonly label: string }>;
}

const DAY_MS = 86_400_000;
const dayNumber = (key: string): number => Math.round(parseDateKey(key).getTime() / DAY_MS);

/**
 * Géométrie de l'axe du temps d'une courbe Force.
 * L'axe va de `from` à `to` à l'échelle réelle : une pause garde sa vraie
 * longueur (décision d'Azur : rester fidèle à la chronologie).
 */
export function forceChartLayout(
  points: ReadonlyArray<{ readonly date: string }>,
  from: string,
  to: string,
): ForceChartLayout {
  const d0 = dayNumber(from);
  const span = Math.max(1, dayNumber(to) - d0);
  const xOf = (key: string) => Math.min(1, Math.max(0, (dayNumber(key) - d0) / span));

  const gaps: { index: number; weeks: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const days = dayNumber(points[i]!.date) - dayNumber(points[i - 1]!.date);
    if (days >= FORCE_GAP_DAYS) gaps.push({ index: i, weeks: Math.round(days / 7) });
  }

  const monthTicks: { x: number; label: string }[] = [];
  const cursor = parseDateKey(from);
  cursor.setDate(1);
  for (;;) {
    cursor.setMonth(cursor.getMonth() + 1);
    const key = dateKey(cursor);
    if (key > to) break;
    monthTicks.push({
      x: xOf(key),
      label: cursor.toLocaleDateString('fr-FR', { month: 'short' }),
    });
  }

  return {
    xs: points.map((p) => xOf(p.date)),
    gaps,
    monthTicks,
  };
}
