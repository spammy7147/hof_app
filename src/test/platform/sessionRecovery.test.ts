import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sessionRecoveryDelaySeconds } from '../../main/features/auth/sessionRecovery';

describe('sessionRecoveryDelaySeconds', () => {
  it('follows the capped exponential backoff schedule when Retry-After is absent', () => {
    assert.equal(sessionRecoveryDelaySeconds(-1, null), 1);
    assert.equal(sessionRecoveryDelaySeconds(0, null), 1);
    assert.equal(sessionRecoveryDelaySeconds(1, null), 2);
    assert.equal(sessionRecoveryDelaySeconds(2, null), 5);
    assert.equal(sessionRecoveryDelaySeconds(3, null), 10);
    assert.equal(sessionRecoveryDelaySeconds(4, null), 30);
    assert.equal(sessionRecoveryDelaySeconds(5, null), 60);
    assert.equal(sessionRecoveryDelaySeconds(99, null), 60);
  });

  it('honors non-negative finite Retry-After hints by rounding up to whole seconds', () => {
    assert.equal(sessionRecoveryDelaySeconds(4, 0), 0);
    assert.equal(sessionRecoveryDelaySeconds(0, 1.2), 2);
    assert.equal(sessionRecoveryDelaySeconds(2, 37), 37);
  });

  it('ignores negative or non-finite Retry-After values and falls back to the backoff schedule', () => {
    assert.equal(sessionRecoveryDelaySeconds(2, -5), 5);
    assert.equal(sessionRecoveryDelaySeconds(3, Number.NaN), 10);
    assert.equal(sessionRecoveryDelaySeconds(4, Number.POSITIVE_INFINITY), 30);
  });
});
