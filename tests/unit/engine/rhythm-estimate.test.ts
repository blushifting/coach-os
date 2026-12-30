/** L'estimation annoncée en fin d'onboarding (recherche/22, §3). */

import { describe, expect, it } from 'vitest';

import { Catalog } from '@/engine/catalog';
import { MUSCLES } from '@/engine/models';
import { estimateRhythms, weeklySetsAt } from '@/engine/rhythm-estimate';
import { targetsOf } from '@/engine/session-order';
import { FULL_BODY, ruleState } from './_rule-helpers';

const catalog = new Catalog();

describe('estimateRhythms', () => {
  it('full-body : 3 séances de 60 min ou 4 séances de 45 min', () => {
    expect(estimateRhythms(FULL_BODY, catalog)).toEqual([
      { sessions: 3, minutes: 60 },
      { sessions: 4, minutes: 45 },
    ]);
  });

  it('chaque rythme annoncé remplit les muscles à développer à 90 % au moins', () => {
    for (const state of [FULL_BODY, ruleState(['biceps', 'triceps'], ['dos_largeur'])]) {
      const rhythms = estimateRhythms(state, catalog);
      expect(rhythms.length).toBeGreaterThan(0);
      for (const rhythm of rhythms) {
        const sets = weeklySetsAt(state, catalog, rhythm);
        targetsOf(state).forEach((t, i) => {
          if (t.develop) expect(sets[i]).toBeGreaterThanOrEqual(0.9 * t.mark);
        });
      }
    }
  });

  it('17 muscles à développer : un seul rythme, plus d’une heure faute de mieux', () => {
    expect(estimateRhythms(ruleState(MUSCLES), catalog)).toEqual([{ sessions: 5, minutes: 75 }]);
  });

  it('des repères hors d’atteinte : aucun rythme', () => {
    const state = ruleState(['pectoraux']);
    const volume_min = { ...state.volume_min, pectoraux: 60 };
    expect(estimateRhythms({ ...state, volume_min }, catalog)).toEqual([]);
  });

  it('seulement des muscles à entretenir : ce sont eux qui comptent', () => {
    const state = ruleState([], ['pectoraux', 'dos_largeur', 'quadriceps']);
    const [first] = estimateRhythms(state, catalog);
    const sets = weeklySetsAt(state, catalog, first!);
    targetsOf(state).forEach((t, i) => expect(sets[i]).toBeGreaterThanOrEqual(0.9 * t.mark));
  });

  it('aucun objectif : aucune estimation', () => {
    expect(estimateRhythms(ruleState([]), catalog)).toEqual([]);
  });
});
