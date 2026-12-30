/**
 * Muscles suivis et ordre des exercices dans une séance.
 *
 * Module pur, partagé par tout ce qui compose une séance.
 */

import type { Catalog } from './catalog';
import {
  ChargeType,
  ExType,
  MUSCLES,
  MuscleIntention,
  type Exercise,
  type Muscle,
  type UserState,
} from './models';
import { displayMark, volumeMark } from './volume';

export interface Target {
  readonly muscle: Muscle;
  /** Repère : séries visées sur 7 jours, tel qu'affiché. */
  readonly mark: number;
  readonly develop: boolean;
  /** Position parmi les muscles suivis : à développer d'abord, puis l'ordre de `MUSCLES`. */
  readonly rank: number;
}

/**
 * Muscles suivis : à développer, puis à entretenir, chacun dans l'ordre de
 * `MUSCLES`. Le rang choisi autrefois à l'onboarding (`priority_rank`) n'est plus lu.
 */
export function targetsOf(state: Pick<UserState, 'muscle_goals' | 'volume_min'>): Target[] {
  const goals = MUSCLES.flatMap((muscle) => {
    const goal = state.muscle_goals[muscle];
    const mark = displayMark(volumeMark(state, muscle));
    if (goal === undefined || mark === null) return [];
    return [{ muscle, mark, develop: goal.intention === MuscleIntention.DEVELOPPER }];
  });
  return goals
    .sort((a, b) => Number(b.develop) - Number(a.develop))
    .map((goal, rank) => ({ ...goal, rank }));
}

/** Gainage : en fin de séance, pour ne pas fatiguer les muscles qui stabilisent le tronc. */
const CORE: ReadonlySet<string> = new Set(['abdos', 'obliques', 'lombaires']);

/**
 * Ordre des exercices dans la séance : le gainage à la fin ; avant lui, les
 * muscles à développer, puis à entretenir ; dans chaque groupe, les
 * polyarticulaires avant l'isolation.
 */
function orderKey(catalog: Catalog, target: Target, exerciseId: string): readonly number[] {
  const compound = catalog.get(exerciseId).type === ExType.COMPOUND;
  return [Number(CORE.has(target.muscle)), Number(!target.develop), Number(!compound), target.rank];
}

/** Les machines qui servent à plusieurs exercices : le catalogue ne le dit pas. */
const SHARED_MACHINES: Readonly<Record<string, string>> = {
  pec_deck: 'pec_deck',
  reverse_pec_deck: 'pec_deck',
  pullup_assisted: 'machine_assistee',
  dips_assisted: 'machine_assistee',
  hip_abductor_machine: 'abducteurs_adducteurs',
  hip_adductor_machine: 'abducteurs_adducteurs',
};

/**
 * Poste d'un exercice : le matériel qu'on garde en passant à l'exercice suivant.
 * Tous les haltères, toutes les poulies, la barre olympique, la Smith, et les
 * quelques machines partagées. `null` : un poste qui ne sert qu'à lui.
 */
export function posteOf(exercise: Exercise): string | null {
  const machine = SHARED_MACHINES[exercise.id];
  if (machine !== undefined) return machine;
  if (exercise.equip.includes('smith')) return 'smith';
  if (exercise.charge === ChargeType.DUMBBELL) return 'halteres';
  if (exercise.charge === ChargeType.CABLE) return 'poulie';
  if (exercise.charge === ChargeType.BARBELL && exercise.equip.includes('bb_oly')) return 'barre';
  return null;
}

interface Keyed<T> {
  readonly item: T;
  readonly exercise: Exercise;
  readonly key: readonly number[];
}

/**
 * Rapproche les exercices d'un même poste, sur une séance déjà rangée : une
 * isolation remonte juste après le premier exercice de son poste, quitte à
 * passer devant des polyarticulaires. Un polyarticulaire garde sa place, et le
 * gainage reste à la fin.
 */
function groupByPoste<T>(sorted: readonly Keyed<T>[]): Keyed<T>[] {
  const isCore = ({ key }: Keyed<T>) => key[0] === 1;
  const movable = (x: Keyed<T>) => !isCore(x) && x.exercise.type !== ExType.COMPOUND;
  const rest = [...sorted];
  const out: Keyed<T>[] = [];
  while (rest.length > 0) {
    const head = rest.shift()!;
    out.push(head);
    const poste = posteOf(head.exercise);
    if (poste === null || isCore(head)) continue;
    for (let i = 0; i < rest.length; ) {
      const next = rest[i]!;
      if (movable(next) && posteOf(next.exercise) === poste) {
        out.push(next);
        rest.splice(i, 1);
      } else {
        i++;
      }
    }
  }
  return out;
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** Range les exercices choisis pour une séance. `target` : le muscle qui a fait choisir l'exercice. */
export function orderSession<T extends { readonly exercise_id: string; readonly target: Target }>(
  items: readonly T[],
  catalog: Catalog,
): T[] {
  const keyed = items.map((item) => ({
    item,
    exercise: catalog.get(item.exercise_id),
    key: orderKey(catalog, item.target, item.exercise_id),
  }));
  keyed.sort((a, b) => compareKeys(a.key, b.key));
  return groupByPoste(keyed).map(({ item }) => item);
}
