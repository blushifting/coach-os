/**
 * Lifecycle de cycle : bilan, suggestion d'action, ajustement V.
 *
 * Pipeline en fin de cycle :
 *   1. generateCycleReview → CycleReview (volume, assiduité)
 *   2. applyUserActionAfterCycle (après choix utilisateur) → re-génère plan
 *
 * La progression de force n'est pas dans le bilan enregistré : elle se calcule
 * à la lecture, depuis les instantanés de Plafond (cf. `cycle-progress.ts`).
 *
 * L'étape d'ajustement automatique de `volume_min`/`volume_max`
 * a été retirée (cf. §3). Une fin de cycle ne mute plus aucune borne.
 */

import type { Catalog } from './catalog';
import type {
  CycleReview,
  SessionFeedback,
  UserState,
} from './models';
import {
  DurationCategory,
  SuggestedAction,
  exercisePrimaires,
  makeCycleReview,
} from './models';
import { effectiveLoadForE1rm } from './prescription';
import {
  countWeeklyVolume,
  cycleAdherence,
  VOLUME_HIGH_MARK,
  volumeMark,
} from './volume';
import { CYCLE_WEEKS } from './cycle-week';
import { autoGenerateCyclePlanV3 } from './cycle_planner';

// =============================================================================
// 1. Helpers d'analyse
// =============================================================================

interface MusclesOutcome {
  undertrained: string[];
  overshoot: string[];
}

function classifyMusclesOutcome(
  state: UserState,
  cycleSessions: readonly SessionFeedback[],
  catalog: Catalog,
): MusclesOutcome {
  const undertrained: string[] = [];
  const overshoot: string[] = [];

  // Muscles principaux des exercices faits pendant le cycle.
  const worked = new Set<string>();
  for (const s of cycleSessions) {
    for (const f of s.sets) {
      if (!catalog.has(f.exercise_id)) continue;
      for (const m of exercisePrimaires(catalog.get(f.exercise_id))) worked.add(m);
    }
  }

  // Volume réalisé par muscle, en séries pondérées MOYENNES PAR SEMAINE, sur
  // les mêmes semaines que la moyenne affichée (`computeCycleVolume`).
  // C'était la somme brute sur les 5 semaines du cycle, comparée
  // juste en dessous à des bornes HEBDOMADAIRES : un muscle normalement
  // travaillé (~8 séries/sem, soit ~40 sur le cycle) dépassait donc toujours
  // `V_max × 1,1`, et tout le monde était classé en surcharge à chaque bilan.
  // Le dénominateur compte toutes les semaines du cycle (et celles qui le
  // débordent, si des séances y ont été faites), pas seulement les semaines
  // actives : s'entraîner une semaine sur cinq ne doit pas gonfler la moyenne.
  const musclesOf: Record<string, Record<string, number>> = {};
  for (const x of catalog.all()) {
    musclesOf[x.id] = x.muscles;
  }
  const weeks = Math.max(CYCLE_WEEKS, ...cycleSessions.map((s) => s.week_in_cycle));
  const volumesTotal = countWeeklyVolume(cycleSessions, musclesOf, 99);

  for (const muscle of worked) {
    // Le repère du muscle selon son intention (seuil
    // de croissance ou plancher d'entretien) ; un muscle sans objectif n'en a
    // pas, il n'est donc jamais « sous-entraîné ». La surcharge se lit sur la
    // zone haute commune, pour tous les muscles.
    const mark = volumeMark(state, muscle);
    const vReal = (volumesTotal[muscle] ?? 0) / weeks;
    if (mark !== null && vReal < mark * 0.7) undertrained.push(muscle);
    if (vReal > VOLUME_HIGH_MARK + 0.05) overshoot.push(muscle);
  }

  return { undertrained, overshoot };
}

function sumVolumeKg(
  cycleSessions: readonly SessionFeedback[],
  catalog: Catalog,
  bw: number,
): number {
  let total = 0;
  for (const s of cycleSessions) {
    for (const f of s.sets) {
      const totalLoad = catalog.has(f.exercise_id)
        ? effectiveLoadForE1rm(f.load_kg, catalog.get(f.exercise_id), bw)
        : f.load_kg;
      total += totalLoad * f.reps_done;
    }
  }
  return total;
}

