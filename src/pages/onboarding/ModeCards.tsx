/**
 * Mode programme : le nombre de séances dans la semaine, avant la construction.
 * Et le nom des deux modes, pour le Profil.
 */

import { Stepper } from '@/components/Stepper';
import type { OnboardingDraft } from '@/lib/onboarding-state';
import { CardTitle } from './OnboardingFrame';

interface Props {
  readonly draft: OnboardingDraft;
  readonly onChange: (patch: Partial<OnboardingDraft>) => void;
}

/** Les deux modes, tels que le Profil les nomme. */
export const MODE_LABEL: Readonly<Record<'auto' | 'manual', string>> = {
  auto: 'Préparées par Kotsh, au jour le jour',
  manual: 'Ton programme, construit par toi',
};

/** Mode programme : combien de séances dans la semaine (les jours A, B, C…). */
export function SessionsCard({ draft, onChange }: Props) {
  return (
    <div className="flex min-h-full flex-col p-5">
      <CardTitle help="Si tu hésites, 3 ou 4 est un bon repère.">
        Combien de séances par semaine&nbsp;?
      </CardTitle>
      <div className="flex flex-1 items-center justify-center py-8">
        <div className="w-56" data-testid="sessions-per-week">
          <Stepper
            value={draft.sessionsPerWeek}
            onChange={(v) => onChange({ sessionsPerWeek: v })}
            min={2}
            max={6}
          />
        </div>
      </div>
    </div>
  );
}
