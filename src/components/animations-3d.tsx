/**
 * Les animations d'exercice proprement dites : le moteur 3D et les poses. Ce
 * module n'est jamais importé directement par un écran : il se charge à la
 * demande, par `ExerciseAnimation.tsx`, pour que le démarrage de l'app n'ait
 * pas à lire le moteur et les 123 poses.
 */

import { useEffect, useRef } from 'react';
import { animer, corpsPour, dessinerImage, ECART_IMAGES_MS, suivreVisibilite } from '@/visuels/animation';
import { Maillage } from '@/visuels/maillage';
import { poseValidee } from '@/visuels/poses';
import { creerRendu, type Rendu } from '@/visuels/rendu';
import { avancement, mesurerSujet, periodeDe, type PoseExercice } from '@/visuels/scene';

export interface AnimationProps {
  readonly exerciseId: string;
  /** Muscles travaillés, tels que le catalogue les donne (muscle → 1 ou 0,5). */
  readonly muscles: Readonly<Record<string, number>>;
}

/**
 * Animation d'un exercice : le mannequin en 3D qui fait le mouvement, muscles
 * travaillés colorés d'après le catalogue. Glisser le doigt de gauche à droite
 * fait tourner la caméra autour de lui. Pas de cadre ni de fond : la figure
 * flotte sur la fiche.
 *
 * Si WebGL n'est pas disponible, prévient le parent (`onIndisponible`), qui se
 * replie sur la silhouette et les photos.
 */
export function ExerciseAnimation({
  exerciseId,
  muscles,
  onIndisponible,
}: AnimationProps & { readonly onIndisponible: () => void }) {
  const toile = useRef<HTMLCanvasElement>(null);
  const prevenir = useRef(onIndisponible);
  prevenir.current = onIndisponible;
  const pose = poseValidee(exerciseId);

  useEffect(() => {
    if (toile.current === null) return;
    const animation = pose === null ? null : animer(toile.current, pose, muscles);
    if (animation === null) {
      prevenir.current();
      return;
    }
    return () => animation.arreter();
  }, [pose, muscles]);

  return (
    <canvas
      ref={toile}
      role="img"
      aria-label="Animation du mouvement, à faire tourner en glissant le doigt"
      data-testid={`exercise-animation-${exerciseId}`}
      className="block aspect-square w-full touch-pan-y"
    />
  );
}

// -----------------------------------------------------------------------------
// Plusieurs animations à la fois
// -----------------------------------------------------------------------------
// Un seul rendu WebGL : chaque image est dessinée dans une toile cachée, puis
// Recopiée dans la toile 2D de chaque carte. Quatre contextes WebGL à la fois
// Seraient trop lourds pour un téléphone (et certains navigateurs en limitent
// Le nombre). Sans WebGL, la toile reste vide : la carte garde le nom de l'exercice.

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
  visible: boolean;
  /** Une image a déjà été dessinée (suffit quand le téléphone demande moins d'animations). */
  drawn: boolean;
}

const slots = new Set<Slot>();
let renderer: Rendu | null = null;
let source: HTMLCanvasElement | null = null;
let mesh: Maillage | null = null;
let unavailable = false;
let request = 0;
let lastFrame = -Infinity;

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

/** Une image est-elle à dessiner, maintenant ou plus tard ? */
function pending(still: boolean): boolean {
  for (const s of slots) if (s.visible && (!still || !s.drawn)) return true;
  return false;
}

function schedule(): void {
  if (request === 0 && pending(window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    request = requestAnimationFrame(loop);
  }
}

function loop(now: number): void {
  request = 0;
  if (renderer === null || source === null || mesh === null) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fresh = [...slots].some((s) => s.visible && !s.drawn);
  if (!still && !fresh && now - lastFrame < ECART_IMAGES_MS) {
    schedule();
    return;
  }
  lastFrame = now;
  for (const slot of slots) {
    if (!slot.visible || (still && slot.drawn)) continue;
    const { canvas, pose, muscles } = slot;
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
    slot.drawn = true;
  }
  schedule();
}

/** Une animation parmi plusieurs à l'écran (cartes de choix de l'inscription). */
export function SharedExerciseAnimation({ exerciseId, muscles }: AnimationProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pose = poseValidee(exerciseId);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null || pose === null || !prepare()) return;
    const slot: Slot = { canvas, pose, muscles, visible: true, drawn: false };
    slots.add(slot);
    const stopWatching = suivreVisibilite(canvas, (visible) => {
      slot.visible = visible;
      schedule();
    });
    schedule();
    return () => {
      stopWatching();
      slots.delete(slot);
    };
  }, [pose, muscles]);
  return <canvas ref={ref} aria-hidden="true" className="block aspect-square w-full" />;
}
