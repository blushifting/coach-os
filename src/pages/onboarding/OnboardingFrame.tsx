/**
 * Une carte d'onboarding : retour et avancement en haut, une seule question, le
 * bouton en bas. Au nouveau passage (depuis le Profil ou le bilan), « Annuler »
 * à droite de la barre d'avancement.
 */

import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { ChevronLeft } from '@/components/icons';
import { cn } from '@/lib/cn';

interface FrameProps {
  /** Change à chaque carte : relance le glissement et remonte en haut. */
  readonly cardKey: string;
  /** Côté d'où arrive la carte : la suivante par la droite, la précédente par la gauche. */
  readonly direction: 'right' | 'left';
  /** Part du parcours faite, entre 0 et 1. */
  readonly progress: number;
  readonly onBack: (() => void) | null;
  readonly onCancel: (() => void) | null;
  readonly button: string;
  readonly onButton: () => void;
  readonly buttonDisabled?: boolean;
  /** Une autre voie, sous le bouton principal. */
  readonly secondary?: { readonly label: string; readonly onClick: () => void } | null;
  readonly error: string | null;
  readonly children: ReactNode;
}

export function OnboardingFrame({
  cardKey,
  direction,
  progress,
  onBack,
  onCancel,
  button,
  onButton,
  buttonDisabled = false,
  secondary = null,
  error,
  children,
}: FrameProps) {
  const mainRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (mainRef.current !== null) mainRef.current.scrollTop = 0;
  }, [cardKey]);
  return (
    <div className="flex h-full flex-col bg-anthracite-950">
      {/* `pl-12` : le K en filigrane de l'app occupe le coin haut gauche
          (`AppShell.BrandWatermark`) ; même hauteur et même décalage que lui. */}
      <header
        className="flex shrink-0 items-center gap-2 pl-12 pr-2"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 0.4rem)' }}
      >
        <div className="flex h-10 flex-1 items-center gap-1">
          <button
            type="button"
            onClick={onBack ?? undefined}
            disabled={onBack === null}
            aria-label="Revenir à l'écran précédent"
            data-testid="btn-prev"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-anthracite-200 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sang-500/60 disabled:invisible"
          >
            <ChevronLeft />
          </button>
          <div
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-anthracite-700"
            role="progressbar"
            aria-label="Avancement"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            data-testid="onboarding-progress"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-sang-700 to-sang-500 motion-safe:transition-[width] motion-safe:duration-300"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          {onCancel !== null ? (
            <Button variant="ghost" size="sm" onClick={onCancel} data-testid="btn-cancel-restart">
              Annuler
            </Button>
          ) : (
            <span className="w-11 shrink-0" />
          )}
        </div>
      </header>
      <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto">
        {/* Glissement court et fondu, du côté où l'on va. */}
        <div
          key={cardKey}
          className={cn(
            'h-full',
            direction === 'right'
              ? 'motion-safe:animate-card-in-right'
              : 'motion-safe:animate-card-in-left',
          )}
        >
          {children}
        </div>
      </main>
      {error !== null && (
        <div
          role="alert"
          data-testid="onboarding-error"
          className="mx-4 mb-2 rounded-xl border border-sang-700 bg-sang-900/30 px-3 py-2 text-sm text-sang-500"
        >
          {error}
        </div>
      )}
      <footer
        className="shrink-0 border-t border-anthracite-800 p-3"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}
      >
        <Button
          size="lg"
          fullWidth
          onClick={onButton}
          disabled={buttonDisabled}
          data-testid="btn-next"
        >
          {button}
        </Button>
        {secondary !== null && (
          <Button
            variant="secondary"
            size="md"
            fullWidth
            className="mt-2 !px-2 !text-[13px]"
            onClick={secondary.onClick}
            disabled={buttonDisabled}
            data-testid="btn-secondary"
          >
            {secondary.label}
          </Button>
        )}
      </footer>
    </div>
  );
}

/** Titre d'une carte, avec une ligne d'aide facultative. */
export function CardTitle({
  children,
  help,
}: {
  readonly children: ReactNode;
  readonly help?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-balance font-display text-3xl leading-tight tracking-wide text-white">
        {children}
      </h1>
      {help !== undefined && <p className="text-sm text-anthracite-300">{help}</p>}
    </div>
  );
}
