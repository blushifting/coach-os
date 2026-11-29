/**
 * Banc de mesure des formes musculaires : passe toutes les poses du registre et
 * classe, par muscle et par exercice, les endroits où une pièce se comporte mal.
 * Il ne juge pas l'allure : il dit où regarder, et sert à comparer avant et après
 * une retouche de `corps.ts`.
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/inspect-muscles.mts
 *     --json <fichier>     écrit toutes les mesures
 *     --avant <fichier>    compare à des mesures écrites plus tôt avec --json
 *     --muscle <id>        détaille un muscle (`deltoPost`), exercice par exercice
 *     --exo <id>           détaille un exercice, muscle par muscle
 *
 * Les mesures (pire valeur sur le mouvement, côtés gauche et droit confondus) :
 *  - a-coup   : cm ; écart d'une section (son centre ou un de ses bords) à un mouvement régulier, d'une
 *               image à l'autre (1/120 du trajet). Un bord peut sauter sans que le centre bouge.
 *  - vrille   : degrés ; rotation du muscle sur son propre axe entre deux images.
 *  - appui    : de 0 à 1 ; à quel point « vers où il regarde » (`n`) est en travers de son axe.
 *               Près de 0, l'orientation du muscle n'est plus définie : il bascule.
 *  - court, long : longueur rapportée au repos, au plus raccourci et au plus étiré.
 *  - roulis   : degrés ; de combien sa face s'écarte de la surface du corps, en plus du repos.
 *  - decolle  : cm ; hauteur du dessous du muscle au-dessus de tout os, en plus du repos.
 *  - pli      : degrés ; angle le plus vif de sa ligne entre deux sections voisines.
 *  - melange  : part (0 à 1) de ses sections dont le centre entre dans un autre muscle, en plus du repos.
 *  - cache    : part (0 à 1) de ses sections dont le dessus est sous la surface d'un os, en plus du repos.
 *               Tous les os comptent, pas seulement ceux que le muscle contourne : retirer un os de
 *               cette liste ne peut pas masquer un muscle qui s'y enfonce.
 */

import { writeFileSync, readFileSync } from 'node:fs';

import { loadExercises } from '../src/engine/catalog';
import { construireCorps, geomMuscle, geomOs, profondeur } from '../src/visuels/corps';
import type { Corps, Fuseau, Section } from '../src/visuels/corps';
import { RAD, V, clamp } from '../src/visuels/maths';
import type { Vec3 } from '../src/visuels/maths';
import { POSES } from '../src/visuels/poses';
import { REPOS } from '../src/visuels/poses/repos';
import { coefficientPiece, reperesAu } from '../src/visuels/scene';
import { resoudre } from '../src/visuels/squelette';
import type { Reperes } from '../src/visuels/squelette';

/** Images par trajet pour les à-coups et les vrilles ; une sur `PAS` pour le reste, plus lourd. */
const IMAGES = 120, PAS = 10;

const CLES = ['acoup', 'vrille', 'appui', 'court', 'long', 'roulis', 'decolle', 'pli', 'melange', 'cache'] as const;
type Cle = (typeof CLES)[number];
/** Mesures où le pire est la plus petite valeur. */
const BAS: ReadonlySet<Cle> = new Set<Cle>(['appui', 'court']);
/**
 * Seuil au-delà duquel une mesure compte comme un défaut à regarder. Il trie, il ne
 * condamne pas : le raccourci du biceps en bout de curl, par exemple, est normal.
 */
const SEUILS: Record<Cle, number> = {
  acoup: 0.35, vrille: 6, appui: 0.4, court: 0.6, long: 1.6, roulis: 45, decolle: 1.5, pli: 40, melange: 0.3, cache: 0.25,
};
interface Mesure {
  readonly exo: string;
  readonly muscle: string;
  /** Coloré dans cet exercice : c'est là que le regard se pose. */
  readonly colore: boolean;
  readonly v: Record<Cle, number>;
  /** Instant où chaque mesure est la pire. */
  readonly t: Record<Cle, number>;
}

