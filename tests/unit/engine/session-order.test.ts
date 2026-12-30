/** L'ordre des exercices dans une séance (`src/engine/session-order.ts`). */

import { describe, expect, it } from 'vitest';
import { Catalog } from '@/engine/catalog';
import type { Muscle } from '@/engine/models';
import { orderSession, posteOf, targetsOf } from '@/engine/session-order';
import { ruleState } from './_rule-helpers';

const catalog = new Catalog();

/** Range `exercises`, donnés à l'envers de ce qu'on attend. */
function order(
  develop: readonly Muscle[],
  maintain: readonly Muscle[],
  exercises: Partial<Record<Muscle, string>>,
): string[] {
  const targets = targetsOf(ruleState(develop, maintain));
  const items = Object.entries(exercises).map(([muscle, exercise_id]) => ({
    exercise_id,
    target: targets.find((t) => t.muscle === muscle)!,
  }));
  return orderSession(items.reverse(), catalog).map((x) => x.exercise_id);
}

describe('orderSession', () => {
  it('à développer, puis à entretenir, polyarticulaires d’abord, gainage à la fin', () => {
    expect(
      order(['deltos_lateraux', 'abdos'], ['dos_largeur', 'biceps'], {
        deltos_lateraux: 'machine_lateral_raise',
        dos_largeur: 'lat_pulldown',
        biceps: 'bicep_curl_machine',
        abdos: 'crunch_machine',
      }),
    ).toEqual(['machine_lateral_raise', 'lat_pulldown', 'bicep_curl_machine', 'crunch_machine']);
  });

  it('une isolation remonte juste après son poste, devant un polyarticulaire', () => {
    expect(
      order(['deltos_lateraux'], ['dos_largeur', 'biceps'], {
        deltos_lateraux: 'cable_lateral_raise',
        dos_largeur: 'lat_pulldown',
        biceps: 'cable_curl',
      }),
    ).toEqual(['cable_lateral_raise', 'cable_curl', 'lat_pulldown']);
  });

  it('un polyarticulaire garde sa place', () => {
    // Le squat goblet (haltères) ne remonte pas vers le développé haltères.
    expect(
      order(['pectoraux', 'dos_largeur'], ['quadriceps'], {
        pectoraux: 'bench_db',
        dos_largeur: 'lat_pulldown',
        quadriceps: 'goblet_squat',
      }),
    ).toEqual(['bench_db', 'lat_pulldown', 'goblet_squat']);
  });

  it('le gainage reste à la fin, même au même poste', () => {
    expect(
      order(['deltos_lateraux', 'abdos'], ['dos_largeur'], {
        deltos_lateraux: 'cable_lateral_raise',
        dos_largeur: 'lat_pulldown',
        abdos: 'cable_crunch',
      }),
    ).toEqual(['cable_lateral_raise', 'lat_pulldown', 'cable_crunch']);
  });
});

describe('posteOf', () => {
  it('haltères, poulies, barre, Smith et les machines partagées', () => {
    const poste = (id: string) => posteOf(catalog.get(id));
    expect(poste('bench_db')).toBe(poste('db_shrug'));
    expect(poste('cable_lateral_raise')).toBe(poste('face_pull'));
    expect(poste('bb_row')).toBe(poste('squat_bb_high'));
    expect(poste('smith_squat')).toBe(poste('machine_shrug'));
    expect(poste('smith_squat')).not.toBe(poste('squat_bb_high'));
    expect(poste('pec_deck')).toBe(poste('reverse_pec_deck'));
    expect(poste('pullup_assisted')).toBe(poste('dips_assisted'));
    expect(poste('hip_abductor_machine')).toBe(poste('hip_adductor_machine'));
    expect(poste('chest_press_machine')).toBeNull();
    expect(poste('leg_press_45')).toBeNull();
  });
});
