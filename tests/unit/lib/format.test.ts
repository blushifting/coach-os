import { describe, expect, it } from 'vitest';
import { formatDecimal, formatSigned } from '@/lib/format';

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
