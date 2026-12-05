/**
 * Plusieurs animations d'exercice à l'écran en même temps, avec un seul rendu
 * WebGL : chaque image est dessinée dans une toile cachée, puis recopiée dans la
 * toile 2D de chaque carte. Quatre contextes WebGL à la fois seraient trop
 * lourds pour un téléphone (et certains navigateurs en limitent le nombre).
 *
 * Sans WebGL, la toile reste vide : la carte garde le nom de l'exercice.
 */

import { useEffect, useRef } from 'react';
import { corpsPour, dessinerImage } from '@/visuels/animation';
import { Maillage } from '@/visuels/maillage';
import { creerRendu, type Rendu } from '@/visuels/rendu';
import { avancement, mesurerSujet, periodeDe, type PoseExercice } from '@/visuels/scene';

const frames = new Map<PoseExercice, ReturnType<typeof mesurerSujet>>();
function frameOf(pose: PoseExercice) {
  let frame = frames.get(pose);
  if (frame === undefined) {
    frame = mesurerSujet(corpsPour(pose.mainFermee), pose);
    frames.set(pose, frame);
  }
  return frame;
}

interface Slot {
  readonly canvas: HTMLCanvasElement;
  readonly pose: PoseExercice;
  readonly muscles: Readonly<Record<string, number>>;
}

const slots = new Set<Slot>();
let renderer: Rendu | null = null;
let source: HTMLCanvasElement | null = null;
let mesh: Maillage | null = null;
let unavailable = false;
let request = 0;

function prepare(): boolean {
  if (renderer !== null) return true;
  if (unavailable) return false;
  source = document.createElement('canvas');
  source.style.cssText =
    'position:fixed;left:-2000px;top:0;width:170px;height:170px;pointer-events:none';
  document.body.appendChild(source);
  renderer = creerRendu(source, true);
  if (renderer === null) {
    unavailable = true;
    source.remove();
    source = null;
    return false;
  }
  mesh = new Maillage();
  return true;
}

function loop(now: number): void {
  if (renderer === null || source === null || mesh === null || slots.size === 0) {
    request = 0;
    return;
  }
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const { canvas, pose, muscles } of slots) {
    const t = still ? 1 : avancement((now / periodeDe(pose)) % 1, pose.effort);
    dessinerImage(renderer, mesh, corpsPour(pose.mainFermee), frameOf(pose), pose, muscles, {
      tour: pose.camera.tour,
      hauteur: pose.camera.hauteur,
      t,
    });
    if (canvas.width !== source.width) {
      canvas.width = source.width;
      canvas.height = source.height;
    }
    const c = canvas.getContext('2d');
    c?.clearRect(0, 0, canvas.width, canvas.height);
    c?.drawImage(source, 0, 0);
  }
  request = requestAnimationFrame(loop);
}

export function SharedExerciseAnimation({
  pose,
  muscles,
}: {
  readonly pose: PoseExercice;
  /** Muscles travaillés, tels que le catalogue les donne (muscle → 1 ou 0,5). */
  readonly muscles: Readonly<Record<string, number>>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null || !prepare()) return;
    const slot: Slot = { canvas, pose, muscles };
    slots.add(slot);
    if (request === 0) request = requestAnimationFrame(loop);
    return () => {
      slots.delete(slot);
    };
  }, [pose, muscles]);
  return <canvas ref={ref} aria-hidden="true" className="block aspect-square w-full" />;
}
