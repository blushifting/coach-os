/**
 * Sélecteurs purs pour la page Profil.
 *
 * Convertit `UserState` ↔ drafts d'édition. Pas de side-effect, testable isolément.
 *
 * - `profileDraftOf`        : `Profile` → état des inputs de l'éditeur profil.
 * - `goalsDraftFromState`   : `UserState` → muscles à développer et à entretenir,
 *   chacun dans l'ordre de `MUSCLES` (il n'y a plus d'ordre entre eux).
 * - `applyProfileDraft`     : `Profile` modifié, les autres réglages gardés.
 *
 * Les intentions se modifient par le parcours d'onboarding (redémarrage
 * partiel), pas ici.
 */

import {
  GymBrand,
  MUSCLES,
  MuscleIntention,
  makeProfile,
  type Profile,
  type UserState,
} from '@/engine/models';

export interface ProfileDraft {
  readonly bodyweightKg: number;
  /** Marque salle (libellés exos). Default NONE. */
  readonly gymBrand: GymBrand;
}

export interface GoalsDraft {
  /** Muscles à développer, dans l'ordre de `MUSCLES`. */
  readonly develop: readonly string[];
  /** Muscles à entretenir. */
  readonly maintenance: ReadonlySet<string>;
}

// =============================================================================
// UserState → drafts
// =============================================================================

export function profileDraftOf(profile: Profile): ProfileDraft {
  return {
    bodyweightKg: profile.bodyweight_kg,
    gymBrand: profile.gym_brand ?? GymBrand.NONE,
  };
}

export function goalsDraftFromState(state: UserState): GoalsDraft {
  const intention = (m: string) => state.muscle_goals[m]?.intention;
  return {
    develop: MUSCLES.filter((m) => intention(m) === MuscleIntention.DEVELOPPER),
    maintenance: new Set(MUSCLES.filter((m) => intention(m) === MuscleIntention.ENTRETENIR)),
  };
}

/** Mêmes muscles, avec la même intention. Le rang ne compte pas : il n'y a plus d'ordre. */
export function sameGoals(
  a: UserState['muscle_goals'],
  b: UserState['muscle_goals'],
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((m) => a[m]?.intention === b[m]?.intention);
}

// =============================================================================
// Drafts → entités moteur
// =============================================================================

/**
 * Profil modifié. Part du profil actuel : ce que la feuille ne montre pas (durée
 * des séances, préférence de matériel…) ne doit pas s'effacer.
 */
export function applyProfileDraft(profile: Profile, draft: ProfileDraft): Profile {
  return makeProfile({
    ...profile,
    bodyweight_kg: draft.bodyweightKg,
    gym_brand: draft.gymBrand,
  });
}
