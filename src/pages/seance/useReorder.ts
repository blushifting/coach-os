import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { useReducedMotion } from '@/hooks/useMotion';
import { triggerHaptic } from '@/lib/haptics';
import { dropIndex, shiftOf, type Box } from '@/lib/reorder';

/** En dessous, c'est un toucher, pas un glissement. */
const START_PX = 6;
/** Près du haut ou du bas de l'écran, la page défile, si le doigt va dans ce sens. */
const EDGE_PX = 72;
const SCROLL_STEP_PX = 9;
const SHIFT_MS = 180;
/** Repli, réouverture et pose : mêmes durée et courbe, pour que les cartes restent jointes. */
const GLIDE = { duration: 260, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' } as const;

interface Drag {
  readonly from: number;
  readonly to: number;
  readonly dy: number;
  readonly size: number;
}

/** Ce qui sert pendant le geste, sans passer par l'affichage. */
interface Gesture {
  readonly from: number;
  readonly count: number;
  readonly startY: number;
  /** Du haut de la carte au doigt : sa tête reste sous lui, même repliée. */
  readonly grab: number;
  readonly scroller: HTMLElement | null;
  pointerY: number;
  /** Mesurées une fois les cartes repliées ; `null` tant que rien ne glisse. */
  layout: { readonly boxes: readonly Box[]; readonly scroll: number } | null;
  to: number;
}

/** Où se trouve un élément à l'écran, et la hauteur de sa carte. */
interface Spot {
  readonly el: HTMLElement;
  readonly top: number;
  readonly height: number;
}

function spotOf(el: HTMLElement): Spot {
  const card = el.firstElementChild ?? el;
  return { el, top: el.getBoundingClientRect().top, height: card.getBoundingClientRect().height };
}

/** Ce qui entoure la liste dans la page : le reste bouge aussi quand elle se replie. */
function around(item: HTMLElement, scroller: HTMLElement | null): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let el = item.parentElement; el !== null && el.parentElement !== null; el = el.parentElement) {
    for (const other of el.parentElement.children) {
      if (other !== el && other instanceof HTMLElement) out.push(other);
    }
    if (el.parentElement === scroller) break;
  }
  return out;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p !== null; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/**
 * Changer l'ordre d'une liste en faisant glisser une poignée, ou avec les flèches
 * du clavier. `onMove` doit changer la liste dans le même rendu : la carte se pose
 * alors sans saut. Les éléments gardent leur clé quand ils se déplacent.
 *
 * Pendant le geste, `compact` est vrai : l'écran replie toutes les cartes, pour
 * qu'on voie où l'on pose. Elles se rouvrent au lâcher. La mise en page change d'un
 * coup, ce qui donne tout de suite les bonnes mesures ; l'œil, lui, voit chaque carte
 * aller de son ancienne place à la nouvelle, et la partie dépliée se fermer ou
 * s'ouvrir. Cette partie porte `data-reorder-body`.
 */
