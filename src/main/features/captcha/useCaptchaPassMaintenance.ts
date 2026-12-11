import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { canOpenManualPassChallenge, captchaPassWarning } from '../../domain/captchaPassMaintenance';
import type { BackendApiClient } from '../../services/backendApi';
import type { CaptchaPassMaintenanceResponse } from '../../types/api';

export type CaptchaPassResource = ReturnType<typeof useCaptchaPassMaintenance>;

type Options = {
  api: BackendApiClient;
  authenticated: boolean;
  paused?: boolean;
  describeError: (error: unknown) => string;
};

/** 서버 소유 통행증 정책을 표시하고 앱이 열린 동안 최신 상태를 가볍게 동기화한다. */
export function useCaptchaPassMaintenance({ api, authenticated, paused = false, describeError }: Options) {
  const [state, setState] = useState<CaptchaPassMaintenanceResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'refresh' | 'toggle' | null>(null);
  const generation = useRef(0);
  const requestSequence = useRef(0);
  const mutationInFlight = useRef(false);
  const hasObservation = useRef(false);

  const applyState = useCallback((next: CaptchaPassMaintenanceResponse) => {
    hasObservation.current = true;
    setLoadError(null);
    setState((current) => (isSamePassMaintenanceState(current, next) ? current : next));
  }, []);

  const load = useCallback(async (showError = false, signal?: AbortSignal) => {
    if (mutationInFlight.current) return null;
    const requestGeneration = generation.current;
    const requestId = ++requestSequence.current;
    try {
      const next = await api.fetchCaptchaPassMaintenance(signal);
      if (!signal?.aborted && generation.current === requestGeneration && requestSequence.current === requestId) {
        applyState(next);
      }
      return next;
    } catch (error) {
      if (
        showError && !signal?.aborted &&
        generation.current === requestGeneration &&
        requestSequence.current === requestId
      ) setLoadError(describeError(error));
      throw error;
    }
  }, [api, applyState, describeError]);

  useEffect(() => {
    generation.current += 1;
    requestSequence.current += 1;
    if (!authenticated) {
      mutationInFlight.current = false;
      hasObservation.current = false;
      setState(null);
      setErrorMessage(null);
      setLoadError(null);
      setPendingAction(null);
      return undefined;
    }
    return () => {
      generation.current += 1;
    };
  }, [authenticated]);

  // 최신 상태가 처음 확인될 때까지 간격을 늘려 다시 확인한다.
  useEffect(() => {
    if (!authenticated || paused) return undefined;
    const controller = new AbortController();
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observe = () => {
      void load(true, controller.signal).catch(() => undefined).then(() => {
        if (controller.signal.aborted || hasObservation.current || retry >= INITIAL_RETRY_LIMIT) return;
        timer = setTimeout(observe, 1_000 * 2 ** retry);
        retry += 1;
      });
    };
    observe();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [authenticated, load, paused]);

  const shouldPoll = authenticated
    && !paused
    && state != null
    && (state.enabled || state.userActionRequired);

  useEffect(() => {
    if (!shouldPoll) return undefined;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNext = () => {
      if (controller.signal.aborted) return;
      timer = setTimeout(() => {
        void (async () => {
          try {
            await load(false, controller.signal);
          } catch {
            // 백그라운드 표시 동기화 실패는 다음 poll에서 다시 확인한다.
          } finally {
            scheduleNext();
          }
        })();
      }, POLL_INTERVAL_MS);
    };
    scheduleNext();
    return () => {
      controller.abort();
      if (timer != null) clearTimeout(timer);
    };
  }, [load, shouldPoll]);

  const runAction = useCallback(async (action: 'refresh' | 'toggle', request: () => Promise<CaptchaPassMaintenanceResponse>) => {
    if (mutationInFlight.current) return null;
    const requestGeneration = generation.current;
    const requestId = ++requestSequence.current;
    mutationInFlight.current = true;
    setPendingAction(action);
    setErrorMessage(null);
    try {
      const next = await request();
      if (generation.current === requestGeneration && requestSequence.current === requestId) applyState(next);
      return next;
    } catch (error) {
      if (generation.current === requestGeneration && requestSequence.current === requestId) {
        setErrorMessage(describeError(error));
      }
      throw error;
    } finally {
      if (generation.current === requestGeneration && requestSequence.current === requestId) {
        mutationInFlight.current = false;
        setPendingAction(null);
      }
    }
  }, [applyState, describeError]);

  const updateEnabled = useCallback((enabled: boolean) =>
    runAction('toggle', () => api.updateCaptchaPassMaintenance(enabled)), [api, runAction]);
  const refresh = useCallback(() =>
    runAction('refresh', () => api.refreshCaptchaPassMaintenance()), [api, runAction]);

  return useMemo(() => ({
    state, errorMessage: errorMessage ?? loadError, pendingAction, load, refresh, updateEnabled,
    warning: state == null && loadError ? `통행증 상태 조회 실패 · ${loadError}` : captchaPassWarning(state),
    manualAvailable: canOpenManualPassChallenge(state),
  }), [errorMessage, load, loadError, pendingAction, refresh, state, updateEnabled]);
}

function isSamePassMaintenanceState(
  a: CaptchaPassMaintenanceResponse | null,
  b: CaptchaPassMaintenanceResponse | null,
): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const sameRemaining = (a.passState === 'VALID' && a.validUntil != null && a.validUntil === b.validUntil)
    ? true
    : a.remainingSeconds === b.remainingSeconds;
  return a.enabled === b.enabled
    && a.authSuspended === b.authSuspended
    && a.passState === b.passState
    && sameRemaining
    && a.validUntil === b.validUntil
    && a.observedAt === b.observedAt
    && a.nextRefreshAt === b.nextRefreshAt
    && a.nextAuthenticationAt === b.nextAuthenticationAt
    && a.lastAttemptAt === b.lastAttemptAt
    && a.lastResult === b.lastResult
    && a.manualChallengeId === b.manualChallengeId
    && a.lifecycleState === b.lifecycleState
    && a.userActionRequired === b.userActionRequired;
}

const POLL_INTERVAL_MS = 10_000;
const INITIAL_RETRY_LIMIT = 5;
