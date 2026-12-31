/** Calculs sur des dates `YYYY-MM-DD`, insensibles aux heures d'été. Module pur. */

const DAY_MS = 86_400_000;

function toUtc(key: string): number {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number);
  return Date.UTC(y!, (m ?? 1) - 1, d ?? 1);
}

/** Jours entiers entre deux dates `YYYY-MM-DD` (b − a), insensible aux heures d'été. */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/** Un lundi, pour situer les jours de la semaine. */
const MONDAY = '2024-01-01';

/** Jour de la semaine : 0 = lundi, 6 = dimanche. */
export function weekdayIndex(key: string): number {
  return ((daysBetween(MONDAY, key) % 7) + 7) % 7;
}

/** Date `YYYY-MM-DD` décalée de `days` jours, insensible aux heures d'été. */
export function addDaysToKey(key: string, days: number): string {
  return new Date(toUtc(key) + days * DAY_MS).toISOString().slice(0, 10);
}
