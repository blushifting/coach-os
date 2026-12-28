import { describe, expect, it } from 'vitest';
import {
  daysAgo,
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

describe('accueil et assiduité', () => {
  it('date relative du dernier record', () => {
    expect(daysAgo('2026-12-06', '2026-12-06')).toBe("aujourd'hui");
    expect(daysAgo('2026-12-05', '2026-12-06')).toBe('hier');
    expect(daysAgo('2026-12-01', '2026-12-06')).toBe('il y a 5 jours');
    expect(daysAgo('2026-11-15', '2026-12-06')).toBe('il y a 3 semaines');
    expect(daysAgo('2026-09-30', '2026-12-06')).toBe('il y a 2 mois');
  });

  it('séances par semaine, sans « ,0 » inutile', () => {
    expect(formatPerWeek(2.75)).toBe('2,8 séances / sem.');
    expect(formatPerWeek(3)).toBe('3 séances / sem.');
  });
});
