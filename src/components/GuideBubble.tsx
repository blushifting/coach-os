import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { cn } from '@/lib/cn';
import { prefersReducedMotion } from '@/lib/motion';

const WIDTH = 244;
/** Pour une bulle qui présente toute une zone. */
const WIDE = 304;
/** Entre la bulle et son élément : la place de la flèche. */
const GAP = 8;
/** Marge gardée au bord de la page. */
const EDGE = 4;
const GLIDE_MS = 320;

export interface GuideBubbleProps {
  /** Élément montré, entouré de violet (sélecteur, dans le conteneur). */
  readonly target: string;
  /** Élément sous (ou sur) lequel se poser, quand se coller à la cible cacherait la suite. */
  readonly anchor?: string;
  readonly side: 'below' | 'above';
  readonly wide?: boolean;
  readonly title: ReactNode;
  readonly children: ReactNode;
  /** « 2 / 5 » */
  readonly count?: string;
  /** Revenir à la bulle d'avant. */
  readonly onBack?: () => void;
  /** « Fermer l'aide ». */
  readonly onSkip?: () => void;
  /** Bulle suivante ; absent, la flèche est éteinte : il faut d'abord faire le geste. */
  readonly onNext?: () => void;
  /** Dernière bulle : « Compris » à la place de la flèche. */
  readonly last?: boolean;
  /** Attente avant d'apparaître : le temps que la page ait fini d'entrer. */
  readonly delayMs?: number;
  /** L'élément n'est pas à l'écran : à l'appelant de passer à la suite. */
  readonly onMissing?: () => void;
}

