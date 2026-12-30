/**
 * Fin de l'onboarding en mode Kotsh : combien de séances compter pour remplir les
 * objectifs choisis. Une estimation, pas un réglage : rien n'est enregistré.
 */

import { Fragment } from 'react';
import type { Rhythm } from '@/engine/rhythm-estimate';
import { CardTitle } from './OnboardingFrame';

export function EndCard({ rhythms }: { readonly rhythms: readonly Rhythm[] }) {
  return (
    <div className="flex min-h-full flex-col p-5" data-testid="onboarding-end">
      <CardTitle>C'est prêt</CardTitle>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 py-6 text-center text-anthracite-200">
        {rhythms.length === 0 ? (
          <p className="max-w-[18rem] leading-relaxed">
            Même 5 séances de 90&nbsp;min par semaine ne suffiraient pas pour tous ces muscles.
            Certains resteront sous leur objectif.
          </p>
        ) : (
          <>
            <p>Pour remplir tes objectifs, compte environ</p>
            {rhythms.map(({ sessions, minutes }, i) => (
              <Fragment key={sessions}>
                {i > 0 && <span>ou</span>}
                <strong
                  className="font-display text-4xl font-bold leading-tight tabular-nums text-white"
                  data-testid="end-rhythm"
                >
                  {sessions}&nbsp;séances de {minutes}&nbsp;min
                </strong>
              </Fragment>
            ))}
            <p>par semaine</p>
            <p className="mt-3 max-w-[17rem] text-sm leading-relaxed">
              C'est un ordre d'idée. À chaque séance, tu diras le temps que tu as.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
