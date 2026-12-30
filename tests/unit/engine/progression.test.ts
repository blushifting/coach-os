/**
 * La règle unique de progression : double progression série par série dans la
 * fourchette de l'exercice, crans appris sur les charges réellement saisies.
 * Conception : Kotsh/recherche/14_progression_charge.md. Les cas datés sont les
 * séances d'Azur (export du 30/11).
 */

import { describe, expect, it } from 'vitest';

import { Catalog } from '@/engine/catalog';
import { makeEquipmentOverride, makeUserState } from '@/engine/models';
import type { Exercise, SessionFeedback, SetFeedback, UserState } from '@/engine/models';
import {
  BODYWEIGHT_REPS_CAP,
  INTERNAL_RPE,
  buildPrescriptions,
  convertReps,
  knownLoads,
  lastSessionSets,
  neighbourLoads,
  nextSetTarget,
  progressesByReps,
  rangeAttemptIn,
  repRangeSuggestion,
  referenceOf,
  REP_RANGES,
  catalogRepRangeKey,
  repRangeKeyOf,
  repRangeOf,
  sessionTargets,
  stepsUp,
} from '@/engine/progression';

import { deserializeUserState, serializeUserState } from '@/db/serialize';

import { profile } from './_helpers';

const catalog = new Catalog();
const pecDeck = catalog.get('pec_deck'); // catalogue 10–15 → fourchette 10–16
const pulldown = catalog.get('lat_pulldown'); // catalogue 8–12 → fourchette 8–13
const pushup = catalog.get('pushup'); // poids du corps pur, catalogue 8–20 → 10–16
const legRaise = catalog.get('hanging_leg_raise'); // lestable, 8–15
const dips = catalog.get('dips_assisted'); // assisté, 6–12

function set(exercise_id: string, reps_done: number, load_kg: number, rpe = 9): SetFeedback {
  return { exercise_id, reps_done, load_kg, rpe_perceived: rpe };
}

function session(date: string, sets: SetFeedback[], week = 1): SessionFeedback {
  return {
    seance_date: date,
    week_in_cycle: week,
    cycle_index: 1,
    rpe_target: 9,
    sets,
    label: 'A',
  };
}

function stateWith(history: SessionFeedback[]): UserState {
  const st = makeUserState(profile());
  st.history = history;
  return st;
}

/** Séries d'un exercice à une même charge. */
function at(exercise_id: string, load_kg: number, reps: number[]): SetFeedback[] {
  return reps.map((r) => set(exercise_id, r, load_kg));
}

/** Cibles de la prochaine séance, en clair : « 16/14/12 × 73 ». */
function targets(st: UserState, exercise: Exercise, nSets: number): string {
  const t = sessionTargets({ state: st, exercise, nSets });
  const loads = [...new Set(t.map((x) => x.load_kg))];
  return `${t.map((x) => x.reps).join('/')} × ${loads.join(' et ')}`;
}

/** Historique d'Azur au pec deck : pile à 52, 59, 66 kg. */
const PEC_HISTORY = [
  session('2026-09-01', [set('pec_deck', 15, 52), set('pec_deck', 14, 52)]),
  session('2026-09-04', [set('pec_deck', 12, 59), set('pec_deck', 11, 59)]),
  session('2026-09-29', [set('pec_deck', 16, 59), set('pec_deck', 12, 66), set('pec_deck', 13, 66)]),
];

