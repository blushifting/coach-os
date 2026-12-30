/** Le calendrier du mois, sur l'accueil. */

import { describe, expect, it } from 'vitest';
import { buildMonth, monthOf, shiftMonth } from '@/lib/month-calendar';
import { formatMonth } from '@/lib/session-label';

describe('buildMonth', () => {
  it('du 1er au dernier jour, à la bonne colonne', () => {
    const december = buildMonth('2026-12', new Set(), '2026-12-29');
    expect(december.blanks).toBe(1); // le 1er décembre 2026 est un mardi
    expect(december.days).toHaveLength(31);
    expect(buildMonth('2026-02', new Set(), '2026-12-29').days).toHaveLength(28);
    expect(buildMonth('2028-02', new Set(), '2028-02-01').days).toHaveLength(29);
    expect(buildMonth('2027-02', new Set(), '2027-02-01').blanks).toBe(0); // un lundi
    expect(buildMonth('2026-11', new Set(), '2026-12-29').blanks).toBe(6); // un dimanche
    expect(buildMonth('2023-10', new Set(), '2026-12-29').blanks).toBe(6); // avant 2024
  });

  it('dit ce qui est fait, aujourd’hui et à venir', () => {
    const { days } = buildMonth('2026-12', new Set(['2026-12-05']), '2026-12-29');
    expect(days.filter((d) => d.done).map((d) => d.dayOfMonth)).toEqual([5]);
    expect(days.filter((d) => d.isToday).map((d) => d.dayOfMonth)).toEqual([29]);
    expect(days.filter((d) => d.isFuture).map((d) => d.dayOfMonth)).toEqual([30, 31]);
  });

  it('passe d’un mois et d’une année à l’autre', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(monthOf('2026-12-29')).toBe('2026-12');
    expect(formatMonth('2026-08')).toBe('Août 2026');
  });
});
