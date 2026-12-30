interface Serie {
  ex: string;
  s: number;
}
interface Situation {
  jour: number;
  catalogue: Record<
    string,
    { muscles: Readonly<Record<string, number>>; poly: boolean; repos_s: number; charge: string }
  >;
  objectifs: Record<string, 'D' | 'E'>;
  reperes: Record<string, number>;
  choix: Record<string, readonly string[]>;
  reponses: { minutes: number };
  minutesAujourdhui: number | null;
  historique: { jour: number; propose: Serie[]; fait: Serie[]; minutes?: number }[];
}
export function proposer(situation: Situation): { liste: Serie[]; suite: string[]; minutes: number };
