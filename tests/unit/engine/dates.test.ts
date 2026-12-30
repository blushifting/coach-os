/** Calculs de dates (`src/engine/dates.ts`). */

import { describe, expect, it } from 'vitest';
import { addDaysToKey, daysBetween } from '@/engine/dates';

describe('dates', () => {
  it('jours entre deux dates, dans les deux sens', () => {
    expect(daysBetween('2026-12-28', '2027-01-03')).toBe(6);
    expect(daysBetween('2027-01-03', '2026-12-28')).toBe(-6);
  });

  it("le changement d'heure ne décale rien", () => {
    // Heure d'hiver le 25/10/2026, heure d'été le 29/03/2026.
    expect(daysBetween('2026-10-20', '2026-11-03')).toBe(14);
    expect(addDaysToKey('2026-10-24', 2)).toBe('2026-10-26');
    expect(addDaysToKey('2026-03-28', 2)).toBe('2026-03-30');
  });

  it("l'heure d'une date ISO complète ne compte pas", () => {
    expect(daysBetween('2026-10-20', '2026-10-26T23:30:00.000Z')).toBe(6);
  });
});
