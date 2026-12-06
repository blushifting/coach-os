/**
 * Exercices candidats pour un muscle (favoris par défaut).
 *
 * Référence : 05_exercices_selection.md (polyarticulaires d'abord).
 */

import type { Exercise, Profile } from './models';
import { ExType } from './models';
import type { Catalog } from './catalog';

export interface CandidatesOptions {
  preferCompound?: boolean;
  excludeIds?: ReadonlySet<string>;
}

/** Liste d'exos primaires sur ce muscle, compatibles avec l'équipement. */
export function candidatesForMuscle(
  catalog: Catalog,
  muscle: string,
  profile: Profile,
  options: CandidatesOptions = {},
): Exercise[] {
  const preferCompound = options.preferCompound ?? true;
  const excludeIds = options.excludeIds ?? new Set<string>();
  const eq = profile.available_equip;
  // Fix : un set vide ne court-circuite plus le filtre. On passe
  // toujours `equip_available` (même vide) : seuls les exos bodyweight purs
  // (`equip.length === 0`) sont retenus si l'utilisateur ne coche rien.
  let candidates = catalog.filter({
    muscle_primary: muscle,
    equip_available: eq,
  });
  candidates = candidates.filter((x) => !excludeIds.has(x.id));
  candidates.sort((a, b) => {
    const aIso = a.type === ExType.ISOLATION;
    const bIso = b.type === ExType.ISOLATION;
    const aKey0 = preferCompound && aIso ? 1 : 0;
    const bKey0 = preferCompound && bIso ? 1 : 0;
    if (aKey0 !== bKey0) return aKey0 - bKey0;
    // -len(muscles) : plus de muscles touchés = plus tôt
    return Object.keys(b.muscles).length - Object.keys(a.muscles).length;
  });
  return candidates;
}
