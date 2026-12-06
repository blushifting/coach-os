/**
 * Tests pour `lib/onboarding-preview.ts` (Conv #11b).
 *
 * On vérifie que la preview est purement en mémoire, que le récap volume
 * accumule par muscle primaire, et que les remplacements de variantes
 * préservent les champs non touchés (`base_sets`, `role`, etc.).
 */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import {
  analyzeProgramTension,
  estimateExerciseDurationMinutes,
  SESSION_DURATION_WARN_MIN,
  weightedWeeklyVolumeByMuscle,
} from '@/lib/onboarding-preview';
import { ExType, type DayTemplate, type WeeklyTemplate } from '@/engine/models';

const catalog = new Catalog();

describe('weightedWeeklyVolumeByMuscle', () => {
  it('compte les muscles secondaires pour leur coefficient', () => {
    const template: WeeklyTemplate = {
      cycle_index: 1,
      days: [makeDay('A', [{ id: 'pullup', sets: 4 }])],
      rationale: 't',
      warnings: [],
    };
    const volume = weightedWeeklyVolumeByMuscle(template, catalog);
    for (const [muscle, coef] of Object.entries(catalog.get('pullup').muscles)) {
      expect(volume[muscle]).toBe(coef * 4);
    }
    expect(volume.biceps).toBe(2); // secondaire à 0,5
  });
});

// =============================================================================
// Estimation durée séance / détection tensions (Conv #11h)
// =============================================================================

function makeDay(label: string, exercises: Array<{ id: string; sets: number }>): DayTemplate {
  return {
    day_index: 0,
    label,
    target_muscles_focus: [],
    exercises: exercises.map((e) => ({
      exercise_id: e.id,
      base_sets: e.sets,
      role: null,
      intensity_scheme: null,
      progression_rule: null,
    })),
  };
}

describe('estimateExerciseDurationMinutes / analyzeProgramTension (Conv #11h)', () => {
  it('compound prend plus de temps qu\'isolation (à sets égaux)', () => {
    const compound = estimateExerciseDurationMinutes({ base_sets: 3 }, ExType.COMPOUND);
    const isolation = estimateExerciseDurationMinutes({ base_sets: 3 }, ExType.ISOLATION);
    expect(compound).toBeGreaterThan(isolation);
  });

  it('analyzeProgramTension : pas de tension sur un volume modeste', () => {
    // 3 jours × 4 exos × 3 sets ≈ ~32 min/jour → bien en-dessous du seuil.
    const firstCompound = catalog.all().find((e) => e.type === ExType.COMPOUND);
    if (firstCompound === undefined) return;
    const day = makeDay('Light', [
      { id: firstCompound.id, sets: 3 },
      { id: firstCompound.id, sets: 3 },
      { id: firstCompound.id, sets: 3 },
      { id: firstCompound.id, sets: 3 },
    ]);
    const tpl: WeeklyTemplate = {
      cycle_index: 1,
      days: [day, day, day],
      rationale: 't',
      warnings: [],
    };
    const tension = analyzeProgramTension(tpl, catalog);
    expect(tension.tooLong).toBe(false);
    expect(tension.maxMin).toBeLessThan(SESSION_DURATION_WARN_MIN);
  });

  it("analyzeProgramTension : tooLong déclenché si une séance dépasse 75 min", () => {
    // 1 séance hyper chargée : 12 compounds × 4 sets ≈ 132 min.
    const firstCompound = catalog.all().find((e) => e.type === ExType.COMPOUND);
    if (firstCompound === undefined) return;
    const heavyDay = makeDay(
      'Lourd',
      Array.from({ length: 12 }, () => ({ id: firstCompound.id, sets: 4 })),
    );
    const tpl: WeeklyTemplate = {
      cycle_index: 1,
      days: [heavyDay],
      rationale: 't',
      warnings: [],
    };
    const tension = analyzeProgramTension(tpl, catalog);
    expect(tension.tooLong).toBe(true);
    expect(tension.maxMin).toBeGreaterThan(SESSION_DURATION_WARN_MIN);
  });

  it('exos hors catalogue ignorés (pas de crash, durée 0)', () => {
    const day = makeDay('Vide', [{ id: 'inconnu', sets: 5 }]);
    const tpl: WeeklyTemplate = {
      cycle_index: 1,
      days: [day],
      rationale: 't',
      warnings: [],
    };
    const tension = analyzeProgramTension(tpl, catalog);
    expect(tension.maxMin).toBe(0);
    expect(tension.tooLong).toBe(false);
  });
});
