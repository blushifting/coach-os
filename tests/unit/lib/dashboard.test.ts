/**
 * Tests purs sur `src/lib/dashboard.ts` — sélecteurs du Dashboard Programme.
 */

import { describe, expect, it } from 'vitest';
import {
  addDays,
  dateKey,
  isCycleFinished,
  parseDateKey,
  plannedSessionsForCycle,
} from '@/lib/dashboard';
import type {
  DayTemplate,
  PlannedExercise,
  UserState,
  WeeklyTemplate,
} from '@/engine/models';
import type { CycleRow, FeedbackRow } from '@/db/schema';

// =============================================================================
// Fixtures minimales
// =============================================================================

function makeDay(idx: number): DayTemplate {
  return {
    day_index: idx,
    label: `Jour ${idx + 1}`,
    target_muscles_focus: [],
    exercises: [] as PlannedExercise[],
  };
}

function makeWeekly(numDays: number, cycleIndex = 1): WeeklyTemplate {
  return {
    cycle_index: cycleIndex,
    rationale: '',
    days: Array.from({ length: numDays }, (_, i) => makeDay(i)),
    warnings: [],
  };
}

function makeState(overrides: Partial<UserState> = {}): UserState {
  return {
    profile: {} as UserState['profile'],
    e1rm: {},
    k_user: {},
    volume_min: {},
    current_week_in_cycle: 1,
    cycle_index: 1,
    history: [],
    last_used_for_muscle: {},
    muscle_goals: {},
    current_cycle_plan: null,
    equipment_overrides: {},
    rep_ranges: {},
    exercise_notes: {},
    plafond_model: 2,
    ...overrides,
  };
}

function makeFeedback(
  seanceDate: string,
  cycleIndex: number,
  weekInCycle: number,
  label = 'Test',
): FeedbackRow {
  return {
    seance_date: seanceDate,
    cycle_index: cycleIndex,
    week_in_cycle: weekInCycle,
    session_id: null,
    feedback: {
      seance_date: seanceDate,
      week_in_cycle: weekInCycle,
      cycle_index: cycleIndex,
      rpe_target: 8,
      sets: [],
      label,
    },
    created_at: seanceDate,
  };
}

// =============================================================================
// Helpers date
// =============================================================================

describe('helpers date', () => {
  it('dateKey / parseDateKey roundtrip', () => {
    const d = new Date(2026, 4, 13);
    expect(dateKey(d)).toBe('2026-05-13');
    expect(dateKey(parseDateKey('2026-05-13'))).toBe('2026-05-13');
  });

  it('addDays : addition/soustraction de jours', () => {
    expect(dateKey(addDays(parseDateKey('2026-05-13'), 7))).toBe('2026-05-20');
    expect(dateKey(addDays(parseDateKey('2026-05-13'), -1))).toBe('2026-05-12');
  });
});

// =============================================================================
// Streak
// =============================================================================

describe('plannedSessionsForCycle', () => {
  it('null → 0', () => {
    expect(plannedSessionsForCycle(null)).toBe(0);
  });

  it('3 jours × 5 sem = 15 séances', () => {
    expect(plannedSessionsForCycle(makeWeekly(3))).toBe(15);
  });
});

describe('isCycleFinished', () => {
  // start 2026-05-04 → fin de cycle = start + 34 j = 2026-06-07.
  const cycles: CycleRow[] = [
    { cycle_index: 1, start_date: '2026-05-04', end_date: null, review: null },
  ];
  const dansLeCycle = new Date(2026, 4, 10); // 2026-05-10
  const apresLaFin = new Date(2026, 5, 8); // 2026-06-08 > 2026-06-07

  it('sans programme (mode Kotsh) : seulement par la date, une fois le cycle démarré', () => {
    const state = makeState();
    expect(isCycleFinished(state, [], cycles, apresLaFin)).toBe(false);
    const fbs = [makeFeedback('2026-05-05', 1, 1)];
    expect(isCycleFinished(state, fbs, cycles, dansLeCycle)).toBe(false);
    expect(isCycleFinished(state, fbs, cycles, apresLaFin)).toBe(true);
  });

  // Porte 1 — travail : toutes les séances faites, même avant la fin de date.
  it('mode programme : vrai si toutes les séances ont un feedback (avant la date de fin)', () => {
    const state = makeState({ build_mode: 'manual', current_cycle_plan: makeWeekly(3) });
    const fbs = Array.from({ length: 15 }, (_, i) =>
      makeFeedback(`2026-05-${String(i + 1).padStart(2, '0')}`, 1, 1),
    );
    expect(isCycleFinished(state, fbs, cycles, dansLeCycle)).toBe(true);
  });

  it("mode Kotsh : l'ancien programme gardé pour la 2.5.6 ne compte pas", () => {
    const state = makeState({ build_mode: 'auto', current_cycle_plan: makeWeekly(3) });
    const fbs = Array.from({ length: 15 }, (_, i) =>
      makeFeedback(`2026-05-${String(i + 1).padStart(2, '0')}`, 1, 1),
    );
    expect(isCycleFinished(state, fbs, cycles, dansLeCycle)).toBe(false);
  });

  // Porte 2 — date : fin dépassée + cycle démarré (séances manquantes).
  it('vrai si date dépassée et ≥1 séance faite (séances ratées)', () => {
    const state = makeState({ current_cycle_plan: makeWeekly(3) });
    const fbs = Array.from({ length: 14 }, (_, i) =>
      makeFeedback(`2026-05-${String(i + 1).padStart(2, '0')}`, 1, 1),
    );
    expect(isCycleFinished(state, fbs, cycles, apresLaFin)).toBe(true);
  });

  it('faux si date dépassée mais aucune séance faite (cycle pas démarré)', () => {
    const state = makeState({ current_cycle_plan: makeWeekly(3) });
    expect(isCycleFinished(state, [], cycles, apresLaFin)).toBe(false);
  });

  it('faux si séances manquantes et date non dépassée', () => {
    const state = makeState({ current_cycle_plan: makeWeekly(3) });
    const fbs = [makeFeedback('2026-05-05', 1, 1)];
    expect(isCycleFinished(state, fbs, cycles, dansLeCycle)).toBe(false);
  });

  it('faux si date dépassée, démarré, mais aucun CycleRow correspondant', () => {
    const state = makeState({ current_cycle_plan: makeWeekly(3) });
    const fbs = [makeFeedback('2026-05-05', 1, 1)];
    expect(isCycleFinished(state, fbs, [], apresLaFin)).toBe(false);
  });
});
