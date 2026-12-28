import { useEffect, useRef, useState } from 'react';
import { GuideBubble } from '@/components/GuideBubble';
import { closeFirstStep, leaveFirstStep, useFirstStep } from '@/lib/first-steps';
import { sessionGuideStep, type SessionGuideStep } from '@/lib/session-guide';
import type { SessionEntries } from '@/lib/session-runner';

/**
 * Le temps de finir de noter ses reps (« 1 », puis « 2 ») avant de passer à la
 * Réserve. Quitter la case suffit ; sinon, plus long tant qu'on est dedans.
 */
const REPS_SETTLE_MS = 1000;
const REPS_TYPING_MS = 2500;

const KINDS: readonly SessionGuideStep['kind'][] = ['open', 'reps', 'reserve', 'load'];

interface SessionGuideProps {
  readonly entries: SessionEntries;
  readonly collapsed: readonly boolean[];
  readonly bodyweight: readonly boolean[];
  /** Fourchette à viser (« 8–13 »), par exercice ; absente si l'exercice n'en a pas. */
  readonly repsRanges: readonly (string | undefined)[];
  /** Séances faites avant celle-ci. */
  readonly sessionsDone: number;
}

/**
 * Premiers pas pendant la séance : ouvrir un exercice, noter ses reps, sa Réserve,
 * puis voir la charge suivante. La bulle avance avec les gestes, sans bouton ; la
 * flèche revient en arrière, et « Suivant » ramène au geste en cours. Rouverte une
 * fois tout lu, elle se relit au bouton, quoi qu'on ait déjà coché.
 */
