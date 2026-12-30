import { describe, expect, it } from 'vitest';
import { dropIndex, moveItem, shiftOf } from '@/lib/reorder';

/** Quatre cartes de 80 px, espacées de 12, sauf la deuxième, dépliée. */
const boxes = [
  { top: 0, height: 80 },
  { top: 92, height: 400 },
  { top: 504, height: 80 },
  { top: 596, height: 80 },
];

describe('dropIndex', () => {
  it('ne bouge pas tant que le milieu du voisin n’est pas dépassé', () => {
    expect(dropIndex(boxes, 2, 0)).toBe(2);
    expect(dropIndex(boxes, 2, 50)).toBe(2);
    expect(dropIndex(boxes, 2, 53)).toBe(3);
    expect(dropIndex(boxes, 2, -211)).toBe(2);
    expect(dropIndex(boxes, 2, -213)).toBe(1);
  });

  it('une carte très haute passe dès que son bord dépasse la petite', () => {
    expect(dropIndex(boxes, 1, 53)).toBe(2);
    expect(dropIndex(boxes, 1, -53)).toBe(0);
  });

  it('s’arrête aux bouts de la liste', () => {
    expect(dropIndex(boxes, 0, 9999)).toBe(3);
    expect(dropIndex(boxes, 3, -9999)).toBe(0);
  });
});

it('shiftOf : seuls les éléments sautés s’écartent', () => {
  expect([0, 1, 2, 3].map((i) => shiftOf(i, 0, 2, 92))).toEqual([0, -92, -92, 0]);
  expect([0, 1, 2, 3].map((i) => shiftOf(i, 3, 1, 92))).toEqual([0, 92, 92, 0]);
});

it('moveItem', () => {
  expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
  expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
});
