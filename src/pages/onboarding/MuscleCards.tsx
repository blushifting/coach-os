/**
 * Les muscles en deux cartes : à développer, puis à entretenir. Chacun se choisit
 * sur la silhouette ou par son nom, dans les bulles dessous. Sans ordre entre
 * eux. Le haut des deux cartes a la même hauteur : la silhouette ne bouge pas,
 * on croit changer d'option sur la même page.
 *
 * Les conseils d'« Équilibre » sont sur la seconde carte. La sélection par défaut
 * remplit les deux d'un coup et mène à sa propre carte, qui montre le résultat.
 */

import type { ReactNode } from 'react';
import { AnatomicalSilhouette, type SilhouetteStatus } from '@/components/AnatomicalSilhouette';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { MUSCLES } from '@/engine/models';
import { cn } from '@/lib/cn';
import { muscleLabel } from '@/lib/progress';
import { computeBalanceSuggestions, type OnboardingDraft } from '@/lib/onboarding-state';

interface Props {
  readonly draft: OnboardingDraft;
  readonly onChange: (patch: Partial<OnboardingDraft>) => void;
}

export function DevelopCard({
  draft,
  onChange,
  onPreset,
}: Props & { readonly onPreset: () => void }) {
  const toggle = (muscle: string) => {
    const develop = new Set(draft.develop);
    const maintenance = new Set(draft.maintenance);
    maintenance.delete(muscle);
    if (!develop.delete(muscle)) develop.add(muscle);
    onChange({ develop, maintenance });
  };
  return (
    <Body
      title="Quels muscles veux‑tu développer ?"
      draft={{ ...draft, maintenance: new Set() }}
      onMuscle={toggle}
      state={(m) => (draft.develop.has(m) ? 'develop' : 'free')}
    >
      {/* Toujours là, même après avoir commencé à choisir : il remplace la sélection. */}
      <Button
        variant="secondary"
        className="self-center"
        data-testid="preset-default"
        onClick={onPreset}
      >
        Sélection par défaut (full-body)
      </Button>
    </Body>
  );
}

export function MaintainCard({ draft, onChange }: Props) {
  const toggle = (muscle: string) => {
    if (draft.develop.has(muscle)) return;
    const maintenance = new Set(draft.maintenance);
    if (!maintenance.delete(muscle)) maintenance.add(muscle);
    onChange({ maintenance });
  };
  const advice = computeBalanceSuggestions(draft.develop, draft.maintenance).map((g) => g.muscle);
  return (
    <Body
      title="Et lesquels entretenir ?"
      help="Pour garder leur niveau, avec moins de séries."
      draft={draft}
      onMuscle={toggle}
      state={(m) =>
        draft.develop.has(m) ? 'taken' : draft.maintenance.has(m) ? 'maintain' : 'free'
      }
    >
      {advice.length > 0 && (
        <Card className="flex flex-col gap-2" data-testid="balance-advice">
          <p className="text-sm leading-relaxed text-anthracite-200">
            Pour compléter ceux que tu développes, si tu veux&nbsp;:{' '}
            <span className="text-white">{advice.map(muscleLabel).join(', ')}</span>.
          </p>
          <Button
            variant="ghost"
            size="sm"
            data-testid="balance-accept"
            onClick={() => onChange({ maintenance: new Set([...draft.maintenance, ...advice]) })}
          >
            {advice.length > 1 ? `Ajouter ces ${advice.length} muscles` : 'Ajouter ce muscle'}
          </Button>
        </Card>
      )}
    </Body>
  );
}

/**
 * Le préset full-body appliqué : la silhouette aux deux couleurs, et les deux
 * listes. Lu dans le brouillon : un muscle laissé de côté ensuite n'y est plus.
 */
export function PresetCard({ draft }: { readonly draft: OnboardingDraft }) {
  const tints: Record<string, SilhouetteStatus> = {};
  for (const m of draft.maintenance) tints[m] = 'ok';
  for (const m of draft.develop) tints[m] = 'highlight';
  const names = (set: ReadonlySet<string>) =>
    MUSCLES.filter((m) => set.has(m)).map(muscleLabel).join(', ');
  return (
    <div className="flex flex-col gap-4 p-4" data-testid="preset-card">
      <div className="flex h-[5.5rem] flex-col gap-1.5">
        <h1 className="text-balance font-display text-3xl leading-tight tracking-wide text-white">
          Ta sélection full-body
        </h1>
        <p className="text-sm text-anthracite-300">
          Les grands mouvements, plus quelques muscles pour l'équilibre.
        </p>
      </div>
      <AnatomicalSilhouette
        highlights={tints}
        palette="objective"
        view="both"
        className="mx-auto h-[250px] w-auto"
        testId="preset-silhouette"
      />
      <dl className="flex flex-col gap-3 text-sm leading-snug">
        <PresetGroup label="À développer" dot="bg-amber-400" muscles={names(draft.develop)} />
        <PresetGroup
          label="À entretenir"
          dot="bg-yellow-700"
          muscles={names(draft.maintenance)}
        />
      </dl>
    </div>
  );
}

function PresetGroup({
  label,
  dot,
  muscles,
}: {
  readonly label: string;
  readonly dot: string;
  readonly muscles: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="flex items-center gap-1.5 text-xs text-anthracite-300">
        <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-full', dot)} />
        {label}
      </dt>
      <dd className="text-white">{muscles}</dd>
    </div>
  );
}

type BubbleState = 'free' | 'develop' | 'maintain' | 'taken';

function Body({
  title,
  help,
  draft,
  onMuscle,
  state,
  children,
}: {
  readonly title: string;
  readonly help?: string;
  readonly draft: OnboardingDraft;
  readonly onMuscle: (muscle: string) => void;
  readonly state: (muscle: string) => BubbleState;
  readonly children?: ReactNode;
}) {
  const tints: Record<string, SilhouetteStatus> = {};
  for (const m of draft.maintenance) tints[m] = 'ok';
  for (const m of draft.develop) tints[m] = 'highlight';
  return (
    <div className="flex flex-col gap-4 p-4">
      {/* Même hauteur sur les deux cartes : la silhouette ne bouge pas d'une carte à l'autre. */}
      <div className="flex h-[5.5rem] flex-col gap-1.5">
        <h1 className="text-balance font-display text-3xl leading-tight tracking-wide text-white">
          {title}
        </h1>
        {help !== undefined && <p className="text-sm text-anthracite-300">{help}</p>}
      </div>
      <AnatomicalSilhouette
        highlights={tints}
        palette="objective"
        view="both"
        onMuscleClick={onMuscle}
        className="mx-auto h-[250px] w-auto"
        testId="onboarding-silhouette"
      />
      {children}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Muscles">
        {MUSCLES.map((m) => {
          const s = state(m);
          return (
            <button
              key={m}
              type="button"
              disabled={s === 'taken'}
              aria-pressed={s === 'develop' || s === 'maintain'}
              onClick={() => onMuscle(m)}
              data-testid={`muscle-${m}`}
              className={cn(
                'flex min-h-[40px] items-center rounded-full border px-3 text-[13px] transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60',
                s === 'develop' && 'border-amber-400 bg-amber-400/15 text-amber-300',
                s === 'maintain' && 'border-yellow-700 bg-yellow-700/20 text-yellow-600',
                s === 'taken' && 'border-amber-400/40 text-amber-300/60',
                s === 'free' && 'border-anthracite-600 bg-anthracite-800 text-anthracite-100',
              )}
            >
              {muscleLabel(m)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
