/**
 * Pastille du matériel d'un exercice (bloc V : piste « B · 5 · ii », planche
 * `maquettes/blocV_logos.html` du dossier de documentation).
 *
 * Pastille ronde, pictogramme `ChargeIcon` à 78 % de la pastille, sur un fond
 * « métal » à peine teinté par famille : acier froid (barre), fonte chaude
 * (haltères), chrome (machine), graphite (poulie), sang (poids du corps). Ces
 * gris restent hors du code couleur (bleu = information, violet = aide,
 * or = records) : c'est le dessin qui identifie, la teinte ne fait qu'aider.
 *
 * Lesté et assisté reprennent le dessin du poids du corps, avec une marque en
 * coin : un disque pour lesté, une flèche vers le haut pour assisté.
 */

import { ChargeType } from '@/engine/models';
import { ChargeIcon } from './ChargeIcon';

interface ChargeBadgeProps {
  readonly charge: ChargeType;
  /** Diamètre de la pastille en pixels. */
  readonly size?: number;
  readonly className?: string;
}

const POIDS_DU_CORPS = 'bg-sang-700/35 shadow-[inset_0_0_0_1px_rgba(182,42,58,0.4)] text-[#f3d4d8]';

const STYLE_BY_CHARGE: Record<ChargeType, string> = {
  [ChargeType.BARBELL]: 'bg-[#2a323d] shadow-[inset_0_0_0_1px_#4a5668] text-[#d3dbe6]',
  [ChargeType.DUMBBELL]: 'bg-[#342c27] shadow-[inset_0_0_0_1px_#5a4c42] text-[#eadcd0]',
  [ChargeType.MACHINE_STACK]: 'bg-[#3a3e44] shadow-[inset_0_0_0_1px_#5d636b] text-[#f2f4f6]',
  [ChargeType.CABLE]: 'bg-[#2e3138] shadow-[inset_0_0_0_1px_#5a606b] text-[#e6e8ec]',
  [ChargeType.BODYWEIGHT]: POIDS_DU_CORPS,
  [ChargeType.BODYWEIGHT_LOADED]: POIDS_DU_CORPS,
  [ChargeType.BODYWEIGHT_ASSISTED]: POIDS_DU_CORPS,
};

const LABEL_BY_CHARGE: Record<ChargeType, string> = {
  [ChargeType.BARBELL]: 'Barre',
  [ChargeType.DUMBBELL]: 'Haltères',
  [ChargeType.MACHINE_STACK]: 'Machine',
  [ChargeType.CABLE]: 'Poulie',
  [ChargeType.BODYWEIGHT]: 'Poids du corps',
  [ChargeType.BODYWEIGHT_LOADED]: 'Lesté',
  [ChargeType.BODYWEIGHT_ASSISTED]: 'Assisté',
};

/** Marque en coin de lesté (disque) et d'assisté (flèche vers le haut). */
function Marque({ charge }: { readonly charge: ChargeType }) {
  if (charge === ChargeType.BODYWEIGHT_LOADED) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-[78%] w-[78%]">
        <path
          fillRule="evenodd"
          d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 6.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"
        />
      </svg>
    );
  }
  if (charge === ChargeType.BODYWEIGHT_ASSISTED) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-[78%] w-[78%]"
      >
        <path d="M12 20V5M6 11l6-6 6 6" />
      </svg>
    );
  }
  return null;
}

export function ChargeBadge({ charge, size = 28, className }: ChargeBadgeProps) {
  const marque =
    charge === ChargeType.BODYWEIGHT_LOADED || charge === ChargeType.BODYWEIGHT_ASSISTED;
  return (
    <span
      title={LABEL_BY_CHARGE[charge]}
      aria-label={LABEL_BY_CHARGE[charge]}
      data-testid={`charge-badge-${charge}`}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${STYLE_BY_CHARGE[charge]} ${className ?? ''}`}
      style={{ width: size, height: size }}
    >
      <ChargeIcon charge={charge} size={Math.round(size * 0.78)} />
      {marque && (
        <span
          aria-hidden
          className="absolute -bottom-[3px] -right-[3px] flex h-[44%] w-[44%] items-center justify-center rounded-full bg-anthracite-950 ring-[1.5px] ring-anthracite-900"
        >
          <Marque charge={charge} />
        </span>
      )}
    </span>
  );
}
