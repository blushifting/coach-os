/**
 * Le corps du mannequin : une ossature, et des muscles posés dessus.
 *
 * Tout est fait d'un seul type de volume, le « fuseau » : un axe, et le long de
 * cet axe des sections en ellipse (demi-largeur, demi-épaisseur).
 *
 *  - L'OSSATURE : un fuseau par os (tronc, bras, cuisse…), fixé à son os. C'est
 *    le corps lui-même, à peine plus mince que le corps fini : là où aucun
 *    muscle ne passe, c'est lui qu'on voit.
 *  - Les MUSCLES : chaque muscle est une pièce à part, tendue entre deux points
 *    d'attache qui peuvent être sur deux os différents. Quand l'articulation
 *    bouge, il s'allonge et s'affine, ou raccourcit et gonfle. Il est à moitié
 *    enfoncé dans le corps : seul son dessus dépasse, il fait donc partie de la
 *    silhouette au lieu d'être posé dessus.
 *
 * Les muscles colorés sur une fiche viennent du catalogue : chaque pièce porte
 * l'identifiant d'un des 17 muscles suivis (`Muscle`), ou aucun (pièce neutre).
 */

import type { Muscle } from '@/engine/models';
import { M, V, clamp } from './maths';
import type { Vec3 } from './maths';
import { REPERES_PAIRS, resoudre } from './squelette';
import type { Pose, Reperes } from './squelette';

/** Une section d'un fuseau. `cx`, `cz` : décalage de son centre ; `cr` : bords rabattus vers le corps. */
export interface Section {
  readonly u: number;
  readonly a: number;
  readonly b: number;
  readonly cx: number;
  readonly cz: number;
  readonly cr: number;
  /**
   * Largeur et épaisseur propres à cette section, quand l'axe du fuseau est courbe (un muscle
   * qui contourne un os) ; absentes : celles du fuseau.
   */
  readonly X?: Vec3;
  readonly Z?: Vec3;
}

/**
 * Un fuseau placé dans l'espace. `A` : son axe ; `X` : sa largeur ; `Z` : son
 * épaisseur (vers l'extérieur du corps, pour un muscle). Un point de sa
 * surface : O + A·u·L + X·(cx + a·cos θ) + Z·(cz + b·sin θ − cr·cos² θ).
 */
export interface Fuseau {
  readonly O: Vec3;
  readonly X: Vec3;
  readonly A: Vec3;
  readonly Z: Vec3;
  readonly L: number;
  readonly st: readonly Section[];
  /** Rayons des boules d'articulation aux deux bouts (os de membre), ou rien. */
  readonly bouts: readonly [number, number] | null;
}

// -----------------------------------------------------------------------------
// Ossature
// -----------------------------------------------------------------------------
type Anneau = readonly [u: number, a: number, b: number, cx: number, cz: number];

interface SpecOs {
  readonly id: string;
  /** Repère (os) auquel le fuseau est fixé. */
  readonly joint: string;
  /** Sens de l'axe dans ce repère : il descend (membres), monte (tronc), ou va vers l'avant (pied). */
  readonly base: 'bas' | 'haut' | 'avant';
  readonly o: Vec3;
  readonly L: number;
  /** Part du rayon gardée, pour que les muscles dépassent. */
  readonly mince?: number;
  /** La carrure ne le change pas (tête, mains, pieds). */
  readonly fixe?: boolean;
  /** Une à gauche (décrite ici), une à droite (en miroir). */
  readonly pair?: boolean;
  readonly bouts?: readonly [number, number];
  /**
   * Centimètres dont le fuseau se prolonge sous son articulation, dans le morceau d'en dessous
   * (tronc). Quand le dos se plie, ce bout bouche la fente qui s'ouvre du côté convexe entre deux
   * morceaux ; droit, il reste caché dedans (sa section s'amincit un peu en descendant).
   */
  readonly recouvre?: number;
  readonly anneaux: readonly Anneau[];
  /** Variante main fermée sur une prise. */
  readonly ferme?: { readonly L: number; readonly anneaux: readonly Anneau[] };
}

const BASES = {
  bas: { x: [1, 0, 0], a: [0, -1, 0], z: [0, 0, 1] },
  haut: { x: [1, 0, 0], a: [0, 1, 0], z: [0, 0, 1] },
  avant: { x: [1, 0, 0], a: [0, 0, 1], z: [0, 1, 0] },
} as const satisfies Record<string, { x: Vec3; a: Vec3; z: Vec3 }>;

/** Anneaux d'un ovoïde (rayon nul aux deux bouts). `p` < 1 : bouts plus ronds. */
function ovoide(A: number, B: number, p: number, n = 12): Anneau[] {
  const r: Anneau[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, g = Math.pow(Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)), p);
    r.push([u, A * g, B * g, 0, 0]);
  }
  return r;
}
function anneauxTete(): Anneau[] {
  const r: Anneau[] = [];
  const cz = (u: number): number => (u < 0.3 ? 1.1 * (1 - u / 0.3) : -0.5 * Math.min(1, (u - 0.3) / 0.4));
  // Du menton au plus large du crâne.
  for (let i = 0; i <= 8; i++) {
    const u = 0.55 * i / 8;
    const f = 0.54 + 0.46 * Math.pow(Math.sin((Math.PI / 2) * u / 0.55), 0.85);
    r.push([u, 7.9 * f, 9.6 * f, 0, cz(u)]);
  }
  // La calotte : des anneaux à pas d'angle égal, donc serrés près du sommet.
  // À pas égal le long de l'axe, le dernier anneau passait d'un coup d'un rayon
  // de 4,7 cm à zéro : une pointe, visible depuis que les cheveux sont partis.
  for (let j = 1; j <= 10; j++) {
    const a = (Math.PI / 2) * j / 10;
    const u = 0.55 + 0.45 * Math.sin(a), f = Math.cos(a);
    r.push([u, 7.9 * f, 9.6 * f, 0, cz(u)]);
  }
  return r;
}

