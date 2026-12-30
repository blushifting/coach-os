/** Faire glisser un élément dans une liste verticale : la géométrie. Module pur. */

export interface Box {
  readonly top: number;
  readonly height: number;
}

/**
 * Rang où tomberait l'élément `from`, déplacé de `dy` pixels. Il passe devant un
 * voisin quand son bord dépasse le milieu de celui-ci : une carte dépliée, très
 * haute, se déplace ainsi aussi facilement qu'une carte repliée.
 */
export function dropIndex(boxes: readonly Box[], from: number, dy: number): number {
  const box = boxes[from]!;
  const top = box.top + dy;
  const bottom = top + box.height;
  const middle = (b: Box) => b.top + b.height / 2;
  const passedBelow = boxes.filter((b, i) => i > from && bottom > middle(b)).length;
  const passedAbove = boxes.filter((b, i) => i < from && top < middle(b)).length;
  return from + passedBelow - passedAbove;
}

/** Décalage de l'élément `i` pour laisser la place, `size` = hauteur déplacée, espace compris. */
export function shiftOf(i: number, from: number, to: number, size: number): number {
  if (i > from && i <= to) return -size;
  if (i < from && i >= to) return size;
  return 0;
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
