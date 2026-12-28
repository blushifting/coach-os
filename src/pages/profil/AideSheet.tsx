/**
 * Sheet d'aide.
 *
 * Sections :
 *  1. Prise en main : revoir les bulles d'un écran, et mini-guides
 *     (première séance, après-séance, cycle).
 *  2. Glossaire : entrées de `HELP_GLOSSARY` listées dans `GLOSSARY_ORDER`.
 *  3. Questions fréquentes : comportements contre-intuitifs du modèle.
 *  4. Sources scientifiques : références du moteur de prescription.
 */

import { Card } from '@/components/Card';
import { Sheet } from '@/components/Sheet';
import { HELP_GLOSSARY, type HelpTopic } from '@/lib/help-glossary';
import { FirstStepsCard } from './FirstStepsCard';

interface AideSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

interface Tutorial {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

const TUTORIALS: readonly Tutorial[] = [
  {
    id: 'first-session',
    title: 'Première séance',
    body:
      "À ta première séance, Kotsh propose des charges d'après ton poids : change-les " +
      "si elles ne vont pas. Arrête chaque série quand il te reste 1 ou 2 reps : c'est " +
      "assez pour mesurer ton Plafond.",
  },
  {
    id: 'feedback',
    title: 'Après chaque séance',
    body:
      "En fin de séance, Kotsh récapitule tes séries et recalcule ton Plafond. " +
      "La prochaine fois, tes charges et tes reps partiront de ce que tu viens " +
      "de faire. Rien à régler à la main.",
  },
  {
    id: 'cycle',
    title: 'Comprendre le cycle',
    body:
      'Un cycle dure 5 semaines, avec les mêmes objectifs chaque semaine. ' +
      'À la fin, Kotsh te montre un bilan : ce que tu as fait, et les muscles qui ont ' +
      'progressé ou non. Tu choisis alors de continuer ou de changer tes ' +
      'objectifs.',
  },
];

interface FaqItem {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

/**
 * FAQ qui explique les comportements contre-intuitifs du modèle.
 * Chaque entrée référence implicitement une source listée dans `SOURCES`.
 * Volontairement court : ne pas re-rédiger un cours, juste lever les
 * "pourquoi l'app fait-elle ça ?" qui reviennent à l'usage.
 */
const FAQ: readonly FaqItem[] = [
  {
    id: 'prio-2-sur-3',
    question:
      "Pourquoi un muscle à développer n'apparaît que 2 fois sur 3 séances ?",
    answer:
      "Schoenfeld 2019 (méta-analyse fréquence) montre que 2 séances/semaine " +
      "est optimal pour faire grossir un muscle : passer à 3× même volume total ne donne " +
      "pas plus de gain et coûte plus en récupération. Kotsh divise ton volume " +
      "cible par les ~5 séries/séance optimales par muscle pour calculer la " +
      "fréquence. Pour un muscle à 10 séries/sem, ça donne 2 séances. Tu peux " +
      "dépasser en ajoutant un exercice en séance.",
  },
  {
    id: 'pec-haut-bas',
    question: 'Pourquoi pas de découpage pec haut / pec bas ?',
    answer:
      "Les études EMG 2010-2020 (Trebs, Lauver, Schick) montrent un continuum " +
      "d'angles plutôt qu'une dichotomie : le sternal du grand pectoral domine à " +
      "tous les angles, l'inclinaison modifie la contribution claviculaire mais pas " +
      "fondamentalement le muscle ciblé. Les apps de référence (Hevy, Strong, " +
      "RP Hypertrophy) traitent le pectoral comme un seul muscle. Pour cibler le haut, " +
      "filtre les variantes inclinées dans l'onglet Exercices.",
  },
  {
    id: 'deltoides',
    question: 'Pourquoi mes deltoïdes antérieurs travaillent sans exercice dédié ?',
    answer:
      "Le deltoïde a trois parties : l'avant (antérieur), le côté (latéral) et " +
      "l'arrière (postérieur). L'avant travaille dans tous les développés, les dips, " +
      "les pompes et les écartés : chaque série y compte pour une demi-série. Sa barre " +
      "se remplit donc souvent sans exercice dédié : regarde-la avant d'ajouter des " +
      "élévations frontales. L'arrière, lui, est souvent délaissé : Kotsh te propose " +
      "de l'entretenir dès que tu développes les pectoraux, les épaules ou les triceps " +
      "(Cools 2014).",
  },
  {
    id: 'rpe-min-6',
    question: "Pourquoi le curseur de Réserve plafonne à « 4+ » ?",
    answer:
      "Au-delà de 4 reps en réserve, une série est trop facile pour apprendre " +
      "ton Plafond : personne ne sent s'il lui en restait 5 ou 8. " +
      "Si tu es souvent à « 4+ », mets plus lourd.",
  },
  {
    id: 'plafond-baisse',
    question: "Mon Plafond a baissé après une mauvaise séance, c'est normal ?",
    answer:
      "Oui. Chaque séance ne déplace ton Plafond que d'une partie de l'écart avec " +
      "ta performance du jour : une mauvaise journée laisse une petite trace, qui " +
      "s'efface au fil des séances suivantes. Les étoiles de la courbe Force marquent " +
      "tes records, et elles restent.",
  },
];

interface SourceItem {
  readonly id: string;
  readonly cite: string;
  readonly topic: string;
}

/**
 * Sources scientifiques principales. Pas un index exhaustif : on
 * liste les références centrales du modèle (RPE, volume, fréquence, e1RM,
 * récupération). Toutes citées en commentaires dans `engine/` pour qui veut
 * tracer une décision algorithmique à sa source.
 */
const SOURCES: readonly SourceItem[] = [
  {
    id: 'schoenfeld-2019',
    cite: 'Schoenfeld et al. (2019). Resistance training frequency. Sports Med.',
    topic:
      'Fréquence 2× / sem optimale pour la prise de muscle à volume égal.',
  },
  {
    id: 'helms-2018',
    cite:
      'Helms et al. (2018). RPE-based prescription. J. Strength Cond. Res.',
    topic: 'Auto-régulation par RPE et reps en réserve (RIR).',
  },
  {
    id: 'zourdos-2016',
    cite: 'Zourdos et al. (2016). RIR-based RPE scale. J. Strength Cond. Res.',
    topic: 'Échelle RPE 6-10 calibrée par reps en réserve.',
  },
  {
    id: 'israetel-2017',
    cite: 'Israetel, Hoffmann, Smith (2017). Scientific Principles of Hypertrophy.',
    topic: 'Repères de volume hebdomadaire (MEV, MAV, MRV).',
  },
  {
    id: 'epley-1985',
    cite: 'Epley (1985). Poundage chart for max prediction.',
    topic: 'Formule e1RM = charge × (1 + reps/30).',
  },
  {
    id: 'lesuer-1997',
    cite: 'LeSuer et al. (1997). Accuracy of prediction equations.',
    topic: 'Validation Epley vs autres formules (squat, développé couché, soulevé de terre).',
  },
  {
    id: 'wood-2002',
    cite: 'Wood, Maddalozzo, Harter (2002). Estimating 1RM.',
    topic: 'Extension Epley aux reps > 10 et au RPE perçu.',
  },
  {
    id: 'macdougall-1995',
    cite: 'MacDougall et al. (1995). Muscle protein synthesis time course.',
    topic: 'Récupération musculaire ~48h post-effort.',
  },
  {
    id: 'damas-2016',
    cite: 'Damas et al. (2016). Resistance training-induced changes in MPS.',
    topic: 'Synthèse protéique et fréquence d\'entraînement.',
  },
  {
    id: 'trebs-2010',
    cite: 'Trebs, Brandenburg, Pitney (2010). EMG bench press at varying angles.',
    topic: 'Pectoraux : continuum d\'angles (claviculaire vs sternal).',
  },
];

const GLOSSARY_ORDER: readonly HelpTopic[] = [
  'plafond',
  'reserve',
  'echec',
  'cycle',
  'poly',
  'iso',
  'synergiste',
  'etire',
  'volumeHebdo',
  'vminmax',
  'intention',
  'adherence',
  'prDuJour',
];

export function AideSheet({ open, onClose }: AideSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Aide & glossaire">
      <div className="max-h-[75dvh] overflow-y-auto pr-1">
        <div className="flex flex-col gap-5">
          <section data-testid="aide-tutos">
            <h4 className="mb-3 text-sm font-semibold uppercase tracking-wide text-anthracite-300">
              Prise en main
            </h4>
            <div className="flex flex-col gap-2">
              <FirstStepsCard onLeave={onClose} />
              {TUTORIALS.map((t) => (
                <details
                  key={t.id}
                  data-testid={`aide-tuto-${t.id}`}
                  className="group rounded-xl border border-anthracite-700 bg-anthracite-900"
                >
                  <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-medium text-white">
                    <span className="mr-2 text-anthracite-300 group-open:hidden">▸</span>
                    <span className="mr-2 hidden text-anthracite-300 group-open:inline">
                      ▾
                    </span>
                    {t.title}
                  </summary>
                  <p className="px-3 pb-3 text-sm leading-relaxed text-anthracite-300">
                    {t.body}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <section data-testid="aide-glossaire">
            <h4 className="mb-3 text-sm font-semibold uppercase tracking-wide text-anthracite-300">
              Glossaire
            </h4>
            <div className="flex flex-col gap-2">
              {GLOSSARY_ORDER.map((topic) => {
                const entry = HELP_GLOSSARY[topic];
                return (
                  <Card key={topic} padded={false}>
                    <div
                      data-testid={`aide-glossaire-${topic}`}
                      className="px-3 py-2.5"
                    >
                      <div className="text-sm font-medium text-white">
                        {entry.title}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-anthracite-300">
                        {entry.body}
                      </p>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>

          <section data-testid="aide-faq">
            <h4 className="mb-3 text-sm font-semibold uppercase tracking-wide text-anthracite-300">
              Questions fréquentes
            </h4>
            <div className="flex flex-col gap-2">
              {FAQ.map((q) => (
                <details
                  key={q.id}
                  data-testid={`aide-faq-${q.id}`}
                  className="group rounded-xl border border-anthracite-700 bg-anthracite-900"
                >
                  <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-medium text-white">
                    <span className="mr-2 text-anthracite-300 group-open:hidden">▸</span>
                    <span className="mr-2 hidden text-anthracite-300 group-open:inline">
                      ▾
                    </span>
                    {q.question}
                  </summary>
                  <p className="px-3 pb-3 text-sm leading-relaxed text-anthracite-300">
                    {q.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>

          <section data-testid="aide-sources">
            <h4 className="mb-3 text-sm font-semibold uppercase tracking-wide text-anthracite-300">
              Sources scientifiques
            </h4>
            <Card>
              <ul className="flex flex-col gap-2 text-sm">
                {SOURCES.map((s) => (
                  <li
                    key={s.id}
                    data-testid={`aide-source-${s.id}`}
                    className="border-l-2 border-anthracite-700 pl-3"
                  >
                    <div className="font-medium text-anthracite-100">
                      {s.cite}
                    </div>
                    <div className="text-xs leading-relaxed text-anthracite-400">
                      {s.topic}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        </div>
      </div>
    </Sheet>
  );
}
