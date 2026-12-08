/**
 * Pictogramme du matériel d'un exercice (bloc V, piste « B », formes pleines).
 *
 * Formes pleines plutôt qu'un trait : c'est ce qui reste lisible à 14-25 px,
 * téléphone posé sur le banc. Cinq dessins :
 *   - Barre : barre longue, deux disques de chaque côté ;
 *   - Haltères : haltère courte, inclinée (la distingue de la barre) ;
 *   - Machine : pile de plaques sous sa tige, goupille de sélection ;
 *   - Poulie : roue, câble et poignée triangulaire ;
 *   - Poids du corps (et lesté, assisté) : bonhomme en traction sous sa barre.
 *
 * Lesté et assisté partagent le dessin du poids du corps : `ChargeBadge` les
 * distingue par une marque en coin.
 */

import { ChargeType } from '@/engine/models';

interface ChargeIconProps {
  readonly charge: ChargeType;
  /** Taille en pixels. */
  readonly size?: number;
  readonly className?: string;
}

export function ChargeIcon({ charge, size = 14, className }: ChargeIconProps) {
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'currentColor',
    className,
    'aria-hidden': true,
  };

  switch (charge) {
    case ChargeType.BARBELL:
      return (
        <svg {...baseProps}>
          <rect x="1" y="11" width="22" height="2" rx="1" />
          <rect x="3" y="4.5" width="3.2" height="15" rx="1.1" />
          <rect x="6.7" y="7" width="2.2" height="10" rx="0.8" />
          <rect x="15.1" y="7" width="2.2" height="10" rx="0.8" />
          <rect x="17.8" y="4.5" width="3.2" height="15" rx="1.1" />
        </svg>
      );

    case ChargeType.DUMBBELL:
      return (
        <svg {...baseProps}>
          <g transform="rotate(-35 12 12)">
            <rect x="6" y="10.9" width="12" height="2.2" rx="1.1" />
            <rect x="2.5" y="6.5" width="5" height="11" rx="1.8" />
            <rect x="16.5" y="6.5" width="5" height="11" rx="1.8" />
          </g>
        </svg>
      );

    case ChargeType.MACHINE_STACK:
      return (
        <svg {...baseProps}>
          <rect x="5" y="2" width="14" height="2.4" rx="1.2" />
          <rect x="11.1" y="4" width="1.8" height="4" />
          <rect x="6" y="8" width="12" height="3.4" rx="0.9" />
          <rect x="6" y="12.3" width="12" height="3.4" rx="0.9" />
          <rect x="6" y="16.6" width="12" height="3.4" rx="0.9" />
          <rect x="17" y="13.4" width="4" height="1.2" rx="0.6" />
          <circle cx="21" cy="14" r="1.4" />
        </svg>
      );

    case ChargeType.CABLE:
      return (
        <svg {...baseProps}>
          <path
            fillRule="evenodd"
            d="M12 2.2a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 2.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Z"
          />
          <rect x="11.3" y="9.5" width="1.4" height="6.5" />
          <path fillRule="evenodd" d="M12 15.2 17 21.5H7Zm0 3.1-1.9 2h3.8Z" />
        </svg>
      );

    case ChargeType.BODYWEIGHT:
    case ChargeType.BODYWEIGHT_LOADED:
    case ChargeType.BODYWEIGHT_ASSISTED:
      return (
        <svg {...baseProps}>
          <rect x="2" y="1.6" width="20" height="2.2" rx="1.1" />
          <circle cx="12" cy="8" r="2.1" />
          <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            <path strokeWidth="2.2" d="M6 3 10.2 11M18 3l-4.2 8" />
            <path strokeWidth="3.4" d="M12 11v5" />
            <path strokeWidth="2.4" d="M12 16l-1.8 5.8M12 16l1.8 5.8" />
          </g>
        </svg>
      );

    default:
      return null;
  }
}
