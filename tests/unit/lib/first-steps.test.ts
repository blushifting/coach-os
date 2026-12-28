import { beforeEach, describe, expect, it, vi } from 'vitest';

const memoire = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memoire.get(k) ?? null,
  setItem: (k: string, v: string) => void memoire.set(k, v),
  removeItem: (k: string) => void memoire.delete(k),
});

const { closeFirstStep, replayFirstSteps, resetFirstSteps, shouldShowFirstStep } =
  await import('@/lib/first-steps');
const garde = () => JSON.parse(memoire.get('coach-os.first-steps') ?? 'null');

describe('shouldShowFirstStep', () => {
  it('une étape se montre une fois, à qui débute', () => {
    expect(shouldShowFirstStep({ seen: [], replay: [] }, 'home', true)).toBe(true);
    expect(shouldShowFirstStep({ seen: ['home'], replay: [] }, 'home', true)).toBe(false);
    expect(shouldShowFirstStep({ seen: ['home'], replay: [] }, 'volume', true)).toBe(true);
    expect(shouldShowFirstStep({ seen: [], replay: [] }, 'session', false)).toBe(false);
  });

  it("redemandée, elle se remontre même déjà vue, même à qui a de l'ancienneté", () => {
    expect(shouldShowFirstStep({ seen: ['home'], replay: ['home'] }, 'home', false)).toBe(true);
    expect(shouldShowFirstStep({ seen: ['home'], replay: ['home'] }, 'volume', false)).toBe(false);
  });
});

describe('fermer et redemander', () => {
  beforeEach(() => resetFirstSteps());

  it("fermer une étape l'enregistre, et retire la demande", () => {
    closeFirstStep('home');
    expect(garde()).toEqual({ seen: ['home'], replay: [] });
    replayFirstSteps(['home', 'volume']);
    expect(garde()).toEqual({ seen: ['home'], replay: ['home', 'volume'] });
    closeFirstStep('home');
    expect(garde()).toEqual({ seen: ['home'], replay: ['volume'] });
  });

  it('repartir de zéro efface tout', () => {
    closeFirstStep('home');
    resetFirstSteps();
    expect(garde()).toBeNull();
  });
});
