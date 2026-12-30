/** Le bilan d'une séance, relu à sa date (`src/lib/session-report.ts`). */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import { startUser } from '@/engine/engine';
import { forceTrend } from '@/engine/feedback';
import type { SessionFeedback, SetFeedback } from '@/engine/models';
import { sessionReport, type ReportSources } from '@/lib/session-report';
import { developGoals } from '@/test-utils/fixtures';
import { profile } from '../engine/_helpers';

const catalog = new Catalog();
const state = startUser(profile(), catalog, { muscleGoals: developGoals(['pectoraux']) });

type Set = [exercise: string, reps: number, load: number, rpe?: number];
const session = (seance_date: string, ...sets: Set[]): SessionFeedback => ({
  seance_date,
  week_in_cycle: 1,
  cycle_index: 1,
  rpe_target: 8,
  label: '',
  sets: sets.map(
    ([exercise_id, reps_done, load_kg, rpe_perceived = 8]): SetFeedback => ({
      exercise_id,
      reps_done,
      load_kg,
      rpe_perceived,
    }),
  ),
});
const sources = (
  feedbacks: SessionFeedback[],
  snapshots: [date: string, exercise: string, e1rm: number][] = [],
): ReportSources => ({
  state,
  catalog,
  feedbacks,
  snapshots: snapshots.map(([date, exercise_id, e1rm]) => ({ date, exercise_id, e1rm })),
});

describe('sessionReport', () => {
  it('rien ce jour-là : pas de bilan', () => {
    expect(sessionReport(sources([session('2026-12-01', ['bench_bb', 8, 60])]), '2026-12-02')).toBeNull();
  });

  it('les exercices faits, dans l’ordre, avec leurs reps et leurs charges', () => {
    const report = sessionReport(
      sources([
        session('2026-12-01', ['bench_bb', 10, 60], ['bench_bb', 8, 62.5], ['pullup', 12, 0]),
      ]),
      '2026-12-01',
    )!;
    expect(report.setsCount).toBe(3);
    expect(report.exercises).toEqual([
      { exerciseId: 'bench_bb', sets: 2, reps: { min: 8, max: 10 }, loadKg: { min: 60, max: 62.5 } },
      { exerciseId: 'pullup', sets: 1, reps: { min: 12, max: 12 }, loadKg: { min: 0, max: 0 } },
    ]);
  });

  it('volume des 7 jours qui finissent ce jour-là, sans les séances suivantes', () => {
    const bench: Set = ['bench_bb', 8, 60];
    const src = sources([
      session('2026-11-24', bench, bench, bench, bench), // 7 jours avant : sorti
      session('2026-11-25', bench, bench, bench),
      session('2026-12-01', bench, bench),
      session('2026-12-03', bench),
    ]);
    const { muscleVolume } = sessionReport(src, '2026-12-01')!;
    expect(muscleVolume[0]).toMatchObject({
      muscle: 'pectoraux',
      sessionSets: 2,
      total: 5,
      mark: 10,
      status: 'sous_repere',
      helped: false,
    });
    expect(muscleVolume.find((m) => m.muscle === 'triceps')).toMatchObject({
      sessionSets: 1,
      total: 2.5,
      mark: null,
      helped: true,
    });
  });

  it('Plafonds : celui du jour contre le précédent, même relu plus tard', () => {
    const src = sources(
      [
        session('2026-12-01', ['bench_bb', 8, 60], ['pullup', 8, 0], ['pec_deck', 15, 20]),
        session('2026-12-08', ['bench_bb', 8, 65]),
      ],
      [
        ['2026-11-20', 'bench_bb', 78],
        ['2026-11-25', 'bench_bb', 80],
        ['2026-12-01', 'bench_bb', 82],
        ['2026-12-01', 'pullup', 95],
        ['2026-12-08', 'bench_bb', 90],
      ],
    );
    const { plafondChanges } = sessionReport(src, '2026-12-01')!;
    // La première mesure en tête ; le pec deck, trop facile, n'a rien mesuré.
    expect(plafondChanges.map((c) => [c.exerciseId, c.oldE, c.newE])).toEqual([
      ['pullup', null, 95],
      ['bench_bb', 80, 82],
    ]);
    expect(plafondChanges[0]!.gainReps).toBeNull();
  });

  it('tendance : la mesure avant lissage contre le Plafond d’avant, en reps', () => {
    // 5 reps à 100 kg et 2 en réserve : mesure de 100 × (1 + 0,0333 × 7).
    // Une rep y vaut 3,33 kg de Plafond.
    const measured = 100 * (1 + 0.0333 * 7);
    const gainFrom = (gain: number) =>
      sessionReport(
        sources(
          [session('2026-12-01', ['bench_bb', 5, 100])],
          [
            ['2026-11-25', 'bench_bb', measured - gain * 3.33],
            ['2026-12-01', 'bench_bb', measured],
          ],
        ),
        '2026-12-01',
      )!.plafondChanges[0]!.gainReps;
    expect(gainFrom(1)).toBeCloseTo(1, 6);
    expect([0.6, 0.4, -0.9, -1.1].map((g) => forceTrend(gainFrom(g)))).toEqual([
      'up',
      'flat',
      'flat',
      'down',
    ]);
  });
});
