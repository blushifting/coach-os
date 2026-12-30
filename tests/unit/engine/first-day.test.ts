/**
 * Le premier jour d'un exercice : aucun nombre tant qu'on ne sait pas, un seul
 * calcul dès qu'on sait. Un bloc par ligne de `Kotsh/recherche/24_charges_a_coder.md`,
 * §2, puis la comparaison avec la règle de référence sur des cas tirés au hasard.
 */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import { ExType, makeEquipmentOverride, makeUserState, type Exercise } from '@/engine/models';
import type { RepRangeKey, SetFeedback, UserState } from '@/engine/models';
import {
  firstDayNext,
  isNewExercise,
  neighbourLoads,
  repRangeOf,
  sessionTargets,
  type DoneSet,
} from '@/engine/progression';
import { profile } from './_helpers';
import { plausible, plusPetite, type Exo } from './reference/crans.cjs';
import { etape } from './reference/premier_jour.cjs';

const catalog = new Catalog();
const presse = catalog.get('leg_press_45'); // machine, 8–13
const halteres = catalog.get('bench_db');
const barre = catalog.get('bench_bb'); // 6–10
const dips = catalog.get('dips_assisted');

function etat(poids = 80): UserState {
  return makeUserState(profile({ bodyweight_kg: poids }));
}

/** Série « charge × reps, réserve ». */
const serie = (load_kg: number, reps: number, reserve: number): DoneSet => ({
  load_kg,
  reps,
  rpe: 10 - reserve,
});

const suite = (exercise: Exercise, sets: DoneSet[], state = etat()) =>
  firstDayNext({ state, exercise, sets });

describe('exercice nouveau : aucune série dans l’historique', () => {
  const faite: SetFeedback = {
    exercise_id: 'leg_press_45',
    reps_done: 13,
    load_kg: 20,
    rpe_perceived: 6,
  };
  const apres = (sets: SetFeedback[]) => {
    const st = etat();
    st.history = [
      {
        seance_date: '2024-01-05', // il y a très longtemps : rien de spécial
        week_in_cycle: 1,
        cycle_index: 1,
        rpe_target: 9,
        label: '',
        sets,
      },
    ];
    return st;
  };

  it('avant la première série : charge et reps vides', () => {
    expect(isNewExercise(etat(), 'leg_press_45')).toBe(true);
    expect(sessionTargets({ state: etat(), exercise: presse, nSets: 1 })).toEqual([
      { load_kg: null, reps: null },
    ]);
  });

  it('après une séance, progression normale, même si la charge n’est pas trouvée ni le Plafond mesuré', () => {
    const st = apres([faite]);
    expect(isNewExercise(st, 'leg_press_45')).toBe(false);
    expect(sessionTargets({ state: st, exercise: presse, nSets: 1 })[0]!.load_kg).toBe(25);
  });

  it('une série à zéro rep ne compte pas', () => {
    expect(isNewExercise(apres([{ ...faite, reps_done: 0 }]), 'leg_press_45')).toBe(true);
  });
});

