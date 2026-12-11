import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  captchaPassWarning,
  canOpenManualPassChallenge,
  describeCaptchaPassMaintenance,
  describeHomePass,
} from '../../main/domain/captchaPassMaintenance';
import type { CaptchaPassMaintenanceResponse } from '../../main/types/api';

describe('captcha pass maintenance presentation', () => {
  it('uses the active pass cause and removes the valid tint at the expiry instant', () => {
    const now = Date.parse('2026-08-26T10:30:00Z');
    const valid = state({ passState: 'VALID', validUntil: '2026-08-26T10:30:00Z' });
    assert.deepEqual(describeHomePass(valid, now - 1_000), { label: '1초', tone: 'success' });
    assert.deepEqual(describeHomePass(valid, now), { label: '재확인 중', tone: 'neutral' });
    assert.deepEqual(describeHomePass(state({ passState: 'REQUIRED', lastResult: 'OCR_CONFIGURATION_REQUIRED' }), now),
      { label: 'OCR 설정 필요', tone: 'warning' });
    assert.deepEqual(describeHomePass(state({ passState: 'REQUIRED', lifecycleState: 'HOF_LOGIN_REQUIRED' }), now),
      { label: 'HOF 로그인 필요', tone: 'warning' });
    assert.deepEqual(describeHomePass(state({ passState: 'REQUIRED' }), now),
      { label: '직접 인증', tone: 'warning' });
  });

  it('enables explicit authentication for a known required pass even before an automatic challenge exists', () => {
    assert.equal(canOpenManualPassChallenge(state({ passState: 'VALID', manualChallengeId: 7 })), false);
    assert.equal(canOpenManualPassChallenge(state({ passState: 'REQUIRED', manualChallengeId: null })), true);
    assert.equal(canOpenManualPassChallenge(state({ passState: 'REQUIRED', lastResult: 'MANUAL_REQUIRED', manualChallengeId: 7 })), true);
    assert.equal(canOpenManualPassChallenge(state({ passState: 'REQUIRED', lastResult: 'AUTH_SUSPENDED', manualChallengeId: 7 })), true);
  });

  it('explains scheduled authentication without asking the app to prepare it automatically', () => {
    const warning = captchaPassWarning(state({
      passState: 'REQUIRED', lifecycleState: 'CHECK_SCHEDULED',
      nextAuthenticationAt: '2026-11-18T11:30:00+09:00',
    }));
    assert.match(warning ?? '', /자동 인증 예정/);
    assert.match(warning ?? '', /직접 인증/);
    assert.equal(captchaPassWarning(state({ passState: 'VALID', lifecycleState: 'VALID' })), null);
  });

  it('explains valid countdown and account policy state', () => {
    const description = describeCaptchaPassMaintenance(state({
      passState: 'VALID',
      remainingSeconds: 1_569,
      validUntil: '2026-08-26T10:26:09Z',
    }), Date.parse('2026-08-26T10:00:00Z'));

    assert.equal(description.stateLabel, '유효');
    assert.equal(description.remainingLabel, '26분 9초');
    assert.equal(description.policyLabel, '자동 갱신 사용 중');
  });

  it('derives a decreasing countdown from the authoritative valid-until timestamp', () => {
    const valid = state({
      passState: 'VALID',
      remainingSeconds: 1_800,
      validUntil: '2026-08-26T10:30:00Z',
    });

    assert.equal(
      describeCaptchaPassMaintenance(valid, Date.parse('2026-08-26T10:00:05Z')).remainingLabel,
      '29분 55초',
    );
    assert.equal(
      describeCaptchaPassMaintenance(valid, Date.parse('2026-08-26T10:29:59Z')).remainingLabel,
      '1초',
    );
  });

  it('shows nonblocking warnings for manual OCR and HOF login handoff only', () => {
    assert.match(captchaPassWarning(state({ lastResult: 'MANUAL_REQUIRED', manualChallengeId: 7 })) ?? '', /직접/);
    assert.match(captchaPassWarning(state({ lastResult: 'OCR_CONFIGURATION_REQUIRED' })) ?? '', /OCR/);
    assert.match(captchaPassWarning(state({ lastResult: 'HOF_LOGIN_REQUIRED' })) ?? '', /로그인/);
    assert.equal(captchaPassWarning(state({ lastResult: 'VALID_CONFIRMED' })), null);
  });
});

function state(overrides: Partial<CaptchaPassMaintenanceResponse> = {}): CaptchaPassMaintenanceResponse {
  return {
    enabled: true,
    authSuspended: false,
    passState: 'UNKNOWN',
    remainingSeconds: null,
    validUntil: null,
    observedAt: null,
    nextRefreshAt: null,
    lastAttemptAt: null,
    lastResult: null,
    manualChallengeId: null,
    lifecycleState: 'UNKNOWN',
    userActionRequired: false,
    ...overrides,
  };
}