const defaut = (k: Cle, v: number): boolean => (BAS.has(k) ? v < SEUILS[k] : v > SEUILS[k]);
const pire = (k: Cle, a: number, b: number): boolean => (BAS.has(k) ? a < b : a > b);
const angle = (a: Vec3, b: Vec3): number => Math.acos(clamp(V.dot(V.norm(a), V.norm(b)), -1, 1)) / RAD;
const visible = (s: Section): boolean => s.a > 0.6 && s.b > 0.4;
const centre = (g: Fuseau, s: Section): Vec3 =>
  V.add(V.add(V.add(g.O, V.mul(g.A, s.u * g.L)), V.mul(g.X, s.cx)), V.mul(g.Z, s.cz));

/** Le centre d'une section et ses deux bords. */
const reperesSection = (g: Fuseau, s: Section): Vec3[] => {
  const c = centre(g, s), bas = V.mul(s.Z ?? g.Z, -s.cr), cote = V.mul(s.X ?? g.X, s.a);
  return [c, V.add(V.add(c, bas), cote), V.sub(V.add(c, bas), cote)];
};

/** Comme `profondeur`, pour un muscle (ses sections ne sont pas à intervalles réguliers). */
function dansMuscle(P: Vec3, g: Fuseau): number {
  const rel = V.sub(P, g.O), u = V.dot(rel, g.A) / g.L, st = g.st;
  for (let i = 0; i < st.length - 1; i++) {
    const p = st[i]!, q = st[i + 1]!;
    if (u < p.u || u > q.u) continue;
    const t = (u - p.u) / (q.u - p.u), mel = (k: 'a' | 'b' | 'cx' | 'cz'): number => p[k] + (q[k] - p[k]) * t;
    if (mel('a') < 0.5 || mel('b') < 0.4) return Infinity;
    return Math.hypot((V.dot(rel, g.X) - mel('cx')) / mel('a'), (V.dot(rel, g.Z) - mel('cz')) / mel('b'));
  }
  return Infinity;
}

/** Mesures à un instant qui se comparent au repos : roulis, décollement, mélange. */
function etat(corps: Corps, geos: readonly Fuseau[], F: Reperes): { roulis: number; decolle: number; melange: number; cache: number }[] {
  const os = corps.os.map((o) => geomOs(o, F));
  return geos.map((g, k) => {
    const hotes = corps.muscles[k]!.hotes.map((h) => geomOs(h.os, F));
    const cote = corps.muscles[k]!.id.slice(-1);
    let roulis = 0, decolle = 0, dedans = 0, n = 0, caches = 0, nc = 0;
    for (const s of g.st) {
      if (!visible(s)) continue;
      nc++;
      const dessus = V.add(centre(g, s), V.mul(s.Z ?? g.Z, s.b));
      if (os.some((o) => { const d = profondeur(dessus, o); return d !== null && d.poids === 1 && d.q < 0.98; })) caches++;
    }
    g.st.forEach((s, i) => {
      if (i < 3 || i > g.st.length - 4 || !visible(s)) return;
      n++;
      const P = centre(g, s);
      // La surface la plus proche parmi les os longés : sa normale, comparée à la face du muscle.
      let proche: { q: number; normale: Vec3 } | null = null;
      for (const h of hotes) {
        const d = profondeur(P, h);
        if (d === null || d.poids < 1 || d.q < 0.3) continue;
        if (proche === null || Math.abs(d.q - 1) < Math.abs(proche.q - 1)) {
          proche = { q: d.q, normale: V.add(V.mul(h.X, d.x / d.a ** 2), V.mul(h.Z, d.z / d.b ** 2)) };
        }
      }
      if (proche !== null) roulis = Math.max(roulis, angle(s.Z ?? g.Z, proche.normale));
      // Le dessous du muscle : s'il est hors de tout os, le muscle est décollé du corps.
      const dessous = V.sub(P, V.mul(s.Z ?? g.Z, s.b));
      let ecart = Infinity;
      for (const o of os) {
        const d = profondeur(dessous, o);
        if (d !== null) ecart = Math.min(ecart, (d.q - 1) * Math.min(d.a, d.b));
      }
      if (ecart !== Infinity) decolle = Math.max(decolle, ecart);
      if (geos.some((autre, j) => j !== k && corps.muscles[j]!.id.endsWith(cote) && dansMuscle(P, autre) < 0.6)) dedans++;
    });
    return { roulis, decolle, melange: n === 0 ? 0 : dedans / n, cache: nc === 0 ? 0 : caches / nc };
  });
}