// =============================================================================
// 2. generateCycleReview (cf. 09 §8.1)
// =============================================================================

export function generateCycleReview(state: UserState, catalog: Catalog): CycleReview {
  const cycleSessions = state.history.filter(
    (s) => s.cycle_index === state.cycle_index,
  );

  const bw = state.profile.bodyweight_kg;
  const { undertrained, overshoot } = classifyMusclesOutcome(state, cycleSessions, catalog);

  // Conv A (plan 11) — assiduité unifiée : mêmes séances/dénominateur que
  // partout ailleurs (5 semaines du cycle, séances libres comprises).
  const adherence = cycleAdherence(state);

  const volumeTotal = sumVolumeKg(cycleSessions, catalog, bw);


  // 7 — snapshot des objectifs muscle au moment du bilan pour
  // pouvoir afficher "visé vs fait" dans l'historique des cycles.
  const muscleGoalsSnapshot = Object.values(state.muscle_goals).map((g) => ({
    muscle: g.muscle,
    intention: g.intention,
    priority_rank: g.priority_rank,
  }));

  const review = makeCycleReview({
    cycle_index: state.cycle_index,
    muscles_undertrained: undertrained,
    muscles_overshoot: overshoot,
    adherence_pct: adherence,
    volume_total_kg: volumeTotal,
    PRs: [],
    warnings: [],
    muscle_goals_snapshot: muscleGoalsSnapshot,
  });

  // L'avertissement « Plafond en baisse sur <exercice> » a été
  // retiré : le bilan porte désormais une alerte par MUSCLE, croisant volume
  // excessif et recul de force (cf. `overloadedMuscles`), qui dit la même chose
  // en désignant une action.

  return review;
}

// =============================================================================
// 3. Ajustement V_min/V_max — SUPPRIMÉ
// =============================================================================

/*
 * `adjustVolumeBoundsAtCycleEnd` mutait les bornes de volume à chaque fin de
 * cycle : +2 sur V_max en cas de « surcharge », −2 en cas de recul, −1 sur
 * V_min en cas de sous-stimulation. Retiré en bloc, pour trois raisons :
 *
 *  1. **Dérive non bornée.** La montée n'avait aucun plafond, et son
 *     déclencheur était faussé (cf. `classifyMusclesOutcome`) : V_max montait
 *     de +2 sur presque tous les muscles à chaque bilan, indéfiniment. Le
 *     volume prescrit suivait via `effectiveCycleTargetVolume`.
 *  2. **Déclencheur inverse de la spec.** `recherche/03_modele_mathematique.md
 *     §7.3` conditionne la hausse à « cycle complet SANS plateau », c'est-à-dire
 *     à une bonne réponse à l'entraînement. Le code la conditionnait au fait
 *     d'avoir fait BEAUCOUP de volume — le signal opposé.
 *  3. **Base scientifique faible.** Les seuils MEV/MRV (Israetel) sont une
 *     synthèse experte sans validation peer-reviewed, à variabilité
 *     interindividuelle énorme (cf. `recherche/02_synthese_scientifique.md`
 *     §14.2) ; la méta-régression Pelland 2025 décrit une dose-réponse à
 *     rendements décroissants, sans seuil de récupération localisable. Deviner
 *     ce seuil puis muter l'état silencieusement n'était pas défendable.
 *
 * Décision Azur : les bornes ne bougent plus que via `updateProfile` (niveau). Le signal de surcharge n'est pas perdu — il devient une
 * **alerte lisible** dans le bilan, qui laisse l'utilisateur décider.
 */

// =============================================================================
// 4. applyUserActionAfterCycle (cf. 09 §9.2)
// =============================================================================

export function applyUserActionAfterCycle(
  state: UserState,
  catalog: Catalog,
  action: SuggestedAction,
): void {
  // Voie unique V3 (cf. endOfCycle de useEngine).
  const regen = () =>
    autoGenerateCyclePlanV3(
      state,
      catalog,
      state.profile.duration_category ?? DurationCategory.MEDIUM,
    );
  if (action === SuggestedAction.CONTINUER_PAREIL) {
    state.current_cycle_plan = regen();
  }
  // AJUSTER_OBJECTIFS : interaction UX, regen plan plus tard.

  state.cycle_index += 1;
  state.current_week_in_cycle = 1;
}
