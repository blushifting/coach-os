/** Par où entre un écran, selon celui qu'on quitte. Module pur. */

/** Écrans sans barre d'onglets : ils occupent tout, et glissent en entier. */
const FULL_SCREEN = ['/seance/runner', '/programme/modifier', '/onboarding'];

export function isFullScreen(path: string): boolean {
  return FULL_SCREEN.includes(path);
}

/** Un écran ouvert depuis un onglet : on y avance, puis on en revient. */
function isInner(path: string): boolean {
  return isFullScreen(path) || path.startsWith('/programme/bilan/');
}

/**
 * Avancer entre par la droite, revenir par la gauche ; entre deux onglets, du côté
 * où se trouve l'onglet. `tabOf` : rang de l'onglet d'un chemin.
 */
export function pageAnimation(
  from: string | null,
  to: string,
  tabOf: (path: string) => number,
): string {
  if (from === null || from === to || from === '/onboarding') return 'motion-safe:animate-page-fade';
  if (isInner(to)) return 'motion-safe:animate-card-in-right';
  if (isInner(from)) return 'motion-safe:animate-card-in-left';
  if (tabOf(from) < 0 || tabOf(to) < 0) return 'motion-safe:animate-page-fade';
  return tabOf(to) > tabOf(from)
    ? 'motion-safe:animate-page-in-right'
    : 'motion-safe:animate-page-in-left';
}