function mesurer(exo: string, coefficients: Readonly<Record<string, number>>): Mesure[] {
  const sujet = POSES[exo]!, corps = construireCorps(1, sujet.mainFermee, REPOS);
  const FR = resoudre(REPOS), repos = etat(corps, corps.muscles.map((m) => geomMuscle(m, FR)), FR);
  const res = corps.muscles.map((m) => ({
    exo, muscle: m.id, colore: (coefficientPiece(m, sujet.cote, coefficients) ?? 0) > 0,
    v: Object.fromEntries(CLES.map((k) => [k, BAS.has(k) ? Infinity : 0])) as Record<Cle, number>,
    t: Object.fromEntries(CLES.map((k) => [k, 0])) as Record<Cle, number>,
  }));
  const noter = (k: number, cle: Cle, v: number, t: number): void => {
    const r = res[k]!;
    if (pire(cle, v, r.v[cle])) { r.v[cle] = v; r.t[cle] = t; }
  };
  let avant: Fuseau[] | null = null, avant2: Fuseau[] | null = null;
  for (let i = 0; i <= IMAGES; i++) {
    const t = i / IMAGES, F = reperesAu(sujet, t), geos = corps.muscles.map((m) => geomMuscle(m, F));
    geos.forEach((g, k) => {
      const m = corps.muscles[k]!, rn = F[m.n.rep]!;
      noter(k, 'court', g.L / m.L0, t);
      noter(k, 'long', g.L / m.L0, t);
      const n = V.norm([0, 1, 2].map((j) => rn.R[j * 3]! * m.n.p[0] + rn.R[j * 3 + 1]! * m.n.p[1] + rn.R[j * 3 + 2]! * m.n.p[2]) as unknown as Vec3);
      noter(k, 'appui', V.len(V.cross(n, g.A)), t);
      // Pli de la ligne des centres.
      const pts = g.st.filter(visible).map((s) => centre(g, s));
      for (let j = 1; j < pts.length - 1; j++) noter(k, 'pli', angle(V.sub(pts[j]!, pts[j - 1]!), V.sub(pts[j + 1]!, pts[j]!)), t);
      if (avant !== null) {
        // Vrille : on transporte l'ancienne face le long du nouvel axe, puis on compare.
        const z = avant[k]!.Z, zT = V.sub(z, V.mul(g.A, V.dot(z, g.A)));
        if (V.len(zT) > 1e-6) noter(k, 'vrille', angle(zT, g.Z), t);
      }
      if (avant !== null && avant2 !== null) {
        const g1 = avant[k]!, g2 = avant2[k]!;
        g.st.forEach((s, j) => {
          if (!visible(s)) return;
          const p0 = reperesSection(g, s), p1 = reperesSection(g1, g1.st[j]!), p2 = reperesSection(g2, g2.st[j]!);
          p0.forEach((p, q) => noter(k, 'acoup', V.len(V.add(V.sub(p, V.mul(p1[q]!, 2)), p2[q]!)), t));
        });
      }
    });
    if (i % PAS === 0) {
      etat(corps, geos, F).forEach((e, k) => {
        const r = repos[k]!;
        noter(k, 'roulis', e.roulis - r.roulis, t);
        noter(k, 'decolle', e.decolle - r.decolle, t);
        noter(k, 'melange', e.melange - r.melange, t);
        noter(k, 'cache', e.cache - r.cache, t);
      });
    }
    avant2 = avant;
    avant = geos;
  }
  // Gauche et droite confondues : la pire valeur des deux.
  const parMuscle = new Map<string, Mesure>();
  for (const r of res) {
    const id = r.muscle.slice(0, -1), deja = parMuscle.get(id);
    if (deja === undefined) { parMuscle.set(id, { ...r, muscle: id }); continue; }
    for (const k of CLES) if (pire(k, r.v[k], deja.v[k])) { deja.v[k] = r.v[k]; deja.t[k] = r.t[k]; }
    if (r.colore && !deja.colore) parMuscle.set(id, { ...deja, colore: true });
  }
  return [...parMuscle.values()];
}

