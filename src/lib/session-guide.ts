/**
 * Premiers pas pendant la première séance : quelle bulle montrer, d'après ce qui
 * est à l'écran. Rien à retenir d'une étape à l'autre : décocher une série ou
 * ouvrir un autre exercice ramène à l'étape qui convient. Module pur.
 */

import type { SessionEntries } from './session-runner';

/**
 * `open` ouvrir un exercice ; `load` choisir sa charge (exercice nouveau) ; `reps`
 * faire la première série et noter ses reps ; `reserve` noter sa Réserve, puis
 * cocher ; `next` la charge de la série suivante.
 */
export type SessionGuideKind = 'open' | 'load' | 'reps' | 'reserve' | 'next';

export interface GuidedExercise {
  /** Aucune charge à régler. */
  readonly bodyweight: boolean;
  /** Jamais fait : la charge est à trouver. */
  readonly isNew: boolean;
}

/** Les bulles d'un exercice, dans l'ordre. */
export function sessionGuideKinds({ bodyweight, isNew }: GuidedExercise): SessionGuideKind[] {
  if (bodyweight) return ['open', 'reps', 'reserve'];
  return isNew ? ['open', 'load', 'reps', 'reserve', 'next'] : ['open', 'reps', 'reserve', 'next'];
}

export function sessionGuideStep({
  entries,
  collapsed,
  exercises,
  noted,
}: {
  readonly entries: SessionEntries;
  /** Carte repliée, par exercice. */
  readonly collapsed: readonly boolean[];
  readonly exercises: readonly GuidedExercise[];
  /** Exercices dont la charge, ou les reps, de la première série viennent d'être notées. */
  readonly noted: { readonly load: readonly number[]; readonly reps: readonly number[] };
}): { readonly kind: SessionGuideKind; readonly item: number } | null {
  // Un exercice fini : les premiers pas sont faits.
  if (entries.length === 0 || entries.some((sets) => sets.every((s) => s.done))) return null;
  const item = collapsed.indexOf(false);
  if (item < 0) {
    const started = entries.findIndex((sets) => sets.some((s) => s.done));
    return { kind: 'open', item: Math.max(0, started) };
  }
  const first = entries[item]![0]!;
  const { bodyweight, isNew } = exercises[item]!;
  if (entries[item]!.some((s) => s.done)) return bodyweight ? null : { kind: 'next', item };
  if (isNew && !bodyweight && (first.load_kg === null || !noted.load.includes(item))) {
    return { kind: 'load', item };
  }
  if (first.reps === null || !noted.reps.includes(item)) return { kind: 'reps', item };
  return { kind: 'reserve', item };
}
