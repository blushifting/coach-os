/**
 * Les progrès sur l'accueil : une ligne par onglet de Progrès, dans le même ordre,
 * qui ouvre cet onglet.
 *  - Volume : muscles à l'objectif sur 7 jours, un rond par muscle suivi, dans
 *    les teintes de la silhouette ;
 *  - Force : l'exercice dont le Plafond a le plus monté. Jamais une baisse : ce
 *    serait démoralisant ;
 *  - Statistiques : les séances des 4 dernières semaines.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/Card';
import { cn } from '@/lib/cn';
import type { VolumeCell, VolumeSummary } from '@/lib/progress';

export interface BestExercise {
  readonly exerciseId: string;
  readonly name: string;
  readonly percent: number;
  /** Période en jours, `null` pour « depuis le début ». */
  readonly days: number | null;
}

interface HomeProgressProps {
  readonly volume: VolumeSummary;
  /** Sans hausse à montrer : ce qu'il faut pour en avoir une. */
  readonly progress: BestExercise | 'too-early' | 'none';
  /** Séances des 4 dernières semaines. */
  readonly sessions: number;
  /** Recouvertes par la question sur les objectifs : elles gardent leur place. */
  readonly hidden?: boolean;
}

const CELL_CLASS: Record<VolumeCell, string> = {
  eleve: 'bg-sang-400',
  atteint: 'bg-sang-600',
  commence: 'bg-sang-800',
  rien: 'bg-anthracite-600',
};

/** Deux lignes de ronds, trois au-delà de dix muscles : le texte garde sa place. */
const dotsPerLine = (muscles: number): number => Math.ceil(muscles / (muscles > 10 ? 3 : 2));

export function HomeProgress({
  volume: { tracked, reached, cells },
  progress,
  sessions,
  hidden = false,
}: HomeProgressProps) {
  return (
    <Card
      padded={false}
      className={cn(
        'flex flex-col divide-y divide-anthracite-700 overflow-hidden',
        hidden && 'invisible',
      )}
      data-testid="programme-widgets"
    >
      <Row
        to="/progres?tab=volume"
        testId="widget-volume"
        figure={
          <>
            {reached}
            <span className="font-sans text-base font-normal text-anthracite-300">
              &nbsp;/ {tracked}
            </span>
          </>
        }
        title={reached > 1 ? "muscles à l'objectif" : "muscle à l'objectif"}
        detail={<>7&nbsp;derniers jours</>}
      >
        <span
          className="grid shrink-0 gap-1"
          style={{ gridTemplateColumns: `repeat(${dotsPerLine(cells.length)}, auto)` }}
          aria-hidden="true"
        >
          {cells.map((cell, i) => (
            <span key={i} className={cn('h-3.5 w-3.5 rounded-full', CELL_CLASS[cell])} />
          ))}
        </span>
      </Row>
      {typeof progress === 'string' ? (
        <Row
          to="/progres?tab=force"
          testId="widget-progress"
          figure="—"
          title="meilleur progrès"
          detail={
            progress === 'too-early' ? (
              <>dès 4&nbsp;séances sur un exercice</>
            ) : (
              'pas de hausse mesurée'
            )
          }
        />
      ) : (
        <Row
          to={`/progres?tab=force&exercice=${encodeURIComponent(progress.exerciseId)}`}
          testId="widget-progress"
          figure={<span className="text-emerald-500">+{Math.round(progress.percent)}&nbsp;%</span>}
          title={progress.name}
          detail={
            <>
              meilleur progrès{' '}
              {progress.days === null ? 'depuis le début' : <>en {progress.days}&nbsp;jours</>}
            </>
          }
        />
      )}
      <Row
        to="/progres?tab=stats"
        testId="widget-stats"
        figure={sessions}
        title={sessions > 1 ? 'séances' : 'séance'}
        detail={<>4&nbsp;dernières semaines</>}
      />
    </Card>
  );
}

/** Une ligne ouvre un écran, sans le signaler (pas de flèche : on le découvre). */
function Row({
  to,
  testId,
  figure,
  title,
  detail,
  children,
}: {
  readonly to: string;
  readonly testId: string;
  readonly figure: ReactNode;
  readonly title: string;
  readonly detail: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <Link
      to={to}
      data-testid={testId}
      className="flex flex-1 items-center gap-2.5 px-4 py-2.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sang-500/60 active:bg-anthracite-700/50 court:py-1.5"
    >
      <span className="min-w-[5rem] shrink-0 whitespace-nowrap font-display text-[1.625rem] font-bold leading-none tabular-nums text-white">
        {figure}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-base font-medium leading-tight text-white">{title}</span>
        <span className="block text-sm leading-snug text-anthracite-300">{detail}</span>
      </span>
      {children}
    </Link>
  );
}
