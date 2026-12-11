const RECOVERY_DELAYS_SECONDS = [1, 2, 5, 10, 30, 60] as const;

/** 일시적 세션 복구 재시도 횟수와 서버 Retry-After 힌트로 다음 대기 시간(초)을 계산한다. */
export function sessionRecoveryDelaySeconds(
  retryAttempt: number,
  retryAfter: number | null,
): number {
  if (retryAfter != null && Number.isFinite(retryAfter) && retryAfter >= 0) return Math.ceil(retryAfter);
  return RECOVERY_DELAYS_SECONDS[Math.min(Math.max(0, retryAttempt), RECOVERY_DELAYS_SECONDS.length - 1)] ?? 60;
}
