import { GuideTour, type TourStop } from '@/components/GuideTour';

const STOPS: readonly TourStop[] = [
  {
    target: '[data-testid="programme-widgets"]',
    side: 'below',
    wide: true,
    title: 'Indicateurs de progrès',
    text: "Les muscles qui ont eu assez de séries en 7 jours, l'exercice où tu as le plus progressé, et tes séances des 4 dernières semaines. Touche une ligne pour voir le détail.",
  },
  {
    target: '[data-testid="month-calendar"] [data-status="done"]',
    side: 'above',
    title: 'Tes séances',
    text: 'Touche un jour vert pour relire son bilan.',
  },
];

/** Premier retour à l'accueil : à quoi servent les lignes de progrès, puis le calendrier. */
export function HomeGuide({ sessionsDone }: { readonly sessionsDone: number }) {
  if (sessionsDone === 0) return null;
  return <GuideTour step="home" beginner={sessionsDone === 1} stops={STOPS} />;
}
