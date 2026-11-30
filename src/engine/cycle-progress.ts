/**
 * Progression de force sur un cycle : Plafond de fin moins Plafond de début.
 *
 * Tout se lit dans les instantanés (le Plafond exact après chaque mesure), les
 * mêmes que la courbe Force. Rien n'est enregistré dans le bilan : un cycle en
 * cours, clos ou archivé de longue date se lit donc avec le même calcul.
 *
 *  - fin : dernier Plafond mesuré pendant le cycle ;
 *  - début : dernier Plafond mesuré avant le cycle. Les gains des cycles
 *    s'additionnent donc exactement ;
 *  - exercice nouveau : le début est sa première mesure. Avec une seule mesure,
 *    il n'y a rien à comparer et l'exercice n'apparaît pas.
 *
 * Ne jamais prendre une série isolée comme début : elle n'est pas lissée et
 * souvent la moins fatiguée (2,4 reps au-dessus du Plafond en moyenne sur un
 * historique réel), ce qui transforme des progrès en baisses.
 */

import type { Catalog } from './catalog';
import { sessionMeasure } from './feedback';
import type { SessionFeedback } from './models';
import { exercisePrimaires } from './models';

export interface ForceChange {
  /** Variation du Plafond, en kg. */
  readonly kg: number;
  /**
   * La même variation en reps, à la charge de la dernière séance mesurée :
   * c'est elle qui se compare d'un exercice à l'autre. `null` sans séance
   * mesurée (Plafonds saisis à la main).
   */
  readonly reps: number | null;
}

export interface PlafondSnapshot {
  readonly date: string;
  readonly exercise_id: string;
  readonly e1rm: number;
  readonly cycle_index: number;
}

/**
 * Ce que vaut une rep de Plafond pour un exercice, à la charge de sa dernière
 * séance mesurée parmi `sessions`. `null` si aucune ne l'est.
 */
export function latestRepKg(
  exerciseId: string,
  sessions: readonly SessionFeedback[],
  catalog: Catalog,
  bodyweightKg: number,
): number | null {
  const exercise = catalog.get(exerciseId);
  let date = '';
  let repKg: number | null = null;
  for (const s of sessions) {
    if (s.seance_date < date) continue;
    const measure = sessionMeasure(s.sets, exercise, bodyweightKg);
    if (measure === null) continue;
    date = s.seance_date;
    repKg = measure.repKg;
  }
  return repKg;
}

/** Variation du Plafond de chaque exercice mesuré pendant le cycle. */
export function cycleForceChanges(args: {
  cycleIndex: number;
  snapshots: readonly PlafondSnapshot[];
  sessions: readonly SessionFeedback[];
  catalog: Catalog;
  bodyweightKg: number;
}): Record<string, ForceChange> {
  const { cycleIndex, snapshots, sessions, catalog, bodyweightKg } = args;
  const before: Record<string, number> = {};
  const during: Record<string, number[]> = {};
  // Par cycle puis par date : deux cycles peuvent se toucher le même jour. Le tri
  // est stable, donc deux mesures du même jour gardent leur ordre.
  const ordered = [...snapshots].sort(
    (a, b) => a.cycle_index - b.cycle_index || a.date.localeCompare(b.date),
  );
  for (const s of ordered) {
    if (!catalog.has(s.exercise_id) || !Number.isFinite(s.e1rm) || s.e1rm <= 0) continue;
    if (s.cycle_index < cycleIndex) before[s.exercise_id] = s.e1rm;
    else if (s.cycle_index === cycleIndex) (during[s.exercise_id] ??= []).push(s.e1rm);
  }

  const upToCycle = sessions.filter((s) => s.cycle_index <= cycleIndex);
  const out: Record<string, ForceChange> = {};
  for (const [exId, values] of Object.entries(during)) {
    const known = before[exId];
    if (known === undefined && values.length < 2) continue;
    const kg = values[values.length - 1]! - (known ?? values[0]!);
    const repKg = latestRepKg(exId, upToCycle, catalog, bodyweightKg);
    out[exId] = { kg, reps: repKg === null ? null : kg / repKg };
  }
  return out;
}

/**
 * Variation moyenne par muscle, **en reps** : en kg, une machine lourde pèserait
 * plus qu'un petit exercice. Un exercice compte pour ses muscles principaux.
 */
export function muscleForceChanges(
  changes: Readonly<Record<string, ForceChange>>,
  catalog: Catalog,
): Record<string, number> {
  const byMuscle: Record<string, number[]> = {};
  for (const [exId, { reps }] of Object.entries(changes)) {
    if (reps === null || !catalog.has(exId)) continue;
    for (const m of exercisePrimaires(catalog.get(exId))) (byMuscle[m] ??= []).push(reps);
  }
  return Object.fromEntries(
    Object.entries(byMuscle).map(([m, v]) => [m, v.reduce((a, b) => a + b, 0) / v.length]),
  );
}
