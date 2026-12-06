/**
 * Remplissage d'une séance au jour le jour (recherche/17, §3).
 *
 * Deux familles : des cas précis, qui disent ce que l'utilisateur doit voir, et
 * les invariants du §3.4, vérifiés sur des profils et des historiques variés.
 */

import { describe, expect, it } from 'vitest';

import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import { Catalog, loadExercises } from '@/engine/catalog';
import { addDaysToKey } from '@/engine/cycle-week';
import {
  exercisePrimaires,
  makeMuscleGoal,
  MUSCLES,
  MuscleIntention,
  type Exercise,
  type Muscle,
} from '@/engine/models';
import {
  ADOPTION_SESSIONS,
  estimateWeek,
  forecastSessions,
  MAX_SETS_ONE_EXERCISE,
  MAX_SETS_PER_MUSCLE,
  posteOf,
  proposeSession,
  REFERENCE_SETS,
  ROTATION_WINDOW_DAYS,
  type DoneSession,
  type FillInput,
  type FillState,
  type SessionProposal,
} from '@/engine/session-fill';
import { displayMark, volumeMark } from '@/engine/volume';

const catalog = new Catalog();

/** Seuils de croissance, les mêmes pour tous. */
const THRESHOLDS: Readonly<Record<Muscle, number>> = {
  pectoraux: 10,
  dos_largeur: 12,
  dos_epaisseur: 10,
  trapezes_hauts: 6,
  quadriceps: 10,
  ischios: 8,
  fessiers: 10,
  adducteurs: 8,
  mollets: 10,
  deltos_anterieurs: 8,
  deltos_lateraux: 10,
  deltos_posterieurs: 8,
  biceps: 8,
  triceps: 8,
  abdos: 8,
  obliques: 6,
  lombaires: 6,
};

function makeState(
  develop: readonly Muscle[],
  maintain: readonly Muscle[] = [],
  favorites: readonly string[] = [],
): FillState {
  const goals = [
    ...develop.map((muscle, i) =>
      makeMuscleGoal({
        muscle,
        intention: MuscleIntention.DEVELOPPER,
        priority_rank: i + 1,
      }),
    ),
    ...maintain.map((muscle) => makeMuscleGoal({ muscle, intention: MuscleIntention.ENTRETENIR })),
  ];
  return {
    muscle_goals: Object.fromEntries(goals.map((g) => [g.muscle, g])),
    volume_min: { ...THRESHOLDS },
    favorite_exercise_ids: [...favorites],
  };
}

function session(date: string, exercises: Readonly<Record<string, number>>): DoneSession {
  return {
    seance_date: date,
    sets: Object.entries(exercises).flatMap(([exercise_id, sets]) =>
      Array.from({ length: sets }, () => ({ exercise_id })),
    ),
  };
}

/** La séance telle que proposée, entièrement faite. */
function asDone(date: string, { exercises }: SessionProposal): DoneSession {
  return session(date, Object.fromEntries(exercises.map((e) => [e.exercise_id, e.sets])));
}

function volume(sessions: readonly DoneSession[], muscle: Muscle): number {
  return sessions
    .flatMap((s) => s.sets)
    .reduce((sum, { exercise_id }) => sum + (catalog.get(exercise_id).muscles[muscle] ?? 0), 0);
}

function reachesMark(state: FillState, sessions: readonly DoneSession[], muscle: Muscle) {
  return volume(sessions, muscle) >= displayMark(volumeMark(state, muscle))! - 0.05;
}

/** Lundi de départ des scénarios. */
const START = '2026-01-05';
const at = (week: number, day: number) => addDaysToKey(START, 7 * week + day);

/** Enchaîne des semaines où tout est fait comme proposé. */
function play(
  state: FillState,
  days: readonly number[],
  weeks: number,
  change: (proposal: SessionProposal, index: number) => SessionProposal = (p) => p,
) {
  const history: DoneSession[] = [];
  const proposals: SessionProposal[] = [];
  for (let week = 0; week < weeks; week++) {
    for (const day of days) {
      const date = at(week, day);
      const input: FillInput = { state, catalog, history, cycleStart: START };
      const proposal = proposeSession(input, date);
      proposals.push(proposal);
      history.push(asDone(date, change(proposal, proposals.length - 1)));
    }
  }
  return { history, proposals };
}

