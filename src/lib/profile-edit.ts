/**
 * Sélecteurs purs pour la page Profil.
 *
 * Convertit `UserState` ↔ drafts d'édition. Pas de side-effect, testable isolément.
 *
 * - `profileDraftOf`        : `Profile` → état des inputs de l'éditeur profil.
 * - `goalsDraftFromState`   : `UserState` → muscles à développer (dans l'ordre
 *   de leur rang) et muscles à entretenir.
 * - `applyProfileDraft`     : `Profile` modifié, les autres réglages gardés.
 *
 * Les intentions se modifient par le parcours d'onboarding (redémarrage
 * partiel), pas ici.
 */

import {
  GymBrand,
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
  /** Muscles à développer, dans l'ordre du `priority_rank` croissant (1, 2, 3…). */
  readonly priorities: readonly string[];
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
  const goals = Object.values(state.muscle_goals);
  const priorities = goals
    .filter((g) => g.intention === MuscleIntention.DEVELOPPER)
    .sort((a, b) => a.priority_rank - b.priority_rank)
    .map((g) => g.muscle);
  const maintenance = new Set(
    goals.filter((g) => g.intention === MuscleIntention.ENTRETENIR).map((g) => g.muscle),
  );
  return { priorities, maintenance };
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
