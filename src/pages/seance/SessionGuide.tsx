import { useEffect, useRef, useState } from 'react';
import { GuideBubble } from '@/components/GuideBubble';
import type { RepRange } from '@/engine/progression';
import { closeFirstStep, leaveFirstStep, useFirstStep } from '@/lib/first-steps';
import { MOTION, prefersReducedMotion } from '@/lib/motion';
import { sessionGuideKinds, sessionGuideStep, type GuidedExercise } from '@/lib/session-guide';
import type { SessionEntries } from '@/lib/session-runner';

/**
 * Le temps de finir d'écrire (« 1 », puis « 2 ») avant de passer à la suite.
 * Quitter la case suffit ; sinon, plus long tant qu'on est dedans.
 */
const SETTLE_MS = 1000;
const TYPING_MS = 2500;

export interface GuideExercise extends GuidedExercise {
  /** Fourchette à viser ; `null` si l'exercice n'en a pas. */
  readonly range: RepRange | null;
  /** Les kilos aident. */
  readonly assisted: boolean;
  /** Après « 4+ » : la charge suivante n'est qu'une suggestion. */
  readonly suggestion: boolean;
}

interface SessionGuideProps {
  readonly entries: SessionEntries;
  readonly collapsed: readonly boolean[];
  readonly exercises: readonly GuideExercise[];
  /** Séances faites avant celle-ci. */
  readonly sessionsDone: number;
  /** Ouvrir ou replier un exercice. */
  readonly onOpenChange: (item: number, open: boolean) => void;
}

/**
 * Premiers pas pendant la séance : ouvrir un exercice, choisir sa charge, noter ses
 * reps, sa Réserve, puis voir la charge suivante. La bulle avance avec les gestes ;
 * les flèches relisent, et celle de droite reste éteinte tant que le geste n'est pas
 * fait. Rouverte une fois tout lu, elle se relit d'un bout à l'autre.
 */
