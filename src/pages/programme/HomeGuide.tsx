import { GuideTour, type TourStop } from '@/components/GuideTour';

const STOPS: readonly TourStop[] = [
  {
    target: '[data-testid="programme-widgets"]',
    side: 'below',
    wide: true,
    title: 'Indicateurs de progrès',
    text: "À gauche, les muscles qui ont eu assez de séries en 7 jours. À droite, l'exercice où tu as le plus progressé. Touche une tuile pour voir le détail.",
  },
  {
    target: '[data-testid="month-calendar"] [data-status="done"]',
    side: 'above',
    title: 'Tes séances',
    text: 'Touche un jour vert pour relire son bilan.',
  },
];

/** Premier retour à l'accueil : à quoi servent les tuiles, puis le calendrier. */
export function HomeGuide({ sessionsDone }: { readonly sessionsDone: number }) {
  if (sessionsDone === 0) return null;
  return <GuideTour step="home" beginner={sessionsDone === 1} stops={STOPS} />;
}
