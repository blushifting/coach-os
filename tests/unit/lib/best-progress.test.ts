/** La tuile « Meilleur progrès » (recherche/22, §2). */

import { describe, expect, it } from 'vitest';

import { Catalog } from '@/engine/catalog';
import { addDaysToKey } from '@/engine/cycle-week';
import { bestProgress } from '@/lib/best-progress';

const catalog = new Catalog();
const TODAY = '2026-06-30';
/** Mesures `[jours avant aujourd'hui, Plafond]`. */
const measures = (exercise_id: string, ...list: [number, number][]) =>
  list.map(([ago, e1rm]) => ({ exercise_id, e1rm, date: addDaysToKey(TODAY, -ago) }));

describe('bestProgress', () => {
  it('compare à la dernière mesure d’avant les 30 jours, et garde le meilleur', () => {
    const snapshots = [
      ...measures('bench_db', [60, 40], [45, 50], [20, 52], [2, 55]),
      ...measures('lat_pulldown', [60, 60], [45, 60], [20, 62], [2, 63]),
    ];
    const best = bestProgress(snapshots, catalog, TODAY)!;
    expect(best).toMatchObject({ exercise_id: 'bench_db', days: 30 });
    expect(best.percent).toBeCloseTo(10);
  });

  it('sans mesure avant, part de la deuxième : la première est souvent fausse', () => {
    const snapshots = measures('bench_db', [20, 20], [15, 50], [8, 52], [1, 55]);
    expect(bestProgress(snapshots, catalog, TODAY)!.percent).toBeCloseTo(10);
  });

  it('il faut quatre séances mesurées ; deux mesures le même jour n’en font qu’une', () => {
    const three = measures('bench_db', [20, 40], [10, 50], [1, 55]);
    expect(bestProgress(three, catalog, TODAY)).toBeNull();
    expect(bestProgress([...three, ...measures('bench_db', [1, 60])], catalog, TODAY)).toBeNull();
  });

  it('rien n’a monté en 30 jours : 90 jours, puis depuis le début', () => {
    const plateau = measures('bench_db', [80, 50], [70, 50], [40, 60], [1, 60]);
    expect(bestProgress(plateau, catalog, TODAY)).toMatchObject({ days: 90 });
    const old = measures('bench_db', [300, 40], [290, 50], [100, 60], [1, 60]);
    expect(bestProgress(old, catalog, TODAY)).toMatchObject({ days: null });
  });

  it('un exercice arrêté depuis plus de 30 jours ne compte plus sur 30 jours', () => {
    const stopped = measures('bench_db', [80, 40], [70, 45], [60, 50], [40, 55]);
    expect(bestProgress(stopped, catalog, TODAY)).toMatchObject({ days: 90 });
  });

  it('jamais une baisse, ni une hausse de moins de 1 %', () => {
    const down = measures('bench_db', [60, 60], [45, 60], [20, 58], [1, 57]);
    const flat = measures('lat_pulldown', [60, 60], [45, 60], [20, 60], [1, 60.5]);
    expect(bestProgress([...down, ...flat], catalog, TODAY)).toBeNull();
  });

  it('ignore un exercice disparu du catalogue', () => {
    const gone = measures('disparu', [60, 10], [45, 20], [20, 30], [1, 40]);
    expect(bestProgress(gone, catalog, TODAY)).toBeNull();
  });
});
