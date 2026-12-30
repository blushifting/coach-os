/**
 * Durée estimée d'une séance : la seule formule de l'app.
 *
 * Mise en place (réglages, échauffement, passage à l'exercice), puis chaque
 * série et le repos de l'exercice. Comparée à l'ancienne formule sur 66 séances
 * réelles : médiane de 44 minutes au lieu de 46.
 */

import type { Catalog } from './catalog';
import { ExType, type Exercise } from './models';

const SETUP_COMPOUND_MIN = 3;
const SETUP_ISOLATION_MIN = 1.5;
/** Faire une série, sans le repos. */
const SET_MIN = 0.75;

export interface ExerciseSets {
  readonly exercise_id: string;
  readonly sets: number;
}

export function setupMinutes(exercise: Pick<Exercise, 'type'>): number {
  return exercise.type === ExType.COMPOUND ? SETUP_COMPOUND_MIN : SETUP_ISOLATION_MIN;
}

/** Une série et son repos. */
export function minutesPerSet(exercise: Pick<Exercise, 'repos_s'>): number {
  return SET_MIN + exercise.repos_s / 60;
}

/** Durée de toute la séance. Un exercice absent du catalogue est ignoré. */
export function sessionMinutes(items: readonly ExerciseSets[], catalog: Catalog): number {
  return items.reduce((total, { exercise_id, sets }) => {
    if (!catalog.has(exercise_id)) return total;
    const exercise = catalog.get(exercise_id);
    return total + setupMinutes(exercise) + sets * minutesPerSet(exercise);
  }, 0);
}