export const OSSATURE: readonly SpecOs[] = [
  { id: 'bassin', joint: 'bassin', base: 'haut', o: [0, -12, 0], L: 18, mince: 0.97,
    anneaux: [[0, 7, 6, 0, -0.5], [0.17, 13.2, 9.6, 0, -0.8], [0.39, 16.4, 11, 0, -1], [0.67, 15.9, 10.6, 0, -0.6], [1, 14.6, 9.7, 0, 0]] },
  { id: 'ventre', joint: 'lombaires', base: 'haut', o: [0, 0, 0], L: 22, mince: 0.97, recouvre: 5,
    anneaux: [[0, 14.6, 9.7, 0, 0], [0.3, 13.8, 9.2, 0, 0.2], [0.65, 14, 9.4, 0, 0.5], [1, 15, 9.9, 0, 0.6]] },
  // Le haut du thorax monte en pente droite jusqu'au cou : c'est le corps qui
  // porte la pente cou-épaule. Le trapèze n'est qu'un relief posé dessus ; si
  // la pente ne tenait que par lui, il aurait l'air d'une épaulette.
  { id: 'thorax', joint: 'thorax', base: 'haut', o: [0, 0, 0], L: 30.5, mince: 0.97, recouvre: 5,
    anneaux: [[0, 15, 9.9, 0, 0.6], [0.266, 17, 11.3, 0, 1], [0.495, 17.6, 11.8, 0, 0.8], [0.69, 16.2, 10.4, 0, 0.2], [0.8, 14.4, 9.2, 0, -0.6], [0.9, 10.6, 7.8, 0, -1], [1, 6.4, 6.2, 0, -0.5]] },
  { id: 'cou', joint: 'cou', base: 'haut', o: [0, -1, 0], L: 7.5, fixe: true,
    anneaux: [[0, 5.6, 5.8, 0, 0], [1, 5, 5.4, 0, 0.4]] },
  { id: 'tete', joint: 'tete', base: 'haut', o: [0, -1.2, 1], L: 22.6, fixe: true, anneaux: anneauxTete() },
  { id: 'bras', joint: 'epaule', pair: true, base: 'bas', o: [0, 0, 0], L: 30, mince: 0.92, bouts: [3.6, 4.2],
    // Tête du bras fine : ce sont les deltoïdes qui coiffent l'épaule, même bras levé.
    anneaux: [[0, 4.4, 4.6, 0, 0], [0.4, 5.7, 6.6, 0, 0.3], [0.8, 4.9, 5.3, 0, 0], [1, 4.5, 4.8, 0, 0]] },
  { id: 'avantBras', joint: 'coude', pair: true, base: 'bas', o: [0, 0, 0], L: 26, mince: 0.92, bouts: [4.2, 2.9],
    anneaux: [[0, 4.6, 4.8, 0, 0], [0.22, 5.1, 5.5, 0, 0], [0.62, 3.9, 4.2, 0, 0], [1, 2.9, 3.4, 0, 0]] },
  { id: 'main', joint: 'poignet', pair: true, base: 'bas', o: [0, 0, 0], L: 18, fixe: true,
    anneaux: [[0, 2.6, 3.2, 0, 0], [0.3, 2.1, 4.7, 0, 0], [0.75, 1.7, 4.2, 0, 0], [1, 0.9, 2.4, 0, 0]],
    ferme: { L: 10, anneaux: [[0, 2.8, 3.2, 0, 0], [0.3, 3.7, 4.7, 0, 0], [0.75, 3.7, 4.6, 0, 0], [1, 2.4, 3.4, 0, 0]] } },
  { id: 'cuisse', joint: 'hanche', pair: true, base: 'bas', o: [0, 0, 0], L: 43.5, mince: 0.92, bouts: [7.6, 5.2],
    anneaux: [[0, 9.2, 9.4, 0, 0], [0.25, 9.4, 10.2, 0, 0.5], [0.6, 7.8, 8.6, 0, 0.7], [0.88, 5.9, 6.2, 0, 0.3], [1, 5.4, 5.6, 0, 0]] },
  { id: 'jambe', joint: 'genou', pair: true, base: 'bas', o: [0, 0, 0], L: 41.5, mince: 0.92, bouts: [5.2, 3.2],
    anneaux: [[0, 5.4, 5.6, 0, 0], [0.25, 6.2, 7, 0, -1.3], [0.55, 4.9, 5.4, 0, -0.7], [0.85, 3.4, 3.7, 0, 0], [1, 3.2, 3.4, 0, 0]] },
  // Le pied, du talon à la base des orteils (semelle à plat, à 8 cm sous la cheville ; il s'arrête
  // sur l'articulation des orteils, sinon son bout plonge dans le sol quand le talon se lève), puis
  // les orteils, articulés : ils restent posés quand le talon se lève.
  { id: 'pied', joint: 'cheville', pair: true, base: 'avant', o: [0, -4.4, -5], L: 18, fixe: true,
    anneaux: [[0, 0.3, 0.3, 0, -1], [0.016, 1.3, 1.3, 0, -1], [0.04, 1.95, 1.95, 0, -1], [0.08, 2.45, 2.5, 0, -1], [0.14, 2.8, 2.75, 0, -0.9], [0.25, 3, 3.4, 0, 0], [0.45, 3.5, 3.3, 0, -0.1], [0.68, 4.3, 2.9, 0, -0.7], [0.9, 4.8, 2.5, 0, -1.1], [1, 4.8, 2.3, 0, -1.3]] },
  // La plante, sous la tête des métatarsiens : le pied roule autour d'elle quand le talon se
  // lève. Tournée à mi-chemin du pied et des orteils, elle comble la pliure entre les deux.
  { id: 'plante', joint: 'plante', pair: true, base: 'avant', o: [0, 0, -2.3], L: 4.6, fixe: true, anneaux: ovoide(4.8, 2.3, 1) },
  { id: 'orteils', joint: 'orteils', pair: true, base: 'avant', o: [0, -0.1, -1], L: 8.5, fixe: true,
    anneaux: [[0, 4.8, 2.1, 0, 0], [0.45, 4.6, 1.7, 0, -0.3], [0.78, 4, 1.4, 0, -0.6], [0.93, 3.2, 1.1, 0, -0.75], [1, 1.6, 0.6, 0, -0.85]] },
];

// -----------------------------------------------------------------------------
// Muscles
// -----------------------------------------------------------------------------
/** Un point dans le repère d'un os : [nom du repère, [x, y, z]]. */
type Attache = readonly [repere: string, point: Vec3];
/** [u, demi-largeur, demi-épaisseur, décalage en largeur (facultatif)]. */
type Profil = readonly (readonly [number, number, number, number?])[];

export interface SpecMuscle {
  readonly id: string;
  /** Muscle du catalogue que cette pièce représente ; absent : pièce neutre. */
  readonly m?: Muscle;
  /** Points d'attache. */
  readonly de: Attache;
  readonly a: Attache;
  /** Vers où regarde le muscle (vers l'extérieur du corps), dans le repère d'un os. */
  readonly n: Attache;
  /**
   * Sa forme le long de son trajet. La largeur se mesure dans la direction
   * Z × A (épaisseur × axe) ; le décalage en largeur déplace la section dans
   * cette même direction.
   */
  readonly profil: Profil;
  /** De combien son milieu se bombe vers l'extérieur. */
  readonly arc?: number;
  /** De combien ses bords se rabattent vers le corps, à sa plus grande largeur. */
  readonly creux?: number;
  /** Part de la longueur sur laquelle chaque bout s'arrondit (petit = bout large). */
  readonly pointes?: readonly [number, number];
  /**
   * Os que le muscle longe, en plus de ceux de ses deux attaches (qui sont
   * pris d'office) : il les contourne au lieu de les traverser quand il s'étire.
   */
  readonly autour?: readonly string[];
  /**
   * Os de ses attaches qu'il ne contourne pas : il les rejoint, ou passe à côté. Le contourner
   * le ferait passer d'un côté à l'autre de l'os quand l'articulation se plie.
   */
  readonly sans?: readonly string[];
  /**
   * À quel point (0 à 1) il se drape sur le tronc quand il se déplace dessus : ses sections
   * s'inclinent et se courbent pour que chaque bord reste posé comme au repos. Un muscle large et
   * plat qui garde sa forme enfonce un de ses bords (le flanc est bien plus bombé que le dos).
   */
  readonly epouse?: number;
  /**
   * Combien il gonfle quand il raccourcit (1 par défaut). Le biceps raccourcit
   * peu entre ses attaches alors que son ventre se ramasse nettement : sans
   * renfort, on ne le verrait pas se contracter.
   */
  readonly gonfle?: number;
}

