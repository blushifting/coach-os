import { describe, expect, it } from 'vitest';
import { daysAgo, formatDecimal, formatPerWeek, formatSigned } from '@/lib/format';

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
