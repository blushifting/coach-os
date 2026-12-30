// Règle de référence, copiée telle quelle de recherche/21_algo_seance/algo_simplifie.cjs (hors de ce dépôt).
// Elle ne sert qu'à vérifier la traduction, src/engine/session-rule.ts. Ne pas la modifier.
'use strict';
// Compose la séance du jour.
//   1. On reprend, parmi les dernières séances, celle dont les muscles en ont le plus besoin aujourd'hui.
//   2. On y échange ce qui est en avance contre les muscles en retard sur 7 jours.
//   3. On remplit le temps du jour, série après série, au muscle prioritaire.
// Même passé, même séance : ni hasard, ni semaine, ni cycle, rien d'autre à enregistrer que l'historique.
const REGLAGES = {
  JOURS: 7,          // jours glissants sur lesquels on compte les séries
  PENCHE: 1.5,       // un muscle à entretenir paraît 1,5 fois plus rempli : « développer » passe devant
  ATTENTE: 10,       // jours sans rien : le muscle passe en tête, pour ne jamais dépasser deux semaines
  VEILLE: 3,         // séries reçues hier à partir desquelles un muscle se repose
  SERIES: [2, 3, 4], // séries par exercice : au moins, au départ, au plus
  EXOS: { D: 2, E: 1 }, // exercices par muscle et par séance
  DEMI: 0.5,         // un demi-repère : ce qu'on donne à un muscle avant de passer au suivant, et l'écart qui justifie un échange
  SEANCES: 6,        // dernières séances : on y choisit la base, on y lit les habitudes
  REFUS: 3,          // fois proposé de suite sans être fait : il passe en facultatif
  MARGE: 0.95,       // on remplit 95 % du temps annoncé
  REPONSES: 5,       // le temps proposé d'avance est celui du milieu des 5 dernières réponses
};
const R = REGLAGES;