// Règle de pose : la ligne d'un muscle suit la surface du corps, si bien qu'une
// moitié est dedans et que seul le dessus dépasse. Décrits pour le côté gauche
// (X positif = vers l'extérieur du corps) ; le côté droit est leur miroir.
const PAVE: Profil = [[0, 2.8, 1.2], [0.5, 3, 1.7], [1, 2.8, 1.2]];
export const MUSCLES: readonly SpecMuscle[] = [
  // --- Tronc, devant ---
  { id: 'pectoral', m: 'pectoraux', de: ['thorax', [0.9, 11.5, 11.5]], a: ['epaule', [0.8, -7.5, 3.2]], n: ['thorax', [0.4, 0, 1]], arc: 2.4, creux: 0.5, pointes: [0.16, 0.22],
    profil: [[0, 7.2, 1.5], [0.3, 7.6, 2.4], [0.65, 6, 2.7], [1, 2.4, 2]] },
  { id: 'pectoralHaut', m: 'pectoraux', de: ['thorax', [3.2, 20.4, 9.6]], a: ['epaule', [0.9, -5.5, 3.4]], n: ['thorax', [0.35, 0.3, 1]], arc: 1.6, pointes: [0.18, 0.2],
    profil: [[0, 2.6, 1.4], [0.4, 3.4, 2.2], [1, 2, 1.8]] },
  { id: 'abdo1', m: 'abdos', de: ['thorax', [3.2, 5.6, 11.1]], a: ['thorax', [3.2, 0.2, 10.7]], n: ['thorax', [0, 0, 1]], profil: PAVE, pointes: [0.3, 0.3] },
  // abdo2 part du thorax (juste sous abdo1) : quand le buste s'enroule, il se raccourcit au lieu
  // de rentrer dans abdo1 (leurs faces avant sont 10 cm devant la charnière du tronc). Il gonfle
  // peu, comme abdo4 : un grand droit qui se raccourcit ne fait pas de boules entre ses pavés.
  { id: 'abdo2', m: 'abdos', de: ['thorax', [3.2, -0.4, 10]], a: ['lombaires', [3.2, 15, 9.6]], n: ['lombaires', [0, 0, 1]], profil: PAVE, pointes: [0.3, 0.3], gonfle: 0.3 },
  { id: 'abdo3', m: 'abdos', de: ['lombaires', [3.2, 14.6, 9.6]], a: ['lombaires', [3.2, 7.8, 9.4]], n: ['lombaires', [0, 0, 1]], profil: PAVE, pointes: [0.3, 0.3] },
  { id: 'abdo4', m: 'abdos', de: ['lombaires', [3.1, 7.4, 9.4]], a: ['bassin', [2.1, -3.4, 9.6]], n: ['bassin', [0, 0, 1]], gonfle: 0.3,
    profil: [[0, 2.9, 1.1], [0.4, 2.8, 1.6], [1, 1.2, 0.9]] },
  { id: 'dentele', m: 'obliques', de: ['thorax', [15, 11, 4.2]], a: ['thorax', [13.4, 1.5, 6.6]], n: ['thorax', [0.9, 0, 0.45]], creux: 0.6, pointes: [0.12, 0.12],
    profil: [[0, 3, 1.2], [0.5, 4.2, 1.7], [1, 3.2, 1.2]] },
  { id: 'oblique', m: 'obliques', de: ['thorax', [12.4, 2.5, 6.6]], a: ['bassin', [13, 4, 4.6]], n: ['lombaires', [0.8, 0, 0.6]], arc: -0.6, creux: 1.2, pointes: [0.16, 0.1], autour: ['ventre'], gonfle: 0.3,
    // Son coin arrière, en haut, est rentré (largeur négative : vers l'avant) : le grand dorsal le recouvre. Il
    // ressortait à travers lui quand le buste s'enroule ; il gonfle peu pour la même raison. Le bord avant ne bouge pas.
    profil: [[0, 3.4, 1.1, -1.6], [0.5, 5.6, 1.7, -0.4], [1, 4.6, 1.2, 0]] },
  // --- Tronc, derrière ---
  // Une nappe mince couchée sur la pente cou-épaule (que porte le thorax), de
  // la nuque à l'épaule, un peu vers l'arrière. Peu d'épaisseur : un relief,
  // pas un boudin.
  { id: 'trapeze', m: 'trapezes_hauts', de: ['cou', [3.4, 5, -4.2]], a: ['omoplate', [16, 22.4, -2.6]], n: ['thorax', [0.45, 0.8, -0.4]], creux: 1.8, pointes: [0.14, 0.3],
    profil: [[0, 3.4, 1.2], [0.4, 5.2, 1.4], [1, 3, 1]] },
  { id: 'hautDos', m: 'dos_epaisseur', de: ['thorax', [0.9, 14.8, -10.6]], a: ['omoplate', [13.5, 20.5, -5.6]], n: ['thorax', [0.3, 0, -1]], arc: 1.2, creux: 0.6, pointes: [0.14, 0.2],
    profil: [[0, 7.8, 1.4], [0.25, 8.2, 1.8], [0.6, 6.8, 2], [1, 3.4, 1.5]] },
  { id: 'sousEpineux', sans: ['bras'], m: 'dos_epaisseur', de: ['omoplate', [8.5, 12.5, -9.2]], a: ['epaule', [0.5, -4, -3.6]], n: ['thorax', [0.55, 0, -0.85]], arc: 1, creux: 0.6,
    profil: [[0, 4.5, 1.4], [0.5, 4.8, 2], [1, 2.2, 1.5]] },
  { id: 'dorsal', m: 'dos_largeur', de: ['lombaires', [7, 5, -7.8]], a: ['epaule', [-2.6, -7.5, -1.2]], n: ['thorax', [0.72, 0, -0.7]], arc: 2.2, creux: 2.6, pointes: [0.12, 0.2], autour: ['thorax'], epouse: 1,
    // Décalé vers la colonne (largeur négative) : les deux dorsaux se rejoignent au milieu du dos.
    profil: [[0, 3.6, 1.2, 0], [0.25, 7.2, 1.8, -2], [0.55, 9.5, 2.4, -2.6], [0.8, 5.8, 2, -1.6], [1, 2.6, 1.5, 0]] },
  { id: 'lombaire', m: 'lombaires', de: ['bassin', [3.1, 5, -9.5]], a: ['thorax', [3.3, 2.5, -9.9]], n: ['lombaires', [0.1, 0, -1]], autour: ['ventre'],
    profil: [[0, 2.8, 1.4], [0.5, 3.4, 1.8], [1, 2.4, 1.2]] },
  // --- Épaule et bras ---
  // Les trois deltoïdes coiffent l'épaule : leur départ suit la moitié du mouvement du bras (repère
  // `coiffe`). Tendus depuis l'omoplate fixe, ils passaient par le centre de l'os du bras dès que
  // celui-ci se levait devant, et glissaient d'un côté à l'autre. Idée d'Azur.
  { id: 'deltoAnt', m: 'deltos_anterieurs', de: ['coiffe', [-2.6, 3.2, 4]], a: ['epaule', [3.4, -14, 1.8]], n: ['delto', [0.45, 0.1, 1]], arc: 1.6, creux: 0.6, gonfle: 0.4,
    profil: [[0, 3.8, 2], [0.4, 5.6, 2.9], [1, 1.8, 1.4]] },
  { id: 'deltoLat', m: 'deltos_lateraux', de: ['coiffe', [1.00, 3.80, 0.00]], a: ['epaule', [4.6, -15, 0]], n: ['delto', [1, 0.25, 0]], arc: 1.8, creux: 0.8, gonfle: 0.4,
    profil: [[0, 4, 2], [0.4, 5.2, 3.4], [1, 1.9, 1.5]] },
  { id: 'deltoPost', m: 'deltos_posterieurs', de: ['coiffe', [-2.6, 3.2, -4]], a: ['epaule', [3.2, -14, -2]], n: ['delto', [0.45, 0.1, -1]], arc: 1.6, creux: 0.6, gonfle: 0.4,
    profil: [[0, 3.8, 2], [0.4, 5.6, 2.9], [1, 1.8, 1.4]] },
  { id: 'biceps', sans: ['avantBras'], m: 'biceps', de: ['epaule', [0.4, -5.5, 3.2]], a: ['cubitus', [-1.54, -3.5, 2.12]], n: ['epaule', [0, 0, 1]], creux: 0.6,
    // Un ventre bombé qui gonfle franchement quand le coude plie, fin et mince vers le
    // coude : bras plié, il passe sous les muscles de l'avant-bras sans dépasser.
    // Attaché au cubitus (le pli du coude ne tourne pas avec la main), à mi-chemin des prises
    // du curl et du curl marteau : attaché à l'avant-bras, il passait derrière le coude en
    // pronation (traction) et traversait le bras.
    arc: 0.8, gonfle: 3,
    profil: [[0, 2.6, 1.9], [0.45, 4.3, 4], [0.8, 2.8, 2.4], [1, 1.2, 1]] },
  // Les chefs du triceps se rejoignent en un seul tendon sur la pointe du coude : même
  // attache, bouts effilés. Avec deux attaches distinctes et des bouts larges, ils
  // s'écartaient de part et d'autre du coude dès qu'il pliait.
  { id: 'tricepsLong', sans: ['avantBras'], m: 'triceps', de: ['epaule', [-1.2, -5, -3.4]], a: ['cubitus', [0.2, 2.5, -3.2]], n: ['epaule', [-0.15, 0, -1]], creux: 0.5, pointes: [0.16, 0.28],
    profil: [[0, 2.6, 1.8], [0.4, 3.8, 3.3], [0.8, 2.6, 2.3], [1, 1, 0.9]] },
  { id: 'tricepsLat', sans: ['avantBras'], m: 'triceps', de: ['epaule', [3, -8.5, -2.4]], a: ['cubitus', [0.2, 2.5, -3.2]], n: ['epaule', [0.35, 0, -1]], creux: 0.5, pointes: [0.16, 0.28],
    profil: [[0, 2.4, 1.6], [0.4, 3.6, 3], [0.8, 2.4, 2.1], [1, 1, 0.9]] },
  { id: 'brachioRadial', de: ['epaule', [3.4, -23, 1.2]], a: ['cubitus', [2.4, -21, 1.6]], n: ['cubitus', [1, 0, 0.5]],
    // Attaché au cubitus comme le biceps : avec l'avant-bras, il s'enroulait autour de l'os en pronation.
    profil: [[0, 1.4, 1.2], [0.4, 2.4, 2], [1, 1.2, 1]] },
  { id: 'avantBrasExt', de: ['coude', [2.2, -1.5, -0.6]], a: ['coude', [0.9, -24.5, -0.3]], n: ['coude', [1, 0, -0.25]], creux: 0.8,
    profil: [[0, 2.6, 2], [0.3, 4.2, 3.2], [0.75, 2.6, 2.1], [1, 1.6, 1.3]] },
  { id: 'avantBrasFlex', de: ['coude', [-2, -1.5, 0.8]], a: ['coude', [-0.8, -24.5, 0.3]], n: ['coude', [-1, 0, 0.25]], creux: 0.8,
    profil: [[0, 2.6, 2], [0.3, 4.2, 3.2], [0.75, 2.6, 2.1], [1, 1.6, 1.3]] },
  // --- Hanche et jambe ---
  // La fesse est un seul volume, tout entier dans le repère `fessier`, qui
  // tient surtout au bassin et ne suit la cuisse que d'un quart : quand la
  // hanche plie, la fesse reste derrière le bassin, étalée sur toute sa
  // largeur, et bascule un peu vers le bas. Essayé avant et écarté : la tendre
  // du bassin à la cuisse (elle glissait sur le côté de la hanche et gonflait
  // bizarrement au bas du squat) ; la faire suivre la cuisse de moitié (deux
  // boules pendues sous le bassin, qui restait à nu).
  // Une seule pièce par fesse : plusieurs pièces se chevauchaient et faisaient des bosses.
  // Mince en haut, où elle se fond dans le bas du dos, pleine en bas.
  { id: 'fessier', m: 'fessiers', de: ['fessier', [-1, 11, -5.4]], a: ['fessier', [-0.8, -10, -4]], n: ['fessier', [0.08, 0, -1]], pointes: [0.45, 0.4],
    profil: [[0, 6.8, 3.8], [0.35, 9.5, 5.7], [0.68, 10.2, 6.4], [1, 8.4, 5]] },
  // Le haut du quadriceps sort franchement de la cuisse : au ras de sa surface, les facettes des
  // deux volumes passaient l'une devant l'autre, en escalier.
  { id: 'droitFemoral', m: 'quadriceps', de: ['hanche', [-0.2, -3.5, 8.6]], a: ['rotule', [0, 3.6, 4.6]], n: ['hanche', [0, 0, 1]], arc: 1.2, creux: 0.8, pointes: [0.26, 0.16],
    profil: [[0, 3, 1.8], [0.35, 4.6, 3], [0.8, 3.4, 2.4], [1, 2, 1.3]] },
  { id: 'vasteExterne', m: 'quadriceps', de: ['hanche', [7, -6.5, 4.3]], a: ['rotule', [2.8, 2.6, 3.4]], n: ['hanche', [0.85, 0, 0.5]], arc: 1, creux: 1, pointes: [0.26, 0.16],
    profil: [[0, 3.4, 2], [0.45, 5.6, 3.3], [0.85, 3.6, 2.5], [1, 1.9, 1.3]] },
  { id: 'vasteInterne', m: 'quadriceps', de: ['hanche', [-4.8, -23, 4.4]], a: ['rotule', [-2.8, 2, 3.4]], n: ['hanche', [-0.75, 0, 0.66]], creux: 0.6,
    profil: [[0, 1.8, 1.3], [0.55, 4.4, 3.1], [1, 1.9, 1.3]] },
  { id: 'adducteur', m: 'adducteurs', de: ['bassin', [3.2, -9, 1.5]], a: ['hanche', [-5.4, -33, 0.6]], n: ['hanche', [-1, 0, 0.1]], creux: 1, pointes: [0.2, 0.24],
    profil: [[0, 3.6, 2.2], [0.35, 5.4, 3.2], [0.7, 4, 2.6], [1, 1.8, 1.3]] },
  { id: 'ischioLat', m: 'ischios', de: ['hanche', [3.6, -6, -6.6]], a: ['rotule', [3.4, 1.5, -4.4]], n: ['hanche', [0.45, 0, -0.9]], creux: 0.8,
    profil: [[0, 2.8, 2], [0.4, 4.6, 3.3], [1, 1.8, 1.4]] },
  { id: 'ischioMed', m: 'ischios', de: ['hanche', [-3, -6, -6.4]], a: ['rotule', [-3, 1.5, -4.2]], n: ['hanche', [-0.45, 0, -0.9]], creux: 0.8,
    profil: [[0, 2.8, 2], [0.4, 4.6, 3.3], [1, 1.8, 1.4]] },
  { id: 'rotule', de: ['rotule', [0, 3.2, 4.8]], a: ['rotule', [0, -3.4, 4.4]], n: ['rotule', [0, 0, 1]],
    profil: [[0, 1.8, 1.1], [0.5, 3, 1.8], [1, 1.9, 1.1]] },
  { id: 'molletLat', m: 'mollets', de: ['genou', [2.8, -2, -5]], a: ['genou', [0.9, -27, -3.6]], n: ['genou', [0.5, 0, -0.87]], creux: 0.6,
    profil: [[0, 2.4, 1.8], [0.35, 4, 3.4], [1, 1.2, 1]] },
  { id: 'molletMed', m: 'mollets', de: ['genou', [-3, -2, -5]], a: ['genou', [-0.9, -28.5, -3.6]], n: ['genou', [-0.5, 0, -0.87]], creux: 0.6,
    profil: [[0, 2.4, 1.8], [0.35, 4, 3.4], [1, 1.2, 1]] },
  { id: 'soleaire', m: 'mollets', de: ['genou', [0, -19, -3.6]], a: ['genou', [0, -38.5, -2.4]], n: ['genou', [0, 0, -1]], creux: 0.8,
    profil: [[0, 3.2, 1.4], [0.4, 3.4, 1.8], [1, 1.4, 1.1]] },
  { id: 'tibial', de: ['genou', [2, -4, 3.8]], a: ['genou', [0.7, -35, 2.6]], n: ['genou', [0.45, 0, 0.9]], creux: 0.5,
    profil: [[0, 2, 1.4], [0.3, 3.2, 2.2], [1, 1.3, 1]] },
  { id: 'peronier', de: ['genou', [4.2, -5, -0.4]], a: ['genou', [2.8, -36, -0.6]], n: ['genou', [1, 0, -0.1]],
    profil: [[0, 1.4, 1.2], [0.4, 1.9, 1.6], [1, 1.1, 1]] },
];