/** Profil courant : l'estimation de départ est de 3 séances par semaine. */
const commonState = (favorites: readonly string[]) =>
  makeState(
    ['pectoraux', 'deltos_lateraux', 'quadriceps'],
    [
      'dos_largeur',
      'dos_epaisseur',
      'deltos_posterieurs',
      'biceps',
      'ischios',
      'abdos',
      'lombaires',
    ],
    favorites,
  );

const ids = ({ exercises }: SessionProposal) => exercises.map((e) => e.exercise_id);

// =============================================================================

describe('Exercices proposés par muscle', () => {
  it('chaque muscle a de 1 à 4 choix, tous au catalogue et qui le ciblent vraiment', () => {
    expect(Object.keys(EXERCISE_CHOICES).sort()).toEqual([...MUSCLES].sort());
    for (const muscle of MUSCLES) {
      const choices = EXERCISE_CHOICES[muscle];
      expect(choices.length, muscle).toBeGreaterThanOrEqual(1);
      expect(choices.length, muscle).toBeLessThanOrEqual(4);
      expect(new Set(choices).size, muscle).toBe(choices.length);
      for (const id of choices) {
        expect(exercisePrimaires(catalog.get(id)), `${id} pour ${muscle}`).toContain(muscle);
      }
    }
  });

  it('un muscle qui a au moins 4 exercices au catalogue en propose 4', () => {
    for (const muscle of MUSCLES) {
      const available = catalog.for_muscle_primary(muscle).length;
      expect(EXERCISE_CHOICES[muscle].length, muscle).toBe(Math.min(4, available));
    }
  });
});

describe('Point de départ, sans aucune séance', () => {
  const state = commonState(['pec_deck', 'cable_lateral_raise', 'leg_press_45']);

  it('estime 3 séances pour trois muscles à développer et sept à entretenir', () => {
    expect(estimateWeek(state, catalog).sessions).toBe(3);
  });

  it('l’estimation reste entre 2 et 4 séances', () => {
    expect(estimateWeek(makeState(['fessiers']), catalog).sessions).toBe(2);
    expect(estimateWeek(makeState(MUSCLES), catalog).sessions).toBe(4);
    expect(estimateWeek(makeState([]), catalog)).toEqual({ exercises: 0, sessions: 2 });
  });

  it('la première séance contient les trois muscles à développer, polyarticulaire en tête', () => {
    const first = proposeSession({ state, catalog, history: [], cycleStart: null }, START);
    expect(first.sessionsLeft).toBe(3);
    expect(ids(first).slice(0, 3)).toEqual(['leg_press_45', 'pec_deck', 'cable_lateral_raise']);
  });

  it('sans aucun favori, prend le choix le plus courant du muscle', () => {
    const input = { state: makeState(['biceps']), catalog, history: [], cycleStart: null };
    expect(ids(proposeSession(input, START))).toEqual([EXERCISE_CHOICES.biceps[0]]);
  });

  it('à 3 séances, tous les repères sont atteints dès la première semaine', () => {
    const { history } = play(state, [0, 2, 4], 1);
    for (const muscle of Object.keys(state.muscle_goals) as Muscle[]) {
      expect(reachesMark(state, history, muscle), muscle).toBe(true);
    }
  });

  it('qui vient 2 fois au lieu de 3 retrouve tous ses repères dès la deuxième semaine', () => {
    const { history, proposals } = play(state, [0, 3], 2);
    const second = history.filter((s) => s.seance_date >= at(1, 0));
    expect(proposals[2]!.sessionsLeft).toBe(2);
    for (const muscle of Object.keys(state.muscle_goals) as Muscle[]) {
      expect(reachesMark(state, second, muscle), muscle).toBe(true);
    }
  });

  it('sans muscle suivi, la séance est vide', () => {
    const input = { state: makeState([]), catalog, history: [], cycleStart: null };
    expect(proposeSession(input, START)).toMatchObject({
      exercises: [],
      resting: [],
      marksReached: true,
    });
  });
});

