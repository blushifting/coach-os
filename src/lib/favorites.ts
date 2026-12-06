/** Exercices favoris et recherche : outils partagés par les listes d'exercices. */

import { foldText } from '@/engine/catalog';

/**
 * Tri stable « favoris d'abord » (G4) : les exos favoris remontent en tête,
 * l'ordre interne de chaque groupe est préservé. S'applique par-dessus
 * n'importe quelle liste déjà triée.
 */
export function favoritesFirst<T extends { readonly id: string }>(
  exos: readonly T[],
  favoriteIds: ReadonlySet<string>,
): T[] {
  if (favoriteIds.size === 0) return [...exos];
  const fav: T[] = [];
  const rest: T[] = [];
  for (const e of exos) {
    if (favoriteIds.has(e.id)) fav.push(e);
    else rest.push(e);
  }
  return [...fav, ...rest];
}

/**
 * Recherche d'un exercice par son nom ou un synonyme, sans tenir compte des
 * accents ni de la casse. Sans recherche, tout par ordre alphabétique. Les
 * favoris remontent en tête.
 */
export function searchExercises<T extends { readonly id: string; readonly nom_fr: string; readonly synonymes: readonly string[] }>(
  exos: readonly T[],
  query: string,
  favoriteIds: ReadonlySet<string>,
): T[] {
  const q = foldText(query);
  const matched =
    q.length === 0
      ? [...exos].sort((a, b) => a.nom_fr.localeCompare(b.nom_fr))
      : exos.filter(
          (ex) => foldText(ex.nom_fr).includes(q) || ex.synonymes.some((s) => foldText(s).includes(q)),
        );
  return favoritesFirst(matched, favoriteIds);
}