// -----------------------------------------------------------------------------
// Proportions
// -----------------------------------------------------------------------------
/**
 * Proportions de la silhouette, appliquées aux nombres de base ci-dessus : un
 * mannequin qui va à tout le monde, ni trop « homme » ni « femme » (épaules un
 * peu moins larges, hanches un peu plus larges, buste moins en V, haut du corps
 * un peu moins épais). Choisi par Azur dans la vitrine.
 */
interface Proportions {
  /** Par os : facteurs de largeur (`a`) et d'épaisseur (`b`), au début et à la fin du fuseau. */
  readonly os: Readonly<Record<string, { readonly a: readonly [number, number]; readonly b: readonly [number, number] }>>;
  /** Par repère : facteurs sur les attaches des muscles (X, Z), pour qu'elles restent à la surface du corps. */
  readonly reperes: Readonly<Record<string, readonly [number, number]>>;
  /** Par muscle : facteur sur sa section (l'épaisseur baisse plus que la largeur). */
  readonly muscles: Readonly<Record<string, number>>;
}

const pareil = (k: number): { a: readonly [number, number]; b: readonly [number, number] } => ({ a: [k, k], b: [k, k] });

const PROPORTIONS: Proportions = {
  os: {
    bassin: { a: [1.04, 1.03], b: [1.02, 1.01] },
    ventre: { a: [1.01, 0.95], b: [1, 0.97] },
    thorax: { a: [0.95, 0.93], b: [0.97, 0.96] },
    cou: pareil(0.94),
    bras: pareil(0.93),
    avantBras: pareil(0.93),
    cuisse: { a: [1.03, 1], b: [1.02, 1] },
  },
  reperes: {
    thorax: [0.94, 0.97], lombaires: [0.98, 0.98], bassin: [1.04, 1.01],
    epaule: [0.93, 0.93], delto: [0.93, 0.93], coude: [0.93, 0.93], hanche: [1.01, 1],
  },
  muscles: {
    pectoral: 0.82, pectoralHaut: 0.82, abdo1: 0.9, abdo2: 0.9, abdo3: 0.9, abdo4: 0.9, dentele: 0.85,
    trapeze: 0.8, hautDos: 0.9, sousEpineux: 0.9, dorsal: 0.88,
    deltoAnt: 0.97, deltoLat: 0.97, deltoPost: 0.97, biceps: 0.85, tricepsLong: 0.87, tricepsLat: 0.87,
  },
};