describe('Ce qui manque', () => {
  it('le repère est un minimum : une demi-série manquante en donne 3', () => {
    // 2 × 4 + 3 × 0,5 = 9,5 séries de deltoïdes latéraux pour un repère de 10.
    const state = makeState(['deltos_lateraux'], [], ['cable_lateral_raise']);
    const history = [
      session(at(0, 0), { cable_lateral_raise: 4 }),
      session(at(0, 1), { machine_shoulder_press: 3 }),
      session(at(0, 2), { cable_lateral_raise: 4 }),
    ];
    expect(volume(history, 'deltos_lateraux')).toBe(9.5);
    const proposal = proposeSession({ state, catalog, history, cycleStart: START }, at(0, 4));
    expect(proposal.exercises).toEqual([
      { exercise_id: 'cable_lateral_raise', sets: 3, muscle: 'deltos_lateraux' },
    ]);
  });

  it('repères atteints : séance vide, même très loin de la zone haute', () => {
    const state = makeState(['pectoraux'], [], ['pec_deck']);
    const history = [session(at(0, 0), { pec_deck: 5 }), session(at(0, 2), { pec_deck: 5 })];
    expect(proposeSession({ state, catalog, history, cycleStart: START }, at(0, 4))).toMatchObject({
      exercises: [],
      resting: [],
      marksReached: true,
    });
  });

  it('le travail indirect compte : le tirage vertical suffit aux biceps à entretenir', () => {
    const state = makeState([], ['biceps']);
    const history = [session(at(0, 0), { lat_pulldown: 4, seated_row_machine: 4 })];
    expect(volume(history, 'biceps')).toBe(4);
    const proposal = proposeSession({ state, catalog, history, cycleStart: START }, at(0, 3));
    expect(proposal.marksReached).toBe(true);
  });

  it('chaque semaine repart de zéro, sans report du retard', () => {
    const state = makeState(['pectoraux'], [], ['pec_deck']);
    const late = [session(at(0, 0), { pec_deck: 1 })];
    const full = [session(at(0, 0), { pec_deck: 5 })];
    const [afterLate, afterFull] = [late, full].map((history) =>
      proposeSession({ state, catalog, history, cycleStart: START }, at(1, 0)),
    );
    expect(afterLate).toEqual(afterFull);
    expect(afterLate!.exercises).toHaveLength(1);
  });
});

describe('Séries', () => {
  it('à 3 séances : seulement 3 ou 4 séries par exercice', () => {
    const { proposals } = play(commonState(['pec_deck']), [0, 2, 4], 4);
    const sets = proposals.flatMap((p) => p.exercises.map((e) => e.sets));
    expect(new Set(sets)).toEqual(new Set([3, 4]));
  });

  it('5 séries avec un seul exercice en rotation, deux fois 3 avec deux', () => {
    const days = (favorites: readonly string[]) =>
      play(makeState(['pectoraux'], [], favorites), [0, 3], 1).proposals[0]!.exercises;
    expect(days(['pec_deck'])).toEqual([{ exercise_id: 'pec_deck', sets: 5, muscle: 'pectoraux' }]);
    expect(days(['pec_deck', 'chest_press_machine']).map((e) => e.sets)).toEqual([3, 3]);
  });
});

