/**
 * Progression de force sur un cycle (dump du 30 novembre, bloc C).
 */

import { describe, expect, it } from 'vitest';

import { Catalog } from '@/engine/catalog';
import {
  cycleForceChanges,
  muscleForceChanges,
  type PlafondSnapshot,
} from '@/engine/cycle-progress';
import { forceTrend } from '@/engine/feedback';
import type { SessionFeedback } from '@/engine/models';

const catalog = new Catalog();

const snap = (
  date: string,
  cycle_index: number,
  e1rm: number,
  exercise_id = 'bench_bb',
): PlafondSnapshot => ({ date, exercise_id, e1rm, cycle_index });

const session = (
  date: string,
  cycle_index: number,
  sets: Array<[exercise: string, load: number, reps: number, rpe?: number]>,
): SessionFeedback => ({
  seance_date: date,
  week_in_cycle: 1,
  cycle_index,
  rpe_target: 9,
  label: 'A',
  sets: sets.map(([exercise_id, load_kg, reps_done, rpe_perceived = 9]) => ({
    exercise_id,
    load_kg,
    reps_done,
    rpe_perceived,
  })),
});

const changes = (
  cycleIndex: number,
  snapshots: PlafondSnapshot[],
  sessions: SessionFeedback[] = [],
) => cycleForceChanges({ cycleIndex, snapshots, sessions, catalog, bodyweightKg: 75 });

describe('cycleForceChanges', () => {
  it('compare le Plafond de fin au dernier Plafond d’avant le cycle', () => {
    const out = changes(
      2,
      [snap('2026-05-01', 1, 100), snap('2026-05-20', 1, 102), snap('2026-06-05', 2, 103), snap('2026-06-20', 2, 108)],
      [session('2026-06-20', 2, [['bench_bb', 100, 5]])],
    );
    expect(out['bench_bb']!.kg).toBeCloseTo(6, 9);
    // À 100 kg en polyarticulaire, une rep vaut 3,33 kg de Plafond.
    expect(out['bench_bb']!.reps).toBeCloseTo(6 / 3.33, 3);
  });

  it('une première série très au-dessus du Plafond ne change pas le départ', () => {
    // Cas réel (pec deck inversé) : Plafond 72,5 → 82,0, première série seule à 88,2.
    const snapshots = [
      snap('2026-10-13', 3, 72.5, 'reverse_pec_deck'),
      snap('2026-10-28', 4, 76.9, 'reverse_pec_deck'),
      snap('2026-11-06', 4, 82.0, 'reverse_pec_deck'),
    ];
    const sessions = [
      session('2026-10-28', 4, [
        ['reverse_pec_deck', 45, 15],
        ['reverse_pec_deck', 45, 15, 10],
        ['reverse_pec_deck', 52, 11, 9.5],
      ]),
      session('2026-11-06', 4, [['reverse_pec_deck', 45, 14]]),
    ];
    const out = changes(4, snapshots, sessions)['reverse_pec_deck']!;
    expect(out.kg).toBeCloseTo(9.5, 9);
    expect(forceTrend(out.reps)).toBe('up');
  });

  it('les gains des cycles s’additionnent exactement', () => {
    const snapshots = [100, 97.3, 104.1, 103.2, 109.9, 108.4].map((e1rm, i) =>
      snap(`2026-0${i + 1}-01`, 1 + Math.floor(i / 2), e1rm),
    );
    const total = [1, 2, 3].reduce((sum, c) => sum + changes(c, snapshots)['bench_bb']!.kg, 0);
    expect(total).toBeCloseTo(108.4 - 100, 9);
  });

  it('exercice nouveau : depuis sa première mesure, et rien avec une seule mesure', () => {
    expect(changes(2, [snap('2026-06-05', 2, 80)])).toEqual({});
    expect(
      changes(2, [snap('2026-06-05', 2, 80), snap('2026-06-12', 2, 82)])['bench_bb']!.kg,
    ).toBeCloseTo(2, 9);
    // Déjà mesuré avant : une seule mesure dans le cycle suffit.
    expect(
      changes(2, [snap('2026-05-01', 1, 80), snap('2026-06-12', 2, 83)])['bench_bb']!.kg,
    ).toBeCloseTo(3, 9);
  });

  it('un cycle passé ne dépend pas des suivants, et un exercice non mesuré n’y figure pas', () => {
    const first = [snap('2026-05-01', 1, 80), snap('2026-05-10', 1, 84)];
    const firstSessions = [session('2026-05-10', 1, [['bench_bb', 70, 5]])];
    const later = [...first, snap('2026-06-12', 2, 120)];
    const laterSessions = [...firstSessions, session('2026-06-12', 2, [['bench_bb', 110, 5]])];
    expect(changes(1, later, laterSessions)).toEqual(changes(1, first, firstSessions));
    expect(changes(3, later, laterSessions)).toEqual({});
  });

  it('deux cycles qui se touchent le même jour : chaque mesure reste dans le sien', () => {
    const snapshots = [snap('2026-06-01', 2, 90), snap('2026-06-01', 1, 85), snap('2026-05-01', 1, 80)];
    expect(changes(1, snapshots)['bench_bb']!.kg).toBeCloseTo(5, 9);
    expect(changes(2, snapshots)['bench_bb']!.kg).toBeCloseTo(5, 9);
  });

  it('sans séance mesurée (Plafonds saisis à la main) : des kg, mais pas de reps', () => {
    const out = changes(1, [snap('2026-05-01', 1, 80), snap('2026-05-10', 1, 100)]);
    expect(out['bench_bb']).toEqual({ kg: 20, reps: null });
    expect(forceTrend(out['bench_bb']!.reps)).toBe('flat');
  });

  it('ignore un exercice absent du catalogue', () => {
    expect(changes(1, [snap('2026-05-01', 1, 10, 'disparu'), snap('2026-05-09', 1, 12, 'disparu')])).toEqual({});
  });
});

describe('muscleForceChanges', () => {
  it('fait la moyenne en reps : les kg ne comptent pas', () => {
    const out = muscleForceChanges(
      { bench_bb: { kg: 40, reps: 2 }, bench_db: { kg: -1, reps: -1 } },
      catalog,
    );
    expect(out['pectoraux']).toBeCloseTo(0.5, 9);
  });

  it('ignore un exercice sans reps ou absent du catalogue', () => {
    expect(
      muscleForceChanges({ bench_bb: { kg: 4, reps: null }, disparu: { kg: 9, reps: 3 } }, catalog),
    ).toEqual({});
  });
});

describe('forceTrend', () => {
  it('hausse dès une demi-rep, baisse à partir d’une rep, stable entre les deux', () => {
    expect([0.5, 0.49, 0, -0.99, -1].map(forceTrend)).toEqual(['up', 'flat', 'flat', 'flat', 'down']);
    expect(forceTrend(null)).toBe('flat');
  });
});
