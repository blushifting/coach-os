/** Nombres affichés en typographie française (virgule, vrai signe moins). */

/** Une décimale : « 72,5 ». */
export function formatDecimal(v: number): string {
  // Un arrondi à zéro ne garde pas de signe (« −0,0 »).
  const rounded = Math.round(v * 10) / 10 || 0;
  return rounded.toFixed(1).replace('.', ',').replace('-', '−');
}

/** Au plus deux décimales, sans zéro inutile : « 83,5 », « 60 », « 1,25 ». */
export function formatNumber(v: number): string {
  const rounded = Math.round(v * 100) / 100 || 0;
  return String(rounded).replace('.', ',').replace('-', '−');
}

/** Écart entre deux valeurs **telles qu'affichées** : « 12,8 → 12,4 » donne « −0,4 ». */
export function displayedDelta(from: number, to: number): number {
  return (Math.round(to * 10) - Math.round(from * 10)) / 10;
}

/** « 1,5 série », « 2 séries » : en français, le pluriel commence à 2. */
export function setsWord(n: number): string {
  return Math.abs(Math.round(n * 10) / 10) >= 2 ? 'séries' : 'série';
}

/** « 1 exercice », « 6 exercices ». Un nom dont le pluriel prend un « s ». */
export function countLabel(n: number, noun: string): string {
  return `${n} ${noun}${n >= 2 ? 's' : ''}`;
}

/** Une décimale et un signe : « +2,5 », « −1,0 », « 0,0 ». */
export function formatSigned(v: number): string {
  const text = formatDecimal(v);
  return text.startsWith('−') || text === '0,0' ? text : `+${text}`;
}

/** Séances par semaine : « 2,8 séances / sem. », « 3 séances / sem. ». */
export function formatPerWeek(n: number): string {
  return `${formatDecimal(n).replace(/,0$/, '')}\u00a0séances\u00a0/\u00a0sem.`;
}
