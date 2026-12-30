import { describe, expect, it } from 'vitest';
import {
  countLabel,
  displayedDelta,
  formatDecimal,
  formatNumber,
  formatPerWeek,
  formatSigned,
  setsWord,
} from '@/lib/format';

describe('nombres en typographie française', () => {
  it('une décimale, virgule et vrai signe moins', () => {
    expect(formatDecimal(72.46)).toBe('72,5');
    expect(formatDecimal(-3)).toBe('−3,0');
  });

  it('variation signée, sans signe quand elle s’arrondit à zéro', () => {
    expect(formatSigned(9.5)).toBe('+9,5');
    expect(formatSigned(-6.2)).toBe('−6,2');
    expect(formatSigned(0.04)).toBe('0,0');
    expect(formatSigned(-0.04)).toBe('0,0');
  });

  it('sans zéro inutile', () => {
    expect(formatNumber(83.5)).toBe('83,5');
    expect(formatNumber(60)).toBe('60');
    expect(formatNumber(1.25)).toBe('1,25');
  });

  it('l’écart est celui des valeurs affichées', () => {
    // 12,84 → 12,36 : affiché « 12,8 → 12,4 », donc −0,4 et pas −0,5.
    expect(formatSigned(displayedDelta(12.84, 12.36))).toBe('−0,4');
    expect(displayedDelta(12.81, 12.84)).toBe(0);
  });

  it('le pluriel commence à 2', () => {
    expect([0, 1, 1.5, 1.96, 2, 3.5].map(setsWord)).toEqual([
      'série',
      'série',
      'série',
      'séries',
      'séries',
      'séries',
    ]);
  });
});

describe('assiduité', () => {
  it('séances par semaine, sans « ,0 » inutile', () => {
    expect(formatPerWeek(2.75)).toBe('2,8 séances / sem.');
    expect(formatPerWeek(3)).toBe('3 séances / sem.');
  });
});

describe('countLabel', () => {
  it('le pluriel commence à 2', () => {
    expect([0, 1, 2].map((n) => countLabel(n, 'série'))).toEqual(['0 série', '1 série', '2 séries']);
  });
});