describe('Exercices d’un même poste', () => {
  const first = (state: FillState) =>
    ids(proposeSession({ state, catalog, history: [], cycleStart: START }, START));

  it('postes : haltères, poulies, barre, Smith et les machines partagées', () => {
    const poste = (id: string) => posteOf(catalog.get(id));
    expect(poste('bench_db')).toBe(poste('db_shrug'));
    expect(poste('cable_lateral_raise')).toBe(poste('face_pull'));
    expect(poste('bb_row')).toBe(poste('squat_bb_high'));
    expect(poste('smith_squat')).toBe(poste('machine_shrug'));
    expect(poste('smith_squat')).not.toBe(poste('squat_bb_high'));
    expect(poste('pec_deck')).toBe(poste('reverse_pec_deck'));
    expect(poste('pullup_assisted')).toBe(poste('dips_assisted'));
    expect(poste('hip_abductor_machine')).toBe(poste('hip_adductor_machine'));
    expect(poste('chest_press_machine')).toBeNull();
    expect(poste('leg_press_45')).toBeNull();
  });

  it('une isolation remonte juste après son poste, devant un polyarticulaire', () => {
    const state = makeState(
      ['deltos_lateraux'],
      ['dos_largeur', 'biceps'],
      ['cable_lateral_raise', 'lat_pulldown', 'cable_curl'],
    );
    expect(first(state)).toEqual(['cable_lateral_raise', 'cable_curl', 'lat_pulldown']);
  });

  it('un polyarticulaire garde sa place', () => {
    // Le squat goblet (haltères) ne remonte pas vers le développé haltères.
    const state = makeState(
      ['pectoraux', 'dos_largeur'],
      ['quadriceps'],
      ['bench_db', 'lat_pulldown', 'goblet_squat'],
    );
    expect(first(state)).toEqual(['bench_db', 'lat_pulldown', 'goblet_squat']);
  });

  it('le gainage reste à la fin, même au même poste', () => {
    const state = makeState(
      ['deltos_lateraux', 'abdos'],
      ['dos_largeur'],
      ['cable_lateral_raise', 'lat_pulldown', 'cable_crunch'],
    );
    expect(first(state)).toEqual(['cable_lateral_raise', 'lat_pulldown', 'cable_crunch']);
  });
});

describe('Ordre, sans priorité choisie', () => {
  it('à développer, puis à entretenir, polyarticulaires d’abord, gainage à la fin', () => {
    const state = makeState(
      ['deltos_lateraux', 'abdos'],
      ['dos_largeur', 'biceps'],
      ['machine_lateral_raise', 'crunch_machine', 'lat_pulldown', 'bicep_curl_machine'],
    );
    const proposal = proposeSession({ state, catalog, history: [], cycleStart: START }, START);
    expect(ids(proposal)).toEqual([
      'machine_lateral_raise',
      'lat_pulldown',
      'bicep_curl_machine',
      'crunch_machine',
    ]);
  });

  it('le rang choisi autrefois ne change rien', () => {
    const state = makeState(
      ['pectoraux', 'deltos_lateraux', 'quadriceps'],
      ['dos_largeur', 'abdos'],
      ['pec_deck', 'cable_lateral_raise', 'leg_press_45'],
    );
    const inverse: FillState = {
      ...state,
      muscle_goals: Object.fromEntries(
        Object.entries(state.muscle_goals).map(([m, g]) => [
          m,
          { ...g, priority_rank: g.priority_rank === 99 ? 99 : 4 - g.priority_rank },
        ]),
      ),
    };
    const history = [session(at(0, 0), { pec_deck: 3, leg_press_45: 3 })];
    for (const day of [0, 2, 4]) {
      const date = at(0, day);
      expect(proposeSession({ state: inverse, catalog, history, cycleStart: START }, date)).toEqual(
        proposeSession({ state, catalog, history, cycleStart: START }, date),
      );
    }
  });
});

