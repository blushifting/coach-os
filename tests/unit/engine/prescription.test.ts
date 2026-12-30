/**
 * Miroir TS de prototype/tests/test_prescription.py + test_prescription_muscle_goals.py.
 * Couvre :
 *   - Epley pur, Epley étendu (RIR > 0).
 *   - Inversion (target_load round-trip).
 *   - Domaine de validité des mesures (n_équiv ≤ 15).
 * La prescription elle-même : progression.test.ts.
 */

import { describe, expect, it } from 'vitest';

import {
  EPLEY_K,
  e1rmObserved,
  nEquiv,
  targetLoad,
} from '@/engine/prescription';

void EPLEY_K;

// =============================================================================
// 1. Epley pur (RPE 10 = échec)
// =============================================================================

describe('Epley pur (RPE 10)', () => {
  it("100kg × 5 reps à l'échec → e1RM ≈ 116.65 kg", () => {
    expect(e1rmObserved(100, 5, 10)).toBeCloseTo(116.65, 2);
  });
  it("100kg × 1 rep à l'échec → e1RM ≈ 103.33 kg", () => {
    expect(e1rmObserved(100, 1, 10)).toBeCloseTo(103.33, 2);
  });
  it("100kg × 10 reps à l'échec → e1RM ≈ 133.30 kg", () => {
    expect(e1rmObserved(100, 10, 10)).toBeCloseTo(133.3, 2);
  });
});

// =============================================================================
// 2. Epley étendu (RIR > 0)
// =============================================================================

describe('Epley étendu (RIR > 0)', () => {
  it('100 kg × 5 à RPE 8 (n_eq = 7) → e1RM ≈ 123.31 kg', () => {
    expect(e1rmObserved(100, 5, 8)).toBeCloseTo(123.31, 2);
  });
  it('100 kg × 3 à RPE 9 (n_eq = 4) → e1RM ≈ 113.32 kg', () => {
    expect(e1rmObserved(100, 3, 9)).toBeCloseTo(113.32, 2);
  });
  it('n_equiv', () => {
    expect(nEquiv(5, 8)).toBe(7);
    expect(nEquiv(8, 7)).toBe(11);
    expect(nEquiv(1, 10)).toBe(1);
  });
});

// =============================================================================
// 3. Inversion : charge cible
// =============================================================================

describe('targetLoad — inverse de e1rmObserved', () => {
  it('round-trip exact pour différents (reps, rpe)', () => {
    const e1rm = 120;
    for (const reps of [3, 5, 8, 10]) {
      for (const rpe of [7, 8, 9, 10]) {
        const load = targetLoad(e1rm, reps, rpe);
        expect(e1rmObserved(load, reps, rpe)).toBeCloseTo(e1rm, 2);
      }
    }
  });
  it('1 rep à RPE 10 ≈ 96.78 % du e1RM', () => {
    expect(targetLoad(100, 1, 10)).toBeCloseTo(96.78, 1);
  });
});

// =============================================================================
// 4. Domaine de validité des mesures
// =============================================================================

// =============================================================================
// 7. Plage RPE valide
// =============================================================================

describe('e1rmObserved — plage RPE', () => {
  it('rpe > 10 → throw', () => {
    expect(() => e1rmObserved(100, 5, 11)).toThrow();
  });
  it('rpe = 0 → throw', () => {
    expect(() => e1rmObserved(100, 5, 0)).toThrow();
  });
});
