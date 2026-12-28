/**
 * Sélecteurs purs pour l'onglet Catalogue.
 *
 * Source de vérité :
 * - `recherche/10_plan_claude_code.md §3 Conv #6b` — liste filtrable, fuzzy
 *   search, descriptif 1-2 phrases par exo généré depuis `pattern`, `muscles`,
 *   `note`.
 * - `recherche/08_ux_decisions.md §2` — vocabulaire UI : Polyarticulaire pour
 *   `compound`, jamais le mot anglais dans l'UI.
 *
 * Tout est pur : aucune dépendance au store, à la DB ni à React.
 */

import type { Catalog } from '@/engine/catalog';
import { ChargeType, ExType, GymBrand, Pattern } from '@/engine/models';
import type { Exercise } from '@/engine/models';
import { exercisePrimaires } from '@/engine/models';
import { BRAND_NAMES } from '@/data/exercise-brand-names';

// =============================================================================
// Labels FR — vocabulaire UI (cf. 08_ux_decisions §2)
// =============================================================================

export const EXTYPE_LABEL_FR: Record<ExType, string> = {
  [ExType.COMPOUND]: 'Polyarticulaire',
  [ExType.ISOLATION]: 'Isolation',
};

export const PATTERN_LABEL_FR: Record<Pattern, string> = {
  [Pattern.SQUAT]: 'Squat',
  [Pattern.HINGE]: 'Bascule de hanche',
  [Pattern.LUNGE]: 'Fente',
  [Pattern.PUSH_H]: 'Poussée horizontale',
  [Pattern.PUSH_V]: 'Poussée verticale',
  [Pattern.PULL_H]: 'Tirage horizontal',
  [Pattern.PULL_V]: 'Tirage vertical',
  [Pattern.ISOLATION]: 'Isolation',
  [Pattern.CORE]: 'Gainage',
};

export const CHARGE_LABEL_FR: Record<ChargeType, string> = {
  [ChargeType.BARBELL]: 'Barre',
  [ChargeType.DUMBBELL]: 'Haltères',
  [ChargeType.MACHINE_STACK]: 'Machine',
  [ChargeType.CABLE]: 'Poulie',
  [ChargeType.BODYWEIGHT]: 'Poids du corps',
  [ChargeType.BODYWEIGHT_LOADED]: 'Lesté',
  [ChargeType.BODYWEIGHT_ASSISTED]: 'Assisté',
};

export function extypeLabel(t: ExType): string {
  return EXTYPE_LABEL_FR[t] ?? t;
}
export function patternLabel(p: Pattern): string {
  return PATTERN_LABEL_FR[p] ?? p;
}
export function chargeLabel(c: ChargeType): string {
  return CHARGE_LABEL_FR[c] ?? c;
}

/**
 * Libellés FR des marques de salle (UI sélecteur).
 */
export const GYM_BRAND_LABEL_FR: Record<string, string> = {
  none: 'Aucune / Je ne sais pas',
  technogym: 'Technogym',
  hammer_strength: 'Hammer Strength',
  matrix: 'Matrix',
  life_fitness: 'Life Fitness',
  cybex: 'Cybex',
  nautilus: 'Nautilus',
};

export function gymBrandLabel(b: string | undefined): string {
  if (b === undefined) return GYM_BRAND_LABEL_FR['none'] ?? 'Aucune';
  return GYM_BRAND_LABEL_FR[b] ?? b;
}

/**
 * Nom affiché d'un exo, modulé par la marque salle de l'user.
 *
 * Si une marque est définie et qu'un nom marketing existe pour
 * `(brand, exercise.id)`, on le retourne ; sinon on tombe sur le nom
 * générique `nom_fr` du catalogue. Aucun effet pour les exos non-machine
 * (barre / haltères / poids du corps) : la marque ne change rien à un
 * squat ou à des pompes.
 */
export function displayExerciseName(exercise: Exercise, brand?: GymBrand): string {
  if (!brand || brand === GymBrand.NONE) return exercise.nom_fr;
  const brandMap = BRAND_NAMES[brand];
  if (brandMap === undefined) return exercise.nom_fr;
  return brandMap[exercise.id] ?? exercise.nom_fr;
}

/** Même nom affiché, à partir de l'identifiant (rendu tel quel s'il est inconnu). */
export function exerciseNameById(
  catalog: Catalog | null,
  exerciseId: string,
  brand?: GymBrand,
): string {
  if (catalog === null || !catalog.has(exerciseId)) return exerciseId;
  return displayExerciseName(catalog.get(exerciseId), brand);
}