export function SessionGuide({
  entries,
  collapsed,
  bodyweight,
  repsRanges,
  sessionsDone,
}: SessionGuideProps) {
  const shown = useFirstStep('session', sessionsDone === 0);
  useEffect(() => () => leaveFirstStep('session'), []);

  // Reps d'arrivée : vides pour un exercice nouveau, déjà remplies sinon.
  const initial = useRef(new Map<number, number | null>());
  const [repsNoted, setRepsNoted] = useState<number | null>(null);
  const open = collapsed.indexOf(false);
  const reps = entries[open]?.[0]?.reps ?? null;
  if (open >= 0 && entries[open] !== undefined && !initial.current.has(open)) {
    initial.current.set(open, reps);
  }

  useEffect(() => {
    if (!shown || open < 0 || reps === null || reps === 0 || reps === initial.current.get(open))
      return;
    const field = document.activeElement;
    const typing = field instanceof HTMLInputElement && field.dataset.testid === 'input-reps-0';
    const done = () => setRepsNoted(open);
    const t = window.setTimeout(done, typing ? REPS_TYPING_MS : REPS_SETTLE_MS);
    if (typing) field.addEventListener('blur', done, { once: true });
    return () => {
      window.clearTimeout(t);
      if (typing) field.removeEventListener('blur', done);
    };
  }, [shown, open, reps]);

  // Charge de la série suivante, avant et après la première coche.
  const gesture = sessionGuideStep({ entries, collapsed, bodyweight, repsNoted });
  const loadsBefore = useRef(new Map<number, number | null>());
  if (gesture !== null && gesture.kind !== 'load') {
    entries.forEach((sets, i) => loadsBefore.current.set(i, sets[1]?.load_kg ?? null));
  }

  /** Fermée une fois ici : `read` jusqu'au bout, ou `skipped`. */
  const [closed, setClosed] = useState<'read' | 'skipped' | null>(null);
  const close = (how: 'read' | 'skipped') => {
    setClosed(how);
    setReading(null);
    closeFirstStep('session');
  };

  // Au poids du corps, il n'y a pas de charge à montrer : la première coche suffit.
  const doneWithoutLoad = entries.some(
    (sets, i) => bodyweight[i] === true && sets.some((s) => s.done),
  );
  useEffect(() => {
    if (shown && doneWithoutLoad && closed === null) {
      setClosed('read');
      closeFirstStep('session');
    }
  }, [shown, doneWithoutLoad, closed]);

  /** Bulle relue au bouton ; `null` : celle du geste en cours. */
  const [reading, setReading] = useState<number | null>(null);
  const reread = closed === 'read' || (closed === 'skipped' && gesture === null);
  const current = gesture === null ? 0 : KINDS.indexOf(gesture.kind);
  // Le geste suivant est fait : la bulle repart de lui.
  useEffect(() => {
    if (!reread) setReading(null);
  }, [reread, current]);
  // À la relecture, ouvrir l'exercice est aussi un geste qui fait avancer.
  const wasOpen = useRef(open >= 0);
  useEffect(() => {
    if (reread && open >= 0 && !wasOpen.current) setReading(1);
    wasOpen.current = open >= 0;
  }, [reread, open]);

  if (!shown || (gesture === null && !reread) || entries.length === 0) return null;

  const item = reread ? Math.max(0, open) : gesture!.item;
  const total = bodyweight[item] === true ? 3 : 4;
  const index = reread
    ? open < 0
      ? 0
      : Math.min(reading ?? 0, total - 1)
    : Math.min(reading ?? current, current);
  const last = index === total - 1;
  const behind = reread ? open >= 0 : index < current;
  const next = last
    ? { label: 'Compris', onClick: () => close('read') }
    : behind
      ? { label: 'Suivant', onClick: () => setReading(index + 1) }
      : undefined;

  const card = `[data-testid="exo-card-${item}"]`;
  const firstSet = `${card} [data-testid="set-row-0"]`;
  const common = {
    count: `${index + 1} / ${total}`,
    onBack: index > 0 ? () => setReading(index - 1) : undefined,
    onSkip: last ? undefined : () => close('skipped'),
    next,
    delayMs: closed === null ? undefined : 0,
  };

  switch (KINDS[index]!) {
    case 'open':
      return (
        <GuideBubble
          {...common}
          // Dépliée, la carte peut dépasser l'écran : la bulle se pose sous le nom.
          target={collapsed[item] === false ? `[data-testid="btn-name-${item}"]` : card}
          side="below"
          title="Ouvre un exercice"
        >
          Tu peux commencer par n'importe lequel.
        </GuideBubble>
      );
    case 'reps': {
      const prefilled = (initial.current.get(item) ?? null) !== null;
      const range = repsRanges[item];
      return (
        <GuideBubble
          {...common}
          target={`${card} [data-testid="field-reps-0"] > div`}
          anchor={firstSet}
          side="below"
          title="Fais ta série, puis note tes reps"
          next={
            next ??
            (prefilled ? { label: 'Suivant', onClick: () => setRepsNoted(item) } : undefined)
          }
        >
          {range === undefined
            ? 'Écris combien tu en as fait.'
            : `Vise ${range} reps, puis écris combien tu en as fait.`}
          {bodyweight[item] !== true && ' Tu peux aussi changer la charge.'}
        </GuideBubble>
      );
    }
    case 'reserve':
      return (
        <GuideBubble
          {...common}
          target={`${card} [data-testid="field-reserve-0"]`}
          anchor={firstSet}
          side="below"
          title={<>Combien de reps aurais-tu encore pu faire&nbsp;?</>}
        >
          Déplace le curseur, puis coche la série.
        </GuideBubble>
      );
    case 'load': {
      const sets = entries[item]!;
      const undone = sets.findIndex((s) => !s.done);
      const set = undone < 0 ? sets.length - 1 : undone;
      const changed =
        !reread &&
        loadsBefore.current.has(item) &&
        loadsBefore.current.get(item) !== sets[set]!.load_kg;
      return (
        <GuideBubble
          {...common}
          target={`${card} [data-testid="field-load-${set}"] > div`}
          anchor={`${card} [data-testid="field-load-${set}"]`}
          side="above"
          title={changed ? 'La charge vient de changer' : 'La charge de la série suivante'}
        >
          {changed
            ? "Kotsh l'a ajustée d'après ta série."
            : "Kotsh peut l'ajuster d'après tes séries."}
        </GuideBubble>
      );
    }
  }
}
