/**
 * Tuiles de l'accueil, en 2 × 2 :
 *  - Régularité     → flamme + semaines d'affilée (ouvrira l'écran Statistiques) ;
 *  - Cycle          → anneau qui se remplit au fil des 5 semaines, séances faites ;
 *    ouvre Progrès › Cycles ; devient
 *    l'entrée du bilan quand le cycle est fini ;
 *  - Volume hebdo   → repères atteints cette semaine, une case par muscle suivi,
 *    dans les teintes de la silhouette de Progrès › Volume, qu'elle ouvre ;
 *  - Dernier record → exercice et date, ouvre sa courbe dans Progrès › Force.
 * Aucun chiffre de force qui puisse baisser : ce serait démoralisant.
 */

import { Link } from 'react-router-dom';
import { Card } from '@/components/Card';
import { ChevronRight } from '@/components/icons';
import { ProgressRing } from '@/components/ProgressRing';
import { cn } from '@/lib/cn';
import { daysAgo } from '@/lib/format';
import type { WeekVolumeCell, WeekVolumeSummary } from '@/lib/progress';

export interface LastRecordTile {
  readonly exerciseId: string;
  readonly name: string;
  readonly date: string;
}

interface WidgetsProps {
  readonly streak: number;
  /** Séances faites dans le cycle en cours. */
  readonly cycleSessions: number;
  /** Avancement du cycle dans le temps, 0 à 100. */
  readonly cyclePct: number;
  /** Cycle terminé : la tuile « Cycle » devient l'entrée du bilan. */
  readonly cycleFinished: boolean;
  readonly week: WeekVolumeSummary;
  readonly record: LastRecordTile | null;
  /** Aujourd'hui, `YYYY-MM-DD`. */
  readonly today: string;
}

export function Widgets({
  streak,
  cycleSessions,
  cyclePct,
  cycleFinished,
  week,
  record,
  today,
}: WidgetsProps) {
  return (
    <div className="grid grid-cols-2 gap-2.5" data-testid="programme-widgets">
      <StreakWidget streak={streak} />
      {cycleFinished ? (
        <BilanReadyWidget />
      ) : (
        <CycleWidget sessions={cycleSessions} pct={cyclePct} />
      )}
      <WeekVolumeWidget week={week} />
      <RecordWidget record={record} today={today} />
    </div>
  );
}

// =============================================================================
// Streak — flamme stylisée + compteur
// =============================================================================

function StreakWidget({ streak }: { readonly streak: number }) {
  const active = streak > 0;
  // "Série" renommé "Régularité" pour éviter la confusion avec
  // une série d'exercice (set). Le sublabel "semaine(s) d'affilée" rend
  // explicite l'unité du compteur.
  return (
    <WidgetShell testId="widget-streak" label="Régularité">
      <div className="flex flex-1 items-center gap-3.5">
        <Flame active={active} />
        <div className="flex flex-col leading-none">
          <span className="font-display text-3xl font-bold tabular-nums text-white">
            {active ? streak : '—'}
          </span>
          <span className="mt-1 text-xs text-anthracite-300">
            {active
              ? streak === 1
                ? "semaine d'affilée"
                : "semaines d'affilée"
              : 'à démarrer'}
          </span>
        </div>
      </div>
    </WidgetShell>
  );
}

/**
 * Flamme SVG stylisée. Active = remplie sang avec dégradé + lueur ; inactive
 * = silhouette anthracite sans halo. Forme simplifiée (path à 1 courbe)
 * pour rester lisible à 32 px.
 */