describe('Repos', () => {
  it('écarte un muscle travaillé la veille et le signale', () => {
    const state = makeState(['pectoraux', 'quadriceps'], [], ['pec_deck', 'leg_press_45']);
    const history = [session(at(0, 0), { pec_deck: 3 })];
    const input = { state, catalog, history, cycleStart: START };
    const nextDay = proposeSession(input, at(0, 1));
    expect(ids(nextDay)).toEqual(['leg_press_45']);
    expect(nextDay.resting).toEqual(['pectoraux']);
    expect(nextDay.marksReached).toBe(false);
    expect(ids(proposeSession(input, at(0, 2)))).toContain('pec_deck');
  });

  it('une séance vide par repos n’annonce pas des repères atteints', () => {
    const state = makeState(['pectoraux'], [], ['pec_deck']);
    const history = [session(at(0, 0), { pec_deck: 3 })];
    expect(proposeSession({ state, catalog, history, cycleStart: START }, at(0, 1))).toMatchObject({
      exercises: [],
      resting: ['pectoraux'],
      marksReached: false,
    });
  });

  it('vaut aussi entre deux semaines, et pour une seconde séance le même jour', () => {
    const state = makeState(['pectoraux'], [], ['pec_deck']);
    const sunday = [session(at(0, 6), { pec_deck: 3 })];
    const input = { state, catalog, history: sunday, cycleStart: START };
    expect(proposeSession(input, at(1, 0)).resting).toEqual(['pectoraux']);
    expect(proposeSession(input, at(0, 6)).resting).toEqual(['pectoraux']);
  });

  it('le travail indirect de la veille ne compte pas comme une fatigue', () => {
    const state = makeState(['biceps'], [], ['cable_curl']);
    const history = [session(at(0, 0), { lat_pulldown: 4 })];
    const input = { state, catalog, history, cycleStart: START };
    expect(ids(proposeSession(input, at(0, 1)))).toEqual(['cable_curl']);
  });
});

describe('Rotation des exercices', () => {
  const DAYS = [0, 2, 4] as const;
  /** Exercice de pectoraux proposé à chaque séance, quatre semaines de suite. */
  const chestSequence = (
    favorites: readonly string[],
    swapped: readonly number[] = [],
  ): string[] => {
    // Aux séances `swapped`, l'utilisateur fait du développé haltères à la place.
    const { proposals } = play(commonState(favorites), DAYS, 4, (p, i) =>
      swapped.includes(i)
        ? {
            ...p,
            exercises: p.exercises.map((e) =>
              e.muscle === 'pectoraux' ? { ...e, exercise_id: 'bench_db' } : e,
            ),
          }
        : p,
    );
    const chest = proposals.map((p) => p.exercises.filter((e) => e.muscle === 'pectoraux'));
    expect(chest.map((list) => list.length)).toEqual(Array.from({ length: 12 }, () => 1));
    return chest.map(([only]) => only!.exercise_id);
  };

  it('un seul exercice choisi : toujours le même', () => {
    expect(new Set(chestSequence(['pec_deck']))).toEqual(new Set(['pec_deck']));
  });

  it('deux exercices choisis : ils alternent', () => {
    const sequence = chestSequence(['pec_deck', 'chest_press_machine']);
    for (let i = 1; i < sequence.length; i++) {
      expect(sequence[i], `séance ${i + 1}`).not.toBe(sequence[i - 1]);
    }
  });

  it('un exercice essayé une fois n’entre pas en rotation', () => {
    expect(chestSequence(['pec_deck'], [2])).not.toContain('bench_db');
  });

  it(`un exercice fait ${ADOPTION_SESSIONS} fois en 5 semaines y entre, sans chasser le favori`, () => {
    const sequence = chestSequence(['pec_deck'], [2, 4, 6]);
    expect(sequence.slice(0, 7)).not.toContain('bench_db');
    expect(sequence.slice(7)).toContain('bench_db');
    expect(sequence.slice(7)).toContain('pec_deck');
  });

  it('l’exercice fait presque à chaque séance reste le plus proposé', () => {
    // Le moins récent serait toujours la chest press : elle chasserait le pec deck.
    const state = makeState(['pectoraux'], [], ['pec_deck', 'chest_press_machine']);
    const history = Array.from({ length: 15 }, (_, i) =>
      session(at(Math.floor(i / 3), DAYS[i % 3]!), {
        [i % 6 === 1 ? 'chest_press_machine' : 'pec_deck']: 3,
      }),
    );
    const input = { state, catalog, history, cycleStart: START };
    expect(history.at(-1)!.sets[0]!.exercise_id).toBe('pec_deck');
    expect(ids(proposeSession(input, at(5, 0)))[0]).toBe('pec_deck');
  });

  it('un favori abandonné depuis plus de 5 semaines sort, sauf s’il est le seul', () => {
    const old = session('2025-11-01', { pushup: 3 });
    const recent = session(at(0, 0), { pec_deck: 3 });
    const propose = (favorites: readonly string[], history: readonly DoneSession[]) =>
      ids(
        proposeSession(
          { state: makeState(['pectoraux'], [], favorites), catalog, history, cycleStart: START },
          at(0, 3),
        ),
      );
    expect(propose(['pushup', 'pec_deck'], [old, recent])).toEqual(['pec_deck']);
    expect(propose(['pushup'], [old])).toEqual(['pushup']);
  });
});

