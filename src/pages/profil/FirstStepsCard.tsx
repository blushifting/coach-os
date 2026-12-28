import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/Card';
import { ChevronRight } from '@/components/icons';
import { replayFirstSteps, useReplayed, type FirstStep } from '@/lib/first-steps';
import { useCoachOsStore } from '@/store';

interface Screen {
  readonly id: string;
  readonly label: string;
  readonly steps: readonly FirstStep[];
  /** Écran à ouvrir tout de suite ; sinon, `when` dit quand les bulles reviendront. */
  readonly to?: string;
  readonly when?: string;
}

/** Revoir les bulles des premiers pas, écran par écran. */
export function FirstStepsCard({ onLeave }: { readonly onLeave: () => void }) {
  const hasSession = useCoachOsStore((s) => s.history.feedbacks.length > 0);

  const screens: Screen[] = [
    ...(hasSession
      ? [{ id: 'home', label: 'Accueil', steps: ['home'], to: '/programme' } as const]
      : []),
    {
      id: 'session',
      label: 'Séance et son bilan',
      steps: ['session', 'summary'],
      when: 'à ta prochaine séance',
    },
    ...(hasSession
      ? [
          {
            id: 'volume',
            label: 'Progrès, Volume',
            steps: ['volume'],
            to: '/progres?tab=volume',
          } as const,
        ]
      : []),
  ];

  return (
    <Card data-testid="aide-premiers-pas" padded={false}>
      <p className="px-3 pt-3 text-sm leading-relaxed text-anthracite-200">
        Revoir les bulles d'aide&nbsp;:
      </p>
      <ul className="divide-y divide-anthracite-800 px-3 pb-1">
        {screens.map((s) => (
          <ScreenRow key={s.id} screen={s} onLeave={onLeave} />
        ))}
      </ul>
    </Card>
  );
}

function ScreenRow({
  screen: { id, label, steps, to, when },
  onLeave,
}: {
  readonly screen: Screen;
  readonly onLeave: () => void;
}) {
  const navigate = useNavigate();
  const asked = useReplayed(steps[0]!);
  return (
    <li>
      <button
        type="button"
        data-testid={`replay-${id}`}
        disabled={to === undefined && asked}
        onClick={() => {
          replayFirstSteps(steps);
          if (to !== undefined) {
            onLeave();
            navigate(to);
          }
        }}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left text-sm font-medium text-white"
      >
        {label}
        {to !== undefined ? (
          <ChevronRight className="text-anthracite-300" />
        ) : (
          <span className={asked ? 'text-xs text-violet-200' : 'text-xs text-anthracite-300'}>
            {asked ? `Prévu ${when}` : when}
          </span>
        )}
      </button>
    </li>
  );
}
