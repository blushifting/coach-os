/**
 * Fin de l'onboarding en mode Kotsh : le point de départ, calculé d'après les
 * muscles et les exercices choisis. Ce n'est pas un réglage : la première semaine
 * suit ce rythme, puis l'app apprend le vrai.
 */

import type { StartingWeek } from '@/lib/onboarding-estimate';
import { CardTitle } from './OnboardingFrame';

export function EndCard({ estimate }: { readonly estimate: StartingWeek }) {
  return (
    <div className="flex min-h-full flex-col p-5" data-testid="onboarding-end">
      <CardTitle>C'est prêt</CardTitle>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 py-6 text-center">
        <p className="text-sm text-anthracite-200">Pour commencer, compte environ</p>
        <div className="flex flex-col items-center gap-5">
          <Figure
            value={estimate.sessions}
            unit={estimate.sessions > 1 ? 'séances' : 'séance'}
            below="par semaine"
            testId="end-sessions"
          />
          <span aria-hidden="true" className="h-px w-16 bg-anthracite-600" />
          <Figure value={estimate.minutes} unit="min" below="par séance" testId="end-minutes" />
        </div>
        <p className="max-w-[17rem] text-sm leading-relaxed text-anthracite-200">
          Ce n'est qu'un point de départ. Viens quand tu veux&nbsp;: Kotsh apprend ton rythme.
        </p>
      </div>
    </div>
  );
}

function Figure({
  value,
  unit,
  below,
  testId,
}: {
  readonly value: number;
  readonly unit: string;
  readonly below: string;
  readonly testId: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5" data-testid={testId}>
      <span className="flex items-baseline gap-2 font-display leading-none text-white">
        <span className="text-6xl font-bold tabular-nums">{value}</span>
        <span className="text-3xl font-semibold">{unit}</span>
      </span>
      <span className="text-base text-anthracite-200">{below}</span>
    </div>
  );
}
