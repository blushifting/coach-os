/** Le calendrier de l'accueil : un mois, du 1er au dernier jour. Module pur. */

import { addDaysToKey, daysBetween } from '@/engine/cycle-week';

export interface MonthDay {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly dayOfMonth: number;
  readonly done: boolean;
  readonly isToday: boolean;
  readonly isFuture: boolean;
}

export interface CalendarMonth {
  /** Cases vides avant le 1er : 0 si le mois commence un lundi. */
  readonly blanks: number;
  readonly days: readonly MonthDay[];
}

/** Un lundi, pour situer les jours de la semaine. */
const MONDAY = '2024-01-01';

/** « 2026-12 » : le mois d'une date `YYYY-MM-DD`. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number);
  const index = year! * 12 + (m! - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function buildMonth(
  month: string,
  doneDates: ReadonlySet<string>,
  today: string,
): CalendarMonth {
  const first = `${month}-01`;
  const length = daysBetween(first, `${shiftMonth(month, 1)}-01`);
  return {
    blanks: (((daysBetween(MONDAY, first) % 7) + 7) % 7),
    days: Array.from({ length }, (_, i) => {
      const date = addDaysToKey(first, i);
      return {
        date,
        dayOfMonth: i + 1,
        done: doneDates.has(date),
        isToday: date === today,
        isFuture: date > today,
      };
    }),
  };
}