/** Code équipement (cf. `EQUIPMENT_PRESET_FULL_GYM`) → libellé FR humain pour la fiche exo. */
export const EQUIP_LABEL_FR: Record<string, string> = {
  bb_oly: 'Barre olympique',
  rack: 'Rack à squat',
  db: 'Haltères',
  bench_flat: 'Banc plat',
  bench_incl: 'Banc inclinable',
  bench_decl: 'Banc déclinable',
  pull_bar: 'Barre de traction',
  assisted_pullup: 'Machine de traction assistée',
  dip_bar: 'Barres parallèles (dips)',
  cable_low: 'Poulie basse',
  cable_high: 'Poulie haute',
  cable_double: 'Poulies doubles',
  smith: 'Smith machine',
  lat_pulldown: 'Tirage poulie haute',
  seated_row: 'Tirage horizontal assis',
  chest_press: 'Développé pectoraux machine',
  pec_deck: 'Pec deck',
  lateral_machine: 'Machine élévations latérales',
  preacher: 'Banc Scott',
  leg_press: 'Presse à cuisses',
  hack_squat: 'Hack squat',
  leg_curl_lying: 'Leg curl couché',
  leg_curl_seated: 'Leg curl assis',
  leg_extension: 'Leg extension',
  glute_machine: 'Machine fessiers',
  calf_standing: 'Mollets debout',
  calf_seated: 'Mollets assis',
  reverse_hyper: 'Reverse hyper',
  glute_ham: 'Glute-ham raise',
  back_extension: 'Banc à lombaires',
  ab_wheel: 'Roue abdominale',
};

export function equipLabel(code: string): string {
  return EQUIP_LABEL_FR[code] ?? code;
}

// =============================================================================
// Filtres
// =============================================================================

export interface CatalogFilters {
  /** Requête texte fuzzy (id, nom_fr, synonymes). Trim/lowercase appliqué côté impl. */
  text: string;
  /** Si non vide : ne garder que les exos qui ont **au moins un** muscle primaire dans ce set. */
  muscles: readonly string[];
  /** Si non vide : ne garder que les patterns listés. */
  patterns: readonly Pattern[];
  /** Si non vide : ne garder que les `charge` listés. */
  charges: readonly ChargeType[];
  /** Si non vide : ne garder que les types listés (`compound`/`isolation`). */
  types: readonly ExType[];
  /** Si vrai : ne garder que les exos avec tag `lengthened_bias`. */
  lengthenedBiasOnly: boolean;
  /**
   * Si vrai : ne garder que les exos présents dans le programme courant
   * (i.e. dans `state.current_cycle_plan.days[].exercises[]`).
   */
  habitualOnly: boolean;
  /**
   * Si vrai : ne garder que les exos avec un plafond mesuré strictement > 0
   * dans `state.e1rm`.
   */
  measuredOnly: boolean;
}

export const EMPTY_FILTERS: CatalogFilters = Object.freeze({
  text: '',
  muscles: [],
  patterns: [],
  charges: [],
  types: [],
  lengthenedBiasOnly: false,
  habitualOnly: false,
  measuredOnly: false,
});

export function hasActiveFilters(f: CatalogFilters): boolean {
  return (
    f.text.trim() !== '' ||
    f.muscles.length > 0 ||
    f.patterns.length > 0 ||
    f.charges.length > 0 ||
    f.types.length > 0 ||
    f.lengthenedBiasOnly ||
    f.habitualOnly ||
    f.measuredOnly
  );
}

/**
 * Applique les filtres et la recherche texte. Si du texte est fourni, le tri
 * est par score fuzzy décroissant ; sinon on garde l'ordre du catalogue
 * (le catalogue est déjà ordonné par « désirable »).
 *
 * Tous les critères sont AND entre catégories, OR à l'intérieur d'une catégorie.
 */
/**
 * Contexte user pour les filtres dépendant du state :
 * - `habitualIds` : ids des exos présents dans `current_cycle_plan`.
 * - `e1rmMap` : `userState.e1rm`.
 * Fournir un objet vide / un Set vide si pas de user ou pas de cycle.
 */
export interface CatalogFilterContext {
  readonly habitualIds: ReadonlySet<string>;
  readonly e1rmMap: Readonly<Record<string, number>>;
}

const EMPTY_CONTEXT: CatalogFilterContext = {
  habitualIds: new Set(),
  e1rmMap: {},
};

