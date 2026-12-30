/**
 * État local du parcours d'onboarding, et ce qu'on en tire à la fin.
 *
 * `OnboardingDraft` est manipulé par `OnboardingPage` carte après carte. À la
 * fin, on dérive un `Profile` (`buildProfile`), les intentions
 * (`buildMuscleGoals`) et, en mode Kotsh, les favoris (`favoritesAfterChoices`).
 * Les exercices cochés vivent à part (un ensemble d'identifiants) : un exercice
 * coché pour un muscle l'est aussi pour l'autre (le soulevé de terre, par exemple).
 */

import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import type { Catalog } from '@/engine/catalog';
import {
  DurationCategory,
  EquipmentPreference,
  GymBrand,
  MUSCLES,
  MuscleIntention,
  makeMuscleGoal,
  makeProfile,
  type Muscle,
  type MuscleGoal,
  type Profile,
  type UserState,
} from '@/engine/models';
import { applyBalanceRules } from '@/engine/balance';

export interface OnboardingDraft {
  readonly bodyweightKg: number;
  /** Mode programme seulement ; en mode Kotsh, gardé tel quel pour la 2.5.6. */
  readonly sessionsPerWeek: number;
  /** Muscles à développer, sans ordre entre eux. */
  readonly develop: ReadonlySet<string>;
  /** Muscles à entretenir (jamais aussi à développer). */
  readonly maintenance: ReadonlySet<string>;
  /** 'auto' : Kotsh compose les séances ; 'manual' : l'utilisateur construit son programme. */
  readonly buildMode: 'auto' | 'manual';
}

// =============================================================================
// Préset par défaut
// =============================================================================

/**
 * Préset full-body, pour qui ne veut pas choisir muscle par muscle : les trois
 * grands mouvements (poussée, tirage vertical, squat) à développer, et 4 muscles à
 * entretenir.
 *
 *  - Entretien : ischios (équilibre des quadriceps), deltos latéraux (des
 *    élévations latérales, pas de développé), deltos postérieurs (équilibre de
 *    l'épaule), abdos (gainage).
 *  - Absents, couverts par les polyarticulaires : dos épaisseur (tractions,
 *    soulevé de terre), fessiers et adducteurs (squats), biceps (tractions),
 *    triceps et deltos antérieurs (développés), trapèzes hauts, mollets,
 *    obliques, lombaires.
 */
export const PRESET_DEFAULT_DEVELOP: ReadonlySet<string> = new Set([
  'pectoraux',
  'dos_largeur',
  'quadriceps',
]);

/** Entretien ciblé du préset full-body (4 muscles, pas « tous les autres »). */
export const PRESET_DEFAULT_MAINTENANCE: ReadonlySet<string> = new Set([
  'ischios',
  'deltos_lateraux',
  'deltos_posterieurs',
  'abdos',
]);

// =============================================================================
// Construction de l'état initial
// =============================================================================

export function makeInitialDraft(): OnboardingDraft {
  return {
    bodyweightKg: 75,
    sessionsPerWeek: 3,
    develop: new Set<string>(),
    maintenance: new Set<string>(),
    buildMode: 'auto',
  };
}

/** Brouillon d'un nouveau passage, depuis le Profil ou le bilan : on part des choix actuels. */
export function draftFromUserState(state: UserState): OnboardingDraft {
  const develop = new Set<string>();
  const maintenance = new Set<string>();
  for (const g of Object.values(state.muscle_goals)) {
    if (g.intention === MuscleIntention.DEVELOPPER) develop.add(g.muscle);
    else maintenance.add(g.muscle);
  }
  return {
    bodyweightKg: state.profile.bodyweight_kg,
    // Mode programme : autant que de séances dans le programme.
    sessionsPerWeek:
      state.build_mode === 'manual' && state.current_cycle_plan !== null
        ? state.current_cycle_plan.days.length
        : state.profile.sessions_per_week,
    develop,
    maintenance,
    buildMode: state.build_mode ?? 'auto',
  };
}

// =============================================================================
// Conseils d'« Équilibre »
// =============================================================================

/** Muscles conseillés en entretien pour l'équilibre, absents de la sélection. */
export function computeBalanceSuggestions(
  develop: ReadonlySet<string>,
  maintenance: ReadonlySet<string> = new Set(),
): MuscleGoal[] {
  return applyBalanceRules(goalsOf(develop, maintenance));
}

// =============================================================================
// Finalisation
// =============================================================================

/**
 * Profil à enregistrer. `base` : le profil actuel (nouveau passage), dont on
 * garde ce que l'onboarding ne demande pas (marque des machines…). Pour un
 * nouvel utilisateur : salle complète et réglages par défaut, que plus rien ne
 * demande mais que la 2.5.6 sait relire.
 */
export function buildProfile(draft: OnboardingDraft, base: Profile | null = null): Profile {
  return makeProfile({
    available_equip: base?.available_equip ?? EQUIPMENT_PRESET_FULL_GYM,
    duration_category: base?.duration_category ?? DurationCategory.MEDIUM,
    equipment_preference: base?.equipment_preference ?? EquipmentPreference.NO_PREFERENCE,
    gym_brand: base?.gym_brand ?? GymBrand.NONE,
    sessions_per_week: draft.sessionsPerWeek,
    bodyweight_kg: draft.bodyweightKg,
  });
}

