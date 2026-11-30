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
