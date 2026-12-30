/** La question « tes objectifs te conviennent toujours ? » (recherche/22, §3). */

import { describe, expect, it } from 'vitest';

import { Catalog } from '@/engine/catalog';
import { goalsQuestion } from '@/engine/goals-check';
import type { GoalsDecision, PastSession } from '@/engine/session-rule';
import { day, follow, FULL_BODY, weekly } from './_rule-helpers';

const catalog = new Catalog();
const ask = (
  history: readonly PastSession[],
  n: number,
  decision: GoalsDecision | null = null,
) => goalsQuestion({ state: FULL_BODY, catalog, history, decision }, day(n));

describe('goalsQuestion', () => {
  it('rien à demander sans historique, ni quand tout va bien', () => {
    expect(ask([], 0)).toBeNull();
    const history = follow(FULL_BODY, catalog, weekly([0, 2, 4], 8));
    for (let n = 0; n <= 56; n++) {
      expect(ask(history.filter((s) => s.date < day(n)), n)).toBeNull();
    }
  });

  describe('un muscle toujours sauté', () => {
    const history = follow(FULL_BODY, catalog, weekly([0, 2, 4], 4), { skip: ['crunch_floor'] });

    it('question sur ce muscle', () => {
      expect(ask(history, 28)).toEqual({ reason: 'skipped', muscles: ['abdos'] });
    });

    it('« Garder » fait taire la question 56 jours et efface les refus', () => {
      const kept = { date: day(28), kept: true };
      const after = follow(FULL_BODY, catalog, weekly([0, 2, 4], 8, 4), {
        history,
        decision: kept,
      });
      expect(ask(after, 28, kept)).toBeNull();
      expect(ask(after, 83, kept)).toBeNull();
      expect(ask(after, 84, kept)).toBeNull();
    });

    it('toujours sauté après « Garder » : la question revient au bout de 56 jours', () => {
      const kept = { date: day(28), kept: true };
      const after = follow(FULL_BODY, catalog, weekly([0, 2, 4], 9, 4), {
        history,
        skip: ['crunch_floor'],
        decision: kept,
      });
      expect(ask(after, 83, kept)).toBeNull();
      expect(ask(after, 84, kept)?.muscles).toContain('abdos');
    });

    it('changer ses objectifs efface aussi les refus', () => {
      expect(ask(history, 28, { date: day(28), kept: false })).toBeNull();
    });
  });

  describe('pas assez de temps', () => {
    /** Une séance de 30 minutes par semaine, pour sept muscles. */
    const history = follow(FULL_BODY, catalog, weekly([0], 12), { minutes: 30 });

    it('question après quatre semaines, pas avant', () => {
      expect(ask(history.slice(0, 4), 27)).toBeNull();
      const question = ask(history.slice(0, 5), 28);
      expect(question?.reason).toBe('time');
      expect(question?.muscles).toEqual(
        expect.arrayContaining(['pectoraux', 'dos_largeur', 'quadriceps']),
      );
    });

    it('pas de question avec moins de quatre séances en quatre semaines', () => {
      const rare = follow(FULL_BODY, catalog, [0, 14, 28, 42], { minutes: 30 });
      expect(ask(rare, 43)).toBeNull();
    });

    it('quatre semaines après un changement d’objectifs, 56 jours après « Garder »', () => {
      const changed = { date: day(28), kept: false };
      expect(ask(history, 55, changed)).toBeNull();
      expect(ask(history, 56, changed)?.reason).toBe('time');
      const kept = { date: day(21), kept: true };
      expect(ask(history, 76, kept)).toBeNull();
      expect(ask(history, 77, kept)?.reason).toBe('time');
    });
  });
});