describe('fourchette et famille', () => {
  it('trois fourchettes, largeurs progressives, jamais au-delà de 16', () => {
    expect(REP_RANGES).toEqual({
      heavy: { low: 6, high: 10 },
      medium: { low: 8, high: 13 },
      light: { low: 10, high: 16 },
    });
  });

  it('le catalogue est rangé dans la fourchette au milieu le plus proche', () => {
    expect(catalogRepRangeKey(pecDeck)).toBe('light'); // 10–15
    expect(catalogRepRangeKey(pulldown)).toBe('medium'); // 8–12
    expect(catalogRepRangeKey(catalog.get('cable_lateral_raise'))).toBe('light'); // 12–20
    expect(catalogRepRangeKey(catalog.get('bench_bb'))).toBe('heavy'); // 6–10
  });

  it("le choix de l'utilisateur prime ; une clé inconnue est ignorée", () => {
    const st = makeUserState(profile());
    expect(repRangeOf(st, pecDeck)).toEqual({ low: 10, high: 16 });
    st.rep_ranges['pec_deck'] = 'medium';
    expect(repRangeKeyOf(st, pecDeck)).toBe('medium');
    expect(repRangeOf(st, pecDeck)).toEqual({ low: 8, high: 13 });
    (st.rep_ranges as Record<string, string>)['pec_deck'] = 'inconnue';
    expect(repRangeKeyOf(st, pecDeck)).toBe('light');
  });

  it('poids du corps pur et lestable sans lest progressent en reps ; avec lest, en charge', () => {
    const st = makeUserState(profile());
    expect(progressesByReps(st, pushup)).toBe(true);
    // Lestable : au poids du corps par défaut, il y reste (#63, rappelé en #82).
    expect(progressesByReps(st, legRaise)).toBe(true);
    st.equipment_overrides['hanging_leg_raise'] = makeEquipmentOverride({ pdc_only: false });
    expect(progressesByReps(st, legRaise)).toBe(false);
    expect(progressesByReps(st, pecDeck)).toBe(false);
  });
});

describe('historique : dernière séance et charges connues', () => {
  it('les charges connues sont celles déjà saisies, triées, sans doublon', () => {
    expect(knownLoads(PEC_HISTORY, 'pec_deck')).toEqual([52, 59, 66]);
    expect(knownLoads(PEC_HISTORY, 'pec_deck', [73, 59])).toEqual([52, 59, 66, 73]);
  });

  it('la dernière séance est la plus récente par date, pas par ordre de saisie', () => {
    const late = session('2026-10-01', [set('pec_deck', 10, 66)]);
    const early = session('2026-08-01', [set('pec_deck', 15, 45)]);
    expect(lastSessionSets([late, early], 'pec_deck')).toEqual([set('pec_deck', 10, 66)]);
  });

  it('toutes les séances comptent pareil : semaine 5, séance libre, quel que soit l’effort visé', () => {
    const before = session('2026-11-07', at('seated_row_machine', 43, [13, 13, 12]), 3);
    const last = {
      ...session('2026-11-17', at('seated_row_machine', 45, [12, 10, 11]), 5),
      label: 'Séance libre',
      rpe_target: 6,
    };
    expect(lastSessionSets([before, last], 'seated_row_machine')).toEqual(last.sets);
  });

  it('jamais fait → null', () => {
    expect(lastSessionSets(PEC_HISTORY, 'lat_pulldown')).toBeNull();
  });
});

