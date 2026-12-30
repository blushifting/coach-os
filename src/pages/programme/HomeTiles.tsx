/**
 * Les deux tuiles de l'accueil, dans l'ordre des onglets de Progrès :
 *  - Volume : muscles à l'objectif sur 7 jours, une case par muscle suivi, dans
 *    les teintes de la silhouette ;
 *  - Meilleur progrès : l'exercice dont le Plafond a le plus monté. Jamais une
 *    baisse : ce serait démoralisant.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/Card';
import { cn } from '@/lib/cn';
import type { VolumeCell, VolumeSummary } from '@/lib/progress';

export interface ProgressTile {
  readonly exerciseId: string;
  readonly name: string;
  readonly percent: number;
  /** Période en jours, `null` pour « depuis le début ». */
  readonly days: number | null;
}

interface HomeTilesProps {
  readonly volume: VolumeSummary;
  /** Sans hausse à montrer : ce qu'il faut pour en avoir une. */
  readonly progress: ProgressTile | 'too-early' | 'none';
  /** Recouvertes par la question sur les objectifs : elles gardent leur place. */
  readonly hidden?: boolean;
}

export function HomeTiles({ volume, progress, hidden = false }: HomeTilesProps) {
  return (
    <div
      className={cn('grid flex-1 grid-cols-2 gap-2.5', hidden && 'invisible')}
      data-testid="programme-widgets"
    >
      <VolumeTile volume={volume} />
      <BestProgressTile progress={progress} />
    </div>
  );
}

const CELL_CLASS: Record<VolumeCell, string> = {
  eleve: 'bg-sang-400',
  atteint: 'bg-sang-600',
  commence: 'bg-sang-800',
  rien: 'bg-anthracite-600',
};

function VolumeTile({ volume: { tracked, reached, cells } }: { readonly volume: VolumeSummary }) {
  return (
    <Tile to="/progres?tab=volume" label="Volume, 7 jours" testId="widget-volume">
      <span className="flex items-baseline gap-1 leading-none">
        <Figure>{reached}</Figure>
        <span className="text-sm tabular-nums text-anthracite-300">/ {tracked}</span>
      </span>
      <span className="text-xs text-anthracite-300">
        {reached > 1 ? "muscles à l'objectif" : "muscle à l'objectif"}
      </span>
      <span className="mt-1.5 flex gap-1" aria-hidden="true">
        {cells.map((cell, i) => (
          <span key={i} className={cn('h-1.5 flex-1 rounded-full', CELL_CLASS[cell])} />
        ))}
      </span>
    </Tile>
  );
}

function BestProgressTile({ progress }: Pick<HomeTilesProps, 'progress'>) {
  if (typeof progress === 'string') {
    return (
      <Tile to="/progres?tab=force" label="Meilleur progrès" testId="widget-progress">
        <Figure>—</Figure>
        <span className="text-xs text-anthracite-300">
          {progress === 'too-early' ? 'dès 4 séances sur un exercice' : 'pas de hausse mesurée'}
        </span>
      </Tile>
    );
  }
  const { exerciseId, name, percent, days } = progress;
  return (
    <Tile
      to={`/progres?tab=force&exercice=${encodeURIComponent(exerciseId)}`}
      label="Meilleur progrès"
      testId="widget-progress"
    >
      <Figure className="text-emerald-500">+{Math.round(percent)}&nbsp;%</Figure>
      <span className="line-clamp-2 text-sm font-medium leading-tight text-white">{name}</span>
      <span className="text-xs text-anthracite-300">
        {days === null ? 'depuis le début' : `en ${days} jours`}
      </span>
    </Tile>
  );
}

function Figure({ className, children }: { readonly className?: string; readonly children: ReactNode }) {
  return (
    <span
      className={cn('font-display text-3xl font-bold leading-none tabular-nums text-white', className)}
    >
      {children}
    </span>
  );
}

/** Une tuile ouvre un écran, sans le signaler (pas de flèche : on le découvre). */
function Tile({
  to,
  label,
  testId,
  children,
}: {
  readonly to: string;
  readonly label: string;
  readonly testId: string;
  readonly children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="block rounded-2xl transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-950"
    >
      <Card
        className="flex h-full min-h-[112px] flex-col justify-between gap-2.5"
        data-testid={testId}
      >
        <span className="text-xs uppercase tracking-wide text-anthracite-300">{label}</span>
        <span className="flex flex-col gap-1">{children}</span>
      </Card>
    </Link>
  );
}
