import { describe, expect, it } from 'vitest';
import { latestPlafonds } from '@/lib/latest-plafonds';

describe('latestPlafonds', () => {
  it('le dernier point de chaque courbe, quel que soit l’ordre', () => {
    const point = (exercise_id: string, date: string, e1rm: number) => ({ exercise_id, date, e1rm });
    expect(
      latestPlafonds([
        point('squat', '2026-05-10', 104),
        point('squat', '2026-04-01', 100),
        point('squat', '2026-05-10', 106),
        point('bench', '2026-05-01', 80),
        point('row', '2026-05-01', 0),
      ]),
    ).toEqual({ squat: 106, bench: 80 });
  });
});