function proposer({ jour, catalogue, objectifs, reperes, choix = {}, reponses, minutesAujourdhui, historique }) {
  const C = catalogue, part = (id, m) => C[id].muscles[m] || 0;
  const muscles = Object.keys(objectifs).filter(m => reperes[m] > 0);
  const passe = historique
    .map(h => ({ ...h, propose: (h.propose || []).filter(x => C[x.ex]), fait: (h.fait || []).filter(x => C[x.ex] && x.s > 0) }))
    .filter(h => h.fait.length);
  const recentes = passe.slice(-R.SEANCES);

  // --- Le temps du jour ---------------------------------------------------
  const miseEnPlace = id => (C[id].poly ? 3 : 1.5), parSerie = id => 0.75 + C[id].repos_s / 60;
  // La personne dit son temps ; l'app propose d'avance le plus courant. Elle ne devine rien d'après ce qui a été fait.
  const annonce = (reponses && reponses.minutes) || 60;
  const dernieres = [annonce, annonce, annonce, ...passe.map(h => h.minutes || annonce)].slice(-R.REPONSES).sort((a, b) => a - b);
  const minutes = minutesAujourdhui || dernieres[dernieres.length >> 1], budget = R.MARGE * minutes;

  // --- Où en est chaque muscle ----------------------------------------------
  const recu = {}, attente = {}, hier = {}, ajd = {};
  for (const m of muscles) {
    const s = h => h.fait.reduce((t, x) => t + part(x.ex, m) * x.s, 0);
    recu[m] = passe.reduce((t, h) => t + (jour - h.jour < R.JOURS ? s(h) : 0), 0);
    const der = passe.filter(h => s(h) >= 1).pop() || passe[0];
    attente[m] = der ? jour - der.jour : 0;
    ajd[m] = 0;
  }
  for (const h of passe) if (jour - h.jour <= 1) for (const x of h.fait) for (const m in C[x.ex].muscles) hier[m] = (hier[m] || 0) + part(x.ex, m) * x.s;

  const seance = []; // { ex, s, m } : m est le muscle pour lequel on a ouvert l'exercice
  let temps = 0;
  const remplissage = m => (recu[m] + ajd[m]) / reperes[m] * (objectifs[m] === 'E' ? R.PENCHE : 1);
  const oublie = m => attente[m] >= R.ATTENTE && ajd[m] < 1;
  const enCours = m => seance.some(x => x.m === m) && ajd[m] < R.DEMI * reperes[m] && recu[m] + ajd[m] < reperes[m];
  const priorite = (a, b) => (oublie(b) - oublie(a)) || (enCours(b) - enCours(a)) || (remplissage(a) - remplissage(b))
    || ((objectifs[a] === 'E') - (objectifs[b] === 'E')) || (attente[b] - attente[a]) || (muscles.indexOf(a) - muscles.indexOf(b));

  // --- Les exercices possibles --------------------------------------------
  const principaux = id => Object.keys(C[id].muscles).filter(m => part(id, m) >= 1);
  const repose = id => !principaux(id).some(m => hier[m] >= R.VEILLE);
  const fois = {}, refus = {};
  for (const h of recentes) for (const x of h.fait) fois[x.ex] = (fois[x.ex] || 0) + 1;
  for (const h of passe) {
    const faits = new Set(h.fait.map(x => x.ex));
    for (const x of h.propose) refus[x.ex] = (refus[x.ex] || 0) + 1;
    for (const id of faits) refus[id] = 0;
  }
  const refuse = id => refus[id] >= R.REFUS;
  const secours = m => {
    const l = Object.keys(C).filter(id => part(id, m) >= 1 && principaux(id).length === 1);
    return [l.find(e => C[e].charge === 'machine_stack') || l.find(e => C[e].charge !== 'barbell') || l[0]].filter(Boolean);
  };
  const exercices = {};
  for (const m of muscles) {
    const l = [...new Set([...(choix[m] || []), ...Object.keys(fois).sort()])].filter(id => C[id] && part(id, m) >= 1);
    exercices[m] = (l.length ? l : secours(m)).sort((a, b) => (fois[b] || 0) - (fois[a] || 0)); // le plus fait récemment, puis l'ordre de ses choix
  }
  const nb = m => seance.filter(x => x.m === m).length, pris = id => seance.some(x => x.ex === id);
  const libre = m => nb(m) < R.EXOS[objectifs[m]] && exercices[m].find(id => repose(id) && !refuse(id) && !pris(id));
  function ajouter(x, n) { x.s += n; temps += n * parSerie(x.ex); for (const k of muscles) ajd[k] += n * part(x.ex, k); }
  function ouvrir(id, m) {
    let s = R.SERIES[1];
    while (s >= R.SERIES[0] && temps + miseEnPlace(id) + s * parSerie(id) > budget) s--;
    if (s < R.SERIES[0]) return false;
    const x = { ex: id, s: 0, m };
    seance.push(x); temps += miseEnPlace(id); ajouter(x, s);
    return true;
  }

  // --- 1. Les muscles oubliés -----------------------------------------------
  for (const m of muscles.filter(oublie).sort((a, b) => attente[b] - attente[a])) if (oublie(m) && libre(m)) ouvrir(libre(m), m);

  // --- 2. La base et ses échanges -------------------------------------------
  let base = [], meilleure = Infinity;
  for (const h of [...recentes].reverse()) {
    const n = {}, l = [...new Set(h.fait.map(x => x.ex))].map(ex => {
      const m = principaux(ex).filter(k => muscles.includes(k)).sort((a, b) => remplissage(a) - remplissage(b))[0];
      if (m) n[m] = (n[m] || 0) + 1;
      return { ex, m, rang: n[m], bon: m && repose(ex) && !refuse(ex) && n[m] <= R.EXOS[objectifs[m]] };
    }).filter(x => x.m);
    const note = l.reduce((t, x) => t + (x.bon ? remplissage(x.m) : 2), 0) / l.length; // ce qu'on ne peut pas reprendre compte comme déjà rempli
    if (note < meilleure - 1e-9) { meilleure = note; base = l; }
  }
  base = base.filter(x => x.bon && !pris(x.ex) && nb(x.m) < R.EXOS[objectifs[x.m]]);
  for (const r of muscles.filter(m => !base.some(x => x.m === m) && libre(m)).map(remplissage).sort((a, b) => a - b)) {
    const servi = base.reduce((a, x) => (!a || remplissage(x.m) >= remplissage(a.m) ? x : a), null);
    if (servi && remplissage(servi.m) > r + R.DEMI) base = base.filter(x => x !== servi);
  }
  for (const x of base.sort((a, b) => a.rang - b.rang || priorite(a.m, b.m))) ouvrir(x.ex, x.m);

  // --- 3. Le reste du temps, série par série ----------------------------------
  const finis = new Set();
  for (;;) {
    const m = muscles.filter(k => !finis.has(k)).sort(priorite)[0];
    if (!m) break;
    const x = seance.find(y => y.m === m && y.s < R.SERIES[2]);
    if (x && temps + parSerie(x.ex) <= budget) ajouter(x, 1);
    else if (x || !libre(m) || !ouvrir(libre(m), m)) finis.add(m);
  }

  // --- S'il te reste du temps ---------------------------------------------------
  const suite = [];
  for (const m of [...muscles].sort(priorite)) {
    const id = exercices[m].find(e => !pris(e) && !suite.includes(e) && repose(e));
    if (id && suite.length < 3) suite.push(id);
  }
  return { liste: seance.map(({ ex, s }) => ({ ex, s })), suite, minutes };
}
exports.proposer = proposer;
exports.REGLAGES = REGLAGES;
