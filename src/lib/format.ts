import { daysBetween } from '@/engine/cycle-week';

/** Nombres affichés en typographie française (virgule, vrai signe moins). */

/** Une décimale : « 72,5 ». */
export function formatDecimal(v: number): string {
  // Un arrondi à zéro ne garde pas de signe (« −0,0 »).
  const rounded = Math.round(v * 10) / 10 || 0;
  return rounded.toFixed(1).replace('.', ',').replace('-', '−');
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

/** « aujourd'hui », « hier », « il y a 5 jours », « il y a 3 semaines », « il y a 2 mois ». */
export function daysAgo(date: string, today: string): string {
  const d = Math.max(0, daysBetween(date, today));
  if (d === 0) return "aujourd'hui";
  if (d === 1) return 'hier';
  if (d < 14) return `il y a ${d} jours`;
  if (d < 60) return `il y a ${Math.floor(d / 7)} semaines`;
  return `il y a ${Math.floor(d / 30)} mois`;
}