function Flame({ active }: { readonly active: boolean }) {
  return (
    <svg
      viewBox="0 0 32 40"
      className="h-10 w-8 shrink-0"
      role="img"
      aria-hidden="true"
      style={
        active
          ? { filter: 'drop-shadow(0 0 6px rgba(204,74,89,0.55))' }
          : undefined
      }
    >
      <defs>
        <linearGradient id="flame-grad" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#7a1a25" />
          <stop offset="55%" stopColor="#cc4a59" />
          <stop offset="100%" stopColor="#f8c25d" />
        </linearGradient>
      </defs>
      {/* Silhouette principale — flamme avec base large et pointe légèrement
          inclinée. Construit avec une seule courbe + retour. */}
      <path
        d="M16 3
           C 19 9 24 12 24 19
           C 24 26 20 31 16 31
           C 12 31 8 26 8 19
           C 8 14 12 11 13 7
           C 13 9 14 11 16 12
           Z"
        fill={active ? 'url(#flame-grad)' : 'rgba(154,160,170,0.28)'}
      />
      {/* Cœur intérieur — gouttelette plus claire visible seulement en actif. */}
      {active && (
        <path
          d="M16 14
             C 17.5 17 20 19 20 22.5
             C 20 26 18 28.5 16 28.5
             C 14 28.5 12 26 12 22.5
             C 12 19.5 14 18 15 16
             Z"
          fill="#ffe7c2"
          opacity="0.85"
        />
      )}
    </svg>
  );
}

// =============================================================================
// Cycle — séances faites
// =============================================================================

function CycleWidget({ sessions, pct }: { readonly sessions: number; readonly pct: number }) {
  const pctSafe = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <TileLink to="/progres?tab=cycles">
      <WidgetShell testId="widget-cycle" label="Cycle">
        <div className="flex flex-1 items-center gap-3.5">
          <div className="relative inline-flex items-center justify-center">
            <ProgressRing value={pctSafe} total={100} size={56} strokeWidth={5} />
            <span className="absolute font-display text-[11px] font-semibold leading-none tabular-nums text-white">
              {pctSafe}%
            </span>
          </div>
          <div className="flex flex-col leading-none">
            <span className="font-display text-3xl font-bold tabular-nums text-white">{sessions}</span>
            <span className="mt-1 text-xs text-anthracite-300">
              {sessions > 1 ? 'séances faites' : 'séance faite'}
            </span>
          </div>
        </div>
      </WidgetShell>
    </TileLink>
  );
}

// =============================================================================
// Volume hebdo — repères atteints, une case par muscle suivi
// =============================================================================

const CELL_CLASS: Record<WeekVolumeCell, string> = {
  eleve: 'bg-sang-400',
  atteint: 'bg-sang-600',
  commence: 'bg-sang-800',
  rien: 'bg-anthracite-600',
};

function WeekVolumeWidget({ week }: { readonly week: WeekVolumeSummary }) {
  return (
    <TileLink to="/progres?tab=volume">
      <WidgetShell testId="widget-week-volume" label="Volume hebdo">
        <div className="flex flex-1 flex-col justify-center gap-2 leading-none">
          <div className="flex flex-col">
            <span className="flex items-baseline gap-1">
              <span className="font-display text-3xl font-bold tabular-nums text-white">
                {week.reached}
              </span>
              <span className="text-sm tabular-nums text-anthracite-300">/ {week.tracked}</span>
            </span>
            <span className="mt-1 text-xs text-anthracite-300">
              {week.reached > 1 ? 'objectifs atteints' : 'objectif atteint'}
            </span>
          </div>
          <div className="flex gap-1" aria-hidden="true">
            {week.cells.map((c, i) => (
              <span key={i} className={cn('h-1.5 flex-1 rounded-full', CELL_CLASS[c])} />
            ))}
          </div>
        </div>
      </WidgetShell>
    </TileLink>
  );
}

// =============================================================================
// Dernier record — étoile dorée, exercice, date
// =============================================================================

