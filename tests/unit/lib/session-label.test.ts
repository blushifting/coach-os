/**
 * Dump 2.4, n° 26 — « Tu as fait la séance C » alors que les séances ont été
 * renommées : le nom vient du jour du programme, pas du label de rotation.
 */

import { describe, it, expect } from 'vitest';
import { dayDisplayName, formatPeriod, weekdayName } from '@/lib/session-label';

describe('dayDisplayName — nom du jour du programme', () => {
  const plan = {
    days: [
      { label: 'A', custom_name: 'Push A' },
      { label: 'B', custom_name: 'Push B' },
      { label: 'C', custom_name: null },
    ],
  };

  it('affiche le nom choisi pour le jour qui porte ce label', () => {
    expect(dayDisplayName('A', plan)).toBe('Push A');
    expect(dayDisplayName('B', plan)).toBe('Push B');
  });

  it("retombe sur le label quand le jour n'a pas été renommé", () => {
    expect(dayDisplayName('C', plan)).toBe('C');
  });

  it('hors programme (séance libre, pas de programme), garde le label', () => {
    expect(dayDisplayName('Séance libre', plan)).toBe('Séance libre');
    expect(dayDisplayName('Full A', null)).toBe('A — Full');
  });
});

describe('weekdayName', () => {
  it('le jour de la semaine, avec une majuscule', () => {
    expect(weekdayName('2026-12-06')).toBe('Dimanche');
    expect(weekdayName('2026-06-01')).toBe('Lundi');
  });
});

describe('formatPeriod', () => {
  const today = '2026-12-30';
  it('le mois une seule fois quand les deux jours y sont', () => {
    expect(formatPeriod('2026-12-24', '2026-12-30', today)).toBe('du 24 au 30 décembre');
    expect(formatPeriod('2026-11-25', '2026-12-01', today)).toBe('du 25 novembre au 1er décembre');
    expect(formatPeriod('2026-12-01', '2026-12-07', today)).toBe('du 1er au 7 décembre');
  });
  it('l’année seulement quand ce n’est pas celle d’aujourd’hui', () => {
    expect(formatPeriod('2025-12-24', '2025-12-30', today)).toBe('du 24 au 30 décembre 2025');
    expect(formatPeriod('2025-12-28', '2026-01-03', today)).toBe('du 28 décembre au 3 janvier');
  });
});
