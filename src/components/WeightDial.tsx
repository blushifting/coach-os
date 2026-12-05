/**
 * Choix du poids : le nombre en grand (le toucher ouvre le clavier) et, dessous,
 * un cadran de balance qu'on fait tourner du doigt : les graduations suivent le
 * doigt, et un geste lancé garde de l'élan. Valeur entière, de 35 à 200 kg.
 * Molette de la souris (1 kg par cran), flèches et Page haut / bas au clavier.
 */

import { useEffect, useRef, useState } from 'react';

export const WEIGHT_MIN = 35;
export const WEIGHT_MAX = 200;
const clampWeight = (v: number) => Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(v)));
const VALUES = Array.from({ length: WEIGHT_MAX - WEIGHT_MIN + 1 }, (_, i) => WEIGHT_MIN + i);

interface Props {
  readonly value: number;
  readonly onChange: (v: number) => void;
}

/** Le grand nombre : le toucher ouvre le clavier numérique. */
export function WeightNumber({ value, onChange }: Props) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const v = Number((text ?? '').replace(',', '.'));
    if (text !== null && text.trim() !== '' && Number.isFinite(v)) onChange(clampWeight(v));
    setText(null);
  };
  const shown = text ?? String(value);
  return (
    <label className="relative mx-auto block w-max">
      <span className="sr-only">Poids en kg</span>
      <input
        inputMode="numeric"
        value={shown}
        data-testid="weight-number"
        onFocus={(e) => {
          setText(String(value));
          const field = e.currentTarget;
          requestAnimationFrame(() => field.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        style={{ width: `${Math.max(2, shown.length) + 0.2}ch` }}
        className="rounded-xl bg-transparent text-center font-display text-7xl font-bold leading-none tabular-nums text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60"
      />
      <span className="absolute bottom-1 left-full ml-2 text-2xl text-anthracite-300">kg</span>
    </label>
  );
}

const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  PageUp: 10,
  PageDown: -10,
};

/** Degrés par kg, rayon du cadran et largeur du dessin (unités du dessin). */
const ANGLE = 4;
const RADIUS = 250;
const DRAWING_WIDTH = 340;
/** En dessous de cette vitesse (kg/ms), on lâche sans élan : la valeur reste sous l'aiguille. */
const FLICK_SPEED = 0.015;

/** Le cadran de balance. Glisser vers la gauche fait monter le poids. */
export function WeightDial({ value, onChange }: Props) {
  const [position, setPosition] = useState(value);
  const pos = useRef(value);
  const grip = useRef<{ x: number; start: number; t: number; v: number; pxPerKg: number } | null>(
    null,
  );
  const anim = useRef(0);
  const place = (p: number) => {
    pos.current = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, p));
    setPosition(pos.current);
    onChange(clampWeight(pos.current));
  };
  // Valeur tapée au clavier : le cadran suit.
  useEffect(() => {
    if (clampWeight(pos.current) !== value) {
      pos.current = value;
      setPosition(value);
    }
  }, [value]);
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  const release = () => {
    const speed = grip.current?.v ?? 0;
    grip.current = null;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const flick = !calm && Math.abs(speed) > FLICK_SPEED;
    const target = clampWeight(pos.current + (flick ? speed * 150 : 0));
    if (!flick) return place(target);
    const step = () => {
      const rest = target - pos.current;
      if (Math.abs(rest) < 0.02) return place(target);
      place(pos.current + rest * 0.16);
      anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  };
  const visible = VALUES.filter((v) => Math.abs(v - position) <= 17);
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Poids"
      aria-valuemin={WEIGHT_MIN}
      aria-valuemax={WEIGHT_MAX}
      aria-valuenow={value}
      aria-valuetext={`${value} kg`}
      data-testid="weight-dial"
      onKeyDown={(e) => {
        const d = STEPS[e.key];
        if (d === undefined) return;
        e.preventDefault();
        cancelAnimationFrame(anim.current);
        place(clampWeight(value + d));
      }}
      onPointerDown={(e) => {
        cancelAnimationFrame(anim.current);
        e.currentTarget.setPointerCapture(e.pointerId);
        // Un kg = l'arc entre deux graduations, à la taille où le cadran est affiché.
        const scale = e.currentTarget.getBoundingClientRect().width / DRAWING_WIDTH;
        const pxPerKg = ((RADIUS * ANGLE * Math.PI) / 180) * scale;
        grip.current = { x: e.clientX, start: pos.current, t: e.timeStamp, v: 0, pxPerKg };
      }}
      onPointerMove={(e) => {
        const g = grip.current;
        if (g === null) return;
        const before = pos.current;
        place(g.start - (e.clientX - g.x) / g.pxPerKg);
        const dt = Math.max(1, e.timeStamp - g.t);
        g.v = g.v * 0.6 + ((pos.current - before) / dt) * 0.4;
        g.t = e.timeStamp;
      }}
      onWheel={(e) => {
        if (e.deltaY === 0 && e.deltaX === 0) return;
        cancelAnimationFrame(anim.current);
        place(clampWeight(value + (e.deltaY + e.deltaX > 0 ? 1 : -1)));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      style={{
        maskImage: 'linear-gradient(180deg, #000 45%, transparent 95%)',
        WebkitMaskImage: 'linear-gradient(180deg, #000 45%, transparent 95%)',
      }}
      className="cursor-grab touch-none select-none rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 active:cursor-grabbing"
    >
      <svg viewBox="-170 -262 340 190" className="block w-full" aria-hidden="true">
        <defs>
          <radialGradient id="cadran-fond" cx="0" cy="0" r="262" gradientUnits="userSpaceOnUse">
            <stop offset="0.6" stopColor="#1c1f24" stopOpacity="0" />
            <stop offset="1" stopColor="#262a30" />
          </radialGradient>
        </defs>
        <circle r="258" fill="url(#cadran-fond)" stroke="#33383f" strokeWidth="1.5" />
        {visible.map((v) => {
          const a = (v - position) * ANGLE;
          const length = v % 10 === 0 ? 34 : v % 5 === 0 ? 24 : 15;
          const opacity = Math.max(0, 1 - Math.abs(a) / 48);
          return (
            <g key={v} transform={`rotate(${a})`} opacity={opacity}>
              <line
                y1={-RADIUS}
                y2={-RADIUS + length}
                stroke={v % 10 === 0 ? '#e7e9ed' : v % 5 === 0 ? '#9aa0aa' : '#6c727c'}
                strokeWidth={v % 10 === 0 ? 3 : 2}
                strokeLinecap="round"
              />
              {v % 10 === 0 && (
                <text
                  y={-RADIUS + 62}
                  textAnchor="middle"
                  fill="#c9cdd4"
                  fontSize="17"
                  fontWeight="600"
                  className="font-display"
                >
                  {v}
                </text>
              )}
            </g>
          );
        })}
        <path d="M0 -240 L-10 -261 L10 -261 Z" fill="#cc4a59" />
        <line y1="-246" y2="-210" stroke="#cc4a59" strokeWidth="4" strokeLinecap="round" />
      </svg>
    </div>
  );
}