export function SessionGuide({
  entries,
  collapsed,
  exercises,
  sessionsDone,
  onOpenChange,
}: SessionGuideProps) {
  const shown = useFirstStep('session', sessionsDone === 0);
  useEffect(() => () => leaveFirstStep('session'), []);

  const open = collapsed.indexOf(false);
  const first = entries[open]?.[0];
  const load = useNoted('load', open, first?.load_kg ?? null, shown);
  const reps = useNoted('reps', open, first?.reps ?? null, shown);

  const gesture = sessionGuideStep({
    entries,
    collapsed,
    exercises,
    noted: { load: load.items, reps: reps.items },
  });

  // Charge de la série suivante, avant et après la première coche.
  const loadsBefore = useRef(new Map<number, number | null>());
  if (gesture !== null && gesture.kind !== 'next') {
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
    (sets, i) => exercises[i]?.bodyweight === true && sets.some((s) => s.done),
  );
  useEffect(() => {
    if (shown && doneWithoutLoad && closed === null) {
      setClosed('read');
      closeFirstStep('session');
    }
  }, [shown, doneWithoutLoad, closed]);

  /** Bulle relue aux flèches ; `null` : celle du geste en cours. */
  const [reading, setReading] = useState<number | null>(null);
  const reread = closed === 'read' || (closed === 'skipped' && gesture === null);
  const item = reread ? Math.max(0, open) : (gesture?.item ?? 0);
  const exercise = exercises[item];
  const kinds = exercise === undefined ? [] : sessionGuideKinds(exercise);
  const current = gesture === null ? 0 : kinds.indexOf(gesture.kind);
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

  // Exercice nouveau, à l'ouverture et après chaque série : le bandeau et ses cases
  // battent en bleu, puis seulement la bulle arrive.
  const row = entries[open];
  const moment =
    exercises[open]?.isNew === true && row !== undefined && row.some((s) => !s.done)
      ? `${open}:${row.filter((s) => s.done).length}`
      : null;
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const t = window.setTimeout(
      () => setSettled(moment),
      moment === null || prefersReducedMotion() ? 0 : MOTION.call,
    );
    return () => window.clearTimeout(t);
  }, [moment]);
  const waiting = moment !== null && settled !== moment;

  if (!shown || waiting || (gesture === null && !reread) || exercise === undefined) return null;

  const total = kinds.length;
  const index = reread
    ? open < 0
      ? 0
      : Math.min(reading ?? 0, total - 1)
    : Math.min(reading ?? current, current);
  const kind = kinds[index]!;
  const last = index === total - 1;

  /** Ce que fait la flèche de droite ; `undefined` : le geste n'est pas fait. */
  const forward = (): (() => void) | undefined => {
    if (last) return () => close('read');
    if (reread ? open >= 0 : index < current) return () => setReading(index + 1);
    if (kind === 'open') return () => onOpenChange(item, true);
    if (kind === 'load' && first?.load_kg != null) return () => load.note(item);
    if (kind === 'reps' && (first?.reps ?? 0) > 0) return () => reps.note(item);
    return undefined;
  };

  const card = `[data-testid="exo-card-${item}"]`;
  const firstSet = `${card} [data-testid="set-row-0"]`;
  const common = {
    count: `${index + 1} / ${total}`,
    // Avant l'exercice ouvert, il y a l'exercice fermé.
    onBack:
      index === 0
        ? undefined
        : index === 1
          ? () => {
              setReading(null);
              onOpenChange(item, false);
            }
          : () => setReading(index - 1),
    onSkip: last ? undefined : () => close('skipped'),
    onNext: forward(),
    last,
    delayMs: closed === null && moment === null ? undefined : 0,
  };
  const { range, assisted } = exercise;

  switch (kind) {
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
    case 'load':
      return (
        <GuideBubble
          {...common}
          target={`${card} [data-testid="field-load-0"] > div`}
          anchor={firstSet}
          side="below"
          title={assisted ? 'Choisis ton assistance' : 'Choisis ta charge'}
        >
          Pour un exercice nouveau, c'est à toi de la trouver&nbsp;: prends une{' '}
          {assisted ? 'assistance' : 'charge'} pour faire {range?.low} à {range?.high}&nbsp;reps.
          Ensuite, Kotsh te la proposera.
        </GuideBubble>
      );
    case 'reps':
      return (
        <GuideBubble
          {...common}
          target={`${card} [data-testid="field-reps-0"] > div`}
          anchor={firstSet}
          side="below"
          title="Fais ta série, puis note tes reps"
        >
          {range === null ? (
            'Écris combien tu en as fait.'
          ) : exercise.isNew ? (
            <>
              Arrête-toi quand il te reste 1&nbsp;ou&nbsp;2&nbsp;reps, même si tu as dépassé&nbsp;
              {range.high}.
            </>
          ) : (
            `Vise ${range.low}–${range.high} reps, puis écris combien tu en as fait. Tu peux aussi changer la charge.`
          )}
        </GuideBubble>
      );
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
    case 'next': {
      const sets = entries[item]!;
      const undone = sets.findIndex((s) => !s.done);
      const set = undone < 0 ? sets.length - 1 : Math.min(Math.max(1, undone), sets.length - 1);
      if (exercise.isNew) {
        const suggested = assisted
          ? "Kotsh propose moins d'assistance"
          : 'Kotsh propose une charge plus lourde';
        return (
          <GuideBubble
            {...common}
            target={`${card} [data-testid="field-values-${set}"]`}
            anchor={`${card} [data-testid="set-row-${set}"]`}
            side="below"
            title={exercise.suggestion ? suggested : 'Kotsh a estimé la charge suivante'}
          >
            {exercise.suggestion
              ? 'Tu peux en choisir une autre.'
              : "D'après ta charge, tes reps et celles que tu aurais encore pu faire."}{' '}
            Remplis bien ces cases à chaque série avec ta vraie performance. Kotsh apprend et
            s'adapte.
          </GuideBubble>
        );
      }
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

/**
 * Exercices dont une case de la première série vient d'être remplie : le nombre a
 * changé depuis l'ouverture et n'est plus en cours de frappe, ou `note` l'a dit.
 */
function useNoted(field: 'load' | 'reps', open: number, value: number | null, shown: boolean) {
  const initial = useRef(new Map<number, number | null>());
  const [items, setItems] = useState<readonly number[]>([]);
  const note = (item: number) => setItems((prev) => (prev.includes(item) ? prev : [...prev, item]));
  if (open >= 0 && !initial.current.has(open)) initial.current.set(open, value);

  useEffect(() => {
    if (!shown || open < 0 || value === null || value === 0 || value === initial.current.get(open))
      return;
    const el = document.activeElement;
    const typing = el instanceof HTMLInputElement && el.dataset.testid === `input-${field}-0`;
    const done = () => note(open);
    const t = window.setTimeout(done, typing ? TYPING_MS : SETTLE_MS);
    if (typing) el.addEventListener('blur', done, { once: true });
    return () => {
      window.clearTimeout(t);
      if (typing) el.removeEventListener('blur', done);
    };
  }, [shown, field, open, value]);

  return { items, note };
}
