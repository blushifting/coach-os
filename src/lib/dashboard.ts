/** Dates locales. Module pur. */

// =============================================================================
// Helpers date (purs, sans dépendance externe)
// =============================================================================

/** YYYY-MM-DD à partir d'une `Date` locale. */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse YYYY-MM-DD vers Date locale (minuit). */
export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}
