/**
 * Premiers pas guidés : quelles bulles d'aide ont déjà été vues sur cet appareil.
 *
 * Chaque étape s'affiche une fois, au moment où elle sert, à quelqu'un qui débute
 * (l'écran décide de ce que « débuter » veut dire pour lui). L'aide permet ensuite
 * de revoir celles d'un écran, sans condition d'ancienneté.
 *
 * Gardé hors de la sauvegarde : c'est un confort d'affichage, pas une donnée.
 */

import { create } from 'zustand';

const STORAGE_KEY = 'coach-os.first-steps';

export const FIRST_STEPS = ['session', 'summary', 'home', 'volume'] as const;
export type FirstStep = (typeof FIRST_STEPS)[number];

interface SavedSteps {
  readonly seen: readonly FirstStep[];
  /** Redemandées : à montrer même déjà vues, même à quelqu'un qui ne débute plus. */
  readonly replay: readonly FirstStep[];
}

interface FirstStepsState extends SavedSteps {
  /** Étape fermée sur l'écran ouvert : le logo d'aide propose de la rouvrir. Jamais enregistré. */
  readonly recall: FirstStep | null;
}

const EMPTY: FirstStepsState = { seen: [], replay: [], recall: null };

function read(): FirstStepsState {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<
      Record<keyof SavedSteps, unknown>
    > | null;
    const known = (v: unknown) => FIRST_STEPS.filter((s) => Array.isArray(v) && v.includes(s));
    return raw === null ? EMPTY : { ...EMPTY, seen: known(raw.seen), replay: known(raw.replay) };
  } catch {
    return EMPTY;
  }
}

const useStore = create<FirstStepsState>(() => read());

function save(patch: Partial<FirstStepsState>): void {
  useStore.setState(patch);
  const { seen, replay } = useStore.getState();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ seen, replay }));
  } catch {
    // Navigation privée : l'étape reviendra à la prochaine ouverture.
  }
}

/** Lue ou passée. Tant que l'écran reste ouvert, le logo d'aide permet d'y revenir. */
export function closeFirstStep(step: FirstStep): void {
  const { seen, replay } = useStore.getState();
  save({
    seen: seen.includes(step) ? seen : [...seen, step],
    replay: replay.filter((s) => s !== step),
    recall: step,
  });
}

/** Remontre ces étapes, chacune sur son écran. */
export function replayFirstSteps(steps: readonly FirstStep[]): void {
  const { replay, recall } = useStore.getState();
  save({
    replay: FIRST_STEPS.filter((s) => replay.includes(s) || steps.includes(s)),
    recall: recall !== null && steps.includes(recall) ? null : recall,
  });
}

/** L'écran de l'étape se ferme : plus rien à y rouvrir. */
export function leaveFirstStep(step: FirstStep): void {
  if (useStore.getState().recall === step) useStore.setState({ recall: null });
}

/** L'app repart de zéro : les premiers pas aussi. */
export function resetFirstSteps(): void {
  useStore.setState(EMPTY);
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* rien à effacer */
  }
}

/** Faut-il montrer cette étape ? `beginner` : l'écran la réserve aux débuts. */
export function shouldShowFirstStep(
  state: SavedSteps,
  step: FirstStep,
  beginner: boolean,
): boolean {
  return state.replay.includes(step) || (beginner && !state.seen.includes(step));
}

export function useFirstStep(step: FirstStep, beginner = true): boolean {
  return useStore((s) => shouldShowFirstStep(s, step, beginner));
}

/** Étape redemandée depuis l'aide ou le logo. */
export function useReplayed(step: FirstStep): boolean {
  return useStore((s) => s.replay.includes(step));
}

export function useRecall(): FirstStep | null {
  return useStore((s) => s.recall);
}
