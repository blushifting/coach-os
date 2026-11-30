/**
 * Modèle de volume Israetel simplifié.
 *
 * Référence :
 *   - recherche/03_modele_mathematique.md, §5, §7, §8.1 (legacy)
 *   - recherche/09_programmation.md, §3.3, §4.5, §5.1 (extension par MuscleGoal)
 */

import type {
  Profile,
  UserState,
  SessionFeedback,
  Muscle,
} from './models';
import { Level, MuscleIntention } from './models';
import { CYCLE_WEEKS } from './cycle-week';

// =============================================================================
// 1. V_min par muscle, niveau (cf. 03_§8.1)
// =============================================================================

export const V_MIN_BASE: Readonly<Record<string, Record<Level, number>>> = {
  pectoraux: { [Level.DEBUTANT]: 8, [Level.INTERMEDIAIRE]: 10, [Level.AVANCE]: 12 },
  dos_largeur: { [Level.DEBUTANT]: 10, [Level.INTERMEDIAIRE]: 12, [Level.AVANCE]: 14 },
  dos_epaisseur: { [Level.DEBUTANT]: 8, [Level.INTERMEDIAIRE]: 10, [Level.AVANCE]: 12 },
  trapezes_hauts: { [Level.DEBUTANT]: 4, [Level.INTERMEDIAIRE]: 6, [Level.AVANCE]: 8 },
  quadriceps: { [Level.DEBUTANT]: 8, [Level.INTERMEDIAIRE]: 10, [Level.AVANCE]: 12 },
  ischios: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  fessiers: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 10, [Level.AVANCE]: 12 },
  // Antérieurs et adducteurs : aucune source propre
  // trouvée (conv #84) ; valeurs des petits muscles, comme les ischios et les
  // deltos postérieurs. Les développés comptent déjà 0,5 sur les antérieurs.
  adducteurs: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  mollets: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 10, [Level.AVANCE]: 12 },
  deltos_anterieurs: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  deltos_lateraux: { [Level.DEBUTANT]: 8, [Level.INTERMEDIAIRE]: 10, [Level.AVANCE]: 12 },
  deltos_posterieurs: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  biceps: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  triceps: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  abdos: { [Level.DEBUTANT]: 6, [Level.INTERMEDIAIRE]: 8, [Level.AVANCE]: 10 },
  obliques: { [Level.DEBUTANT]: 4, [Level.INTERMEDIAIRE]: 6, [Level.AVANCE]: 8 },
  lombaires: { [Level.DEBUTANT]: 4, [Level.INTERMEDIAIRE]: 6, [Level.AVANCE]: 8 },
};

/**
 * **zone haute** : un repère unique, commun à tous les
 * muscles, en séries pondérées par semaine. Au-delà, le volume est dit « élevé »
 * (orange) : un constat, jamais un blocage.
 *
 * Sources (vérifiées en conv #81) : Baz-Valle et al. 2022 (J Hum Kinet,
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


// Cf. 09 §5.1 — rendement décroissant >5-6 séries/exo (Schoenfeld 2017).
export const SETS_PER_SESSION_OPTIMAL = 5;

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
export function initialGrowthThresholds(profile: Profile): Record<string, number> {
  return Object.fromEntries(
    Object.entries(V_MIN_BASE).map(([muscle, byLevel]) => [muscle, byLevel[profile.level]]),
  );
}

// =============================================================================
// 5. Voie muscle_goals : volumeMark + targetFrequencyV2 (cf. 09 §4.5)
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

/**
 * Refonte remplissage (recherche/09b, 2026-07) — le générateur vise un peu
 * au-dessus du seuil de croissance pour un muscle à développer : viser le seuil
 * sec est trop conservateur depuis que le volume est fixe sur le cycle.
 *
 * Étape 3 du dump 2.4 : la cible s'exprimait comme « seuil + 20 % de la bande
 * jusqu'au repère haut (seuil × 1,8) », soit seuil × 1,16. Le repère haut par
 * muscle a disparu (zone haute commune, `VOLUME_HIGH_MARK`) ; la cible est
 * gardée telle quelle, écrite directement. L'entretien n'est pas relevé.
 */
export const DEVELOP_TARGET_FACTOR = 1.16;

/**
 * Volume cible du cycle pour ce muscle (séries pondérées).
 *
 * Nb de séries par exo identique chaque semaine : la progression passe par la
 * charge et les reps (`progression.ts`), pas par le volume.
 *
 *   - sans objectif → 0 (suivi, mais aucune cible : D1)
 *   - Entretenir    → le plancher d'entretien
 *   - Développer    → seuil de croissance × `DEVELOP_TARGET_FACTOR`
 */
