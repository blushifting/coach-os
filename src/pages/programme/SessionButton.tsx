import type { ReactNode } from 'react';
import { ChevronRight, Check } from '@/components/icons';
import { cn } from '@/lib/cn';

interface SessionButtonProps {
  readonly title: string;
  readonly detail: string;
  /** Séance du jour faite : le bouton ouvre son bilan. */
  readonly done?: boolean;
  readonly onClick: () => void;
}

/** Le grand bouton de l'accueil : commencer, reprendre, ou relire la séance du jour. */
export function SessionButton({ title, detail, done = false, onClick }: SessionButtonProps) {
  const icon: ReactNode = done ? (
    <Check className="h-6 w-6 shrink-0 text-emerald-500" />
  ) : (
    <ChevronRight className="h-6 w-6 shrink-0 text-white" />
  );
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="btn-session"
      data-done={done}
      className={cn(
        'flex min-h-[96px] w-full items-center justify-between gap-3 rounded-2xl border bg-gradient-to-b px-4 py-4 text-left transition active:scale-[0.98]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-950',
        done
          ? 'border-emerald-500/50 from-anthracite-700 to-anthracite-800'
          : 'border-sang-400/50 from-sang-600 to-sang-800',
      )}
    >
      <span className="flex min-w-0 flex-col gap-1.5">
        <span className="font-display text-[1.6rem] font-bold leading-tight text-white">
          {title}
        </span>
        <span className={cn('text-sm tabular-nums', done ? 'text-anthracite-200' : 'text-white/80')}>
          {detail}
        </span>
      </span>
      {icon}
    </button>
  );
}