describe('crans', () => {
  const st = stateWith([]);
  const near = (exercise: Exercise, known: number[], load: number, state = st) => {
    const { down, up } = neighbourLoads(state, exercise, known, load);
    return [down, up];
  };
  const bench = catalog.get('bench_bb');
  const curl = catalog.get('bb_curl');
  const cable = catalog.get('cable_lateral_raise');
  const dumbbell = catalog.get('bench_db');

  it('charge connue juste au-dessus et au-dessous (la pile réelle)', () => {
    expect(near(pecDeck, [52, 59, 66], 59)).toEqual([52, 66]);
  });

  it('au-delà de la plus lourde : écart appris sur l’appareil', () => {
    expect(near(pecDeck, [52, 59, 66], 66)[1]).toBe(73);
  });

  it('une charge isolée ne fait pas inventer un cran intermédiaire (pas de 64 sur la pile)', () => {
    expect(near(pecDeck, [45, 52, 54, 59], 59)[1]).toBe(66);
  });

  it('une charge à plus d’un pas et demi n’est pas une voisine, et n’apprend rien', () => {
    expect(near(pecDeck, [40, 60], 40)).toEqual([35, 45]);
    expect(near(pecDeck, [20, 50, 52], 52)[1]).toBe(54);
  });

  it('rien de connu : machine et assistance 5, poulie et barre 2,5, haltères 2 ou 2,5', () => {
    expect(near(pecDeck, [], 40)).toEqual([35, 45]);
    expect(near(dips, [], 20)).toEqual([15, 25]);
    expect(near(cable, [], 10)).toEqual([7.5, 12.5]);
    expect(near(bench, [], 60)).toEqual([57.5, 62.5]);
    expect(near(dumbbell, [], 12)).toEqual([10, 14]);
    expect(near(dumbbell, [], 10)).toEqual([8, 12]); // multiple des deux : 2
    expect(near(dumbbell, [], 12.5)).toEqual([10, 15]);
  });

  it('le cran et le minimum réglés dans la fiche passent avant', () => {
    const own = stateWith([]);
    own.equipment_overrides['pec_deck'] = makeEquipmentOverride({ inc_kg: 7, min_load_kg: 12 });
    expect(near(pecDeck, [], 40, own)).toEqual([33, 47]);
    expect(near(pecDeck, [], 14, own)[0]).toBe(12);
  });

  it('minimum du matériel : barre 20 (10 en isolation), machine 5, poulie 2,5, haltères 2', () => {
    expect(near(bench, [], 20)[0]).toBe(20);
    expect(near(curl, [], 10)[0]).toBe(10);
    expect(near(pecDeck, [], 5)[0]).toBe(5);
    expect(near(cable, [], 2.5)[0]).toBe(2.5);
    expect(near(dumbbell, [], 2)[0]).toBe(2);
    expect(near(dips, [], 5)[0]).toBe(0); // sans assistance
    // Parti sous le minimum : jamais plus lourd en descendant.
    expect(near(bench, [], 15)[0]).toBe(15);
  });
});

describe('référence d’une séance', () => {
  const ref = (exercise: Exercise, sets: SetFeedback[]) =>
    referenceOf(exercise, sets, repRangeOf(null, exercise));

  it('charge la plus lourde ayant atteint le bas, et ses reps de la plus haute à la plus basse', () => {
    const sets = [set('pec_deck', 16, 59), ...at('pec_deck', 66, [12, 13])];
    expect(ref(pecDeck, sets)).toEqual({ load_kg: 66, reps: [13, 12] });
  });

  it('une série sous le bas à cette charge en fait partie', () => {
    const sets = [set('pec_deck', 16, 45), ...at('pec_deck', 52, [12, 9])];
    expect(ref(pecDeck, sets)).toEqual({ load_kg: 52, reps: [12, 9] });
  });

  it('une charge où aucune série n’atteint le bas ne fait pas référence', () => {
    const sets = [set('pec_deck', 12, 59), set('pec_deck', 7, 66)];
    expect(ref(pecDeck, sets)).toEqual({ load_kg: 59, reps: [12] });
  });

  it('aucune série au bas : la charge la plus lourde', () => {
    expect(ref(pecDeck, at('pec_deck', 66, [8, 7]))).toEqual({ load_kg: 66, reps: [8, 7] });
  });

  it('assisté : la référence est la MOINDRE assistance', () => {
    const sets = [set('dips_assisted', 10, 30), set('dips_assisted', 8, 20)];
    expect(ref(dips, sets)).toEqual({ load_kg: 20, reps: [8] });
  });

  it('une charge plus dure essayée sur une série, puis abandonnée, ne compte pas', () => {
    const sets = [set('pec_deck', 16, 9), set('pec_deck', 10, 11), set('pec_deck', 14, 9)];
    expect(ref(pecDeck, sets)).toEqual({ load_kg: 9, reps: [16, 14] });
    const assisted = [8, 8, 8].map((r, i) => set('dips_assisted', r, i === 1 ? 20 : 30));
    expect(ref(dips, assisted)).toEqual({ load_kg: 30, reps: [8, 8] });
  });

  it('mais une première ou une dernière série plus lourde compte', () => {
    const first = [set('pec_deck', 12, 73), ...at('pec_deck', 66, [12, 12])];
    expect(ref(pecDeck, first)?.load_kg).toBe(73);
    const last = [...at('pec_deck', 66, [12, 12]), set('pec_deck', 12, 73)];
    expect(ref(pecDeck, last)?.load_kg).toBe(73);
  });
});

