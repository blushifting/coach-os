/**
 * Recalcul de l'historique des Plafonds depuis les séries.
 *
 * Quand le calcul du Plafond change (ici : pente par type d'exercice, fin de
 * l'adoption sans lissage), les Plafonds et instantanés enregistrés ne sont plus
 * comparables aux nouvelles mesures : la courbe aurait une marche à la date du
 * changement. Les séries, elles, sont intactes : on rejoue donc toutes les
 * séances, dans l'ordre, avec le calcul actuel. Rien n'est perdu, rien n'est
 * inventé.
 *
 * Choix du rejeu :
 *  - même règle que l'enregistrement d'une séance (`recordFeedback`) : première
 *    mesure sans lissage, séance trop facile qui ne fait que monter ;
 *  - un Plafond saisi à la main (« Je connais mon plafond ») reste un point
 *    d'ancrage à sa date ;
 *  - les anciennes remises à zéro (changement d'objectif, avant la 2.3.1) ne
 *    sont pas rejouées : elles effaçaient un historique qui existe (invariant
 *    n° 1 du dump 2.4) ;
 *  - poids du corps : celui du profil actuel, le seul connu ;
 *  - un exercice absent du catalogue (exercice personnel supprimé) garde ses
 *    instantanés et son Plafond tels quels.
 */

import type { Catalog } from './catalog';
import { updateE1rmForExercise } from './feedback';
import type { SessionFeedback, SetFeedback, UserState } from './models';

export interface ReplayFeedbackRow {
  readonly seance_date: string;
  readonly cycle_index: number;
  readonly week_in_cycle: number;
  readonly feedback: SessionFeedback;
}

export interface ReplaySnapshot {
  readonly date: string;
  readonly exercise_id: string;
  readonly e1rm: number;
  readonly cycle_index: number;
  readonly week_in_cycle: number;
}


export interface ReplayResult {
  /** Plafond courant par exercice (les exercices non rejoués gardent le leur). */
  readonly e1rm: Record<string, number>;
  /** Tous les instantanés, triés par date. */
  readonly snapshots: ReplaySnapshot[];
}

export function replayPlafonds(args: {
  state: UserState;
  catalog: Catalog;
  feedbacks: readonly ReplayFeedbackRow[];
  snapshots: readonly ReplaySnapshot[];
}): ReplayResult {
  const { state, catalog, feedbacks, snapshots } = args;

  // Séances dans l'ordre (tri stable : deux séances le même jour gardent leur ordre).
  const rows = [...feedbacks].sort((a, b) =>
    a.seance_date < b.seance_date ? -1 : a.seance_date > b.seance_date ? 1 : 0,
  );

  // Exercices rejoués : faits au moins une fois et connus du catalogue.
  const replayed = new Set<string>();
  const doneOn = new Set<string>(); // « date|exercice »
  for (const r of rows) {
    for (const s of r.feedback.sets) {
      doneOn.add(`${r.seance_date}|${s.exercise_id}`);
      if (catalog.has(s.exercise_id)) replayed.add(s.exercise_id);
    }
  }

  // Plafonds saisis à la main : instantané sans séance de cet exercice ce jour-là.
  const anchors = snapshots
    .filter((s) => replayed.has(s.exercise_id) && !doneOn.has(`${s.date}|${s.exercise_id}`))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // État de travail : seuls `e1rm` et le profil sont lus par la mise à jour.
  const scratch: UserState = {
    ...state,
    e1rm: Object.fromEntries(Object.entries(state.e1rm).filter(([id]) => !replayed.has(id))),
  };
  const out: ReplaySnapshot[] = snapshots.filter((s) => !replayed.has(s.exercise_id));
  const calibrated = new Set<string>();

  let a = 0;
  const applyAnchorsUpTo = (date: string) => {
    while (a < anchors.length && anchors[a]!.date <= date) {
      const anchor = anchors[a]!;
      scratch.e1rm[anchor.exercise_id] = anchor.e1rm;
      calibrated.add(anchor.exercise_id);
      out.push(anchor);
      a++;
    }
  };

  for (const row of rows) {
    applyAnchorsUpTo(row.seance_date);
    const byEx = new Map<string, SetFeedback[]>();
    for (const s of row.feedback.sets) {
      if (!replayed.has(s.exercise_id)) continue;
      byEx.set(s.exercise_id, [...(byEx.get(s.exercise_id) ?? []), s]);
    }
    for (const [exId, sets] of byEx) {
      const ex = catalog.get(exId);
      const update = updateE1rmForExercise(scratch, ex, sets, {
        skipEma: !calibrated.has(exId),
      });
      if (update !== null && update.definitive) {
        calibrated.add(exId);
        out.push({
          date: row.seance_date,
          exercise_id: exId,
          e1rm: scratch.e1rm[exId]!,
          cycle_index: row.cycle_index,
          week_in_cycle: row.week_in_cycle,
        });
      }
    }
  }
  applyAnchorsUpTo('9999-12-31');


  out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  return { e1rm: { ...scratch.e1rm }, snapshots: out };
}
