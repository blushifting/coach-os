/**
 * Onboarding (recherche/17, §2.4 et §2.6) : intentions sans ordre, profil sans
 * niveau, écrans d'exercices et favoris enregistrés à la fin.
 */

import { describe, expect, it } from 'vitest';
import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import { Catalog } from '@/engine/catalog';
import { GymBrand, Level, MuscleIntention, makeProfile } from '@/engine/models';
import { initialGrowthThresholds } from '@/engine/volume';
import { estimateStartingWeek } from '@/lib/onboarding-estimate';
import {
  buildMuscleGoals,
  buildProfile,
  computeBalanceSuggestions,
  exerciseScreenMuscles,
  favoritesAfterChoices,
  withDefaultChoices,
  withoutMuscle,
  followedMuscles,
  makeInitialDraft,
  PRESET_DEFAULT_DEVELOP,
  PRESET_DEFAULT_MAINTENANCE,
  type OnboardingDraft,
} from '@/lib/onboarding-state';
import { hasFinishedOnboarding } from '@/lib/session-proposal';

const catalog = new Catalog();

const draft = (develop: string[], maintenance: string[] = []): OnboardingDraft => ({
  ...makeInitialDraft(),
  develop: new Set(develop),
  maintenance: new Set(maintenance),
});

describe('intentions et profil', () => {
  it('les muscles à développer n’ont plus d’ordre : le rang suit MUSCLES', () => {
    const goals = buildMuscleGoals(draft(['quadriceps', 'pectoraux'], ['abdos']));
    expect(goals.pectoraux).toMatchObject({ intention: MuscleIntention.DEVELOPPER, priority_rank: 1 });
    expect(goals.quadriceps).toMatchObject({ intention: MuscleIntention.DEVELOPPER, priority_rank: 2 });
    expect(goals.abdos?.intention).toBe(MuscleIntention.ENTRETENIR);
    expect(followedMuscles(draft(['quadriceps', 'pectoraux'], ['abdos']))).toEqual([
      'pectoraux',
      'quadriceps',
      'abdos',
    ]);
  });

  it('le profil porte toujours le niveau intermédiaire (relu par la 2.5.6)', () => {
    expect(buildProfile(makeInitialDraft()).level).toBe(Level.INTERMEDIAIRE);
    expect(makeProfile({ level: Level.AVANCE, sessions_per_week: 3, bodyweight_kg: 70 }).level).toBe(
      Level.INTERMEDIAIRE,
    );
  });

  it('un nouveau passage garde ce que l’onboarding ne demande pas', () => {
    const base = makeProfile({ sessions_per_week: 4, bodyweight_kg: 80, gym_brand: GymBrand.MATRIX });
    const p = buildProfile({ ...makeInitialDraft(), bodyweightKg: 80, sessionsPerWeek: 4 }, base);
    expect(p.gym_brand).toBe(GymBrand.MATRIX);
    expect(p.sessions_per_week).toBe(4);
  });

  it('les conseils d’équilibre ignorent les muscles déjà choisis', () => {
    const advice = computeBalanceSuggestions(new Set(['pectoraux']), new Set(['abdos']));
    expect(advice.map((g) => g.muscle)).not.toContain('abdos');
    expect(advice.map((g) => g.muscle)).not.toContain('pectoraux');
  });
});

describe('écrans d’exercices', () => {
  it('nouvel utilisateur : un écran par muscle suivi qui a un vrai choix', () => {
    const muscles = exerciseScreenMuscles(draft(['pectoraux'], ['adducteurs', 'abdos']), new Set(), catalog);
    // Les adducteurs n'ont qu'un exercice proposé : pas d'écran.
    expect(muscles).toEqual(['pectoraux', 'abdos']);
  });

  it('nouveau passage : seulement les muscles sans favori', () => {
    const favoris = new Set(['pec_deck']);
    expect(exerciseScreenMuscles(draft(['pectoraux', 'biceps']), favoris, catalog)).toEqual(['biceps']);
  });
});

describe('favoris enregistrés', () => {
  it('les choix, plus l’exercice par défaut des muscles sans choix', () => {
    const favs = favoritesAfterChoices(draft(['pectoraux', 'biceps'], ['adducteurs']), [], new Set(['pec_deck', 'bench_db']), catalog);
    expect(favs).toEqual(['pec_deck', 'bench_db', EXERCISE_CHOICES.biceps[0], 'hip_adductor_machine']);
  });

  it('un exercice choisi pour un muscle compte pour l’autre (soulevé de terre)', () => {
    const favs = favoritesAfterChoices(draft([], ['ischios', 'lombaires']), [], new Set(['deadlift_conv']), catalog);
    expect(favs).toEqual(['deadlift_conv']);
  });

  it('garde l’ordre des anciens favoris, retire les décochés, garde ceux hors catalogue', () => {
    const previous = ['elevations_laterales_elastique', 'pec_deck', 'cable_curl'];
    const chosen = new Set(['elevations_laterales_elastique', 'cable_curl', 'leg_press_45']);
    const favs = favoritesAfterChoices(draft(['biceps', 'quadriceps']), previous, chosen, catalog);
    expect(favs).toEqual(['elevations_laterales_elastique', 'cable_curl', 'leg_press_45']);
  });
});

describe('laisser un muscle de côté, choix par défaut pour la suite', () => {
  it('le muscle passe sans objectif, les autres gardent le leur', () => {
    const d = draft(['pectoraux', 'biceps'], ['ischios']);
    const sansBiceps = withoutMuscle(d, 'biceps');
    expect([...sansBiceps.develop]).toEqual(['pectoraux']);
    expect([...sansBiceps.maintenance]).toEqual(['ischios']);
    const sansIschios = withoutMuscle(d, 'ischios');
    expect([...sansIschios.maintenance]).toEqual([]);
  });

  it("seuls les muscles sans choix prennent l'exercice par défaut", () => {
    const chosen = withDefaultChoices(['pectoraux', 'biceps'], new Set(['pec_deck']), catalog);
    expect(chosen.has('pec_deck')).toBe(true);
    expect(chosen.has(EXERCISE_CHOICES.pectoraux[0]!)).toBe(false);
    expect(chosen.has(EXERCISE_CHOICES.biceps[0]!)).toBe(true);
  });
});

describe('indication de fin', () => {
  it('2 à 4 séances, durée arrondie à 5 minutes', () => {
    const d = { ...draft([...PRESET_DEFAULT_DEVELOP], [...PRESET_DEFAULT_MAINTENANCE]) };
    const est = estimateStartingWeek(
      {
        muscle_goals: buildMuscleGoals(d),
        volume_min: initialGrowthThresholds(),
        favorite_exercise_ids: favoritesAfterChoices(d, [], new Set(), catalog),
      },
      catalog,
    );
    expect(est.sessions).toBeGreaterThanOrEqual(2);
    expect(est.sessions).toBeLessThanOrEqual(4);
    expect(est.minutes % 5).toBe(0);
    expect(est.minutes).toBeGreaterThan(20);
  });
});

describe('fin de l’onboarding', () => {
  it('mode Kotsh : terminé sans programme ; mode programme : il faut le sien', () => {
    expect(hasFinishedOnboarding({ build_mode: 'auto', current_cycle_plan: null })).toBe(true);
    expect(hasFinishedOnboarding({ build_mode: 'manual', current_cycle_plan: null })).toBe(false);
  });
});
