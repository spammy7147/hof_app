import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatCompactTimestamp } from '../../main/domain/compactTime';

describe('간결한 시각 포맷터', () => {
  it('같은 날 시각은 HH:mm:ss 형식으로, 다른 날 시각은 MM/DD HH:mm:ss 형식으로 반환한다', () => {
    const nowMs = new Date(2026, 11, 11, 15, 0, 0).getTime();
    const sameDayIso = new Date(2026, 11, 11, 9, 5, 7).toISOString();
    const earlierDayIso = new Date(2026, 11, 10, 23, 4, 9).toISOString();
    const sameDayMs = new Date(2026, 11, 11, 14, 30, 0).getTime();

    assert.equal(formatCompactTimestamp(sameDayIso, nowMs), '09:05:07');
    assert.equal(formatCompactTimestamp(sameDayMs, nowMs), '14:30:00');
    assert.equal(formatCompactTimestamp(earlierDayIso, nowMs), '12/10 23:04:09');
  });

  it('null·undefined·빈 문자열은 대시(-)를 반환하고 해석할 수 없는 문자열은 원문을 보존한다', () => {
    const nowMs = new Date(2026, 11, 11, 15, 0, 0).getTime();

    assert.equal(formatCompactTimestamp(null, nowMs), '-');
    assert.equal(formatCompactTimestamp(undefined, nowMs), '-');
    assert.equal(formatCompactTimestamp('   ', nowMs), '-');
    assert.equal(formatCompactTimestamp(Number.NaN, nowMs), '-');
    assert.equal(formatCompactTimestamp('not-a-timestamp', nowMs), 'not-a-timestamp');
  });
});
