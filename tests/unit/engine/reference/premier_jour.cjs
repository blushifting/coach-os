// Règle de référence du premier jour, copiée telle quelle de recherche/23_premiere_charge/agent_2/solution_v3.cjs
// (hors de ce dépôt ; seul le chemin de crans.cjs change). Elle ne sert qu'à vérifier la traduction,
// `firstDayNext` dans src/engine/progression.ts. Ne pas la modifier.
// Règle du premier jour, après les six visites. Une idée : pas de nombre tant qu'on ne sait pas, un seul calcul dès qu'on sait.
const { plausible, crans } = require('./crans.cjs');
/** Au plus moitié plus lourd d'une série à l'autre : après une très longue série, le calcul se trompe trop. */
const HAUSSE_MAX = 1.5;
const RESERVE_VISEE = 2;
exports.etape = ({ exo, poids, series, connues }) => {
  const faite = series.at(-1), [bas, haut] = exo.fourchette, k = exo.poly ? 1 / 30 : 0.06, aide = exo.materiel === 'assistance';
  const R = (kg) => (aide ? Math.max(1, poids - kg) : kg), dur = (a, b) => R(a) > R(b) + 1e-6;
  // Les reps ne sont jamais préremplies le premier jour : la consigne reste « jusqu'à 1 ou 2 en réserve ».
  if (!faite) return { libre: true, reps: 30, ouverte: true };
  // Curseur jamais touché : la Réserve est inconnue. On ne s'en sert pas : au-dessus de la fourchette, on compte 0 (prudent).
  const inconnue = faite.reserve === null, reserve = inconnue ? 0 : faite.reserve;
  const c = crans({ exo, connues, kg: faite.kg }), moins = aide ? c.dessus : c.dessous, plus = aide ? c.dessous : c.dessus;
  const max = R(faite.kg) * (1 + k * (faite.reps + reserve)), but = max / (1 + k * (reserve === 4 ? 7.5 : (bas + haut) / 2 + RESERVE_VISEE));
  let kg = plausible(exo, R(Math.min(but, R(faite.kg) * HAUSSE_MAX)), connues, faite.kg);
  if (faite.reps < bas) kg = dur(moins, kg) || (process.env.V3 !== 'neutre' && reserve === 4) ? moins : kg === faite.kg ? moins : kg; // sous la fourchette : au moins un cran de moins
  else if (reserve < 4 && faite.reps <= haut) kg = faite.kg;
  else if (reserve === 4 && !dur(kg, faite.kg)) kg = plus;
  // Une charge où l'on vient d'échouer aujourd'hui n'est pas reproposée.
  if (process.env.V3 !== 'sansplafond') for (const s of series) if (s.reps < bas) while (!dur(s.kg, kg) && dur(kg, faite.kg)) { const d = crans({ exo, connues, kg }); kg = aide ? d.dessus : d.dessous; }
  return { kg, reps: 30, ouverte: true, libre: reserve === 4 && faite.reps >= bas };
};