/** Les intentions telles que choisies (les conseils d'« Équilibre » n'y sont que si on les a ajoutés). */
export function buildMuscleGoals(draft: OnboardingDraft): Record<string, MuscleGoal> {
  return goalsOf(draft.develop, draft.maintenance);
}

function goalsOf(
  develop: ReadonlySet<string>,
  maintenance: ReadonlySet<string>,
): Record<string, MuscleGoal> {
  const goals: Record<string, MuscleGoal> = {};
  // Le rang n'est plus lu : 1, 2, 3… dans l'ordre de `MUSCLES`, pour la 2.5.6.
  let rank = 0;
  for (const m of MUSCLES) {
    if (develop.has(m)) {
      rank += 1;
      goals[m] = makeMuscleGoal({ muscle: m, intention: MuscleIntention.DEVELOPPER, priority_rank: rank });
    } else if (maintenance.has(m)) {
      goals[m] = makeMuscleGoal({ muscle: m, intention: MuscleIntention.ENTRETENIR });
    }
  }
  return goals;
}

/** Vrai s'il n'y a aucun muscle à développer : la règle a besoin d'au moins un. */
export function isEmptySelection(draft: OnboardingDraft): boolean {
  return draft.develop.size === 0;
}

// =============================================================================
// Exercices (mode Kotsh)
// =============================================================================

/** Muscles suivis : à développer, puis à entretenir, chacun dans l'ordre de `MUSCLES`. */
export function followedMuscles(draft: OnboardingDraft): Muscle[] {
  return [
    ...MUSCLES.filter((m) => draft.develop.has(m)),
    ...MUSCLES.filter((m) => !draft.develop.has(m) && draft.maintenance.has(m)),
  ];
}

/** Le brouillon sans ce muscle, qui passe sans objectif. */
export function withoutMuscle(
  draft: OnboardingDraft,
  muscle: string,
): Pick<OnboardingDraft, 'develop' | 'maintenance'> {
  return {
    develop: new Set([...draft.develop].filter((m) => m !== muscle)),
    maintenance: new Set([...draft.maintenance].filter((m) => m !== muscle)),
  };
}

/** Exercices cochés, plus celui par défaut de chacun de ces muscles qui n'en a aucun. */
export function withDefaultChoices(
  muscles: readonly Muscle[],
  chosen: ReadonlySet<string>,
  catalog: Catalog,
): ReadonlySet<string> {
  const all = new Set(chosen);
  for (const m of muscles) {
    const first = EXERCISE_CHOICES[m][0];
    if (first !== undefined && chosenFor(m, all, catalog).length === 0) all.add(first);
  }
  return all;
}

/** Exercices cochés pour ce muscle (ceux dont il est le muscle principal). */
export function chosenFor(
  muscle: string,
  chosen: ReadonlySet<string>,
  catalog: Catalog,
): string[] {
  return catalog
    .for_muscle_primary(muscle)
    .filter((e) => chosen.has(e.id))
    .map((e) => e.id);
}

/**
 * Muscles qui ont leur écran d'exercices : ceux qui ont un vrai choix (plus d'un
 * exercice proposé) et pour lesquels aucun favori n'existait au départ. Un
 * nouvel utilisateur les voit donc tous ; un nouveau passage, seulement les
 * muscles ajoutés (ou ceux qui n'ont encore aucun favori).
 */
export function exerciseScreenMuscles(
  draft: OnboardingDraft,
  initialFavorites: ReadonlySet<string>,
  catalog: Catalog,
): Muscle[] {
  return followedMuscles(draft).filter(
    (m) =>
      EXERCISE_CHOICES[m].length > 1 && chosenFor(m, initialFavorites, catalog).length === 0,
  );
}

/**
 * Favoris à enregistrer : les exercices cochés, plus l'exercice par défaut de
 * chaque muscle suivi qui n'en a aucun. Garde l'ordre des favoris existants et
 * ajoute les nouveaux à la suite. Un exercice absent du catalogue reste tel quel.
 */
export function favoritesAfterChoices(
  draft: OnboardingDraft,
  previous: readonly string[],
  chosen: ReadonlySet<string>,
  catalog: Catalog,
): string[] {
  const all = withDefaultChoices(followedMuscles(draft), chosen, catalog);
  const kept = previous.filter((id) => all.has(id) || !catalog.has(id));
  const added = [...all].filter((id) => !previous.includes(id));
  return [...kept, ...added];
}

// =============================================================================
// Salle complète (profil par défaut)
// =============================================================================

/** Codes du catalogue d'une salle complète : le matériel d'un nouveau profil. */
export const EQUIPMENT_PRESET_FULL_GYM: ReadonlySet<string> = new Set([
  'bb_oly', 'rack', 'db', 'bench_flat', 'bench_incl', 'bench_decl',
  'pull_bar', 'assisted_pullup', 'dip_bar', 'cable_low', 'cable_high', 'cable_double',
  'smith', 'lat_pulldown', 'seated_row', 'chest_press', 'pec_deck', 'lateral_machine',
  'preacher', 'leg_press', 'hack_squat', 'leg_curl_lying', 'leg_curl_seated',
  'leg_extension', 'glute_machine', 'calf_standing', 'calf_seated', 'reverse_hyper',
  'glute_ham', 'back_extension', 'ab_wheel',
]);