export function effectiveCycleTargetVolume(
  state: UserState,
  muscle: string,
): number {
  const goal = state.muscle_goals[muscle];
  const mark = volumeMark(state, muscle);
  if (goal === undefined || mark === null) return 0;
  if (goal.intention === MuscleIntention.DEVELOPPER) {
    return mark * DEVELOP_TARGET_FACTOR;
  }
  return mark;
}

/**
 * Fréquence hebdo cible v2, basée sur V cible effectif (cycle).
 * Règle E.1 corrigée : un muscle prio bas-volume reste à freq 1-2× ;
 * un muscle prio haut-volume monte naturellement à 3-4× selon capacité.
 */
export function targetFrequencyV2(muscle: string, state: UserState): number {
  const vTarget = effectiveCycleTargetVolume(state, muscle);
  if (vTarget <= 0) return 0;
  const freq = Math.max(1, Math.ceil(vTarget / SETS_PER_SESSION_OPTIMAL));
  return Math.min(freq, state.profile.sessions_per_week);
}

// =============================================================================
// Plafond unique séries/séance (remplace table par niveau)
// =============================================================================

/**
 * Plafond total séries/séance unique pour le nouveau path.
 * Remplace `MAX_TOTAL_SETS_PER_SESSION[level]` du legacy. Un plafond unique haut
 * (30) suffit, secondé par la contrainte durée séance.
 */
export const MAX_TOTAL_SETS_PER_SESSION_V2 = 30;

// =============================================================================
// 6. Décompte des séries effectivement réalisées
// =============================================================================

/**
 * Compte le volume hebdo réalisé pour chaque muscle, agrégé sur les N
 * dernières (cycle_index, week_in_cycle) distincts.
 */
export function countWeeklyVolume(
  history: readonly SessionFeedback[],
  musclesOf: Readonly<Record<string, Readonly<Record<string, number>>>>,
  weeks = 1,
): Record<string, number> {
  if (history.length === 0) {
    return {};
  }
  const keysSeen: Array<readonly [number, number]> = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const s = history[i]!;
    const k: readonly [number, number] = [s.cycle_index, s.week_in_cycle];
    if (!keysSeen.some((x) => x[0] === k[0] && x[1] === k[1])) {
      keysSeen.push(k);
    }
    if (keysSeen.length >= weeks) {
      break;
    }
  }
  const inSet = (k0: number, k1: number) =>
    keysSeen.some((x) => x[0] === k0 && x[1] === k1);

  const volumes: Record<string, number> = {};
  for (const s of history) {
    if (!inSet(s.cycle_index, s.week_in_cycle)) continue;
    for (const f of s.sets) {
      const mus = musclesOf[f.exercise_id] ?? {};
      for (const [m, coef] of Object.entries(mus)) {
        volumes[m] = (volumes[m] ?? 0) + coef;
      }
    }
  }
  return volumes;
}

// =============================================================================
// 7. Avancement hebdomadaire
//    (Chantier B — plus de détection de plateau ici : le plateau est désormais
//     purement indicatif, calculé au bilan de cycle via le Δe1RM moyen, cf.
//     lifecycle.classifyMusclesOutcome. Pas de saut de semaine.)
// =============================================================================

/**
 * Décide la semaine suivante. Renvoie un libellé d'événement.
 *
 * Avance d'une semaine jusqu'à la dernière du cycle. Ensuite, rien : la bascule
 * de cycle est faite exclusivement par `endOfCycle` (bilan validé par
 * l'utilisateur, bump `cycle_index`).
 */
export function advanceWeek(state: UserState): string {
  const w = state.current_week_in_cycle;
  if (w >= CYCLE_WEEKS) return `semaine_${CYCLE_WEEKS}_stable`;
  state.current_week_in_cycle = w + 1;
  return `semaine_suivante_${state.current_week_in_cycle}`;
}

/**
 * Assiduité du cycle courant (Conv A, plan 11) — métrique UNIFIÉE pour toute
 * l'app : séances faites (TOUTES, séances libres comprises) / séances prévues sur
 * les `CYCLE_WEEKS` semaines du cycle.
 *
 * La valeur brute peut dépasser 1 (séances libres qui gonflent le numérateur) ;
 * c'est voulu au niveau du calcul, l'affichage plafonne à 100 %.
 */
export function cycleAdherence(state: UserState): number {
  const plan = state.current_cycle_plan;
  if (plan === null || plan.days.length === 0) return 0;
  const done = state.history.filter(
    (s) => s.cycle_index === state.cycle_index && s.week_in_cycle <= CYCLE_WEEKS,
  ).length;
  return done / (plan.days.length * CYCLE_WEEKS);
}

// Re-export (Muscle est défini dans models).
export type { Muscle };
