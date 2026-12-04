/**
 * Exercices proposés en premier pour chaque muscle, quatre au plus.
 *
 * Le premier est le choix par défaut : courant et facile à prendre en main. Les
 * suivants varient, si possible, le matériel et le geste. C'est un jugement de
 * pratiquant, pas une mesure de popularité. Les autres exercices du muscle
 * restent accessibles depuis le catalogue.
 */

import type { Muscle } from '@/engine/models';

export const EXERCISE_CHOICES: Readonly<Record<Muscle, readonly string[]>> = {
  pectoraux: ['chest_press_machine', 'bench_db', 'pec_deck', 'bench_bb'],
  dos_largeur: ['lat_pulldown', 'pullup_assisted', 'pullup', 'cable_pullover'],
  dos_epaisseur: ['seated_row_machine', 'cable_row', 'db_row', 'bb_row'],
  trapezes_hauts: ['db_shrug', 'machine_shrug', 'cable_shrug', 'bb_shrug'],
  quadriceps: ['leg_press_45', 'leg_extension', 'squat_bb_high', 'walking_lunge'],
  ischios: ['leg_curl_seated', 'leg_curl_lying', 'rdl_db', 'deadlift_conv'],
  fessiers: [
    'hip_thrust_machine',
    'hip_thrust_bb',
    'hip_abductor_machine',
    'glute_kickback_machine',
  ],
  adducteurs: ['hip_adductor_machine'],
  mollets: ['calf_standing_machine', 'calf_seated_machine', 'calf_smith', 'calf_db_single'],
  deltos_anterieurs: [
    'machine_shoulder_press',
    'ohp_db_seated',
    'ohp_bb_standing',
    'db_front_raise',
  ],
  deltos_lateraux: ['db_lateral_raise', 'cable_lateral_raise', 'machine_lateral_raise'],
  deltos_posterieurs: ['reverse_pec_deck', 'face_pull', 'rear_delt_db_fly', 'cable_rear_delt_fly'],
  biceps: ['bicep_curl_machine', 'db_curl_alt', 'cable_curl', 'bb_curl'],
  triceps: [
    'tricep_extension_machine',
    'triceps_pushdown_rope',
    'overhead_db_extension',
    'dips_triceps',
  ],
  abdos: ['crunch_floor', 'cable_crunch', 'crunch_machine', 'hanging_leg_raise'],
  obliques: ['russian_twist', 'cable_wood_chop', 'db_side_bend', 'bicycle_crunch'],
  lombaires: ['back_extension_45', 'deadlift_conv', 'good_morning', 'reverse_hyper'],
};
