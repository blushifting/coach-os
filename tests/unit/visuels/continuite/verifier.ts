/**
 * Continuité des muscles : aucun muscle ne saute d'une image à l'autre, dans
 * aucune pose du registre.
 *
 * C'est le test le plus long du moteur (chaque pose, image par image). Les
 * poses sont réparties en lots, un fichier de test par lot : Vitest lance les
 * fichiers en parallèle. Chaque lot fait exactement les mêmes contrôles.
 */

import { describe, expect, it } from 'vitest';
import { construireCorps, geomMuscle } from '@/visuels/corps';
import { V } from '@/visuels/maths';
import type { Vec3 } from '@/visuels/maths';
import { POSES } from '@/visuels/poses';
import { REPOS } from '@/visuels/poses/repos';
import { reperesAu } from '@/visuels/scene';

/** Nombre de lots : autant de fichiers `lot-<n>.test.ts` dans ce dossier. */
export const LOTS = 4;

/** Les poses du lot `n` (de 1 à `LOTS`) : une sur `LOTS`, dans l'ordre des identifiants. */
export function posesDuLot(n: number) {
  return Object.keys(POSES)
    .sort()
    .filter((_, i) => i % LOTS === n - 1)
    .map((id) => POSES[id]!);
}

export function verifierLot(n: number): void {
  describe(`visuels — continuité des muscles (lot ${n} sur ${LOTS})`, () => {
    it('aucun muscle ne saute d\'une image à l\'autre', () => {
      // Deux façons de sauter. Un repère qui bascule d'un coup (l'épaule, bras levé au-dessus de
      // la tête ; une main qui change de sens de prise) emporte tout le muscle : son milieu fait
      // plus de 2,5 cm. Et une seule section peut passer de l'autre côté d'un os qu'il contourne :
      // on suit donc chaque section visible, son centre et ses deux bords (un muscle qui se drape sur
      // le tronc peut faire sauter un bord sans bouger son centre), de deux façons :
      //  - ce que voit l'œil : d'une image à l'autre, elle ne s'écarte pas de plus de 2 cm d'un
      //    mouvement régulier (une traversée continue mais très rapide se voit comme un saut) ;
      //  - une vraie coupure du centre, même petite : là où elle change brusquement de vitesse, on resserre
      //    le temps ; un saut garde sa taille, un mouvement continu tend vers zéro.
      const N = 120, fautes: string[] = [];

      const centre = (g: ReturnType<typeof geomMuscle>, j: number): Vec3 => {
        const st = g.st[j]!;
        return V.add(V.add(V.add(g.O, V.mul(g.A, st.u * g.L)), V.mul(g.X, st.cx)), V.mul(g.Z, st.cz));
      };
      const bord = (g: ReturnType<typeof geomMuscle>, j: number, sens: 1 | -1): Vec3 => {
        const st = g.st[j]!;
        return V.add(V.add(centre(g, j), V.mul(st.Z ?? g.Z, -st.cr)), V.mul(st.X ?? g.X, sens * st.a));
      };
      const ecart = (p0: Vec3, p1: Vec3, p2: Vec3): number => V.len(V.add(V.sub(p0, V.mul(p1, 2)), p2));
      const poses = posesDuLot(n);
      expect(poses.length).toBeGreaterThan(0);
      for (const s of poses) {
        const c = construireCorps(1, s.mainFermee, REPOS);
        const images = (t: number) => {
          const F = reperesAu(s, t);
          return c.muscles.map((m) => geomMuscle(m, F));
        };
        const vrai = (k: number, j: number, t0: number, t1: number): number => {
          const en = (t: number): Vec3 => centre(geomMuscle(c.muscles[k]!, reperesAu(s, t)), j);
          let a = t0, b = t1, pa = en(a), pb = en(b);
          for (let r = 0; r < 12; r++) {
            const m = (a + b) / 2, pm = en(m);
            if (V.len(V.sub(pm, pa)) > V.len(V.sub(pb, pm))) { b = m; pb = pm; } else { a = m; pa = pm; }
          }
          return V.len(V.sub(pb, pa));
        };
        let avant2 = images(0), avant = images(1 / N);
        for (let i = 2; i <= N; i++) {
          const apres = images(i / N);
          apres.forEach((g, k) => {
            const g1 = avant[k]!, g2 = avant2[k]!, milieu = g.st.length >> 1, nom = c.muscles[k]!.id;
            const d = V.len(V.sub(centre(g, milieu), centre(g1, milieu)));
            if (d > 2.5) fautes.push(`${s.id}, ${nom} à ${(i / N).toFixed(3)} : ${d.toFixed(1)} cm`);
            g.st.forEach((st, j) => {
              if (st.a < 0.6 || st.b < 0.4) return;
              const auCentre = ecart(centre(g, j), centre(g1, j), centre(g2, j));
              const acoup = Math.max(auCentre, ...([1, -1] as const).map((b) => ecart(bord(g, j, b), bord(g1, j, b), bord(g2, j, b))));
              if (acoup > 2) fautes.push(`${s.id}, ${nom} (section ${j}) à ${(i / N).toFixed(3)} : à-coup de ${acoup.toFixed(1)} cm`);
              if (auCentre < 0.4) return;
              const saut = Math.max(vrai(k, j, (i - 1) / N, i / N), vrai(k, j, (i - 2) / N, (i - 1) / N));
              if (saut > 0.3) fautes.push(`${s.id}, ${nom} (section ${j}) à ${(i / N).toFixed(3)} : saut de ${saut.toFixed(1)} cm`);
            });
          });
          avant2 = avant;
          avant = apres;
        }
      }
      expect(fautes.slice(0, 5)).toEqual([]);
    }, 60_000);
  });
}
