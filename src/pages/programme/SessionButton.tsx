import { Check } from '@/components/icons';
import { cn } from '@/lib/cn';

interface SessionButtonProps {
  readonly title: string;
  readonly detail?: string;
  /** Séance du jour faite : le bouton ouvre son bilan. */
  readonly done?: boolean;
  readonly onClick: () => void;
}

/** Le grand bouton de l'accueil : commencer, reprendre, ou relire la séance du jour. */
export function SessionButton({ title, detail, done = false, onClick }: SessionButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="btn-session"
      data-done={done}
      className={cn(
        'flex w-full flex-[1_0_4.75rem] court:flex-[1_0_3.5rem] court:gap-0.5 court:py-2 flex-col items-center justify-center gap-1.5 rounded-2xl border bg-gradient-to-b px-4 py-4 text-center transition active:scale-[0.98]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-graphite-950',
        done
          ? 'border-emerald-500/50 from-anthracite-700 to-anthracite-800'
          : 'border-sang-400/50 from-sang-600 to-sang-800',
      )}
    >
      <span className="flex items-center gap-2.5 font-display text-[1.75rem] font-bold leading-tight text-white">
        {done && <Check className="h-6 w-6 shrink-0 text-emerald-500" />}
        {title}
      </span>
      {detail !== undefined && (
        <span
          className={cn('text-base tabular-nums', done ? 'text-anthracite-200' : 'text-white/80')}
        >
          {detail}
        </span>
      )}
    </button>
  );
}