export function useReorder(
  items: RefObject<(HTMLElement | null)[]>,
  onMove: (from: number, to: number) => void,
) {
  const reducedMotion = useReducedMotion();
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Le rendu qui suit le lâcher : les cartes se rouvrent d'un coup, leur place est la bonne. */
  const [settling, setSettling] = useState(false);
  /** Ce qu'on voyait juste avant de changer la liste : point de départ du mouvement. */
  const departure = useRef<{
    readonly spots: readonly Spot[];
    readonly dropped: Spot | null;
    readonly scroller: HTMLElement | null;
  } | null>(null);
  const stops = useRef<(() => void)[]>([]);
  /** Poignée à garder sélectionnée après un déplacement au clavier. */
  const refocus = useRef<HTMLElement | null>(null);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function look(count: number, scroller: HTMLElement | null): Spot[] {
    const cards = (items.current ?? []).slice(0, count).flatMap((el) => el ?? []);
    const first = cards[0];
    return first === undefined ? [] : [...cards, ...around(first, scroller)].map(spotOf);
  }

  function stopGlide() {
    stops.current.forEach((stop) => stop());
    stops.current = [];
  }

  /** Amène ce qu'on voyait à sa nouvelle place. `held` suit déjà le doigt. */
  function glide(before: readonly Spot[], held: HTMLElement | null) {
    if (reducedMotion) return;
    // Tout mesurer avant de rien animer.
    const moves = before.map((spot) => ({ spot, now: spotOf(spot.el) }));
    for (const { spot, now } of moves) {
      const { el } = spot;
      if (el !== held && Math.abs(spot.top - now.top) >= 1) {
        const move = el.animate(
          [{ transform: `translateY(${spot.top - now.top}px)` }, { transform: 'translateY(0)' }],
          // S'ajoute au décalage qui laisse la place à la carte tenue.
          { ...GLIDE, composite: 'add' },
        );
        stops.current.push(() => move.cancel());
      }
      const body = el.querySelector<HTMLElement>('[data-reorder-body]');
      if (body === null || Math.abs(spot.height - now.height) < 8) continue;
      // La place de la carte est déjà la bonne : seule son image change de hauteur.
      el.style.height = `${now.height}px`;
      // En pixels : une rangée en `fr` ne se ferme pas au même rythme que les autres montent.
      const rows = { gridTemplateRows: '1fr' };
      const full = Math.abs(spot.height - now.height);
      const open = { ...rows, height: `${full}px`, opacity: 1, visibility: 'visible' };
      const shut = { ...rows, height: '0px', opacity: 0, visibility: 'hidden' };
      const fold = body.animate(spot.height > now.height ? [open, shut] : [shut, open], GLIDE);
      const release = () => el.style.removeProperty('height');
      fold.onfinish = release;
      stops.current.push(() => {
        fold.cancel();
        release();
      });
    }
  }

  // Après chaque rendu : la liste a pu changer d'ordre sans que `drag` bouge.
  useLayoutEffect(() => {
    refocus.current?.focus();
    refocus.current = null;
    const from = departure.current;
    departure.current = null;
    if (from === null) return;
    stopGlide();
    // Des cartes rouvertes au-dessus pousseraient la carte lâchée hors de l'écran.
    if (from.dropped !== null && from.scroller !== null) {
      from.scroller.scrollTop += from.dropped.el.getBoundingClientRect().top - from.dropped.top;
    }
    glide(from.spots, null);
  });

  useEffect(() => {
    if (!settling) return;
    const id = requestAnimationFrame(() => setSettling(false));
    return () => cancelAnimationFrame(id);
  }, [settling]);

  function update(g: Gesture) {
    if (g.layout === null) {
      if (Math.abs(g.pointerY - g.startY) < START_PX) return;
      triggerHaptic('tap-soft');
      begin(g);
    }
    const { boxes, scroll } = g.layout!;
    const box = boxes[g.from]!;
    const next = boxes[g.from + 1];
    const before = boxes[g.from - 1];
    const dy = g.pointerY - g.grab - box.top + (g.scroller?.scrollTop ?? 0) - scroll;
    const gap =
      next !== undefined
        ? next.top - box.top - box.height
        : before !== undefined
          ? box.top - before.top - before.height
          : 0;
    g.to = dropIndex(boxes, g.from, dy);
    setDrag({ from: g.from, to: g.to, dy, size: box.height + gap });
  }

  /** Replie les cartes, ramène celle qu'on tient sous le doigt, puis mesure. */
  function begin(g: Gesture) {
    const before = look(g.count, g.scroller);
    stopGlide();
    flushSync(() => setDrag({ from: g.from, to: g.from, dy: 0, size: 0 }));
    const cards = items.current!.slice(0, g.count).map((el) => el!);
    if (g.scroller !== null) {
      g.scroller.scrollTop += cards[g.from]!.getBoundingClientRect().top - (g.pointerY - g.grab);
    }
    g.layout = {
      boxes: cards.map((el) => {
        const { top, height } = el.getBoundingClientRect();
        return { top, height };
      }),
      scroll: g.scroller?.scrollTop ?? 0,
    };
    glide(before, cards[g.from]!);
  }

  function scrollNearEdges() {
    const g = gesture.current;
    if (g === null) return;
    if (g.layout !== null && g.scroller !== null) {
      const { top, bottom } = g.scroller.getBoundingClientRect();
      const before = g.scroller.scrollTop;
      if (g.pointerY < Math.min(top + EDGE_PX, g.startY)) g.scroller.scrollTop -= SCROLL_STEP_PX;
      else if (g.pointerY > Math.max(bottom - EDGE_PX, g.startY)) g.scroller.scrollTop += SCROLL_STEP_PX;
      if (g.scroller.scrollTop !== before) update(g);
    }
    frame.current = requestAnimationFrame(scrollNearEdges);
  }

  function end(commit: boolean) {
    const g = gesture.current;
    if (g === null) return;
    gesture.current = null;
    cancelAnimationFrame(frame.current);
    if (g.layout === null) return;
    const el = items.current?.[g.from] ?? null;
    departure.current = {
      spots: look(g.count, g.scroller),
      dropped: el === null ? null : spotOf(el),
      scroller: g.scroller,
    };
    setDrag(null);
    setSettling(true);
    if (commit && g.to !== g.from) onMove(g.from, g.to);
  }

  /** À poser sur la poignée de l'élément `i` d'une liste de `count`. */
  const handleProps = (i: number, count: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const el = items.current?.[i];
      if (!e.isPrimary || e.button !== 0 || !el || gesture.current !== null) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      gesture.current = {
        from: i,
        count,
        startY: e.clientY,
        grab: e.clientY - el.getBoundingClientRect().top,
        scroller: scrollParent(el),
        pointerY: e.clientY,
        layout: null,
        to: i,
      };
      frame.current = requestAnimationFrame(scrollNearEdges);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const g = gesture.current;
      if (g === null || !e.isPrimary) return;
      g.pointerY = e.clientY;
      update(g);
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
      if (to < 0 || to >= count) return;
      e.preventDefault();
      refocus.current = e.currentTarget;
      departure.current = { spots: look(count, null), dropped: null, scroller: null };
      onMove(i, to);
    },
  });

  /** Pendant le geste : la carte suit le doigt, les autres s'écartent. */
  const itemStyle = (i: number): CSSProperties | undefined => {
    // `size` 0 : cartes repliées, pas encore mesurées.
    if (drag === null || drag.size === 0) return undefined;
    if (i === drag.from) {
      return { transform: `translateY(${drag.dy}px) scale(1.02)`, zIndex: 5, position: 'relative' };
    }
    return {
      transform: `translateY(${shiftOf(i, drag.from, drag.to, drag.size)}px)`,
      transition: reducedMotion ? undefined : `transform ${SHIFT_MS}ms ease-out`,
    };
  };

  return {
    dragging: drag?.from ?? null,
    compact: drag !== null,
    /** Replier ou rouvrir sans animation. */
    instant: drag !== null || settling,
    handleProps,
    itemStyle,
  };
}
