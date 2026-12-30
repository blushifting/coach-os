/** Textes de la question sur les objectifs (carte de l'accueil). Module pur. */

import type { Rhythm } from '@/engine/rhythm-estimate';
import { isSingularMuscle, muscleLabel, yourMusclesInSentence } from '@/lib/progress';
import type { GoalsReview } from '@/lib/session-proposal';

export interface GoalsQuestionText {
  readonly title: string;
  readonly body: string;
  /** Libellé de « garder ». */
  readonly keep: string;
}

/** Au-delà, on compte les muscles au lieu de les nommer. */
const MAX_NAMED = 3;

/** « 3 séances de 60 min ou 4 de 45 min ». */
function rhythmsInWords(rhythms: readonly Rhythm[]): string {
  return rhythms
    .map(
      ({ sessions, minutes }, i) =>
        `${sessions}\u00a0${i === 0 ? 'séances ' : ''}de ${minutes}\u00a0min`,
    )
    .join(' ou ');
}

/** `tracked` : nombre de muscles qui ont un objectif. */
export function goalsQuestionText(
  { question: { reason, muscles }, rhythms }: GoalsReview,
  tracked: number,
): GoalsQuestionText {
  const one = muscles.length === 1;
  const singular = one && isSingularMuscle(muscles[0]!);
  const who =
    muscles.length === tracked && !one
      ? 'tous tes muscles'
      : muscles.length > MAX_NAMED
        ? `${muscles.length}\u00a0muscles sur ${tracked}`
        : yourMusclesInSentence(muscles);
  if (reason === 'skipped') {
    const skipped = singular
      ? "a été sauté 3\u00a0fois de suite. Kotsh ne le propose plus que s'il te reste du temps."
      : "ont été sautés 3\u00a0fois de suite. Kotsh ne les propose plus que s'il te reste du temps.";
    return {
      title: one
        ? `${muscleLabel(muscles[0]!)}\u00a0: toujours un objectif\u00a0?`
        : 'Toujours des objectifs\u00a0?',
      body: `${who.charAt(0).toUpperCase()}${who.slice(1)} ${skipped}`,
      keep: singular ? 'Oui, le reproposer' : 'Oui, les reproposer',
    };
  }
  const received = singular
    ? 'a eu moins de la moitié de ses séries.'
    : 'ont eu moins de la moitié de leurs séries.';
  // Il y a toujours un rythme qui suffit avec les exercices du catalogue.
  const needed =
    rhythms.length === 0
      ? ''
      : ` Pour tout remplir, compte environ ${rhythmsInWords(rhythms)} par semaine.`;
  return {
    title: 'Garder les mêmes objectifs\u00a0?',
    body: `Depuis 4\u00a0semaines, ${who} ${received}${needed}`,
    keep: 'Les garder',
  };
}
