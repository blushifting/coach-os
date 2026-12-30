import type { Exo } from './crans.cjs';
export interface Serie {
  kg: number;
  reps: number;
  reserve: number;
}
export function etape(a: {
  exo: Exo;
  poids: number;
  series: Serie[];
  connues: number[];
}): { kg: number; libre: boolean };