describe('quand monter : une série en haut, aucune sous le milieu', () => {
  const up = (exercise: Exercise, sets: SetFeedback[]) =>
    stepsUp(exercise, sets, repRangeOf(null, exercise));

  it('fourchette 8–13, milieu 11', () => {
    expect(up(pulldown, at('lat_pulldown', 46, [13, 11, 12]))).toBe(true);
    expect(up(pulldown, at('lat_pulldown', 46, [13, 11, 9]))).toBe(false);
    expect(up(pulldown, at('lat_pulldown', 46, [12, 12, 12]))).toBe(false);
  });

  it('la série en haut n’est pas forcément la première', () => {
    expect(up(pulldown, at('lat_pulldown', 46, [12, 14, 15]))).toBe(true);
  });

  it('une seule série à la charge ne suffit pas, sauf si l’exercice n’en a qu’une', () => {
    const last = [...at('lat_pulldown', 52, [13, 13]), set('lat_pulldown', 13, 54)];
    expect(up(pulldown, last)).toBe(false);
    expect(up(pulldown, at('lat_pulldown', 54, [13]))).toBe(true);
  });

  it('la montée en charge du début ne compte pas, une charge baissée ensuite bloque', () => {
    expect(up(pulldown, [set('lat_pulldown', 9, 40), ...at('lat_pulldown', 54, [13, 12])])).toBe(true);
    const dropped = [...at('lat_pulldown', 54, [13, 12]), set('lat_pulldown', 12, 50)];
    expect(up(pulldown, dropped)).toBe(false);
  });

  it('un essai plus lourd abandonné, sous le milieu, bloque', () => {
    const sets = [set('pec_deck', 16, 9), set('pec_deck', 10, 11), set('pec_deck', 14, 9)];
    expect(up(pecDeck, sets)).toBe(false);
  });
});

describe('reps converties à une autre charge', () => {
  it('relation reps–charge du Plafond, bornée à la fourchette', () => {
    const range = repRangeOf(null, pecDeck);
    expect(convertReps(pecDeck, 16, 73, 80, 65, range)).toBe(13);
    expect(convertReps(pecDeck, 10, 73, 80, 65, range)).toBe(10); // borné au bas
    expect(convertReps(pecDeck, 16, 73, 66, 65, range)).toBe(16); // borné au haut
    expect(convertReps(pecDeck, 12, 73, 73, 65, range)).toBe(12);
  });

  it('compte le poids du corps d’un exercice assisté', () => {
    const range = repRangeOf(null, dips);
    // 65 kg de poids du corps : 25 → 20 kg d'assistance = 40 → 45 kg déplacés.
    expect(convertReps(dips, 10, 25, 20, 65, range)).toBe(6);
    expect(convertReps(dips, 10, 25, 65, 65, range)).toBe(10); // plus rien à déplacer
  });
});

