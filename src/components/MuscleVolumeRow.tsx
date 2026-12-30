import { cn } from '@/lib/cn';
import { muscleLabel, type CoverageStatus } from '@/lib/progress';
import { formatSets, VolumeBar, VOLUME_TEXT } from './VolumeBar';

interface MuscleVolumeRowProps {
  readonly muscle: string;
  /** Séries pondérées sur la période. */
  readonly sets: number;
  readonly mark: number | null;
  readonly status: CoverageStatus;
  /** Échelle commune des lignes de l'écran (`volumeScale`). */
  readonly scale: number;
  /** Bilan de séance : la part apportée par la séance, en blanc. */
  readonly gained?: number;
  readonly delayMs?: number;
  readonly testId: string;
}

/** Une ligne par muscle : son nom, sa barre, « 8 / 10 ». */
export function MuscleVolumeRow({
  muscle,
  sets,
  mark,
  status,
  scale,
  gained,
  delayMs,
  testId,
}: MuscleVolumeRowProps) {
  return (
    <div
      className="grid min-h-[34px] grid-cols-[6.75rem_1fr_3.5rem] items-center gap-2.5 text-sm"
      data-testid={`${testId}-muscle-${muscle}`}
    >
      <span className="leading-tight text-anthracite-100">{muscleLabel(muscle)}</span>
      <VolumeBar
        sets={sets}
        mark={mark}
        status={status}
        scale={scale}
        size="md"
        gained={gained}
        delayMs={delayMs}
        testId={`${testId}-bar-${muscle}`}
      />
      <span className={cn('text-right font-semibold tabular-nums', VOLUME_TEXT[status])}>
        {formatSets(sets)}
        {mark !== null && (
          <span className="text-xs font-normal text-anthracite-300"> / {formatSets(mark)}</span>
        )}
      </span>
    </div>
  );
}
