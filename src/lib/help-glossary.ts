export type HelpTopic =
  | 'plafond'
  | 'reserve'
  | 'cycle'
  | 'poly'
  | 'iso'
  | 'synergiste'
  | 'etire'
  | 'volumeHebdo'
  | 'vminmax'
  | 'intention'
  | 'prDuJour'
  | 'adherence'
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
  reserve: {
    title: 'Réserve',
    body:
      "Le nombre de reps que tu aurais encore pu faire avant l'échec. " +
      "2 en réserve : tu aurais pu en faire 2 de plus. " +
      "L'échelle : 4+ = facile, 3 = confortable, 2 = dur, 1 = très dur, " +
      "0 = échec, plus aucune rep possible. " +
      "Tu hésites entre 2 et 3 ? Place le rond entre les deux : 2,5. " +
      "Kotsh s'en sert pour mesurer ton Plafond : " +
      "plus tu es honnête, plus la mesure est juste.",
  },
  cycle: {
    title: 'Cycle',
    body: "Une période de 5 semaines. À la fin, tu fais le bilan, puis tu commences le cycle suivant. Tes charges et tes Plafonds sont gardés.",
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
    title: 'Volume hebdo',
    body:
      "Le nombre de séries faites pour un muscle dans la semaine. C'est ce qui compte le plus pour le faire grossir. " +
      "Une série compte en entier pour le muscle principal de l'exercice, et pour une demie pour les muscles synergistes, ceux qui aident. " +
      "Exemple : une série de développé couché compte 1 pour les pectoraux et 0,5 pour les triceps.",
  },
  vminmax: {
    title: 'Objectif de séries',
    body:
      "Le trait sur une barre de volume : le nombre de séries à atteindre dans la semaine pour ce muscle. " +
      "À développer : autour de 10 selon le muscle. En dessous, il progresse peu. " +
      "À entretenir : un peu moins de la moitié, assez pour le garder à son niveau. " +
      "Sans objectif : pas de trait. " +
      "Au-delà de 20 séries par semaine, le volume est élevé : rien d'interdit, mais le gain en plus est incertain.",
  },
  intention: {
    title: 'Développer, entretenir ou sans objectif',
    body: "Développer : faire progresser ce muscle. Entretenir : maintenir ce muscle à son niveau. Sans objectif : muscle travaillé occasionnellement, pas en priorité.",
  },
  prDuJour: {
    title: 'Record personnel',
    body:
      "Tu bats un record quand ta séance sur un exercice dépasse ta meilleure séance passée d'au moins l'équivalent de 2 reps : par exemple, 2 reps de plus à la même charge, ou une charge plus lourde pour autant de reps. " +
      "Kotsh compare tes séances grâce au Plafond, qui tient compte de la charge, des reps et de ta Réserve : le calcul reste juste même quand la charge change. " +
      "La première séance d'un exercice n'est jamais un record : il n'y a rien à battre. " +
      "Une étoile marque chaque record, dans le bilan de séance et sur les courbes de force.",
  },
  adherence: {
    title: 'Assiduité',
    body:
      "Nombre moyen de séances faites par semaine sur le cycle. " +
      "C'est l'indicateur le plus simple pour suivre ta régularité.",
  },
  echec: {
    title: 'Échec',
    body:
      "Le point où tu ne peux plus faire une seule rep de plus, même en forçant — la barre ne monte plus. " +
      "C'est 0 en réserve. " +
      "Tu n'as pas besoin d'aller jusque-là : t'arrêter quand il te reste 1 ou 2 reps suffit.",
  },
};
