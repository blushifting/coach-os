import { describe, expect, it } from 'vitest';
import { tabIndexOf } from '@/layout/TabBar';
import { pageAnimation } from '@/lib/page-motion';

const go = (from: string | null, to: string) =>
  pageAnimation(from, to, tabIndexOf).replace('motion-safe:animate-', '');

describe('pageAnimation', () => {
  it('on avance dans une séance ou un bilan, on en revient', () => {
    expect(go('/programme', '/seance/runner')).toBe('card-in-right');
    expect(go('/seance/runner', '/programme')).toBe('card-in-left');
    expect(go('/seance/runner', '/programme/bilan/2026-12-30')).toBe('card-in-right');
    expect(go('/programme/bilan/2026-12-30', '/programme')).toBe('card-in-left');
    expect(go('/profil', '/programme/modifier')).toBe('card-in-right');
  });

  it('entre onglets, du côté de l’onglet', () => {
    expect(go('/programme', '/progres')).toBe('page-in-right');
    expect(go('/profil', '/progres')).toBe('page-in-left');
  });

  it('au démarrage et en sortant de l’inscription, un simple fondu', () => {
    expect(go(null, '/programme')).toBe('page-fade');
    expect(go('/onboarding', '/programme')).toBe('page-fade');
  });
});
