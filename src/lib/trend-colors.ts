/**
 * Couleurs d'une hausse, d'une stabilité ou d'une baisse, les mêmes sur tous les
 * écrans. Une couleur n'a qu'un sens dans l'app :
 *
 *  - vert : atteint, fait, en hausse ;
 *  - neutre clair (`anthracite-200`) : pas encore atteint, stable ;
 *  - orange : attention (baisse, volume élevé, avertissement) ;
 *  - gris : pas concerné (sans objectif, pas travaillé), et textes secondaires ;
 *  - rouge (`sang`) : identité de l'app (anneaux et barres de l'accueil et de la
 *    séance compris) et muscles travaillés, jamais un jugement. Seule exception :
 *    une vraie erreur, toujours avec son message ;
 *  - or (`amber-400`, `yellow-700`) : objectifs, favoris, records ;
 *  - bleu : information (séances prévues comprises) ;
 *  - violet : aide.
 *
 * Les badges de matériel gardent leurs teintes : leur pictogramme les identifie.
 * La couleur n'est jamais seule : une flèche, un libellé ou un repère la double.
 */

import type { ForceTrend } from '@/engine/feedback';

export const TREND_TEXT: Record<ForceTrend, string> = {
  up: 'text-emerald-500',
  flat: 'text-anthracite-200',
  down: 'text-orange-500',
};

/** Sens d'un simple écart (assiduité, meilleure progression d'un cycle à l'autre). */
export function signTrend(delta: number): ForceTrend {
  return delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
}
