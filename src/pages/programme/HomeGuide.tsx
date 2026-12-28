import { GuideTour, type TourStop } from '@/components/GuideTour';

interface HomeGuideProps {
  /** Séances faites, tous cycles confondus. */
  readonly sessionsDone: number;
  /** Cycle fini : il n'y a plus de jour à prévoir dans le calendrier. */
  readonly cycleFinished: boolean;
  /** Demain, `YYYY-MM-DD`. */
  readonly tomorrow: string;
}

/** Premier retour à l'accueil : prévoir la suite, puis à quoi servent les tuiles. */
export function HomeGuide({ sessionsDone, cycleFinished, tomorrow }: HomeGuideProps) {
  if (sessionsDone === 0) return null;
  const stops: TourStop[] = [
    ...(cycleFinished
      ? []
      : [
          {
            target: `[data-testid="day-${tomorrow}"]`,
            side: 'above' as const,
            title: 'Prochaine séance',
            text: 'Tu peux planifier tes futures séances. Le jour même, commence ta séance en touchant sa case.',
          },
        ]),
    {
      target: '[data-testid="programme-widgets"]',
      side: 'below',
      wide: true,
      title: 'Indicateurs de progrès',
      text: 'Suis tes progrès : ta régularité de semaine en semaine, ton avancement dans ton cycle de 5 semaines, tes objectifs de volume hebdomadaire et tes records de force.',
    },
  ];
  return <GuideTour step="home" beginner={sessionsDone === 1} stops={stops} />;
}