// -----------------------------------------------------------------------------
// Préparation (une fois) et mise en place (à chaque image)
// -----------------------------------------------------------------------------
/** Courbe lisse passant par des points (us, vs), sans dépassement. */
function courbe(us: readonly number[], vs: readonly number[]): (u: number) => number {
  const n = us.length, m = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    m[i] = (vs[b]! - vs[a]!) / (us[b]! - us[a]!);
    if (i > 0 && i < n - 1 && (vs[i]! - vs[i - 1]!) * (vs[i + 1]! - vs[i]!) <= 0) m[i] = 0;
  }
  return (u) => {
    let i = 0;
    while (i < n - 2 && u > us[i + 1]!) i++;
    const h = us[i + 1]! - us[i]!, t = clamp((u - us[i]!) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * vs[i]! + (t3 - 2 * t2 + t) * h * m[i]!
      + (-2 * t3 + 3 * t2) * vs[i + 1]! + (t3 - t2) * h * m[i + 1]!;
  };
}

/** Sections d'un fuseau à intervalles réguliers le long de son axe. */
export function sections(N: number, f: (u: number) => Omit<Section, 'u'>): Section[] {
  const st: Section[] = [];
  for (let i = 0; i <= N; i++) st.push({ u: i / N, ...f(i / N) });
  return st;
}

export interface Os {
  readonly id: string;
  readonly joint: string;
  readonly o: Vec3;
  readonly bx: Vec3;
  readonly ba: Vec3;
  readonly bz: Vec3;
  readonly L: number;
  readonly st: readonly Section[];
  readonly bouts: readonly [number, number] | null;
}
interface Lieu {
  readonly rep: string;
  readonly p: Vec3;
}
/** Un os que le muscle longe, et jusqu'où chaque section du muscle a le droit de s'y enfoncer. */
interface Hote {
  readonly os: Os;
  /** Par section : 1 = à la surface de l'os, 0 = sur son axe. */
  readonly seuil: readonly number[];
}
export interface PieceMuscle {
  readonly id: string;
  readonly muscle: Muscle | null;
  readonly de: Lieu;
  readonly a: Lieu;
  readonly n: Lieu;
  readonly st: readonly Section[];
  /** Longueur au repos : sert à savoir de combien le muscle est étiré ou raccourci. */
  readonly L0: number;
  readonly hotes: readonly Hote[];
  /** Renfort du gonflement quand il raccourcit (voir `SpecMuscle.gonfle`). */
  readonly gonfle: number;
  /** Voir `SpecMuscle.epouse` ; avec la hauteur du tronc sous les bords de chaque section, au repos. */
  readonly epouse: number;
  readonly bords0: readonly { readonly plus: number; readonly moins: number; readonly hauteurs: readonly number[] }[];
  /** Muscle large : ses facettes se verraient, il est dessiné plus finement. */
  readonly large: boolean;
}
export interface Corps {
  readonly os: readonly Os[];
  readonly muscles: readonly PieceMuscle[];
}

/** Demi-largeur (cm) à partir de laquelle un muscle est dessiné finement. Tous les affiner doublerait le temps de dessin. */
const LARGE = 4.7;

const PAIRS: ReadonlySet<string> = new Set(REPERES_PAIRS);
const suffixe = (cote: number): string => (cote > 0 ? 'G' : 'D');

function preparerOs(spec: SpecOs, cote: 1 | -1, carrure: number, mainFermee: boolean): Os {
  const src = spec.ferme !== undefined && mainFermee ? { ...spec, ...spec.ferme } : spec;
  const k = (spec.fixe ? 1 : carrure) * (spec.mince ?? 1);
  const fm = PROPORTIONS.os[spec.id] ?? pareil(1);
  const ka = (u: number): number => fm.a[0] + (fm.a[1] - fm.a[0]) * u, kb = (u: number): number => fm.b[0] + (fm.b[1] - fm.b[0]) * u;
  const us = src.anneaux.map((r) => r[0]);
  const f = ([1, 2, 3, 4] as const).map((j) => courbe(us, src.anneaux.map((r) => r[j])));
  const base = BASES[spec.base], sfx = spec.pair ? suffixe(cote) : '';
  const e = spec.recouvre ?? 0, L = src.L + e;
  const o = V.sub(src.o, V.mul(base.a, e));
  return {
    id: spec.id + sfx,
    joint: spec.joint + sfx,
    o: [o[0] * cote, o[1], o[2]],
    bx: base.x, ba: base.a, bz: base.z,
    L,
    st: sections(Math.max(8, Math.ceil(L / 2)), (v) => {
      const sous = e - v * L, u = Math.max(0, (v * L - e) / src.L), m = sous > 0 ? 1 - 0.06 * sous / e : 1;
      return { a: Math.max(0, f[0]!(u)) * k * ka(u) * m, b: Math.max(0, f[1]!(u)) * k * kb(u) * m, cx: f[2]!(u) * cote, cz: f[3]!(u), cr: 0 };
    }),
    bouts: spec.bouts ? [spec.bouts[0] * carrure * fm.a[0], spec.bouts[1] * carrure * fm.a[1]] : null,
  };
}

