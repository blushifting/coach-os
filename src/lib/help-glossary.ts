export type HelpTopic =
  | 'plafond'
  | 'reserve'
  | 'cycle'
  | 'poly'
  | 'iso'
  | 'etire'
  | 'volumeHebdo'
  | 'vminmax'
  | 'intention'
  | 'vsSem1'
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
      "Charge max estimée pour 1 répétition sur un exo donné — aussi appelée 1RM ou e1RM dans le jargon muscu. " +
      "Calculée automatiquement par Kotsh à partir de tes meilleures séries (formule d'Epley étendue) : " +
      "pas besoin de tester un vrai 1RM, c'est plus sûr. " +
      "Sur les exos au poids du corps (tractions, dips…), le plafond inclut ton poids de corps, pas juste la charge ajoutée. " +
      "Il se met à jour à chaque séance : c'est ta courbe de progression, même quand la charge et les reps changent.",
  },
  reserve: {
    title: 'Réserve',
    body:
      "Le nombre de reps que tu aurais encore pu faire avant l'échec. " +
      "2 en réserve, c'est t'arrêter 2 reps avant de bloquer. " +
      "L'échelle : 4+ = encore facile, 3 = confortable, " +
      "2 = dur mais gérable, 1 = à la limite, " +
      "échec = plus aucune rep possible. " +
      "Kotsh s'en sert pour mesurer ton Plafond : " +
      "plus tu es honnête, plus la mesure est juste. " +
      "(Aussi appelé RIR ou RPE dans la littérature.)",
  },
  cycle: {
    title: 'Cycle',
    body: "Période de 5 semaines, avec le même programme chaque semaine. À la fin, tu fais le bilan.",
  },
  poly: {
    title: 'Polyarticulaire',
    body: 'Mobilise plusieurs articulations à la fois. Squat, développé couché, rowing… Les exercices les plus rentables pour gagner en force.',
  },
  iso: {
    title: 'Isolation',
    body: 'Mobilise une seule articulation. Curl biceps, leg extension, élévation latérale. Pour cibler un muscle précis.',
  },
  etire: {
    title: 'Étiré (lengthened bias)',
    body: 'Variante où le muscle est travaillé en position allongée — meilleure stimulation pour la prise de muscle. Ex : curl incliné pour le biceps, extension triceps au-dessus de la tête.',
  },
  volumeHebdo: {
    title: 'Volume hebdo',
    body: 'Nombre de séries par muscle par semaine. La variable la plus puissante pour grossir : seuil critique autour de 10 séries/sem/muscle (Schoenfeld 2017).',
  },
  vminmax: {
    title: 'Repères de volume',
    body: "Chaque barre de volume porte un seul repère. Muscle à développer : le seuil de croissance, en dessous duquel il progresse peu. Muscle à entretenir : le plancher d'entretien, autour de 40 % de ce seuil, qui suffit à le garder. Muscle sans objectif : pas de repère, on compte tes séries. Le bout de la barre, c'est 20 séries par semaine : au-delà, le volume est élevé. Rien d'interdit, mais le gain en plus devient incertain.",
  },
  intention: {
    title: 'Développer, entretenir ou sans objectif',
    body: "Développer : faire progresser ce muscle. Entretenir : maintenir ce muscle à son niveau. Sans objectif : muscle travaillé occasionnellement, pas en priorité.",
  },
  vsSem1: {
    title: 'Progression intra-cycle',
    body: "Comparaison de la charge actuelle avec celle de la semaine 1 du cycle en cours. Mesure la progression nette sur le cycle.",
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
      "Pourcentage de séances effectivement faites sur les séances planifiées du cycle (5 semaines). " +
      "C'est l'indicateur le plus simple pour suivre ta régularité.",
  },
  echec: {
    title: 'Échec',
    body:
      "Le point où tu ne peux plus faire une seule rep de plus, même en forçant — la barre ne monte plus. " +
      "C'est l'intensité maximale d'une série : 0 rep en réserve. " +
      "En calibration, c'est ce qui permet de mesurer ton vrai Plafond.",
  },
};