function RecordWidget({
  record,
  today,
}: {
  readonly record: LastRecordTile | null;
  readonly today: string;
}) {
  if (record === null) {
    return (
      <WidgetShell testId="widget-last-record" label="Dernier record">
        <div className="flex flex-1 flex-col justify-center gap-1">
          <span className="flex items-start gap-1.5">
            <Star className="fill-anthracite-600" />
            <span className="text-[15px] font-semibold leading-snug text-anthracite-200">
              Pas encore de record
            </span>
          </span>
          <span className="text-xs text-anthracite-300">dès ta 2ᵉ séance sur un exercice</span>
        </div>
      </WidgetShell>
    );
  }
  return (
    <TileLink to={`/progres?tab=force&exercice=${encodeURIComponent(record.exerciseId)}`}>
      <WidgetShell testId="widget-last-record" label="Dernier record">
        <div className="flex flex-1 flex-col justify-center gap-1">
          <span className="flex items-start gap-1.5">
            <Star className="fill-amber-400" />
            <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-white">
              {record.name}
            </span>
          </span>
          <span className="text-xs text-anthracite-300">{daysAgo(record.date, today)}</span>
        </div>
      </WidgetShell>
    </TileLink>
  );
}

function Star({ className }: { readonly className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden="true"
      className={cn('mt-0.5 shrink-0', className)}
    >
      <path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5-4.9-4.5 6.6-.8z" />
    </svg>
  );
}


// =============================================================================
// Bilan prêt — la 4e tuile mute quand le cycle est terminé
// =============================================================================

/**
 * Fin de cycle. L'entrée vers le bilan vivait dans un bandeau
 * inséré entre les widgets et le calendrier : il se collait à la grille et
 * poussait le calendrier vers le bas au moment précis où l'écran change
 * d'état. Elle prend maintenant la place de la tuile « Cycle », dont c'est
 * l'échéance. La grille 2×2 garde ses dimensions, rien ne se décale.
 *
 * Traitement plein sang (le rouge d'un bouton d'action principale, pas la
 * teinte discrète d'un bandeau) : à ce moment précis, c'est la seule chose à
 * faire sur cet écran — le calendrier s'arrête à la semaine 5, aucune séance
 * ne peut plus être planifiée avant d'être passé par là. Le halo et la
 * pulsation d'ouverture assument cette urgence. Une seule tuile rouge à
 * l'écran, donc aucune concurrence avec un autre accent.
 *
 * L'accent, la flèche et le libellé portent l'appel ensemble : la couleur ne
 * travaille jamais seule.
 */
function BilanReadyWidget() {
  return (
    <Link
      to="/cycle-bilan"
      data-testid="cycle-finished-banner"
      className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-950"
    >
      <WidgetShell
        testId="widget-cycle"
        label="Bilan"
        labelClassName="text-white/70"
        className={cn(
          'h-full border-sang-400/70 from-sang-600 to-sang-800',
          'shadow-glow-sang motion-safe:animate-finish-pulse',
        )}
      >
        <div className="flex flex-1 items-center justify-between gap-2">
          <div className="flex flex-col leading-none">
            <span className="font-display text-2xl font-bold leading-none text-white">
              Prêt
            </span>
            <span className="mt-1 text-xs text-white/80">cycle terminé</span>
          </div>
          <ChevronRight className="shrink-0 text-white" />
        </div>
      </WidgetShell>
    </Link>
  );
}

// =============================================================================
// Shell commun (Card + libellé), et tuile qui ouvre un écran
// =============================================================================

interface WidgetShellProps {
  readonly testId: string;
  readonly label: string;
  readonly className?: string;
  /** Surcharge la couleur du label (tuile à fond plein, cf. `BilanReadyWidget`). */
  readonly labelClassName?: string;
  readonly children: React.ReactNode;
}

function WidgetShell({
  testId,
  label,
  className,
  labelClassName,
  children,
}: WidgetShellProps) {
  return (
    <Card
      className={cn('flex h-full min-h-[104px] flex-col gap-2.5', className)}
      data-testid={testId}
    >
      <span
        className={cn(
          'flex items-center gap-1 text-xs uppercase tracking-wide text-anthracite-300',
          labelClassName,
        )}
      >
        {label}
      </span>
      {children}
    </Card>
  );
}

/** Tuile qui ouvre un écran, sans le signaler (pas de flèche : on le découvre). */
function TileLink({ to, children }: { readonly to: string; readonly children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="block rounded-2xl transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-950"
    >
      {children}
    </Link>
  );
}
