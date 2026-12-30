/**
 * La règle qui compose la séance du jour (recherche/22, §3).
 *
 * D'abord la traduction : sur des milliers de situations tirées au sort, le code
 * de l'app donne les mêmes séances que le fichier de référence. Ensuite les cas
 * que l'utilisateur rencontrera.
 */

import { describe, expect, it } from 'vitest';

import { EXERCISE_CHOICES } from '@/data/exercise-choices';
import { Catalog } from '@/engine/catalog';
import { daysBetween } from '@/engine/cycle-week';
import { ExType, exercisePrimaires, MUSCLES, type Muscle } from '@/engine/models';
import { sessionMinutes } from '@/engine/session-duration';
import { targetsOf } from '@/engine/session-order';
import {
  composeSession,
  MAX_EXTRAS,
  MAX_SETS,
  MIN_SETS,
  setsFor,
  TIRED_SETS,
  usualMinutes,
  type ComposedSession,
  type GoalsDecision,
  type PastSession,
  type RuleState,
} from '@/engine/session-rule';
import { asDone, day, follow, FULL_BODY, ruleState, START, totalSets, weekly } from './_rule-helpers';
import { proposer } from './reference/algo_simplifie.cjs';

const catalog = new Catalog();

const compose = (
  state: RuleState,
  history: readonly PastSession[],
  n: number,
  minutes = 60,
  decision: GoalsDecision | null = null,
) => composeSession({ state, catalog, history, decision }, day(n), minutes);

const ids = (session: ComposedSession) => session.exercises.map((x) => x.exercise_id);

/** Tirage reproductible. */
function lottery(seed: number) {
  let g = seed;
  const next = () => (g = (g * 1103515245 + 12345) % 2147483648) / 2147483648;
  const int = (n: number) => Math.floor(next() * n);
  return { chance: (p: number) => next() < p, int, pick: <T>(list: readonly T[]) => list[int(list.length)]! };
}

const REFERENCE_CATALOG = Object.fromEntries(
  catalog.all().map((x) => [
    x.id,
    { muscles: x.muscles, poly: x.type === ExType.COMPOUND, repos_s: x.repos_s, charge: x.charge },
  ]),
);

/** La même situation, donnée au fichier de référence. */
function reference(state: RuleState, history: readonly PastSession[], date: string, minutes: number) {
  const targets = targetsOf(state);
  const favorites = state.favorite_exercise_ids ?? [];
  const trains = (id: string, muscle: string) => (catalog.get(id).muscles[muscle] ?? 0) >= 1;
  const recent = history
    .filter((s) => s.done.length > 0)
    .slice(-6)
    .flatMap((s) => s.done.map((x) => x.exercise_id));
  // Seul écart voulu : un muscle sans aucun exercice reçoit le choix courant de
  // l'app, alors que la référence en cherche un dans le catalogue.
  const choices = (muscle: Muscle) =>
    [...favorites, ...recent].some((id) => trains(id, muscle))
      ? favorites
      : EXERCISE_CHOICES[muscle].slice(0, 1);
  return proposer({
    jour: daysBetween(START, date),
    catalogue: REFERENCE_CATALOG,
    objectifs: Object.fromEntries(targets.map((t) => [t.muscle, t.develop ? 'D' : 'E'])),
    reperes: Object.fromEntries(targets.map((t) => [t.muscle, t.mark])),
    choix: Object.fromEntries(targets.map((t) => [t.muscle, choices(t.muscle)])),
    reponses: { minutes: 60 },
    minutesAujourdhui: minutes,
    historique: history.map((s) => ({
      jour: daysBetween(START, s.date),
      propose: s.proposed.map((ex) => ({ ex, s: 3 })),
      fait: s.done.map((x) => ({ ex: x.exercise_id, s: x.sets })),
    })),
  });
}