describe('Rythme et longueur', () => {
  const state = makeState(
    ['pectoraux', 'quadriceps'],
    ['dos_largeur', 'abdos'],
    ['pec_deck', 'leg_press_45'],
  );
  const weekOf = (start: string, days: readonly number[]) =>
    days.map((d) => session(addDaysToKey(start, d), { pec_deck: 1 }));

  it('suit la médiane des semaines actives, sans compter les pauses', () => {
    const history = [
      ...weekOf(at(0, 0), [0, 1, 3, 4]),
      ...weekOf(at(1, 0), [0, 1, 3, 4]),
      // Trois semaines de pause.
      ...weekOf(at(5, 0), [0, 1, 3, 4]),
    ];
    const input = { state, catalog, history, cycleStart: START };
    expect(proposeSession(input, at(6, 0)).sessionsLeft).toBe(4);
  });

  it('une seule semaine passée suffit à remplacer l’estimation', () => {
    expect(estimateWeek(state, catalog).sessions).toBe(2);
    const history = weekOf(at(0, 0), [0, 1, 2, 3, 5]);
    const input = { state, catalog, history, cycleStart: START };
    expect(proposeSession(input, at(1, 0)).sessionsLeft).toBe(5);
  });

  it('ne compte jamais plus de séances que de jours restants', () => {
    const history = weekOf(at(0, 0), [0, 1, 3, 4]);
    const input = { state, catalog, history, cycleStart: START };
    expect(proposeSession(input, at(1, 6)).sessionsLeft).toBe(1);
  });

  it('les jours notés plus tard ne changent pas la séance du jour', () => {
    const base = { state, catalog, history: [], cycleStart: START };
    const propose = (notedDates: readonly string[]) =>
      proposeSession({ ...base, notedDates }, at(0, 0));
    expect(propose([]).sessionsLeft).toBe(2);
    expect(propose([at(0, 2), at(0, 4)])).toEqual(propose([]));
    expect(propose([at(0, 0), at(1, 0)])).toEqual(propose([]));
  });

  it('propose au plus un exercice de plus que d’habitude', () => {
    const big = makeState(MUSCLES);
    const short = { pec_deck: 3, leg_press_45: 3 };
    const history = [at(0, 0), at(0, 2), at(0, 4)].map((date) => session(date, short));
    const input = { state: big, catalog, history, cycleStart: START };
    expect(proposeSession(input, at(1, 0)).exercises).toHaveLength(3);
  });
});