function preparerMuscle(spec: SpecMuscle, cote: 1 | -1, carrure: number): Omit<PieceMuscle, 'L0' | 'hotes' | 'bords0'> {
  const sfx = suffixe(cote);
  const repere = (nom: string): string => (PAIRS.has(nom) ? nom + sfx : nom);
  const lieu = ([rep, p]: Attache): Lieu => {
    const [kx, kz] = PROPORTIONS.reperes[rep] ?? [1, 1];
    return { rep: repere(rep), p: [p[0] * cote * carrure * kx, p[1], p[2] * carrure * kz] };
  };
  // Des proportions plus fines amincissent le muscle surtout en épaisseur.
  const km = PROPORTIONS.muscles[spec.id] ?? 1, kma = carrure * Math.pow(km, 0.6), kmb = carrure * km;
  const us = spec.profil.map((r) => r[0]);
  const fa = courbe(us, spec.profil.map((r) => r[1]));
  const fb = courbe(us, spec.profil.map((r) => r[2]));
  const fx = courbe(us, spec.profil.map((r) => r[3] ?? 0));
  const large = Math.max(...spec.profil.map((r) => r[1]));
  // Bouts arrondis : le muscle se referme en pointe douce à chaque attache.
  const [e0, e1] = spec.pointes ?? [0.16, 0.16];
  const bout = (u: number): number =>
    u < e0 ? Math.sqrt(1 - (1 - u / e0) ** 2) : u > 1 - e1 ? Math.sqrt(1 - (1 - (1 - u) / e1) ** 2) : 1;
  return {
    id: spec.id + sfx,
    muscle: spec.m ?? null,
    gonfle: spec.gonfle ?? 1,
    large: large >= LARGE,
    epouse: spec.epouse ?? 0,
    de: lieu(spec.de),
    a: lieu(spec.a),
    n: { rep: repere(spec.n[0]), p: [spec.n[1][0] * cote, spec.n[1][1], spec.n[1][2]] },
    st: sections(12, (u) => {
      const a = fa(u) * bout(u);
      return {
        a: a * kma,
        b: fb(u) * bout(u) * kmb,
        // Le miroir retourne la direction de la largeur : le décalage change de signe à droite.
        cx: fx(u) * cote * kma,
        cz: (spec.arc ?? 0) * km * Math.sin(Math.PI * u),
        cr: (spec.creux ?? 0) * (a / large) ** 2,
      };
    }),
  };
}

const lieuMonde = (F: Reperes, l: Lieu): Vec3 => {
  const r = F[l.rep];
  if (r === undefined) throw new Error(`Repère inconnu : ${l.rep}`);
  return V.add(r.o, M.vec(r.R, l.p));
};

/** Où est un os dans l'espace, pour cette pose. */
export function geomOs(t: Os, F: Reperes): Fuseau {
  const f = F[t.joint];
  if (f === undefined) throw new Error(`Repère inconnu : ${t.joint}`);
  return { O: V.add(f.o, M.vec(f.R, t.o)), X: M.vec(f.R, t.bx), A: M.vec(f.R, t.ba), Z: M.vec(f.R, t.bz), L: t.L, st: t.st, bouts: t.bouts };
}

/** Part de la longueur d'un fuseau sur laquelle son effet s'éteint au-delà de chaque bout. */
const FONDU = 0.15;

/**
 * À quelle profondeur un point est enfoncé dans un fuseau : `q` = 0 sur son
 * axe, 1 à sa surface, plus de 1 dehors. Rend aussi ses écarts à l'axe (de quoi
 * le ramener vers la surface) et un `poids` : 1 le long du fuseau, qui tombe à
 * 0 un peu au-delà de chaque bout. Ce fondu évite qu'un muscle saute au moment
 * où une de ses sections dépasse le bout de l'os qu'il contourne.
 * `null` si le point est hors d'atteinte (trop loin d'un bout, ou face à une
 * section presque nulle).
 */
export function profondeur(P: Vec3, g: Fuseau): { q: number; x: number; z: number; a: number; b: number; poids: number } | null {
  const rel = V.sub(P, g.O), u = V.dot(rel, g.A) / g.L;
  const poids = u < 0 ? 1 + u / FONDU : u > 1 ? 1 - (u - 1) / FONDU : 1;
  if (poids <= 0) return null;
  const k = clamp(u, 0, 1) * (g.st.length - 1), i = Math.min(g.st.length - 2, Math.floor(k)), t = k - i, p = g.st[i]!, q = g.st[i + 1]!;
  const a = p.a + (q.a - p.a) * t, b = p.b + (q.b - p.b) * t;
  if (a < 0.5 || b < 0.5) return null;
  const x = V.dot(rel, g.X) - (p.cx + (q.cx - p.cx) * t), z = V.dot(rel, g.Z) - (p.cz + (q.cz - p.cz) * t);
  return { q: Math.hypot(x / a, z / b), x, z, a, b, poids };
}

interface Ligne {
  readonly O: Vec3;
  readonly X: Vec3;
  readonly A: Vec3;
  readonly Z: Vec3;
  readonly L: number;
}
/** La ligne droite d'un muscle, d'une attache à l'autre, et son repère. */
function ligne(m: Pick<PieceMuscle, 'de' | 'a' | 'n'>, F: Reperes): Ligne {
  const O = lieuMonde(F, m.de), ax = V.sub(lieuMonde(F, m.a), O), L = Math.max(V.len(ax), 0.5), A = V.mul(ax, 1 / L);
  const r = F[m.n.rep];
  if (r === undefined) throw new Error(`Repère inconnu : ${m.n.rep}`);
  const n = M.vec(r.R, m.n.p);
  let Z = V.sub(n, V.mul(A, V.dot(n, A)));
  if (V.len(Z) < 1e-6) Z = V.cross(A, [1, 0, 0]);
  Z = V.norm(Z);
  return { O, X: V.cross(Z, A), A, Z, L };
}
const centre = (l: Ligne, s: Section): Vec3 =>
  V.add(V.add(V.add(l.O, V.mul(l.A, s.u * l.L)), V.mul(l.X, s.cx)), V.mul(l.Z, s.cz));

/** Profondeur tolérée par défaut, pour une section qui ne longeait pas cet os au repos. */
const SEUIL = 0.95;

/** Nombre de sections, à chaque bout, sur lesquelles un muscle rejoint l'os où il s'attache. */
const ATTACHE = 4;

/**
 * Construit le corps. `carrure` : 1 = normale ; `mainFermee` : mains fermées
 * sur une prise ; `repos` : la pose où chaque muscle a sa longueur de repos,
 * et sa profondeur de référence dans les os qu'il longe.
 */