describe('cibles de la séance suivante, série par série', () => {
  it('même charge, une rep de plus à chaque série, sans dépasser le haut', () => {
    const st = stateWith([session('2026-11-27', at('pec_deck', 73, [15, 13, 11]))]);
    expect(targets(st, pecDeck, 3)).toBe('16/14/12 × 73');
    st.history = [session('2026-12-01', at('pec_deck', 73, [16, 14, 12]))];
    expect(targets(st, pecDeck, 3)).toBe('16/15/13 × 73');
  });

  it('de la plus haute à la plus basse, quel que soit l’ordre fait', () => {
    const st = stateWith([session('2026-11-27', at('lat_pulldown', 56, [10, 11, 8]))]);
    expect(targets(st, pulldown, 3)).toBe('12/11/9 × 56');
  });

  it('plus de séries que la dernière fois : elles reprennent la dernière cible ; moins : les premières', () => {
    const st = stateWith([session('2026-11-29', at('pec_deck', 73, [15, 14, 13]))]);
    expect(targets(st, pecDeck, 4)).toBe('16/15/14/14 × 73');
    expect(targets(st, pecDeck, 2)).toBe('16/15 × 73');
  });

  it('montée : un seul cran, reps de chaque série converties', () => {
    const history = [
      session('2026-11-06', at('pec_deck', 66, [12, 12])),
      session('2026-12-03', at('pec_deck', 73, [16, 15, 13])),
    ];
    expect(targets(stateWith(history), pecDeck, 3)).toBe('13/12/10 × 80');
    // Très au-dessus du haut : un seul cran quand même.
    history[1] = session('2026-12-03', at('pec_deck', 73, [17, 18, 18]));
    expect(targets(stateWith(history), pecDeck, 3)).toBe('15/15/14 × 80');
  });

  it('une série en haut mais une sous le milieu : on garde la charge', () => {
    const st = stateWith([session('2026-11-17', at('lat_pulldown', 46, [13, 11, 9]))]);
    expect(targets(st, pulldown, 3)).toBe('13/12/10 × 46');
  });

  it('aucune série au bas : cran inférieur, reps converties', () => {
    const st = stateWith([
      session('2026-10-01', at('lat_pulldown', 46, [13, 12])),
      session('2026-10-05', at('lat_pulldown', 49, [7, 6, 6])),
    ]);
    expect(targets(st, pulldown, 3)).toBe('9/8/8 × 46');
  });

  it('suit la charge choisie par l’utilisateur la dernière fois', () => {
    const st = stateWith([
      session('2026-11-07', at('pec_deck', 45, [14, 14, 14])),
      session('2026-11-27', [set('pec_deck', 16, 45), ...at('pec_deck', 52, [12, 9])]),
    ]);
    expect(targets(st, pecDeck, 3)).toBe('13/10/10 × 52');
  });

  it('un essai abandonné ne fait pas monter', () => {
    const sets = [set('pec_deck', 16, 9), set('pec_deck', 10, 11), set('pec_deck', 14, 9)];
    expect(targets(stateWith([session('2026-11-22', sets)]), pecDeck, 4)).toBe('16/15/15/15 × 9');
  });

  it('ne prescrit qu’une charge déjà utilisée (pas de 53 kg entre 52 et 54)', () => {
    const st = stateWith([
      session('2026-10-03', at('lat_pulldown', 54, [9])),
      session('2026-10-05', at('lat_pulldown', 52, [13, 12])),
    ]);
    expect(targets(st, pulldown, 2)).toBe('11/10 × 54');
  });

  it('jamais fait : ni charge ni reps, même avec un Plafond', () => {
    const st = stateWith([]);
    st.e1rm['pec_deck'] = 100;
    expect(sessionTargets({ state: st, exercise: pecDeck, nSets: 2 })).toEqual([
      { load_kg: null, reps: null },
      { load_kg: null, reps: null },
    ]);
  });

  it('ne dépend ni du Plafond ni de la Réserve quand l’exercice a été fait', () => {
    const base = { exercise: pecDeck, nSets: 3 };
    const st = stateWith(PEC_HISTORY);
    const a = sessionTargets({ ...base, state: st });
    st.e1rm['pec_deck'] = 150;
    expect(sessionTargets({ ...base, state: st })).toEqual(a);
    const easy = stateWith(
      PEC_HISTORY.map((s) => ({ ...s, sets: s.sets.map((x) => ({ ...x, rpe_perceived: 6 })) })),
    );
    expect(sessionTargets({ ...base, state: easy })).toEqual(a);
  });
});

describe('poids du corps : seules les reps progressent, jamais de lest imposé', () => {
  it('une rep de plus à chaque série, charge 0', () => {
    const st = stateWith([session('2026-11-15', at('hanging_leg_raise', 0, [24, 20]))]);
    expect(targets(st, legRaise, 3)).toBe('25/21/21 × 0');
  });

  it('au-delà du haut de la fourchette on continue en reps (pas de passage au lest)', () => {
    const st = stateWith([session('2026-10-01', at('pushup', 0, [22]))]);
    expect(targets(st, pushup, 1)).toBe('23 × 0');
  });

  it('plafonné à BODYWEIGHT_REPS_CAP', () => {
    const st = stateWith([session('2026-10-01', at('pushup', 0, [35, 20]))]);
    expect(targets(st, pushup, 2)).toBe(`${BODYWEIGHT_REPS_CAP}/21 × 0`);
  });

  it('jamais fait : charge 0, reps à noter soi-même', () => {
    expect(sessionTargets({ state: stateWith([]), exercise: pushup, nSets: 1 })).toEqual([
      { load_kg: 0, reps: null },
    ]);
  });

  it('avec du lest choisi : règle des charges', () => {
    const st = stateWith([session('2026-10-01', [set('hanging_leg_raise', 15, 5)])]);
    st.equipment_overrides['hanging_leg_raise'] = makeEquipmentOverride({ pdc_only: false });
    const t = sessionTargets({
      state: st, exercise: legRaise, nSets: 1,
    });
    expect(t[0]!.load_kg).toBeGreaterThan(5);
  });
});

