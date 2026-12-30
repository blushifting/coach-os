/** Volume par muscle : repères d'un muscle à développer ou à entretenir, zone haute. */

import type {
  UserState,
} from './models';
import { MuscleIntention } from './models';

// =============================================================================
// 1. V_min par muscle (cf. 03_§8.1)
// =============================================================================

/**
 * Repère (séries pondérées par semaine) d'un muscle à développer : les valeurs
 * « intermédiaire » des anciennes tables par niveau. Le niveau n'était plus
 * demandé et tout le monde recevait déjà celles-ci.
 */
export const V_MIN_BASE: Readonly<Record<string, number>> = {
  pectoraux: 10,
  dos_largeur: 12,
  dos_epaisseur: 10,
  trapezes_hauts: 6,
  quadriceps: 10,
  ischios: 8,
  fessiers: 10,
  // Antérieurs et adducteurs : aucune source propre
  // trouvée ; valeurs des petits muscles, comme les ischios et les
  // deltos postérieurs. Les développés comptent déjà 0,5 sur les antérieurs.
  adducteurs: 8,
  mollets: 10,
  deltos_anterieurs: 8,
  deltos_lateraux: 10,
  deltos_posterieurs: 8,
  biceps: 8,
  triceps: 8,
  abdos: 8,
  obliques: 6,
  lombaires: 6,
};

/**
 * **zone haute** : un repère unique, commun à tous les
 * muscles, en séries pondérées par semaine. Au-delà, le volume est dit « élevé »
 * (orange) : un constat, jamais un blocage.
 *
 * Sources (vérifiées) : Baz-Valle et al. 2022 (J Hum Kinet,
 * méta-analyse, 6 essais sur sujets entraînés) recommandent 12 à 20 séries par
 * muscle et par semaine ; au-delà de 20, pas de gain supplémentaire mesuré sur
 * quadriceps et biceps, un gain sur triceps. Pelland et al. 2025 (prépublication
 * SportRxiv, lue à travers des résumés) : le gain croît avec le volume en
 * rendement décroissant, sans plafond net. Au-delà de 20, le bénéfice devient
 * incertain ; ce n'est pas un danger.
 *
 * Remplace l'ancien repère haut par muscle (`V_min × 1,8`, sans source propre).
 */
export const VOLUME_HIGH_MARK = 20;

export const MAX_SETS_PER_EXERCISE_PER_SESSION = 5;

// Volume "maintenance" : 2 séries minimum, sinon 40 % de V_min (Bickel 2011).
export const MAINTENANCE_MIN_SETS = 2.0;
export const MAINTENANCE_FACTOR = 0.4;

// =============================================================================
// 3. Initialisation des bornes
// =============================================================================

/**
 * Seuil de croissance (V_min) par muscle pour ce profil. Ni le sexe ni l'âge ne
 * le changent : les gains relatifs sont similaires entre femmes et hommes
 * (Refalo et al. 2025, méta-analyse, résumé lu), et baisser le volume après
 * 50 ans va à l'inverse de Bickel et al. 2011 (résumé lu) : les plus âgés ont
 * besoin de plus de travail pour conserver leur muscle.
 */
export function initialGrowthThresholds(): Record<string, number> {
  return { ...V_MIN_BASE };
}

// =============================================================================
// 5. Voie muscle_goals : volumeMark (cf. 09 §4.5)
// =============================================================================

/**
 * **le repère** de volume hebdo de ce muscle (séries
 * pondérées), un seul par muscle, selon son intention. `state.volume_min[muscle]`
 * est le seuil de croissance (MEV).
 *   - Développer → le seuil de croissance ;
 *   - Entretenir → le plancher d'entretien (40 % du seuil, au moins 2 séries) ;
 *   - sans objectif, ou muscle inconnu du modèle → `null` : on compte les
 *     séries, sans repère.
 * Au-dessus du repère, la seule autre borne est la zone haute commune
 * (`VOLUME_HIGH_MARK`).
 */
export function volumeMark(
  state: Pick<UserState, 'volume_min' | 'muscle_goals'>,
  muscle: string,
): number | null {
  const threshold = state.volume_min[muscle];
  if (threshold === undefined) return null;
  const intention = state.muscle_goals[muscle]?.intention;
  if (intention === MuscleIntention.DEVELOPPER) return threshold;
  if (intention === MuscleIntention.ENTRETENIR) return maintenanceFloor(threshold);
  return null;
}

/** Les séries pondérées tombent sur des flottants (9,999…) : tolérance de lecture. */
export const SETS_EPSILON = 0.05;

/**
 * Repère tel qu'affiché, arrondi au supérieur : le plancher d'entretien des
 * lombaires (2,4) se lit « 3 », et c'est 3 qui est testé — ce qui est annoncé
 * atteint l'est vraiment. Epsilon : 6,000000001 reste 6.
 */
export function displayMark(mark: number | null): number | null {
  return mark === null ? null : Math.ceil(mark - SETS_EPSILON);
}

/** Plancher d'entretien : 40 % du seuil de croissance, au moins 2 séries (Bickel 2011). */
export function maintenanceFloor(growthThreshold: number): number {
  return Math.max(MAINTENANCE_MIN_SETS, growthThreshold * MAINTENANCE_FACTOR);
}