export function applyFilters(
  catalog: Catalog,
  filters: CatalogFilters,
  context: CatalogFilterContext = EMPTY_CONTEXT,
): Exercise[] {
  const text = filters.text.trim().toLowerCase();
  const muscleSet = new Set(filters.muscles);
  const patternSet = new Set(filters.patterns);
  const chargeSet = new Set(filters.charges);
  const typeSet = new Set(filters.types);

  const matchesStaticFilters = (ex: Exercise): boolean => {
    if (patternSet.size > 0 && !patternSet.has(ex.pattern)) return false;
    if (chargeSet.size > 0 && !chargeSet.has(ex.charge)) return false;
    if (typeSet.size > 0 && !typeSet.has(ex.type)) return false;
    if (filters.lengthenedBiasOnly && !ex.tags.includes('lengthened_bias')) {
      return false;
    }
    if (muscleSet.size > 0) {
      const primaires = exercisePrimaires(ex);
      if (!primaires.some((m) => muscleSet.has(m))) return false;
    }
    if (filters.habitualOnly && !context.habitualIds.has(ex.id)) return false;
    if (filters.measuredOnly) {
      const e1rm = context.e1rmMap[ex.id];
      if (e1rm === undefined || !(e1rm > 0)) return false;
    }
    return true;
  };

  if (text === '') {
    return catalog.all().filter(matchesStaticFilters);
  }

  // Texte : on score d'abord (sur tout le catalogue) puis on filtre, et on
  // garde l'ordre de pertinence. `search_fuzzy` retourne max 10 par défaut ;
  // ici on veut tout, donc on remplit largement la limite.
  const ranked = catalog.search_fuzzy(text, 10_000);
  return ranked.filter(matchesStaticFilters);
}

// =============================================================================
// Options d'UI : groupes de filtres présentés à l'user
// =============================================================================

/** Patterns à exposer comme chips. CORE n'est pas exposé (très peu d'exos). */
export const FILTER_PATTERNS: readonly Pattern[] = [
  Pattern.SQUAT,
  Pattern.HINGE,
  Pattern.LUNGE,
  Pattern.PUSH_H,
  Pattern.PUSH_V,
  Pattern.PULL_H,
  Pattern.PULL_V,
  Pattern.ISOLATION,
] as const;

/** Charges à exposer comme chips. */
export const FILTER_CHARGES: readonly ChargeType[] = [
  ChargeType.BARBELL,
  ChargeType.DUMBBELL,
  ChargeType.MACHINE_STACK,
  ChargeType.CABLE,
  ChargeType.BODYWEIGHT,
] as const;

// =============================================================================
// Rangement par matériel
// =============================================================================

/**
 * Bandeaux regroupés par famille d'équipement. Un bandeau
 * peut couvrir plusieurs `ChargeType` : « Assisté » est fondu dans **Machine**
 * (catégorie déjà large) et « Lesté » dans **Poids du corps / Lesté**, pour
 * alléger le menu du catalogue. Chaque carte garde son badge réel (Assisté /
 * Lesté restent lisibles par exercice). Ordre : machines, poulies, poids libres,
 * dérivés du poids du corps en dernier.
 */
export const CHARGE_BANDS: readonly {
  readonly key: string;
  readonly label: string;
  readonly badge: ChargeType;
  readonly charges: readonly ChargeType[];
}[] = [
  {
    key: 'machine',
    label: 'Machine',
    badge: ChargeType.MACHINE_STACK,
    charges: [ChargeType.MACHINE_STACK, ChargeType.BODYWEIGHT_ASSISTED],
  },
  { key: 'cable', label: 'Poulie', badge: ChargeType.CABLE, charges: [ChargeType.CABLE] },
  { key: 'barbell', label: 'Barre', badge: ChargeType.BARBELL, charges: [ChargeType.BARBELL] },
  {
    key: 'dumbbell',
    label: 'Haltères',
    badge: ChargeType.DUMBBELL,
    charges: [ChargeType.DUMBBELL],
  },
  {
    key: 'bodyweight',
    label: 'Poids du corps / Lesté',
    badge: ChargeType.BODYWEIGHT,
    charges: [ChargeType.BODYWEIGHT, ChargeType.BODYWEIGHT_LOADED],
  },
] as const;

/** Compare deux exercices par matériel (ordre des bandeaux du catalogue), puis par nom. */
export function compareByCharge(
  a: { readonly charge: ChargeType; readonly name: string },
  b: { readonly charge: ChargeType; readonly name: string },
): number {
  const rank = (charge: ChargeType) =>
    CHARGE_BANDS.findIndex((band) => band.charges.includes(charge));
  return rank(a.charge) - rank(b.charge) || a.name.localeCompare(b.name, 'fr');
}