describe('assisté : le cran plus dur est une assistance plus faible', () => {
  it('haut atteint → moins d’assistance', () => {
    const st = stateWith([
      session('2026-09-01', at('dips_assisted', 30, [8])),
      session('2026-10-01', at('dips_assisted', 25, [12, 10])),
    ]);
    const t = sessionTargets({
      state: st, exercise: dips, nSets: 2,
    });
    expect(t[0]!.load_kg).toBeLessThan(25);
  });
});

describe('en séance : ce qu’une série change pour les suivantes', () => {
  const st = stateWith(PEC_HISTORY);

  it('en haut de la fourchette ou au-delà : la charge ne monte pas', () => {
    expect(nextSetTarget({ state: st, exercise: pecDeck, load_kg: 59, reps: 16 })).toEqual({
      load_kg: 59,
      reps: 16,
    });
    expect(nextSetTarget({ state: st, exercise: pecDeck, load_kg: 59, reps: 19 })).toEqual({
      load_kg: 59,
      reps: 16,
    });
  });

  it('sous le bas → cran inférieur, reps converties', () => {
    expect(nextSetTarget({ state: st, exercise: pecDeck, load_kg: 66, reps: 8 })).toEqual({
      load_kg: 59,
      reps: 11,
    });
  });

  it('dans la fourchette → charge et reps de la série faite', () => {
    expect(nextSetTarget({ state: st, exercise: pecDeck, load_kg: 66, reps: 12 })).toEqual({
      load_kg: 66,
      reps: 12,
    });
  });

  it('une charge saisie dans la séance compte comme connue', () => {
    const t = nextSetTarget({
      state: st, exercise: pecDeck, load_kg: 66, reps: 8, sessionLoads: [63],
    });
    expect(t?.load_kg).toBe(63);
  });

  it('poids du corps → rien ne change', () => {
    expect(nextSetTarget({ state: st, exercise: pushup, load_kg: 0, reps: 25 })).toBeNull();
  });
});

describe('buildPrescriptions', () => {
  it('une prescription par série, effort interne et repos du catalogue', () => {
    const common = {
      exercise_id: 'pec_deck',
      rest_s: pecDeck.repos_s,
      rpe_target: INTERNAL_RPE,
      load_kg: 66,
    };
    expect(buildPrescriptions(stateWith(PEC_HISTORY), pecDeck, 2)).toEqual([
      { ...common, reps: 14 },
      { ...common, reps: 13 },
    ]);
  });
});

