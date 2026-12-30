/** Dates locales (`src/lib/dashboard.ts`). */

import { describe, expect, it } from 'vitest';
import { dateKey, parseDateKey } from '@/lib/dashboard';

describe('helpers date', () => {
  it('dateKey / parseDateKey roundtrip', () => {
    expect(dateKey(new Date(2026, 4, 13))).toBe('2026-05-13');
    expect(dateKey(parseDateKey('2026-05-13'))).toBe('2026-05-13');
  });
});