interface Place {
  readonly x: number;
  readonly y: number;
  /** Flèche, depuis le bord gauche de la bulle. */
  readonly arrow: number;
  readonly ring: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/**
 * Bulle des premiers pas : posée par-dessus la page, à côté de l'élément qu'elle
 * explique. Elle ne décale rien et laisse voir l'écran autour.
 *
 * - À rendre en **enfant direct d'un conteneur `relative`** qui contient aussi
 *   l'élément : elle défile alors avec lui.
 * - Garder **la même instance** d'une étape à l'autre (changer `target`, pas de
 *   composant) : c'est ce qui la fait glisser de sa position à la suivante.
 *
 * Elle glisse seulement au changement d'élément. Si l'élément bouge de lui-même
 * (une carte qui finit d'apparaître, un bandeau qui s'allonge), elle le suit net.
 */
export function GuideBubble({
  target,
  anchor = target,
  side,
  wide = false,
  title,
  children,
  count,
  onBack,
  onSkip,
  onNext,
  last = false,
  delayMs = 350,
  onMissing,
}: GuideBubbleProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [ready, setReady] = useState(false);
  const [gliding, setGliding] = useState(false);
  const key = `${target}|${side}`;
  const width = wide ? WIDE : WIDTH;
  const lastKey = useRef(key);

  const compute = (): Place | null => {
    const bubble = ref.current;
    const box = bubble?.parentElement;
    if (!bubble || !box) return null;
    const t = box.querySelector(target)?.getBoundingClientRect();
    const a = box.querySelector(anchor)?.getBoundingClientRect();
    if (!t || !a || t.height === 0) return null;
    const o = box.getBoundingClientRect();
    // Une ligne ou un nombre a besoin d'air ; une carte a déjà le sien.
    const pad = t.height < 36 ? 5 : 2;
    const middle = t.left + t.width / 2 - o.left;
    // Décalée vers le centre de l'écran plutôt que centrée sur l'élément.
    const wanted = middle - (middle < o.width / 2 ? 0.3 : 0.7) * width;
    const x = Math.round(Math.max(EDGE, Math.min(o.width - width - EDGE, wanted)));
    const y = Math.round(
      side === 'below' ? a.bottom - o.top + GAP : a.top - o.top - bubble.offsetHeight - GAP,
    );
    return {
      x,
      y,
      arrow: Math.round(Math.max(18, Math.min(width - 18, middle - x))),
      ring: {
        x: Math.round(t.left - o.left) - pad,
        y: Math.round(t.top - o.top) - pad,
        w: Math.round(t.width) + 2 * pad,
        h: Math.round(t.height) + 2 * pad,
      },
    };
  };
  const measure = () => {
    const p = compute();
    setPlace((prev) => (JSON.stringify(prev) === JSON.stringify(p) ? prev : p));
  };
  const latest = useRef({ compute, measure, onMissing });
  latest.current = { compute, measure, onMissing };

  // À chaque rendu : le texte (donc la hauteur) ou la page ont pu changer. Sans
  // boucle : un état identique ne relance pas de rendu.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      if (ready) setGliding(true);
    }
    measure();
  });

  useEffect(() => {
    if (!gliding) return;
    const t = window.setTimeout(() => setGliding(false), GLIDE_MS);
    return () => window.clearTimeout(t);
  }, [gliding, key]);

  // Entre deux rendus : tailles qui changent, animations et transitions qui finissent.
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const update = () => latest.current.measure();
    const ro = new ResizeObserver(update);
    ro.observe(box);
    for (const s of [target, anchor]) {
      const el = box.querySelector(s);
      if (el !== null) ro.observe(el);
    }
    box.addEventListener('animationend', update);
    box.addEventListener('transitionend', update);
    return () => {
      ro.disconnect();
      box.removeEventListener('animationend', update);
      box.removeEventListener('transitionend', update);
    };
  }, [target, anchor]);

  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), delayMs);
    return () => window.clearTimeout(t);
    // Seulement à l'arrivée : les étapes suivantes s'enchaînent sans attente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Une fois prête, et à chaque étape : l'élément et sa bulle doivent être à l'écran.
  useEffect(() => {
    if (!ready) return;
    const bubble = ref.current;
    const box = bubble?.parentElement;
    const p = latest.current.compute();
    if (p === null) {
      latest.current.onMissing?.();
      return;
    }
    const main = box?.closest('main');
    if (!bubble || !box || !main) return;
    const view = main.getBoundingClientRect();
    const origin = box.getBoundingClientRect().top;
    const top = origin + Math.min(p.y, p.ring.y) - 8;
    const bottom = origin + Math.max(p.y + bubble.offsetHeight, p.ring.y + p.ring.h) + 8;
    const delta =
      top < view.top
        ? top - view.top
        : bottom > view.bottom
          ? Math.min(bottom - view.bottom, top - view.top)
          : 0;
    if (Math.abs(delta) > 1) {
      main.scrollBy({ top: delta, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
  }, [ready, key]);

  const visible = ready && place !== null;
  const motion = cn(
    'motion-safe:duration-300 motion-safe:ease-out',
    gliding ? 'motion-safe:transition-all' : 'motion-safe:transition-opacity',
    visible ? 'opacity-100' : 'pointer-events-none opacity-0',
  );
  const arrow = 'absolute h-3 w-3 -translate-x-1/2 rotate-45 border-violet-500/70 bg-[#241e33]';
  return (
    <>
      <span
        aria-hidden="true"
        data-testid="guide-ring"
        className={cn(
          '!pointer-events-none absolute left-0 top-0 z-20 rounded-2xl ring-2 ring-violet-500',
          motion,
        )}
        style={
          place === null
            ? undefined
            : {
                transform: `translate(${place.ring.x}px, ${place.ring.y}px)`,
                width: place.ring.w,
                height: place.ring.h,
              }
        }
      />
      <div
        ref={ref}
        role="status"
        aria-hidden={!visible}
        data-testid="guide-bubble"
        className={cn(
          'absolute left-0 top-0 z-30 rounded-2xl border border-violet-500/70 bg-[#241e33] px-3.5 pt-3 shadow-[0_10px_28px_-4px_rgba(0,0,0,0.85)]',
          motion,
        )}
        style={{
          width,
          transform: place === null ? undefined : `translate(${place.x}px, ${place.y}px)`,
        }}
      >
        <span
          aria-hidden="true"
          style={{ left: place?.arrow ?? 18 }}
          className={cn(
            arrow,
            motion,
            '-top-[7px] border-l border-t',
            side === 'above' && '!opacity-0',
          )}
        />
        <span
          aria-hidden="true"
          style={{ left: place?.arrow ?? 18 }}
          className={cn(
            arrow,
            motion,
            '-bottom-[7px] border-b border-r',
            side === 'below' && '!opacity-0',
          )}
        />
        <div key={key} className="motion-safe:animate-point-fade-in">
          <p className="text-sm font-semibold leading-snug text-white">{title}</p>
          <p className="mt-1 text-[13px] leading-snug text-anthracite-100">{children}</p>
        </div>
        <div className="flex min-h-[44px] items-center gap-1">
          {onSkip !== undefined && (
            <button
              type="button"
              onClick={onSkip}
              data-testid="guide-skip"
              className={cn('-ml-1.5 px-1.5 text-xs text-anthracite-300', BUTTON)}
            >
              Fermer l'aide
            </button>
          )}
          <span className="ml-auto" />
          {onBack !== undefined && <Arrow onClick={onBack} />}
          <span className="px-0.5 text-xs tabular-nums text-violet-300">{count}</span>
          {last ? (
            <button
              type="button"
              onClick={onNext}
              data-testid="guide-next"
              className={cn('-mr-1.5 px-2 text-sm font-semibold text-violet-200', BUTTON)}
            >
              Compris
            </button>
          ) : (
            <Arrow forward onClick={onNext} />
          )}
        </div>
      </div>
    </>
  );
}

const BUTTON =
  'flex min-h-[44px] items-center rounded-lg transition enabled:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400';

/** Sans `onClick`, la flèche reste visible mais éteinte. */
function Arrow({
  onClick,
  forward = false,
}: {
  readonly onClick?: () => void;
  readonly forward?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={onClick === undefined}
      aria-label={forward ? 'Bulle suivante' : 'Bulle précédente'}
      data-testid={forward ? 'guide-next' : 'guide-back'}
      className={cn(
        'w-9 justify-center text-xl text-violet-200 disabled:text-anthracite-500',
        BUTTON,
        forward && '-mr-2.5',
      )}
    >
      {forward ? <ChevronRight /> : <ChevronLeft />}
    </button>
  );
}
