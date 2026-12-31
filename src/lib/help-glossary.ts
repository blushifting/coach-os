export type HelpTopic =
  | 'plafond'
  | 'forceGlobale'
  | 'reserve'
  | 'poly'
  | 'iso'
  | 'synergiste'
  | 'etire'
  | 'volumeHebdo'
  | 'vminmax'
  | 'intention'
  | 'echec';

export interface HelpEntry {
  readonly title: string;
  readonly body: string;
}

export const HELP_GLOSSARY: Readonly<Record<HelpTopic, HelpEntry>> = {
  plafond: {
    title: 'Plafond',
    body:
      "La charge maximale que tu pourrais soulever une seule fois sur un exercice (on dit aussi 1RM). " +
      "Kotsh l'estime à partir de tes séries, sans que tu aies à la tester : " +
      "plus tu fais de reps à une charge, plus ton Plafond est haut. " +
      "Pour les tractions et les dips, il compte aussi ton poids. " +
      "Il se met à jour après chaque séance.",
  },
  forceGlobale: {
    title: 'Force globale',
    body:
      "De combien tes Plafonds ont monté sur la période, tous exercices réunis. " +
      "Kotsh classe tes exercices du plus petit progrès au plus grand et prend celui du milieu : " +
      "un seul exercice qui monte très vite ne change pas le chiffre. " +
      "Un exercice compte à partir de 4 séances.",
  },
  reserve: {
    title: 'Reps encore possibles',
    body:
      "Combien tu aurais pu en faire de plus avant l'échec. " +
      "2 : tu aurais pu en faire 2 de plus. " +
      "L'échelle : 4+ = facile, 3 = confortable, 2 = dur, 1 = très dur, " +
      "0 = échec, plus aucune rep possible. " +
      "Tu hésites entre 2 et 3 ? Place le rond entre les deux : 2,5. " +
      "Kotsh s'en sert pour mesurer ton Plafond : " +
      "plus tu es honnête, plus la mesure est juste.",
  },
  poly: {
    title: 'Polyarticulaire',
    body: 'Mobilise plusieurs articulations à la fois. Squat, développé couché, rowing… Les exercices les plus rentables pour gagner en force.',
  },
  iso: {
    title: 'Isolation',
    body: 'Mobilise une seule articulation. Curl biceps, leg extension, élévation latérale. Pour cibler un muscle précis.',
  },
  synergiste: {
    title: 'Muscle synergiste',
    body:
      "Un muscle qui aide le muscle principal d'un exercice. " +
      "Exemple : au développé couché, les triceps aident les pectoraux. " +
      "Chaque série compte alors pour une demi-série de triceps.",
  },
  etire: {
    title: 'Étiré (lengthened bias)',
    body: 'Variante où le muscle est travaillé en position allongée — meilleure stimulation pour la prise de muscle. Ex : curl incliné pour le biceps, extension triceps au-dessus de la tête.',
  },
  volumeHebdo: {
    title: 'Volume',
    body:
      "Le nombre de séries faites pour un muscle en 7 jours. C'est ce qui compte le plus pour le faire grossir. " +
      "Une série compte en entier pour le muscle principal de l'exercice, et pour une demie pour les muscles synergistes, ceux qui aident. " +
      "Exemple : une série de développé couché compte 1 pour les pectoraux et 0,5 pour les triceps.",
  },
  vminmax: {
    title: 'Objectif de séries',
    body:
      "Le trait sur une barre de volume : le nombre de séries à atteindre en 7 jours pour ce muscle. " +
      "À développer : autour de 10 selon le muscle. En dessous, il progresse peu. " +
      "À entretenir : un peu moins de la moitié, assez pour le garder à son niveau. " +
      "Sans objectif : pas de trait. " +
      "Au-delà de 20 séries en 7 jours, le volume est élevé : rien d'interdit, mais le gain en plus est incertain.",
  },
  intention: {
    title: 'Développer, entretenir ou sans objectif',
    body: "Développer : faire progresser ce muscle. Entretenir : maintenir ce muscle à son niveau. Sans objectif : muscle travaillé occasionnellement, pas en priorité.",
  },
  echec: {
    title: 'Échec',
    body:
      "Le point où tu ne peux plus faire une seule rep de plus, même en forçant — la barre ne monte plus. " +
      "Il reste 0 rep possible. " +
      "Tu n'as pas besoin d'aller jusque-là : t'arrêter quand il te reste 1 ou 2 reps suffit.",
  },
};