export function construireCorps(carrure: number, mainFermee: boolean, repos: Pose): Corps {
  const os: Os[] = [];
  for (const spec of OSSATURE) {
    os.push(preparerOs(spec, 1, carrure, mainFermee));
    if (spec.pair) os.push(preparerOs(spec, -1, carrure, mainFermee));
  }
  const F = resoudre(repos);
  const muscles: PieceMuscle[] = [];
  for (const spec of MUSCLES) {
    for (const cote of [1, -1] as const) {
      const m = preparerMuscle(spec, cote, carrure), l = ligne(m, F), sfx = suffixe(cote);
      // Les os qu'il longe : ceux de ses deux attaches, et ceux nommés dans `autour`.
      // Une attache sur l'omoplate longe le thorax ; sur le cubitus, l'avant-bras.
      const noms = new Set(spec.autour ?? []);
      const osDe = (rep: string): string => rep.replace(/^omoplate[GD]$/, 'thorax').replace(/^cubitus([GD])$/, 'coude$1');
      const de = osDe(m.de.rep), a = osDe(m.a.rep);
      const sans = new Set((spec.sans ?? []).map((id) => id + sfx));
      const longes = os.filter((o) => !sans.has(o.id) && (o.joint === de || o.joint === a || noms.has(o.id) || noms.has(o.id.slice(0, -1)) && o.id.endsWith(sfx)));
      const hotes = longes.map((o): Hote => {
        const g = geomOs(o, F);
        const seuil = m.st.map((s) => Math.min(SEUIL, profondeur(centre(l, s), g)?.q ?? SEUIL)), n = seuil.length - 1;
        // Près d'une attache, le muscle rejoint l'os où il s'attache (souvent sous sa surface).
        // Sans cela, la section voisine de l'attache en serait chassée seule, en pointe.
        return { os: o, seuil: seuil.map((q, i) => {
          const rejoint = (bout: number, k: number): number => (k < ATTACHE ? seuil[bout]! + ((SEUIL - seuil[bout]!) * k) / ATTACHE : q);
          return Math.min(q, o.joint === de ? rejoint(0, i) : q, o.joint === a ? rejoint(n, n - i) : q);
        }) };
      });
      const tronc = hotes.map((h) => ({ id: h.os.id, g: geomOs(h.os, F) }));
      const bords0 = m.epouse === 0 ? [] : m.st.map((s) => ({ ...bordsTronc(centre(l, s), s.a, l, tronc), hauteurs: hauteurs(centre(l, s), s, l.X, l.Z, tronc) }));
      muscles.push({ ...m, L0: l.L, hotes, bords0 });
    }
  }
  return { os, muscles };
}

/** Morceaux du tronc, sur lesquels un muscle large reste à plat. */
const TRONC: ReadonlySet<string> = new Set(['thorax', 'ventre', 'bassin']);

/** Où se mesure le bord d'un muscle drapé, en part de sa demi-largeur. */
const BORD = 0.8;

/**
 * De combien la surface du tronc dépasse, dans la direction `l.Z`, des deux bords d'une section
 * centrée en `P` (le bord du côté de `l.X`, puis l'autre), en cm. `poids` tombe à 0 là où il n'y a
 * pas de tronc sous la section.
 */
function bordsTronc(P: Vec3, a: number, l: Ligne, os: readonly { readonly id: string; readonly g: Fuseau }[]): { plus: number; moins: number; poids: number } {
  const hauteur = (Q: Vec3): { h: number; poids: number } => {
    let h = 0, total = 0;
    for (const o of os) {
      if (!TRONC.has(o.id)) continue;
      const d = profondeur(Q, o.g);
      if (d === null) continue;
      const zx = V.dot(l.Z, o.g.X), zz = V.dot(l.Z, o.g.Z);
      const A2 = (zx / d.a) ** 2 + (zz / d.b) ** 2;
      if (A2 < 1e-5) continue;
      const B = (d.x * zx) / d.a ** 2 + (d.z * zz) / d.b ** 2;
      // Au-delà du contour du tronc, on garde la hauteur du contour : pas de saut quand on le passe.
      const p = d.poids ** 2 * Math.exp(-(((d.q - 1) / 0.6) ** 2));
      h += (p * (-B + Math.sqrt(Math.max(0, B * B - A2 * (d.q * d.q - 1))))) / A2;
      total += p;
    }
    return { h: total > 1e-6 ? h / total : 0, poids: total };
  };
  const plus = hauteur(V.add(P, V.mul(l.X, a * BORD))), moins = hauteur(V.sub(P, V.mul(l.X, a * BORD)));
  return { plus: plus.h, moins: moins.h, poids: clamp(Math.min(plus.poids, moins.poids) / 0.3, 0, 1) };
}

/**
 * Distance d'un point à la surface du tronc, en cm (négative dedans). Là où deux morceaux se
 * recouvrent (dos plié), le plus proche l'emporte, sans à-coup de l'un à l'autre.
 */
function distanceTronc(P: Vec3, os: readonly { readonly id: string; readonly g: Fuseau }[]): number {
  let somme = 0;
  for (const o of os) {
    if (!TRONC.has(o.id)) continue;
    const d = profondeur(P, o.g);
    if (d === null) continue;
    // Au-delà du bout d'un morceau, il s'efface peu à peu.
    somme += Math.exp(-2 * (Math.hypot(d.x, d.z) * (1 - 1 / Math.max(d.q, 0.05)) + 6 * (1 - d.poids)));
  }
  return somme > 1e-12 ? -Math.log(somme) / 2 : 14;
}

/** Hauteur (cm) en dessous de laquelle un muscle drapé est ressorti du tronc, s'il y est plus bas qu'au repos. */
const MARGE_BORD = 0.6;

/** Où se contrôle la surface d'un muscle drapé : les parts de sa demi-largeur, d'un côté puis de l'autre. */
const CONTROLES = [0.9, 0.7, 0.5, -0.9, -0.7, -0.5] as const;

/** Hauteur au-dessus du tronc de chaque point contrôlé d'une section centrée en `P`, d'axes `X` et `Z`. */
const hauteurs = (P: Vec3, s: Omit<Section, 'u'>, X: Vec3, Z: Vec3, os: readonly { readonly id: string; readonly g: Fuseau }[]): number[] =>
  CONTROLES.map((k) => distanceTronc(V.add(V.add(P, V.mul(X, k * s.a)), V.mul(Z, Math.sqrt(1 - k * k) * s.b - k * k * s.cr)), os));

/** Pivotement maximal d'une section qui épouse le tronc (radians). */
const PIVOT = 1.2;

/** Un os que le muscle contourne, à sa place dans l'espace. */
interface Obstacle {
  readonly id: string;
  readonly g: Fuseau;
  readonly seuil: readonly number[];
}

/** Ramène le centre de la section `i` hors des os que le muscle longe. */
function sortir(depart: Vec3, i: number, Z: Vec3, obstacles: readonly Obstacle[], passes: number): Vec3 {
  let P = depart;
  // Plusieurs passes : sortir d'un os peut faire entrer dans son voisin.
  for (let passe = 0; passe < passes; passe++) {
    let bouge = false;
    for (const h of obstacles) {
      const d = profondeur(P, h.g), seuil = h.seuil[i]!;
      if (d === null || d.q >= seuil) continue;
      // Ramené vers la surface, surtout du côté où regarde le muscle, un
      // peu le long du rayon qui part de l'axe de l'os. Sortir seulement le
      // long du rayon ferait glisser le muscle autour de l'os : un fessier
      // partirait sur le côté de la hanche au lieu de rester derrière.
      const zx = V.dot(Z, h.g.X), zz = V.dot(Z, h.g.Z), r = Math.hypot(d.x, d.z);
      let dx = 1.5 * zx + (r > 1e-6 ? d.x / r : 0), dz = 1.5 * zz + (r > 1e-6 ? d.z / r : 0);
      const n = Math.hypot(dx, dz);
      if (n < 1e-6) continue;
      dx /= n; dz /= n;
      // Distance à parcourir dans cette direction pour revenir à la profondeur tolérée.
      const A2 = (dx / d.a) ** 2 + (dz / d.b) ** 2, B2 = 2 * ((d.x * dx) / d.a ** 2 + (d.z * dz) / d.b ** 2), C2 = d.q * d.q - seuil * seuil;
      // Une section qui touche l'os par la face opposée aurait tout l'os à traverser, alors qu'un
      // cheveu plus loin elle n'aurait rien à faire : elle sauterait d'un coup de l'autre côté.
      // On retire donc cette traversée (la corde), de moins en moins à mesure qu'elle entre :
      // le déplacement part de zéro à la surface, et reste entier en profondeur.
      const corde = Math.max(0, -B2 / A2) * (d.q / seuil) ** 2;
      const pas = Math.max(0, (-B2 + Math.sqrt(Math.max(0, B2 * B2 - 4 * A2 * C2))) / (2 * A2) - corde) * d.poids;
      P = V.add(P, V.add(V.mul(h.g.X, dx * pas), V.mul(h.g.Z, dz * pas)));
      bouge = true;
    }
    if (!bouge) break;
  }
  return P;
}