// -----------------------------------------------------------------------------
const option = (nom: string): string | null => {
  const i = process.argv.indexOf(`--${nom}`);
  return i < 0 ? null : process.argv[i + 1] ?? null;
};
const catalogue = new Map(loadExercises().map((e) => [e.id, e]));
const exoVoulu = option('exo'), muscleVoulu = option('muscle');
const exos = Object.keys(POSES).filter((id) => exoVoulu === null || id === exoVoulu);
const mesures = exos.flatMap((id) => mesurer(id, catalogue.get(id)?.muscles ?? {}));
const nb = (v: number, k: Cle): string => v.toFixed(k === 'roulis' || k === 'pli' || k === 'vrille' ? 0 : 2);
const ligneDe = (titre: string, m: Mesure): string =>
  `${m.colore ? '*' : ' '} ${titre.padEnd(26)}` + CLES.map((k) => `${nb(m.v[k], k)}${defaut(k, m.v[k]) ? '!' : ' '}`.padStart(9)).join('');
const entete = `  ${''.padEnd(26)}` + CLES.map((k) => `${k} `.padStart(9)).join('');
const gravite = (m: Mesure): number => CLES.filter((k) => defaut(k, m.v[k])).length;

const sortie = option('json');
if (sortie !== null) writeFileSync(sortie, JSON.stringify(mesures));

if (muscleVoulu !== null || exoVoulu !== null) {
  console.log(`\n* = coloré dans l'exercice ; ! = au-delà du seuil\n${entete}`);
  const choix = mesures.filter((m) => muscleVoulu === null || m.muscle === muscleVoulu);
  for (const m of choix.sort((a, b) => gravite(b) - gravite(a))) console.log(ligneDe(muscleVoulu !== null ? m.exo : m.muscle, m));
} else {
  const ids = [...new Set(mesures.map((m) => m.muscle))];
  console.log(`\n${exos.length} exercices. Nombre d'exercices au-delà du seuil, par muscle (entre parenthèses : où il est coloré)\n${entete}`);
  const compte = (id: string, k: Cle, colore: boolean): number =>
    mesures.filter((m) => m.muscle === id && (!colore || m.colore) && defaut(k, m.v[k])).length;
  const total = (id: string): number => CLES.reduce((s, k) => s + compte(id, k, true) * 3 + compte(id, k, false), 0);
  for (const id of ids.sort((a, b) => total(b) - total(a))) {
    console.log(`  ${id.padEnd(26)}` + CLES.map((k) => `${compte(id, k, false)}(${compte(id, k, true)})`.padStart(9)).join(''));
  }
  for (const k of CLES) {
    console.log(`\nPires cas, ${k} (* = coloré)`);
    const tri = [...mesures].sort((a, b) => (pire(k, a.v[k], b.v[k]) ? -1 : 1));
    for (const m of tri.slice(0, 12)) console.log(`  ${m.colore ? '*' : ' '} ${m.muscle.padEnd(15)} ${m.exo.padEnd(26)} ${nb(m.v[k], k).padStart(7)} à t = ${m.t[k].toFixed(2)}`);
  }
}

const reference = option('avant');
if (reference !== null) {
  const avant = new Map((JSON.parse(readFileSync(reference, 'utf8')) as Mesure[]).map((m) => [`${m.exo}/${m.muscle}`, m]));
  console.log('\nDepuis la référence : défauts corrigés, défauts nouveaux');
  for (const k of CLES) {
    let corriges = 0;
    const nouveaux: string[] = [];
    for (const m of mesures) {
      const a = avant.get(`${m.exo}/${m.muscle}`);
      if (a === undefined) continue;
      if (defaut(k, a.v[k]) && !defaut(k, m.v[k])) corriges++;
      if (!defaut(k, a.v[k]) && defaut(k, m.v[k])) nouveaux.push(`${m.muscle} sur ${m.exo}`);
    }
    console.log(`  ${k.padEnd(9)} −${corriges}  +${nouveaux.length}${nouveaux.length > 0 ? `  (${nouveaux.slice(0, 4).join(', ')}${nouveaux.length > 4 ? '…' : ''})` : ''}`);
  }
}
