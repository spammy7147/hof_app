import { useCallback, useEffect, useRef, useState } from 'react';

import { isCaptchaRequiredError } from '../../../domain/captchaGate';
import type { TownActionResultResponse } from '../../../types/api';
import { normalizeTownResult } from '../api/townApi';
import { useTownFacilityRefresh, type TownRefreshScope } from './useTownFacility';

export type TownFeatureStatus = 'idle' | 'loading' | 'awaiting-captcha' | 'ready' | 'submitting' | 'error';

type UseTownFeatureOptions<TData, TRequest> = {
  load: () => Promise<TData>;
  submitAction?: (request: TRequest) => Promise<unknown>;
  resolveCaptcha?: () => Promise<void>;
  describeError?: (error: unknown) => string;
  autoLoad?: boolean;
  refreshScope?: TownRefreshScope;
  onReloaded?: (data: TData) => void;
  initialData?: () => TData | null;
  projectAction?: (raw: unknown) => { data: TData; result: TownActionResultResponse };
  /** 같은 panel instance가 다른 기능을 표시할 때 이전 요청과 CAPTCHA 재개를 폐기한다. */
  featureKey?: string;
};

export class TownMutationBusyError extends Error {
  constructor() {
    super('다른 마을 작업을 이미 처리 중입니다. 완료 후 다시 시도해 주세요.');
    this.name = 'TownMutationBusyError';
  }
}

export class TownReadNotVerifiedError extends Error {
  constructor() { super('최신 정보를 확인한 뒤 실행해 주세요.'); this.name = 'TownReadNotVerifiedError'; }
}

export class TownRequestCancelledError extends Error {
  constructor() {
    super('화면을 벗어나 마을 요청이 취소되었습니다.');
    this.name = 'TownRequestCancelledError';
  }
}

/**
 * 마을 기능의 조회와 mutation 상태를 독립적으로 관리한다.
 * 조회와 mutation 모두 전역 CAPTCHA gate를 공유하지만 destructive mutation은 동시에 하나만 허용한다.
 */
