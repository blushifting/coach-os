// Crans de référence, copiés tels quels de recherche/23_premiere_charge/agent_2/banc/fixe.cjs (hors de ce dépôt).
// Ils ne servent qu'à vérifier src/engine/progression.ts. Ne pas les modifier.
// Ce qui est déjà réglé et ne se modifie pas : les crans, et les séances qui suivent la première.
const PAS = { barre: [2.5], machine: [5], poulie: [2.5], 'haltères': [2, 2.5], assistance: [5] };
const aide = (exo) => exo.materiel === 'assistance'; // les kilos aident : plus de kilos = plus facile
const plusPetite = (exo) => (aide(exo) ? 0 : exo.materiel === 'barre' ? (exo.poly === false ? 10 : 20) : PAS[exo.materiel][0]);
/** Charges voisines plausibles : celles déjà saisies si elles sont à portée, sinon l'écart appris sur l'appareil, sinon le pas habituel. */
function crans({ exo, connues, kg }) {
  const L = PAS[exo.materiel], base = L.find((p) => kg % p === 0) ?? L[0], portee = 1.5 * base, proches = connues.filter((x) => Math.abs(x - kg) <= 2 * portee);
  const e = proches.slice(1).map((x, i) => x - proches[i]).filter((x) => x <= portee), pas = e.length ? Math.max(...e) : base;
  return { dessous: connues.filter((x) => x < kg && x >= kg - portee).at(-1) ?? Math.min(kg, Math.max(plusPetite(exo), kg - pas)), dessus: connues.find((x) => x > kg && x <= kg + portee) ?? kg + pas };
}
/** La charge plausible la plus proche de `but`, en partant de `kg` (par défaut la plus petite). */
function plausible(exo, but, connues = [], kg = plusPetite(exo)) {
  for (;;) { const c = crans({ exo, connues, kg }), s = but > kg ? c.dessus : c.dessous; if (Math.abs(s - but) >= Math.abs(kg - but)) return kg; kg = s; }
}
const borne = (r, [b, h]) => Math.max(b, Math.min(h, r)), total = (exo, poids, kg) => (aide(exo) ? poids - kg : kg), dur = (exo, a, b) => (aide(exo) ? a < b - 1e-6 : a > b + 1e-6);
function convertir(exo, poids, reps, de, vers) { const k = exo.poly ? 0.0333 : 0.06, v = total(exo, poids, vers); return v > 0 ? borne(Math.round((((1 + k * reps) * total(exo, poids, de)) / v - 1) / k), exo.fourchette) : exo.fourchette[1]; }
/** Ouverture d'une séance suivante : une rep de plus par série, ou un cran d'écart. */
function ouverture({ exo, poids, derniere, connues, n }) {
  const [b, h] = exo.fourchette, dedans = derniere.filter((s) => s.reps >= b), pool = dedans.length ? dedans : derniere, ref = pool.reduce((a, s) => (dur(exo, s.kg, a) ? s.kg : a), pool[0].kg);
  const f = derniere.filter((s) => s.kg === ref).map((s) => s.reps).sort((x, y) => y - x), tenues = derniere.slice(derniere.findIndex((s) => s.kg === ref));
  const monte = f[0] >= h && (tenues.length > 1 || derniere.length === 1) && tenues.every((s) => !dur(exo, ref, s.kg) && s.reps >= Math.round((b + h) / 2));
  let kg = ref; if (monte || f[0] < b) { const c = crans({ exo, connues, kg: ref }); kg = monte === !aide(exo) ? c.dessus : c.dessous; }
  return Array.from({ length: n }, (_, i) => { const r = f[Math.min(i, f.length - 1)]; return { kg, reps: kg === ref ? borne(r + 1, exo.fourchette) : convertir(exo, poids, r, ref, kg) }; });
}
/** Pendant ces séances : un cran de moins sous la fourchette, sinon la charge mise par la personne, sans redemander plus de reps. Jamais de hausse. */
function pendant({ exo, connues, series, prevue }) {
  const [b, h] = exo.fourchette, { kg, reps } = series.at(-1);
  if (reps < b) { const c = crans({ exo, connues, kg }); return { kg: aide(exo) ? c.dessus : c.dessous, reps: b }; }
  return { kg, reps: Math.min(h, reps, prevue.kg === kg ? prevue.reps : h) };
}
module.exports = { crans, plausible, plusPetite, ouverture, pendant };
