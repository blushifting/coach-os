/**
 * Premiers pas pendant la première séance : quelle bulle montrer, d'après ce qui
 * est à l'écran. Rien à retenir d'une étape à l'autre : décocher une série ou
 * ouvrir un autre exercice ramène à l'étape qui convient. Module pur.
 */

import type { SessionEntries } from './session-runner';

export type SessionGuideStep =
  /** Tout est replié : ouvrir un exercice. */
  | { readonly kind: 'open'; readonly item: number }
  /** Faire la première série et noter ses reps. */
  | { readonly kind: 'reps'; readonly item: number }
  /** Noter sa Réserve, puis cocher. */
  | { readonly kind: 'reserve'; readonly item: number }
  /** La charge de la série suivante. */
  | { readonly kind: 'load'; readonly item: number; readonly set: number };

export function sessionGuideStep({
  entries,
  collapsed,
  bodyweight,
  repsNoted,
}: {
  readonly entries: SessionEntries;
  /** Carte repliée, par exercice. */
  readonly collapsed: readonly boolean[];
  /** Exercice sans charge à régler, par exercice. */
  readonly bodyweight: readonly boolean[];
  /** Exercice dont les reps de la première série viennent d'être notées. */
  readonly repsNoted: number | null;
}): SessionGuideStep | null {
  if (entries.length === 0) return null;
  const started = entries.findIndex((sets) => sets.some((s) => s.done));
  if (started >= 0) {
    // Série cochée : reste la charge suivante, s'il y en a une à régler.
    const set = entries[started]!.findIndex((s) => !s.done);
    if (set < 0 || collapsed[started] || bodyweight[started]) return null;
    return { kind: 'load', item: started, set };
  }
  if (repsNoted !== null && collapsed[repsNoted] === false) {
    return { kind: 'reserve', item: repsNoted };
  }
  const open = collapsed.indexOf(false);
  return open >= 0 ? { kind: 'reps', item: open } : { kind: 'open', item: 0 };
}