export function useTownFeature<TData, TRequest = never>({
  load,
  submitAction,
  resolveCaptcha,
  describeError = defaultDescribeError,
  autoLoad = true,
  refreshScope = 'facility',
  onReloaded,
  featureKey,
  initialData,
  projectAction,
}: UseTownFeatureOptions<TData, TRequest>) {
  const [status, setStatus] = useState<TownFeatureStatus>('idle');
  const [data, setData] = useState<TData | null>(() => initialData?.() ?? null);
  const [result, setResult] = useState<TownActionResultResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const renderedFeatureKeyRef = useRef(featureKey);
  const featureGenerationRef = useRef(0);
  if (renderedFeatureKeyRef.current !== featureKey) {
    renderedFeatureKeyRef.current = featureKey;
    featureGenerationRef.current += 1;
  }
  const featureGeneration = featureGenerationRef.current;
  const dataOwnerRef = useRef(featureGeneration);
  const resultOwnerRef = useRef(featureGeneration);
  const errorOwnerRef = useRef(featureGeneration);
  const lifecycleRef = useRef(0);
  const loadSequenceRef = useRef(0);
  const latestLoadPendingRef = useRef(false);
  const readVerifiedRef = useRef(false);
  const readAttemptedRef = useRef(false);
  const mutationSequenceRef = useRef(0);
  const mutationBusyRef = useRef(false);
  const featureKeyRef = useRef(featureKey);
  const loadRef = useRef(load);
  const onReloadedRef = useRef(onReloaded);
  onReloadedRef.current = onReloaded;
  const projectActionRef = useRef(projectAction);
  projectActionRef.current = projectAction;
  const submitActionRef = useRef(submitAction);
  const resolveCaptchaRef = useRef(resolveCaptcha);
  const describeErrorRef = useRef(describeError);
  featureKeyRef.current = featureKey;
  loadRef.current = load;
  submitActionRef.current = submitAction;
  resolveCaptchaRef.current = resolveCaptcha;
  describeErrorRef.current = describeError;

  const reload = useCallback((): Promise<TData> => {
    if (featureKeyRef.current !== featureKey || featureGenerationRef.current !== featureGeneration) {
      return Promise.reject(new TownRequestCancelledError());
    }
    const lifecycle = lifecycleRef.current;
    const loadSequence = ++loadSequenceRef.current;
    latestLoadPendingRef.current = true;
    readAttemptedRef.current = true;
    readVerifiedRef.current = false;
    if (!mutationBusyRef.current) setStatus('loading');
    errorOwnerRef.current = featureGeneration;
    setError(null);

    const isCancelled = () => (
      lifecycle !== lifecycleRef.current
      || featureKey !== featureKeyRef.current
      || featureGeneration !== featureGenerationRef.current
      || loadSequence !== loadSequenceRef.current
    );
    return executeWithCaptchaRetry(
      () => loadRef.current(),
      resolveCaptchaRef.current,
      {
        isCancelled,
        onCaptchaWaiting: () => { if (!isCancelled()) setStatus('awaiting-captcha'); },
        onCaptchaResolved: () => { if (!isCancelled() && !mutationBusyRef.current) setStatus('loading'); },
      },
    ).then((nextData) => {
      if (isCancelled()) throw new TownRequestCancelledError();
      latestLoadPendingRef.current = false;
      readVerifiedRef.current = true;
      dataOwnerRef.current = featureGeneration;
      setData(nextData);
      onReloadedRef.current?.(nextData);
      if (!mutationBusyRef.current) setStatus('ready');
      return nextData;
    }).catch((cause: unknown) => {
      if (!isCancelled()) {
        latestLoadPendingRef.current = false;
        errorOwnerRef.current = featureGeneration;
        setError(describeErrorRef.current(cause));
        if (!mutationBusyRef.current) setStatus('error');
      }
      throw cause;
    });
  }, [featureGeneration, featureKey]);

  /** busy ref를 Promise 생성 전에 선점해 같은 event turn의 double tap도 두 번째 POST를 만들지 않는다. */
  const submit = useCallback((request: TRequest): Promise<TownActionResultResponse> => {
    if (featureKeyRef.current !== featureKey || featureGenerationRef.current !== featureGeneration) {
      return Promise.reject(new TownRequestCancelledError());
    }
    if (mutationBusyRef.current) return Promise.reject(new TownMutationBusyError());
    if (readAttemptedRef.current && !readVerifiedRef.current) return Promise.reject(new TownReadNotVerifiedError());

    const lifecycle = lifecycleRef.current;
    const mutationSequence = ++mutationSequenceRef.current;
    mutationBusyRef.current = true;
    if (projectActionRef.current) { loadSequenceRef.current += 1; latestLoadPendingRef.current = false; }
    setStatus('submitting');
    errorOwnerRef.current = featureGeneration;
    setError(null);

    const isCancelled = () => (
      lifecycle !== lifecycleRef.current
      || featureKey !== featureKeyRef.current
      || featureGeneration !== featureGenerationRef.current
      || mutationSequence !== mutationSequenceRef.current
    );
    const operation = () => {
      if (!submitActionRef.current) throw new Error('이 마을 기능에는 실행할 action이 없습니다.');
      return submitActionRef.current(request);
    };
    let mutationSucceeded = false;

    return executeWithCaptchaRetry(operation, resolveCaptchaRef.current, {
      isCancelled,
      onCaptchaWaiting: () => { if (!isCancelled()) setStatus('awaiting-captcha'); },
      onCaptchaResolved: () => { if (!isCancelled()) setStatus('submitting'); },
    })
      .then((rawResult) => {
        if (isCancelled()) throw new TownRequestCancelledError();
        const projected = projectActionRef.current?.(rawResult);
        if (projected) { dataOwnerRef.current = featureGeneration; setData(projected.data); }
        const nextResult = normalizeTownResult(projected?.result ?? rawResult);
        mutationSucceeded = true;
        resultOwnerRef.current = featureGeneration;
        setResult(nextResult);
        return nextResult;
      })
      .catch((cause: unknown) => {
        if (!isCancelled()) {
          errorOwnerRef.current = featureGeneration;
          setError(describeErrorRef.current(cause));
          setStatus('error');
        }
        throw cause;
      })
      .finally(() => {
        if (mutationSequence !== mutationSequenceRef.current) return;
        mutationBusyRef.current = false;
        if (!isCancelled()) {
          setStatus(latestLoadPendingRef.current ? 'loading' : mutationSucceeded ? 'ready' : 'error');
        }
      });
  }, [featureGeneration, featureKey]);

  const resetOutcome = useCallback(() => {
    if (featureKeyRef.current !== featureKey || featureGenerationRef.current !== featureGeneration) return;
    resultOwnerRef.current = featureGeneration;
    errorOwnerRef.current = featureGeneration;
    setResult(null);
    setError(null);
  }, [featureGeneration, featureKey]);

  useEffect(() => {
    const lifecycle = ++lifecycleRef.current;
    readVerifiedRef.current = false;
    readAttemptedRef.current = false;
    latestLoadPendingRef.current = false;
    mutationBusyRef.current = false;
    if (autoLoad) void reload().catch(() => undefined);

    return () => {
      if (lifecycleRef.current === lifecycle) lifecycleRef.current += 1;
      loadSequenceRef.current += 1;
      mutationSequenceRef.current += 1;
      latestLoadPendingRef.current = false;
      mutationBusyRef.current = false;
    };
  }, [autoLoad, featureKey, reload]);

  const busy = mutationBusyRef.current || status === 'submitting' || status === 'awaiting-captcha';
  useTownFacilityRefresh({ reload, loading: status === 'loading', locked: busy }, refreshScope);

  return {
    status,
    canSubmit: !busy && !latestLoadPendingRef.current && readVerifiedRef.current,
    data: dataOwnerRef.current === featureGeneration ? data : null,
    result: resultOwnerRef.current === featureGeneration ? result : null,
    error: errorOwnerRef.current === featureGeneration ? error : null,
    reload,
    submit,
    resetOutcome,
  };
}

type CaptchaRetryOptions = {
  isCancelled?: () => boolean;
  onCaptchaWaiting?: () => void;
  onCaptchaResolved?: () => void;
};

/** CAPTCHA 해결 전후에 cancellation을 검사해 떠난 화면의 destructive action을 재실행하지 않는다. */
export async function executeWithCaptchaRetry<T>(
  operation: () => Promise<T>,
  resolveCaptcha?: () => Promise<void>,
  options: CaptchaRetryOptions = {},
): Promise<T> {
  assertActive(options);
  try {
    const response = await operation();
    assertActive(options);
    return response;
  } catch (error) {
    if (error instanceof TownRequestCancelledError) throw error;
    assertActive(options);
    if (!resolveCaptcha || !isCaptchaRequiredError(error)) throw error;
    options.onCaptchaWaiting?.();
    await resolveCaptcha();
    assertActive(options);
    options.onCaptchaResolved?.();
    const response = await operation();
    assertActive(options);
    return response;
  }
}

function assertActive(options: CaptchaRetryOptions): void {
  if (options.isCancelled?.()) throw new TownRequestCancelledError();
}

function defaultDescribeError(error: unknown): string {
  return error instanceof Error ? error.message : '마을 요청을 처리하지 못했습니다.';
}