describe('Fidélité à la règle de référence', () => {
  it('mêmes séances sur des historiques tirés au sort, et les garanties tiennent', () => {
    const { chance, int, pick } = lottery(7);
    const all = catalog.all().map((x) => x.id);
    const byId = (list: readonly { id: string; sets: number }[]) =>
      [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
    let compared = 0;

    for (let person = 0; person < 120; person++) {
      const chosen = MUSCLES.filter(() => chance(0.5));
      if (chosen.length === 0) continue;
      const develop = chosen.filter(() => chance(0.5));
      const state = ruleState(
        develop,
        chosen.filter((m) => !develop.includes(m)),
        all.filter(() => chance(0.12)),
      );
      const history: PastSession[] = [];
      let n = 0;
      for (let i = 0; i < 30; i++) {
        n += chance(0.05) ? 20 + int(60) : chance(0.25) ? 1 : 2 + int(4);
        const minutes = pick([20, 30, 45, 60, 75, 90]);
        const before = JSON.stringify(history);
        const session = compose(state, history, n, minutes);
        const expected = reference(state, history, day(n), minutes);

        expect(byId(session.exercises.map((x) => ({ id: x.exercise_id, sets: x.sets })))).toEqual(
          byId(expected.liste.map((x) => ({ id: x.ex, sets: x.s }))),
        );
        expect(session.extras).toEqual(expected.suite);
        compared++;

        // Garanties
        expect(JSON.stringify(history)).toBe(before);
        expect(session.extras.length).toBeLessThanOrEqual(MAX_EXTRAS);
        const shown = [...ids(session), ...session.extras];
        expect(new Set(shown).size).toBe(shown.length);
        expect(sessionMinutes(session.exercises, catalog)).toBeLessThanOrEqual(minutes);
        const yesterday = history
          .filter((s) => daysBetween(s.date, day(n)) <= 1)
          .flatMap((s) => s.done);
        for (const { exercise_id, sets, muscle } of session.exercises) {
          expect(sets).toBeGreaterThanOrEqual(MIN_SETS);
          expect(sets).toBeLessThanOrEqual(MAX_SETS);
          expect(catalog.get(exercise_id).muscles[muscle]).toBeGreaterThanOrEqual(1);
          for (const m of exercisePrimaires(catalog.get(exercise_id))) {
            expect(setsFor(m, yesterday, catalog)).toBeLessThan(TIRED_SETS);
          }
        }

        // Ce que la personne fait vraiment : elle saute, écourte, ajoute.
        const done = session.exercises
          .filter(() => chance(0.85))
          .map((x) => ({ exercise_id: x.exercise_id, sets: chance(0.15) ? 1 : x.sets }));
        const extra = pick(all);
        if (chance(0.2) && !shown.includes(extra)) done.push({ exercise_id: extra, sets: 1 + int(5) });
        history.push({ date: day(n), proposed: chance(0.9) ? ids(session) : [], done, minutes });
      }
    }
    expect(compared).toBeGreaterThan(3000);
  });

  it('le temps prérempli est celui de la référence', () => {
    const { pick } = lottery(3);
    const history: PastSession[] = [];
    for (let n = 0; n < 30; n += 2) {
      const expected = proposer({
        jour: n,
        catalogue: REFERENCE_CATALOG,
        objectifs: { pectoraux: 'D' },
        reperes: { pectoraux: 10 },
        choix: { pectoraux: ['chest_press_machine'] },
        reponses: { minutes: 45 },
        minutesAujourdhui: null,
        historique: history.map((s) => ({
          jour: daysBetween(START, s.date),
          propose: [],
          fait: s.done.map((x) => ({ ex: x.exercise_id, s: x.sets })),
          minutes: s.minutes!,
        })),
      });
      expect(usualMinutes(history, () => 45)).toBe(expected.minutes);
      history.push({
        date: day(n),
        proposed: [],
        done: [{ exercise_id: 'bench_db', sets: 3 }],
        minutes: pick([30, 45, 60, 75, 90]),
      });
    }
  });
});

describe('Temps prérempli', () => {
  const answered = (...minutes: (number | null)[]): PastSession[] =>
    minutes.map((m, i) => ({
      date: day(i * 2),
      proposed: [],
      done: [{ exercise_id: 'bench_db', sets: 3 }],
      minutes: m,
    }));

  it('au départ, la durée de l’estimation ; une heure sans estimation', () => {
    expect(usualMinutes([], () => 45)).toBe(45);
    expect(usualMinutes([], () => null)).toBe(60);
  });

  it('une séance courte ne change rien, trois si', () => {
    expect(usualMinutes(answered(60, 60, 30), () => 60)).toBe(60);
    expect(usualMinutes(answered(60, 60, 30, 30, 30), () => 60)).toBe(30);
  });

  it('une ancienne séance, sans temps annoncé, compte comme l’estimation', () => {
    expect(usualMinutes(answered(null, null, null, null, 90), () => 45)).toBe(45);
  });
});

describe('Rythme habituel, sélection full-body', () => {
  /** Séries par semaine une fois le rythme installé. */
  const perWeek = (days: readonly number[], minutes: number) => {
    const settled = follow(FULL_BODY, catalog, weekly(days, 10), { minutes }).filter(
      (s) => s.date >= day(14),
    );
    return Object.fromEntries(
      targetsOf(FULL_BODY).map(({ muscle }) => [
        muscle,
        Math.round(totalSets(settled, muscle, catalog) / 8),
      ]),
    );
  };

  it('3 séances de 60 min : 12, 12 et 11 séries à développer', () => {
    const sets = perWeek([0, 2, 4], 60);
    expect(sets).toMatchObject({ pectoraux: 12, dos_largeur: 12, quadriceps: 11 });
    for (const m of ['ischios', 'deltos_lateraux', 'deltos_posterieurs', 'abdos']) {
      expect(sets[m]).toBeGreaterThanOrEqual(3);
    }
  });

  it('4 séances de 45 min : 11, 11 et 10', () => {
    const sets = perWeek([0, 1, 3, 5], 45);
    expect(sets).toMatchObject({ pectoraux: 11, dos_largeur: 11, quadriceps: 10 });
  });
});

describe('Cas limites', () => {
  const usual = follow(FULL_BODY, catalog, [0, 2, 4, 7, 9, 11, 14, 16, 18]);

  it('première séance : les muscles à développer d’abord, le gainage à la fin', () => {
    const { exercises } = compose(FULL_BODY, [], 0);
    expect(exercises.slice(0, 3).map((x) => x.muscle)).toEqual([
      'pectoraux',
      'dos_largeur',
      'quadriceps',
    ]);
    const core = exercises.findIndex((x) => x.muscle === 'abdos');
    if (core !== -1) expect(core).toBe(exercises.length - 1);
  });

  it('30 minutes aujourd’hui : la séance tient, et la suivante est normale', () => {
    const short = compose(FULL_BODY, usual, 21, 30);
    expect(short.exercises.length).toBeGreaterThan(0);
    expect(sessionMinutes(short.exercises, catalog)).toBeLessThanOrEqual(30);
    const next = compose(FULL_BODY, [...usual, asDone(short, day(21), 30)], 23);
    expect(sessionMinutes(next.exercises, catalog)).toBeGreaterThan(45);
  });

  it('après deux mois sans venir : une séance pleine, rien de spécial', () => {
    const { exercises } = compose(FULL_BODY, usual, 80);
    expect(sessionMinutes(exercises, catalog)).toBeGreaterThan(45);
  });

  it('un seul muscle : rien le lendemain, et on sait pourquoi', () => {
    const state = ruleState(['pectoraux'], [], ['chest_press_machine']);
    const history = follow(state, catalog, [0]);
    const tomorrow = compose(state, history, 1);
    expect(tomorrow.exercises).toEqual([]);
    expect(tomorrow.extras).toEqual([]);
    expect(tomorrow.resting).toEqual(['pectoraux']);
    expect(ids(compose(state, history, 2))).toEqual(['chest_press_machine']);
  });

  it('les 17 muscles : aucun ne reste plus de deux semaines sans rien', () => {
    const develop: Muscle[] = ['pectoraux', 'dos_largeur', 'quadriceps', 'fessiers', 'deltos_lateraux'];
    const state = ruleState(
      develop,
      MUSCLES.filter((m) => !develop.includes(m)),
    );
    const history = follow(state, catalog, weekly([0, 2, 4], 12));
    for (const muscle of MUSCLES) {
      const worked = history.filter((s) => totalSets([s], muscle, catalog) >= 1).map((s) => s.date);
      const gaps = [START, ...worked].map((d, i, l) => (i === 0 ? 0 : daysBetween(l[i - 1]!, d)));
      expect(Math.max(...gaps), muscle).toBeLessThanOrEqual(14);
    }
  });

  it('nouveaux objectifs : appliqués dès la séance suivante', () => {
    const state = ruleState(['fessiers', 'dos_epaisseur'], ['pectoraux', 'abdos']);
    const muscles = compose(state, usual, 21).exercises.map((x) => x.muscle);
    expect(muscles).toEqual(expect.arrayContaining(['fessiers', 'dos_epaisseur']));
    expect(muscles).not.toContain('quadriceps');
  });

  it('aucun exercice choisi : le plus courant de chaque muscle', () => {
    const state = ruleState(['quadriceps'], ['ischios']);
    expect(ids(compose(state, [], 0)).sort()).toEqual(['leg_curl_seated', 'leg_press_45']);
  });

  it('un passé sans propositions, avec un exercice disparu du catalogue', () => {
    const history = [0, 2, 5, 7].map((n) => ({
      date: day(n),
      proposed: [],
      done: [
        { exercise_id: 'bench_bb', sets: 5 },
        { exercise_id: 'disparu', sets: 3 },
      ],
      minutes: null,
    }));
    const { exercises } = compose(FULL_BODY, history, 9);
    expect(exercises.map((x) => x.muscle)).toEqual(
      expect.arrayContaining(['dos_largeur', 'quadriceps']),
    );
  });

  it('une séance datée après ce jour est ignorée', () => {
    const future = { ...usual[0]!, date: day(30) };
    expect(compose(FULL_BODY, [...usual, future], 21)).toEqual(compose(FULL_BODY, usual, 21));
  });

  it('un exercice remplacé reste possible la fois suivante, avec le choix d’origine', () => {
    const state = ruleState(['quadriceps'], [], ['leg_press_45']);
    const history: PastSession[] = [
      {
        date: day(0),
        proposed: ['leg_press_45'],
        done: [{ exercise_id: 'hack_squat_machine', sets: 3 }],
        minutes: 60,
      },
    ];
    expect(ids(compose(state, history, 3)).sort()).toEqual(['hack_squat_machine', 'leg_press_45']);
  });
});

describe('Exercice toujours sauté', () => {
  const skipping = (sessions: number) =>
    follow(FULL_BODY, catalog, weekly([0, 2, 4], 8).slice(0, sessions), { skip: ['crunch_floor'] });
  /** La première séance où les abdos ne sont plus proposés d'office. */
  const history = [...Array(24).keys()]
    .map(skipping)
    .find((h) => h.filter((s) => s.proposed.includes('crunch_floor')).length === 3)!;
  const next = daysBetween(START, history.at(-1)!.date) + 3;

  it('proposé trois fois sans être fait : il devient facultatif', () => {
    const session = compose(FULL_BODY, history, next);
    expect(ids(session)).not.toContain('crunch_floor');
    expect(session.extras).toContain('crunch_floor');
  });

  it('fait une seule fois, il est proposé à nouveau', () => {
    const last = history.at(-1)!;
    const again = [
      ...history.slice(0, -1),
      { ...last, done: [...last.done, { exercise_id: 'crunch_floor', sets: 2 }] },
    ];
    const later = [...Array(5).keys()].map((i) => ids(compose(FULL_BODY, again, next + i * 2)));
    expect(later.some((list) => list.includes('crunch_floor'))).toBe(true);
  });

  it('après « Garder », les refus précédents ne comptent plus', () => {
    const kept = { date: history.at(-1)!.date, kept: true };
    expect(ids(compose(FULL_BODY, history, next, 60, kept))).toContain('crunch_floor');
  });

  it('encore sauté après « Garder » : toujours proposé pendant 56 jours, puis facultatif', () => {
    const kept = { date: day(28), kept: true };
    const proposals = follow(FULL_BODY, catalog, weekly([0, 2, 4], 10, 4), {
      history,
      skip: ['crunch_floor'],
      decision: kept,
    }).filter((s) => s.date > kept.date);
    const proposed = (from: number, to: number) =>
      proposals.filter(
        (s) => s.date >= day(from) && s.date < day(to) && s.proposed.includes('crunch_floor'),
      ).length;
    expect(proposed(56, 84)).toBeGreaterThan(5);
    expect(proposed(84, 98)).toBe(0);
  });
});