describe('la règle du premier jour, ligne par ligne', () => {
  it('1. le Plafond vient de la dernière série seule', () => {
    const seule = suite(presse, [serie(40, 18, 2)]);
    expect(suite(presse, [serie(60, 9, 1), serie(40, 18, 2)])).toEqual(seule);
  });

  it('2. réserve de 0 à 3, dans la fourchette : on garde la charge', () => {
    for (const reps of [8, 10, 13]) {
      for (const reserve of [0, 0.5, 2, 3, 3.5]) {
        expect(suite(presse, [serie(42, reps, reserve)])).toEqual({
          load_kg: 42,
          suggestion: false,
        });
      }
    }
  });

  it('2. au-dessus de la fourchette : charge du milieu avec 2 en réserve', () => {
    // 40 × (1 + 0,0333 × 20) / (1 + 0,0333 × 12,5) = 47
    expect(suite(presse, [serie(40, 18, 2)])).toEqual({ load_kg: 45, suggestion: false });
  });

  it('3. « 4+ » : 5 reps à RPE 7,5, en simple suggestion', () => {
    // 40 × (1 + 0,0333 × 17) / (1 + 0,0333 × 7,5) = 50,1
    expect(suite(presse, [serie(40, 13, 4)])).toEqual({ load_kg: 50, suggestion: true });
  });

  it('3. « 4+ » : au moins un cran de plus', () => {
    // Le calcul donne 11,2 kg : plus près de 10 que de 15.
    expect(suite(presse, [serie(10, 8, 4)])).toEqual({ load_kg: 15, suggestion: true });
  });

  it('4. sous la fourchette : au moins un cran de moins, quel que soit le curseur', () => {
    for (const reserve of [0, 1, 2, 3, 3.5]) {
      expect(suite(presse, [serie(50, 7, reserve)]).load_kg).toBeLessThanOrEqual(45);
    }
    // 6 reps et « 4+ » compris, et ce n'est pas une suggestion à la hausse.
    expect(suite(presse, [serie(50, 6, 4)])).toEqual({ load_kg: 45, suggestion: false });
  });

  it('4. très loin sous la fourchette : autant de crans que le calcul le dit', () => {
    // 50 × (1 + 0,0333 × 2) / (1 + 0,0333 × 12,5) = 37,6
    expect(suite(presse, [serie(50, 2, 0)]).load_kg).toBe(40);
  });

  it('4. trop dur et déjà au minimum : la même charge', () => {
    expect(suite(barre, [serie(20, 3, 0)]).load_kg).toBe(20);
  });

  it('5. au plus moitié plus d’une série à l’autre', () => {
    expect(suite(presse, [serie(40, 60, 2)]).load_kg).toBe(60);
  });

  it('5. un cran reste toujours permis', () => {
    expect(suite(presse, [serie(5, 60, 2)]).load_kg).toBe(10); // moitié plus : 7,5
    expect(suite(halteres, [serie(2, 60, 2)]).load_kg).toBe(4);
  });

  it('6. jamais une charge où l’on vient d’échouer', () => {
    const sets = [serie(50, 5, 0), serie(40, 20, 2)]; // le calcul remonterait à 50
    expect(suite(presse, [sets[1]!]).load_kg).toBe(50);
    expect(suite(presse, sets).load_kg).toBe(45);
    // Même la suggestion après « 4+ » s'arrête avant.
    expect(suite(presse, [serie(45, 5, 0), serie(40, 13, 4)]).load_kg).toBe(40);
  });

  it('8. la charge que la personne a mise sert de point de départ, même hors des crans', () => {
    expect(suite(presse, [serie(43, 10, 1)]).load_kg).toBe(43);
    expect(suite(presse, [serie(43, 7, 0)]).load_kg).toBe(38);
  });

  it('assistance : calcul sur le poids du corps moins les kilos', () => {
    const st = etat(80);
    // 30 kg d'aide, trop facile à 20 reps : moins d'aide.
    expect(suite(dips, [serie(30, 20, 2)], st).load_kg).toBeLessThan(30);
    // Trop dur : plus d'aide.
    expect(suite(dips, [serie(30, 3, 0)], st).load_kg).toBeGreaterThan(30);
    expect(suite(dips, [serie(30, 8, 4)], st)).toMatchObject({ suggestion: true });
    expect(suite(dips, [serie(30, 8, 4)], st).load_kg).toBeLessThan(30);
  });

  it('le cran réglé dans la fiche compte dès le premier jour', () => {
    const st = etat();
    st.equipment_overrides['leg_press_45'] = makeEquipmentOverride({ inc_kg: 10 });
    expect(suite(presse, [serie(50, 7, 1)], st).load_kg).toBe(40);
  });

  it('parti sous le minimum, le calcul s’arrête toujours', () => {
    const sets = [serie(20, 3, 0), serie(15, 20, 2)];
    expect(suite(barre, sets).load_kg).toBe(15);
  });
});

// =============================================================================
// Comparaison avec la règle de référence
// =============================================================================

const MATERIEL: Partial<Record<string, Exo['materiel']>> = {
  barbell: 'barre',
  machine_stack: 'machine',
  cable: 'poulie',
  dumbbell: 'haltères',
  bodyweight_assisted: 'assistance',
};

