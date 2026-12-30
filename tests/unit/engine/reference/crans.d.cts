export interface Exo {
  materiel: 'barre' | 'machine' | 'poulie' | 'haltères' | 'assistance';
  poly: boolean;
  fourchette: [number, number];
}
export function crans(a: { exo: Exo; connues: number[]; kg: number }): { dessous: number; dessus: number };
export function plausible(exo: Exo, but: number, connues: number[], kg: number): number;
export function plusPetite(exo: Exo): number;
