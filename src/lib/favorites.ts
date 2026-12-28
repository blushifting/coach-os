/** Exercices favoris et recherche : outils partagés par les listes d'exercices. */

import { foldText } from '@/engine/catalog';
import type { Exercise } from '@/engine/models';
import { compareByCharge } from './catalog-filter';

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
 * accents ni de la casse. Rangés par matériel puis par nom, favoris en tête.
 */
export function searchExercises<
  T extends Pick<Exercise, 'id' | 'nom_fr' | 'charge'> & { readonly synonymes: readonly string[] },
>(exos: readonly T[], query: string, favoriteIds: ReadonlySet<string>): T[] {
  const q = foldText(query);
  const matched = exos
    .filter(
      (ex) =>
        q.length === 0 ||
        foldText(ex.nom_fr).includes(q) ||
        ex.synonymes.some((s) => foldText(s).includes(q)),
    )
    .sort((a, b) =>
      compareByCharge({ charge: a.charge, name: a.nom_fr }, { charge: b.charge, name: b.nom_fr }),
    );
  return favoritesFirst(matched, favoriteIds);
}