/** Tirage reproductible (mulberry32). */
function alea(graine: number) {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('mêmes charges que la règle de référence (solution_v3.cjs)', () => {
  const r = alea(24);
  const entier = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const parmi = <T,>(l: readonly T[]) => l[entier(0, l.length - 1)]!;
  const exercices = catalog.all().filter((e) => MATERIEL[e.charge] !== undefined);
  const PAS = { barre: 2.5, machine: 5, poulie: 2.5, haltères: 2, assistance: 5 };

  const cas = Array.from({ length: 20000 }, () => {
    const exercise = parmi(exercices);
    const materiel = MATERIEL[exercise.charge]!;
    const poids = entier(45, 110);
    const state = etat(poids);
    state.rep_ranges[exercise.id] = parmi<RepRangeKey>(['heavy', 'medium', 'light']);
    const { low, high } = repRangeOf(state, exercise);
    const exo: Exo = {
      materiel,
      poly: exercise.type !== ExType.ISOLATION,
      fourchette: [low, high],
    };
    // Sous le minimum du matériel, la règle de référence tourne en rond (testé plus haut).
    const mini = plusPetite(exo);
    const plafond = materiel === 'assistance' ? 8 : 40;
    const series = Array.from({ length: entier(1, 4) }, () => ({
      kg: r() < 0.8 ? Math.max(mini, PAS[materiel] * entier(1, plafond)) : Math.max(mini, entier(20, 40)),
      reps: entier(1, 40),
      reserve: entier(0, 8) / 2,
    }));
    const connues = [...new Set(series.map((s) => s.kg))].sort((a, b) => a - b);
    const obtenu = suite(
      exercise,
      series.map((s) => serie(s.kg, s.reps, s.reserve)),
      state,
    );
    return { exercise, state, exo, poids, series, connues, obtenu };
  });

  it('20 000 cas : aucun écart hors des quatre connus', () => {
    const inexpliques: unknown[] = [];
    const ecarts = { sousLaFourchette: 0, unCranPermis: 0, sansAide: 0, arrondi: 0 };
    for (const { exercise, state, exo, poids, series, connues, obtenu } of cas) {
      const attendu = etape({ exo, poids, series, connues });
      expect(obtenu.suggestion).toBe(attendu.libre);
      if (Math.abs(obtenu.load_kg - attendu.kg) < 1e-6) continue;

      const { kg, reps, reserve } = series.at(-1)!;
      const [bas, haut] = exo.fourchette;
      const total = (x: number) => (exo.materiel === 'assistance' ? Math.max(1, poids - x) : x);
      const k = exo.poly ? 1 / 30 : 0.06;
      const vise = reserve === 4 ? 7.5 : (bas + haut) / 2 + 2;
      const but = (total(kg) * (1 + k * (reps + reserve))) / (1 + k * vise);
      const { down, up } = neighbourLoads(state, exercise, connues, kg);
      const plusDur = total(exo.materiel === 'assistance' ? down : up);

      const ecart = (x: number) => Math.abs(total(x) - but);
      if (
        reps < bas &&
        total(obtenu.load_kg) < total(attendu.kg) &&
        ecart(obtenu.load_kg) <= ecart(plausible(exo, total(but), connues, kg)) + 0.002 * but
      ) {
        // Son test est inversé : elle descend toujours d'un seul cran, alors que la
        // consigne est « au moins un ». Ici, le cran le plus proche de son propre calcul.
        ecarts.sousLaFourchette++;
      } else if (attendu.kg === kg && total(obtenu.load_kg) === plusDur && total(kg) * 1.5 < plusDur + 1e-6) {
        // Moitié plus d'une très petite charge fait moins d'un cran : elle restait bloquée.
        ecarts.unCranPermis++;
      } else if (exo.materiel === 'assistance' && but >= poids - 1 && obtenu.load_kg === 0) {
        // Plus besoin d'aide : elle s'arrêtait à 1 kg d'assistance.
        ecarts.sansAide++;
      } else if (
        Math.abs(but - (total(obtenu.load_kg) + total(attendu.kg)) / 2) < 0.002 * but
      ) {
        // Pile entre deux crans : elle compte 1/30, l'app 0,0333 (`slopeFor`).
        ecarts.arrondi++;
      } else {
        inexpliques.push({ id: exercise.id, exo, poids, series, attendu: attendu.kg, obtenu });
      }
    }
    expect(inexpliques).toEqual([]);
    // Ces écarts-là restent marginaux ; le premier est un défaut de la référence.
    expect(ecarts.unCranPermis + ecarts.sansAide + ecarts.arrondi).toBeLessThan(cas.length / 100);
  });
});
