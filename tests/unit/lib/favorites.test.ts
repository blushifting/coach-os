/** Tests purs de `src/lib/favorites.ts`. */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import { favoritesFirst, searchExercises } from '@/lib/favorites';

const all = new Catalog().all();

describe('searchExercises', () => {
  it('range par matériel, puis par nom', () => {
    const some = [
      'pushup',
      'bench_bb',
      'cable_rear_delt_fly',
      'calf_seated_machine',
      'rdl_db',
      'rdl_bb',
    ];
    const list = all.filter((e) => some.includes(e.id));
    expect(searchExercises(list, '', new Set()).map((e) => e.id)).toEqual([
      'calf_seated_machine',
      'cable_rear_delt_fly',
      'bench_bb',
      'rdl_bb',
      'rdl_db',
      'pushup',
    ]);
  });

  it('un nom traduit se trouve toujours par son nom anglais', () => {
    const found = (q: string) => searchExercises(all, q, new Set()).map((e) => e.id);
    expect(found('romanian deadlift')).toEqual(
      expect.arrayContaining(['rdl_bb', 'rdl_db', 'single_leg_rdl']),
    );
    expect(found('calf raise')).toEqual(
      expect.arrayContaining([
        'calf_seated_machine',
        'calf_smith',
        'calf_db_single',
        'calf_standing_machine',
      ]),
    );
    expect(found('bench press smith')).toContain('smith_bench');
    expect(found('rear delt fly')).toContain('cable_rear_delt_fly');
    expect(found('inverted row')).toContain('inverted_row');
  });
});

describe('favoritesFirst', () => {
  it('remonte les favoris en tête, ordre interne préservé', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(favoritesFirst(list, new Set(['c', 'b'])).map((x) => x.id)).toEqual([
      'b',
      'c',
      'a',
      'd',
    ]);
  });

  it('renvoie une copie inchangée sans favoris', () => {
    const list = [{ id: 'a' }, { id: 'b' }];
    const out = favoritesFirst(list, new Set());
    expect(out.map((x) => x.id)).toEqual(['a', 'b']);
    expect(out).not.toBe(list);
  });
});