/**
 * Tours de lissage de la ligne d'un muscle qui contourne un os. Trois suffisent à effacer les
 * zigzags. Avec plus de tours, la ligne tire assez fort sur une section pour la faire passer de
 * l'autre côté de l'os : les sauts reviennent (mesuré à 6 et 12).
 */
const LISSAGE = 3;

/** Inclinaison maximale d'une section qui suit la courbe du muscle (tangente de l'angle). */
const PENTE = 1.2;

/**
 * Où est un muscle dans l'espace, pour cette pose.
 *
 * Il est tendu entre ses deux attaches, mais il ne traverse pas le corps : là
 * où la ligne droite s'enfoncerait dans un os qu'il longe plus qu'elle ne le
 * fait au repos, la section est ramenée vers la surface. C'est ce qui fait
 * qu'un pectoral ou un fessier étiré enveloppe le tronc ou la hanche au lieu
 * de disparaître dedans.
 *
 * Repoussée seule, une section laisserait ses voisines en arrière et la ligne
 * ferait des zigzags. On alterne donc : chaque section sort de l'os, puis
 * entraîne ses voisines (l'écart est lissé le long du muscle), comme un
 * élastique qui se tend autour de l'os. On finit toujours par sortir de l'os.
 *
 * Le volume est à peu près conservé : raccourci, il gonfle (surtout en
 * épaisseur) ; étiré, il s'affine.
 */
export function geomMuscle(m: PieceMuscle, F: Reperes): Fuseau {
  const l = ligne(m, F);
  const g = clamp(Math.pow(m.L0 / l.L, m.gonfle), 0.6, 1.5), ga = Math.pow(g, 0.3), gb = Math.pow(g, 0.6);
  const obstacles = m.hotes.map((h): Obstacle => ({ id: h.os.id, g: geomOs(h.os, F), seuil: h.seuil }));
  const departs = m.st.map((s) => centre(l, s));
  let P = departs.map((p, i) => sortir(p, i, l.Z, obstacles, 4));
  if (P.some((p, i) => p !== departs[i])) {
    for (let tour = 0; tour < LISSAGE; tour++) {
      const e = P.map((p, i) => V.sub(p, departs[i]!));
      P = e.map((v, i) => {
        const moyen = i === 0 || i === e.length - 1 ? v : V.add(V.mul(v, 0.5), V.mul(V.add(e[i - 1]!, e[i + 1]!), 0.25));
        return sortir(V.add(departs[i]!, moyen), i, l.Z, obstacles, tour === LISSAGE - 1 ? 4 : 1);
      });
    }
  }
  // L'écart se répartit sur les trois directions du muscle. Le long de son
  // axe, la section glisse (sans jamais passer devant la précédente).
  let uAvant = -1;
  const ecarts = P.map((p, i) => V.sub(p, departs[i]!));
  const st = m.st.map((s, i): Section => {
    const ecart = ecarts[i]!;
    const u = Math.max(uAvant + 0.004, s.u + V.dot(ecart, l.A) / l.L);
    uAvant = u;
    return { u, a: s.a * ga, b: s.b * gb, cx: s.cx + V.dot(ecart, l.X), cz: s.cz + V.dot(ecart, l.Z), cr: s.cr };
  });
  const n = st.length - 1;
  // Un muscle qui se drape sur le tronc : chaque bord suit la surface qui a bougé sous lui depuis
  // le repos. La différence entre les deux bords l'incline, leur moyenne le courbe. Lissé le long
  // du muscle, pour qu'il se torde sans se plisser.
  let pivots = st.map((): number => 0), creux = pivots;
  if (m.epouse > 0) {
    const bords = P.map((p, i) => {
      const s = m.st[i]!, b = bordsTronc(p, s.a, l, obstacles), r = m.bords0[i]!, w = m.epouse * b.poids;
      return { plus: w * (b.plus - r.plus), moins: w * (b.moins - r.moins) };
    });
    pivots = bords.map((b, i) => PIVOT * Math.tanh((b.plus - b.moins) / (2 * BORD * Math.max(m.st[i]!.a, 1.5)) / PIVOT));
    creux = bords.map((b, i) => {
      const max = 0.6 * m.st[i]!.a;
      return max < 0.1 ? 0 : max * Math.tanh(-(b.plus + b.moins) / (2 * BORD ** 2) / max);
    });
    const lisser = (v: readonly number[]): number[] => v.map((x, i) => 0.5 * x + 0.25 * (v[Math.max(0, i - 1)]! + v[Math.min(n, i + 1)]!));
    for (let tour = 0; tour < 3; tour++) { pivots = lisser(pivots); creux = lisser(creux); }
    // Filet de sécurité : une section qui s'enfoncerait quand même d'un côté pivote pour le ressortir.
    // Un côté déjà au-dessus du tronc n'est pas touché, ni un côté pas plus enfoncé qu'au repos.
    for (let tour = 0; tour < 3; tour++) {
      const reprises = P.map((p, i) => {
        const t = st[i]!, a = t.a, c = Math.cos(pivots[i]!), si = Math.sin(pivots[i]!);
        if (a < 0.6) return 0;
        const X = V.add(V.mul(l.X, c), V.mul(l.Z, si)), Z = V.sub(V.mul(l.Z, c), V.mul(l.X, si));
        const h = hauteurs(p, { ...t, cr: t.cr + creux[i]! }, X, Z, obstacles), h0 = m.bords0[i]!.hauteurs;
        const manque = (sens: 1 | -1): number => Math.max(...CONTROLES.map((k, q) => {
          if (k * sens < 0) return 0;
          const e = Math.max(0, Math.min(MARGE_BORD, h0[q]!) - h[q]!);
          return (e * e) / ((e + 0.3) * Math.abs(k));
        }));
        return (manque(1) - manque(-1)) / a;
      });
      const lisses = lisser(reprises);
      pivots = pivots.map((v, i) => PIVOT * Math.tanh(Math.atanh(clamp(v / PIVOT, -0.999, 0.999)) + lisses[i]! / PIVOT));
    }
  }
  // Là où la ligne s'est courbée pour contourner l'os, la section se met en travers de la courbe.
  // Restée en travers de la ligne droite, elle serait coupée de biais : le muscle aurait l'air
  // pincé. Sans écart, rien ne tourne.
  const inclinees = st.map((s, i): Section => {
    const i0 = Math.max(0, i - 1), i1 = Math.min(n, i + 1);
    const d = V.sub(ecarts[i1]!, ecarts[i0]!), long = Math.max((st[i1]!.u - st[i0]!.u) * l.L, 0.5);
    let px = V.dot(d, l.X) / long, pz = V.dot(d, l.Z) / long;
    // L'inclinaison plafonne en douceur : au-delà, deux sections voisines se croiseraient.
    const k = 1 / Math.sqrt(1 + (px * px + pz * pz) / PENTE ** 2);
    px *= k; pz *= k;
    const pivot = pivots[i]!, cr = s.cr + creux[i]!;
    if (Math.abs(px) < 1e-9 && Math.abs(pz) < 1e-9 && Math.abs(pivot) < 1e-9) return { ...s, cr };
    const T = V.norm(V.add(l.A, V.add(V.mul(l.X, px), V.mul(l.Z, pz))));
    const Z = V.norm(V.sub(l.Z, V.mul(T, V.dot(l.Z, T))));
    const X = V.cross(Z, T), c = Math.cos(pivot), si = Math.sin(pivot);
    return { ...s, cr, X: V.add(V.mul(X, c), V.mul(Z, si)), Z: V.sub(V.mul(Z, c), V.mul(X, si)) };
  });
  return { ...l, bouts: null, st: inclinees };
}