describe('Semaines, dates et données inhabituelles', () => {
  const state = makeState(['pectoraux'], ['abdos'], ['pec_deck']);

  it('sans séance dans le cycle, la semaine commence avec la séance proposée', () => {
    // Quatre semaines à 3 séances : elles donnent le rythme, pas le volume.
    const history = [0, 1, 2, 3].flatMap((week) =>
      [0, 2, 4].map((day) => session(at(week, day), { pec_deck: 4 })),
    );
    const input = { state, catalog, history, cycleStart: null };
    const proposal = proposeSession(input, at(4, 1));
    expect(proposal.sessionsLeft).toBe(3);
    expect(ids(proposal)).toContain('pec_deck');
  });

  it('une séance datée après le jour demandé est ignorée', () => {
    const input = (history: readonly DoneSession[]) => ({
      state,
      catalog,
      history,
      cycleStart: START,
    });
    const future = [session(at(0, 5), { pec_deck: 5 })];
    expect(proposeSession(input(future), at(0, 1))).toEqual(proposeSession(input([]), at(0, 1)));
  });

  it('l’ordre d’enregistrement des séances ne change rien', () => {
    const history = [0, 2, 4, 7, 9].map((d) => session(at(0, d), { pec_deck: 3 }));
    const input = { state, catalog, cycleStart: START };
    expect(proposeSession({ ...input, history: [...history].reverse() }, at(1, 4))).toEqual(
      proposeSession({ ...input, history }, at(1, 4)),
    );
  });

  it('les changements d’heure ne décalent ni la semaine ni le repos', () => {
    // En France, l'heure change le 29 mars et le 25 octobre 2026.
    for (const start of ['2026-03-23', '2026-10-19']) {
      const history = [session(addDaysToKey(start, 6), { pec_deck: 3 })];
      const input = { state, catalog, history, cycleStart: start };
      expect(proposeSession(input, addDaysToKey(start, 7)).resting).toEqual(['pectoraux']);
      // Nouvelle semaine : les 3 séries du dimanche ne comptent plus.
      const tuesday = proposeSession(input, addDaysToKey(start, 8));
      expect(tuesday.resting).toEqual([]);
      expect(ids(tuesday)).toContain('pec_deck');
    }
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('ignore un exercice ou un favori absent du catalogue', () => {
    const history = [session(at(0, 0), { exercice_disparu: 4, pec_deck: 3 })];
    const input = {
      state: makeState(['pectoraux'], [], ['favori_disparu', 'pec_deck']),
      catalog,
      history,
      cycleStart: START,
    };
    expect(ids(proposeSession(input, at(0, 2)))).toEqual(['pec_deck']);
  });

  it('propose un exercice créé par l’utilisateur et le compte', () => {
    const custom: Exercise = { ...catalog.get('pec_deck'), id: 'mon_exercice' };
    const extended = new Catalog([...loadExercises(), custom]);
    const input = {
      state: makeState(['pectoraux'], [], ['mon_exercice']),
      catalog: extended,
      history: [],
      cycleStart: START,
    };
    expect(ids(proposeSession(input, at(0, 0)))).toEqual(['mon_exercice']);
    const history = [0, 2].map((d) => session(at(0, d), { mon_exercice: 5 }));
    expect(proposeSession({ ...input, history }, at(0, 4)).marksReached).toBe(true);
  });
});

describe('Contenu prévisionnel des jours notés', () => {
  const state = makeState(
    ['pectoraux', 'quadriceps', 'deltos_lateraux'],
    ['dos_largeur', 'abdos', 'biceps'],
    ['pec_deck', 'chest_press_machine', 'leg_press_45'],
  );
  const notedDates = [at(0, 4), at(0, 0), at(0, 2)];

  it('suppose chaque séance faite comme prévu avant de calculer la suivante', () => {
    const input = { state, catalog, history: [], cycleStart: START, notedDates };
    const forecast = forecastSessions(input, at(0, 0));
    expect([...forecast.keys()]).toEqual([at(0, 0), at(0, 2), at(0, 4)]);

    const history: DoneSession[] = [];
    for (const [date, expected] of forecast) {
      const real = proposeSession({ ...input, history }, date);
      expect(real, date).toEqual(expected);
      history.push(asDone(date, real));
    }
  });

  it('tient compte du repos entre deux jours notés de suite', () => {
    const input = {
      state,
      catalog,
      history: [],
      cycleStart: null,
      notedDates: [at(0, 1), at(0, 2)],
    };
    const [first, second] = [...forecastSessions(input, at(0, 0)).values()];
    const worked = new Set(ids(first!).flatMap((id) => exercisePrimaires(catalog.get(id))));
    for (const id of ids(second!)) {
      for (const muscle of exercisePrimaires(catalog.get(id))) {
        expect(worked.has(muscle), `${id} (${muscle})`).toBe(false);
      }
    }
  });

  it('ignore les jours passés et les doublons', () => {
    const input = {
      state,
      catalog,
      history: [],
      cycleStart: START,
      notedDates: [at(0, 0), at(0, 2), at(0, 2)],
    };
    expect([...forecastSessions(input, at(0, 1)).keys()]).toEqual([at(0, 2)]);
    expect(forecastSessions({ ...input, notedDates: [] }, at(0, 1)).size).toBe(0);
  });
});

describe('Invariants, sur des profils et des historiques variés', () => {
  it('tiennent pour toutes les séances proposées', () => {
    // Suite pseudo-aléatoire fixe : un échec se reproduit toujours.
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const all = catalog.all().map((e) => e.id);
    let checked = 0;

    for (let profile = 0; profile < 25; profile++) {
      const develop = MUSCLES.filter(() => random() < 0.25);
      const maintain = MUSCLES.filter((m) => !develop.includes(m) && random() < 0.4);
      const favorites = all.filter(() => random() < 0.15);
      const state = makeState(develop, maintain, favorites);
      const tracked: readonly Muscle[] = [...develop, ...maintain];
      const history: DoneSession[] = [];

      for (let day = 0; day < 42; day++) {
        if (random() > 0.5) continue;
        const date = at(0, day);
        const input: FillInput = { state, catalog, history, cycleStart: START };
        const before = JSON.stringify({ state, history });
        const proposal = proposeSession(input, date);

        // Même entrée, même séance ; rien n'est modifié.
        expect(proposeSession(input, date)).toEqual(proposal);
        expect(JSON.stringify({ state, history })).toBe(before);

        // Aucun exercice en double, 3 à 5 séries chacun, 5 ou 6 au plus par muscle.
        expect(new Set(ids(proposal)).size).toBe(proposal.exercises.length);
        for (const muscle of tracked) {
          const own = proposal.exercises.filter((e) => e.muscle === muscle);
          const total = own.reduce((sum, e) => sum + e.sets, 0);
          const max = own.length > 1 ? MAX_SETS_PER_MUSCLE : MAX_SETS_ONE_EXERCISE;
          expect(total).toBeLessThanOrEqual(max);
          for (const { sets } of own) expect(sets).toBeGreaterThanOrEqual(REFERENCE_SETS);
        }

        const yesterday = new Set(
          history
            .filter((s) => s.seance_date === addDaysToKey(date, -1))
            .flatMap((s) => s.sets)
            .flatMap((s) => exercisePrimaires(catalog.get(s.exercise_id))),
        );
        const weekStart = at(Math.floor(day / 7), 0);
        const week = history.filter((s) => s.seance_date >= weekStart);
        const windowStart = addDaysToKey(date, -ROTATION_WINDOW_DAYS);
        const recent = history.filter((s) => s.seance_date >= windowStart);
        for (const { exercise_id, muscle } of proposal.exercises) {
          const exercise = catalog.get(exercise_id);
          const primaries = exercisePrimaires(exercise);
          expect(primaries).toContain(muscle);
          // Jamais un muscle principal travaillé la veille.
          expect(primaries.some((m) => yesterday.has(m))).toBe(false);
          // Jamais pour un muscle déjà au repère.
          expect(tracked).toContain(muscle);
          expect(reachesMark(state, week, muscle)).toBe(false);
          // Ni favori ni adopté : seulement si le muscle n'a pas de favori.
          const times = recent.filter((s) =>
            s.sets.some((set) => set.exercise_id === exercise_id),
          ).length;
          if (!favorites.includes(exercise_id) && times < ADOPTION_SESSIONS) {
            const favoriteForMuscle = catalog
              .for_muscle_primary(muscle)
              .some((e) => favorites.includes(e.id));
            expect(favoriteForMuscle, `${exercise_id} pour ${muscle}`).toBe(false);
          }
        }
        if (tracked.every((muscle) => reachesMark(state, week, muscle))) {
          expect(proposal).toMatchObject({ exercises: [], marksReached: true });
        }
        checked += 1;

        // L'utilisateur saute parfois un exercice, ou en ajoute un.
        const kept = proposal.exercises.filter(() => random() > 0.2);
        const done = Object.fromEntries(kept.map((e) => [e.exercise_id, e.sets]));
        if (random() < 0.4) done[all[Math.floor(random() * all.length)]!] = 3;
        history.push(session(date, done));
      }
    }
    expect(checked).toBeGreaterThan(400);
  });
});