describe('fourchette trop étroite pour les crans : proposition de fin de séance', () => {
  const raise = catalog.get('cable_lateral_raise');
  const range = REP_RANGES.medium; // 8–13

  it('montée tentée en séance, juste après une série en haut', () => {
    const sets = [set('cable_lateral_raise', 13, 9), set('cable_lateral_raise', 7, 11)];
    expect(rangeAttemptIn(raise, sets, null, range)).toEqual({
      fromLoad: 9, fromReps: 13, toLoad: 11, toReps: 7,
    });
  });

  it('montée tentée d’une séance à l’autre, après une séance qui la méritait', () => {
    const cur = [set('cable_lateral_raise', 7, 11), set('cable_lateral_raise', 12, 9)];
    const prev = at('cable_lateral_raise', 9, [13, 12]);
    expect(rangeAttemptIn(raise, cur, prev, range)).toEqual({
      fromLoad: 9, fromReps: 13, toLoad: 11, toReps: 7,
    });
    expect(rangeAttemptIn(raise, cur, at('cable_lateral_raise', 9, [13, 9]), range)).toBeNull();
  });

  it('seule la première série à la nouvelle charge compte : la suite, c’est la fatigue', () => {
    const sets = [set('pec_deck', 16, 45), ...at('pec_deck', 52, [12, 9])];
    expect(rangeAttemptIn(pecDeck, sets, null, REP_RANGES.light)?.toReps).toBe(12);
  });

  /** Élévation latérale piégée deux fois… mais déjà en 10–16 (rangement du catalogue). */
  function trapped(): UserState {
    return stateWith([
      session('2026-10-01', [set('cable_lateral_raise', 16, 9), set('cable_lateral_raise', 7, 11)]),
      session('2026-10-04', [set('cable_lateral_raise', 16, 9), set('cable_lateral_raise', 6, 11)]),
    ]);
  }

  it('deux montées ratées de suite, même séparées par d’autres séances → proposer', () => {
    const st = stateWith([
      session('2026-10-01', at('lat_pulldown', 52, [13, 12])),
      session('2026-10-04', [set('lat_pulldown', 7, 60), set('lat_pulldown', 12, 52)]),
      session('2026-10-08', at('lat_pulldown', 52, [13, 12])),
      session('2026-10-11', [set('lat_pulldown', 6, 60), set('lat_pulldown', 12, 52)]),
    ]);
    expect(repRangeSuggestion(st, pulldown)).toEqual({
      exercise_id: 'lat_pulldown',
      from: 'medium',
      to: 'light',
      trap: { fromLoad: 52, fromReps: 13, toLoad: 60, toReps: 6 },
    });
    // La proposition n'arrive que le jour où la montée rate.
    st.history = [...st.history, session('2026-10-15', at('lat_pulldown', 52, [12, 12]))];
    expect(repRangeSuggestion(st, pulldown)).toBeNull();
  });

  it('une seule montée ratée, ou une montée réussie entre deux : rien', () => {
    const failed = (date: string) =>
      session(date, [set('lat_pulldown', 13, 52), set('lat_pulldown', 6, 60)]);
    const passed = session('2026-10-04', [set('lat_pulldown', 13, 52), set('lat_pulldown', 9, 60)]);
    expect(repRangeSuggestion(stateWith([failed('2026-10-08')]), pulldown)).toBeNull();
    const st = stateWith([failed('2026-10-01'), passed, failed('2026-10-08')]);
    expect(repRangeSuggestion(st, pulldown)).toBeNull();
  });

  it('un choix explicite (même « garder ») coupe les propositions', () => {
    const st = stateWith([
      session('2026-10-01', [set('lat_pulldown', 13, 52), set('lat_pulldown', 7, 60)]),
      session('2026-10-04', [set('lat_pulldown', 13, 52), set('lat_pulldown', 6, 60)]),
    ]);
    st.rep_ranges['lat_pulldown'] = 'medium';
    expect(repRangeSuggestion(st, pulldown)).toBeNull();
  });

  it('déjà la plus large, ou poids du corps : rien à proposer', () => {
    expect(repRangeSuggestion(trapped(), raise)).toBeNull(); // 10–16, la plus large
    expect(repRangeSuggestion(stateWith([]), pushup)).toBeNull();
  });

  it('le choix de fourchette survit à la sauvegarde ; une clé inconnue est ignorée', () => {
    const st = makeUserState(profile());
    st.rep_ranges = { pec_deck: 'medium' };
    const back = deserializeUserState(serializeUserState(st));
    expect(back.rep_ranges).toEqual({ pec_deck: 'medium' });
    const raw = { ...serializeUserState(st), rep_ranges: { pec_deck: 'xxl', lat_pulldown: 'heavy' } };
    expect(deserializeUserState(raw).rep_ranges).toEqual({ lat_pulldown: 'heavy' });
    const { rep_ranges: _absent, ...old } = serializeUserState(st);
    void _absent;
    expect(deserializeUserState(old).rep_ranges).toEqual({});
  });
});
