/**
 * Bilan d'une séance, relu à sa date depuis l'historique : le même juste après la
 * séance et des mois plus tard. Module pur.
 *
 * Seuls les objectifs sont ceux d'aujourd'hui : les anciens ne sont pas gardés.
 */

import type { E1rmSnapshotRow } from '@/db/schema';
import type { Catalog } from '@/engine/catalog';
import { sessionMeasure } from '@/engine/feedback';
import type { SessionFeedback, UserState } from '@/engine/models';
import {
  buildMusclesOf,
  classifyVolume,
  rollingSets,
  sumMuscleSets,
  weeklyMark,
  type CoverageStatus,
} from '@/lib/progress';

export interface Range {
  readonly min: number;
  readonly max: number;
}

export interface ExerciseDone {
  readonly exerciseId: string;
  readonly sets: number;
  /** Reps par série, de la plus courte à la plus longue. */
  readonly reps: Range;
  readonly loadKg: Range;
}

export interface SessionMuscleVolume {
  readonly muscle: string;
  /** Séries pondérées apportées par cette séance. */
  readonly sessionSets: number;
  /** Séries pondérées des 7 jours qui finissent ce jour-là, séance comprise. */
  readonly total: number;
  /** Objectif du muscle, `null` sans objectif. */
  readonly mark: number | null;
  readonly status: CoverageStatus;
  /** Dans cette séance, il a seulement aidé : ses séries comptent pour une demie. */
  readonly helped: boolean;
}

export interface PlafondChange {
  readonly exerciseId: string;
  /** Plafond avant ce jour, `null` à la première mesure. */
  readonly oldE: number | null;
  readonly newE: number;
  /**
   * Écart en reps entre la mesure de la séance, **avant lissage**, et le Plafond
   * d'avant : c'est lui qui donne la tendance (`forceTrend`). `null` à la
   * première mesure ou sans série informative.
   */
  readonly gainReps: number | null;
}

export interface SessionReport {
  readonly date: string;
  readonly setsCount: number;
  /** Dans l'ordre où ils ont été faits. */
  readonly exercises: readonly ExerciseDone[];
  /** Muscles travaillés, le plus servi par la séance d'abord. */
  readonly muscleVolume: readonly SessionMuscleVolume[];
  /** Plafonds mesurés ce jour-là : premières mesures, puis plus grands écarts. */
  readonly plafondChanges: readonly PlafondChange[];
}

export interface ReportSources {
  readonly state: UserState;
  readonly catalog: Catalog;
  readonly feedbacks: readonly SessionFeedback[];
  readonly snapshots: readonly Pick<E1rmSnapshotRow, 'date' | 'exercise_id' | 'e1rm'>[];
}

function widen(range: Range | undefined, value: number): Range {
  if (range === undefined) return { min: value, max: value };
  return { min: Math.min(range.min, value), max: Math.max(range.max, value) };
}

function exercisesDone(sets: SessionFeedback['sets']): ExerciseDone[] {
  const out = new Map<string, ExerciseDone>();
  for (const { exercise_id: id, reps_done, load_kg } of sets) {
    const known = out.get(id);
    out.set(id, {
      exerciseId: id,
      sets: (known?.sets ?? 0) + 1,
      reps: widen(known?.reps, reps_done),
      loadKg: widen(known?.loadKg, load_kg),
    });
  }
  return [...out.values()];
}

/** Bilan du jour `date`, ou `null` si aucune séance n'y est enregistrée. */
export function sessionReport(src: ReportSources, date: string): SessionReport | null {
  const { state, catalog, feedbacks, snapshots } = src;
  const ofDay = feedbacks.filter((f) => f.seance_date === date);
  if (ofDay.length === 0) return null;
  const sets = ofDay.flatMap((f) => f.sets);

  const musclesOf = buildMusclesOf(catalog);
  const bySession = sumMuscleSets(ofDay, musclesOf);
  const totals = rollingSets(feedbacks, musclesOf, date);
  const muscleVolume = Object.entries(bySession)
    .map(([muscle, sessionSets]) => {
      const total = totals[muscle] ?? 0;
      const mark = weeklyMark(state, muscle);
      return {
        muscle,
        sessionSets,
        total,
        mark,
        status: classifyVolume(total, mark),
        helped: sets.every((s) => (musclesOf[s.exercise_id]?.[muscle] ?? 0) <= 0.5),
      };
    })
    .sort((a, b) => b.sessionSets - a.sessionSets);

  const plafondChanges: PlafondChange[] = [];
  for (const exerciseId of new Set(sets.map((s) => s.exercise_id))) {
    // Une séance trop facile ne mesure rien : pas d'instantané, donc pas de ligne.
    const measured = snapshots.filter((s) => s.exercise_id === exerciseId && s.date <= date);
    const newE = measured.filter((s) => s.date === date).at(-1)?.e1rm;
    if (newE === undefined) continue;
    const before = measured
      .filter((s) => s.date < date)
      .reduce<(typeof measured)[number] | null>(
        (last, s) => (last === null || s.date >= last.date ? s : last),
        null,
      );
    const oldE = before?.e1rm ?? null;
    const measure = catalog.has(exerciseId)
      ? sessionMeasure(sets, catalog.get(exerciseId), state.profile.bodyweight_kg)
      : null;
    plafondChanges.push({
      exerciseId,
      oldE,
      newE,
      gainReps: oldE === null || measure === null ? null : (measure.measured - oldE) / measure.repKg,
    });
  }
  const change = ({ oldE, newE }: PlafondChange) =>
    oldE === null ? Infinity : Math.abs(newE - oldE);
  plafondChanges.sort((a, b) => {
    const [ca, cb] = [change(a), change(b)];
    return ca === cb ? 0 : cb - ca;
  });

  return { date, setsCount: sets.length, exercises: exercisesDone(sets), muscleVolume, plafondChanges };
}
