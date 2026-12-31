/**
 * « Meilleur progrès » : l'exercice dont le Plafond a le plus monté, en
 * pourcentage, sur 30 jours. Si rien n'a monté, on élargit la période plutôt que
 * de montrer une baisse.
 *
 * Référence : recherche/22_sans_cycles.md, §2.
 */

import type { E1rmSnapshotRow } from '@/db/schema';
import type { Catalog } from '@/engine/catalog';
import { addDaysToKey } from '@/engine/dates';

/** Séances mesurées à partir desquelles une progression est crédible. */
export const MIN_MEASURES = 4;
/** Hausse minimale, en pourcentage. */
const MIN_GAIN = 1;
/** Périodes essayées dans l'ordre ; `null` : depuis le début. */
const PERIODS = [30, 90, null] as const;

export interface BestProgress {
  readonly exercise_id: string;
  /** Hausse du Plafond, en pourcentage, non arrondie. */
  readonly percent: number;
  /** Période en jours, `null` pour « depuis le début ». */
  readonly days: number | null;
}

export type Snapshots = readonly Pick<E1rmSnapshotRow, 'date' | 'exercise_id' | 'e1rm'>[];

export interface Measure {
  readonly date: string;
  readonly plafond: number;
}

/** Une mesure par exercice et par jour, la dernière, dans l'ordre des dates. */
export function measuresByExercise(
  snapshots: Snapshots,
  catalog: Catalog,
  today: string,
): Map<string, Measure[]> {
  const byDay = new Map<string, Map<string, number>>();
  for (const { date, exercise_id, e1rm } of snapshots) {
    if (date > today || !catalog.has(exercise_id) || !(e1rm > 0)) continue;
    const days = byDay.get(exercise_id) ?? new Map<string, number>();
    byDay.set(exercise_id, days.set(date, e1rm));
  }
  return new Map(
    [...byDay].map(([id, days]) => [
      id,
      [...days]
        .map(([date, plafond]) => ({ date, plafond }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    ]),
  );
}

/** Au moins un exercice a assez de séances mesurées pour montrer une progression. */
export function hasEnoughMeasures(
  snapshots: Snapshots,
  catalog: Catalog,
  today: string,
): boolean {
  return [...measuresByExercise(snapshots, catalog, today).values()].some(
    (measures) => measures.length >= MIN_MEASURES,
  );
}

export function bestProgress(
  snapshots: Snapshots,
  catalog: Catalog,
  today: string,
): BestProgress | null {
  const exercises = [...measuresByExercise(snapshots, catalog, today)].filter(
    ([, measures]) => measures.length >= MIN_MEASURES,
  );
  for (const days of PERIODS) {
    const start = days === null ? null : addDaysToKey(today, -days);
    let best: BestProgress | null = null;
    for (const [exercise_id, measures] of exercises) {
      const last = measures.at(-1)!;
      if (start !== null && last.date <= start) continue;
      // À défaut de mesure avant la période : la deuxième, la première étant souvent fausse.
      const before = start === null ? undefined : measures.filter((m) => m.date <= start).at(-1);
      const percent = (last.plafond / (before ?? measures[1]!).plafond - 1) * 100;
      if (percent >= MIN_GAIN && percent > (best?.percent ?? 0)) {
        best = { exercise_id, percent, days };
      }
    }
    if (best !== null) return best;
  }
  return null;
}
