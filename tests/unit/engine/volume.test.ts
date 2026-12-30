/** Seuils de croissance et repère affiché. */

import { describe, expect, it } from 'vitest';

import { displayMark, initialGrowthThresholds } from '@/engine/volume';

// =============================================================================
// initialGrowthThresholds
// =============================================================================

describe('initialGrowthThresholds', () => {
  it('intermédiaire : pec 10 ; quad 10 ; tri 8', () => {
    const vMin = initialGrowthThresholds();
    expect(vMin['pectoraux']).toBe(10);
    expect(vMin['quadriceps']).toBe(10);
    expect(vMin['triceps']).toBe(8);
  });

});

describe('displayMark', () => {
  it('arrondit le repère au supérieur, sans epsilon parasite', () => {
    expect(displayMark(2.4)).toBe(3);
    expect(displayMark(4.8)).toBe(5);
    expect(displayMark(10)).toBe(10);
    expect(displayMark(6.0000001)).toBe(6);
    expect(displayMark(null)).toBeNull();
  });
});
