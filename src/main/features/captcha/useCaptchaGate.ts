import { useCallback, useEffect, useRef, useState } from 'react';

import { isCaptchaPending, isCaptchaResolved } from '../../domain/captchaGate';
import type { BackendApiClient } from '../../services/backendApi';
import type { CaptchaChallengeResponse } from '../../types/api';

type PendingBattleResume = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
};

type UseCaptchaGateOptions = {
  authenticated: boolean;
  api: BackendApiClient;
  describeError: (error: unknown) => string;
};

/**
 * 앱 전역 캡차 모달과 중단된 전투의 재개 Promise를 한 생명주기로 관리한다.
 *
 * blocking 모드는 전투가 `CAPTCHA_REQUIRED`를 받은 경우에만 사용한다. 인증 성공 시 대기 Promise를
 * resolve해 동일 요청을 한 번 재시도하고, 조회 실패·로그아웃 시 reject해 호출자가 무한 대기하지 않게 한다.
 */
export function useCaptchaGate({ authenticated, api, describeError }: UseCaptchaGateOptions) {
  const [visible, setVisible] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [captcha, setCaptcha] = useState<CaptchaChallengeResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAutoSolving, setIsAutoSolving] = useState(false);
  const pendingResumeRef = useRef<PendingBattleResume | null>(null);
  const gateGenerationRef = useRef(0);
  const loadingRef = useRef(false);
  const submittingRef = useRef(false);
  const autoSolvingRef = useRef(false);

  const resolvePending = useCallback(() => {
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    pending?.resolve();
  }, []);

  const rejectPending = useCallback((error: unknown) => {
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    pending?.reject(error);
  }, []);

  /** 인증 시작 시 최신 캡차 snapshot을 준비하고, 필요하면 닫을 수 없는 blocking 모달로 연다. */
  const open = useCallback(async (options?: { blocking?: boolean }) => {
    const nextBlocking = options?.blocking === true || pendingResumeRef.current !== null;
    if (nextBlocking) {
      setVisible(true);
      setBlocking(true);
    }
    if (loadingRef.current || submittingRef.current || autoSolvingRef.current) return;

    const generation = ++gateGenerationRef.current;
    setVisible(true);
    setBlocking((current) => current || nextBlocking);
    setMessage(null);
    setErrorMessage(null);
    setCaptcha(null);

    if (!authenticated) {
      const error = new Error('로그인 계정이 없습니다.');
      setErrorMessage(error.message);
      if (nextBlocking) {
        setBlocking(false);
        rejectPending(error);
      }
      return;
    }

    loadingRef.current = true;
    setIsLoading(true);
    try {
      const preparedCaptcha = await api.prepareCurrentCaptcha();
      if (generation !== gateGenerationRef.current) return;
      if (isCaptchaResolved(preparedCaptcha)) {
        setCaptcha(null);
        setVisible(false);
        setBlocking(false);
        setMessage('캡차 인증이 완료되었습니다.');
        resolvePending();
        return;
      }
      if (isCaptchaPending(preparedCaptcha)) {
        setCaptcha(preparedCaptcha);
        return;
      }
      setCaptcha(null);
      setErrorMessage('캡차 상태가 만료되었거나 확인할 수 없습니다. 새로고침해 다시 시도해 주세요.');
    } catch (error) {
      if (generation !== gateGenerationRef.current) return;
      setErrorMessage(describeError(error));
    } finally {
      if (generation === gateGenerationRef.current) {
        loadingRef.current = false;
        setIsLoading(false);
      }
    }
  }, [api, authenticated, describeError, rejectPending, resolvePending]);

  /** 이미 대기 중인 요청이 있으면 같은 Promise를 반환하고, 없으면 차단형 캡차 모달을 즉시 연다. */
  const waitForResolution = useCallback((): Promise<void> => {
    if (pendingResumeRef.current) return pendingResumeRef.current.promise;

    let resolveWaiter: () => void = () => undefined;
    let rejectWaiter: (error: unknown) => void = () => undefined;
    const promise = new Promise<void>((resolve, reject) => {
      resolveWaiter = resolve;
      rejectWaiter = reject;
    });
    pendingResumeRef.current = { promise, resolve: resolveWaiter, reject: rejectWaiter };
    void open({ blocking: true });
    return promise;
  }, [open]);

  /** blocking 중 닫기 요청은 준비 실패·오류 상태에서만 취소를 허용하고, 일반 조회 모달은 상태를 정리해 닫는다. */
  const close = useCallback(() => {
    if (blocking) {
      if (!loadingRef.current && captcha == null && errorMessage != null) {
        gateGenerationRef.current += 1;
        loadingRef.current = false;
        submittingRef.current = false;
        autoSolvingRef.current = false;
        setVisible(false);
        setBlocking(false);
        setCaptcha(null);
        setMessage(null);
        setErrorMessage(null);
        setIsLoading(false);
        setIsSubmitting(false);
        setIsAutoSolving(false);
        rejectPending(new Error('캡차 인증이 취소되었습니다.'));
        return;
      }
      setErrorMessage('캡차 인증을 완료해야 계속할 수 있습니다.');
      return;
    }
    gateGenerationRef.current += 1;
    loadingRef.current = false;
    submittingRef.current = false;
    autoSolvingRef.current = false;
    setVisible(false);
    setBlocking(false);
    setCaptcha(null);
    setMessage(null);
    setErrorMessage(null);
    setIsLoading(false);
    setIsSubmitting(false);
    setIsAutoSolving(false);
  }, [blocking, captcha, errorMessage, rejectPending]);

  /** 사용자 답안을 현재 challenge form에 제출하고 pending이면 새 이미지로, 성공이면 전투 재개로 전환한다. */
  const submitAnswer = useCallback(async (answer: string): Promise<boolean> => {
    if (submittingRef.current || autoSolvingRef.current || loadingRef.current) return false;
    const trimmedAnswer = answer.trim();
    if (!authenticated) {
      setErrorMessage('로그인 계정이 없습니다.');
      return false;
    }
    if (captcha == null) {
      setErrorMessage('제출할 캡차가 없습니다.');
      return false;
    }
    if (!trimmedAnswer) {
      setErrorMessage('보안문자를 입력하세요.');
      return false;
    }

    const generation = gateGenerationRef.current;
    submittingRef.current = true;
    setIsSubmitting(true);
    setMessage(null);
    setErrorMessage(null);
    try {
      const response = await api.submitCaptchaAnswer(captcha.id, {
        answer: trimmedAnswer,
        preparationVersion: captcha.preparationVersion,
      });
      if (generation !== gateGenerationRef.current) return false;
      if (isCaptchaPending(response)) {
        setCaptcha(response);
        setMessage('캡차 인증이 아직 완료되지 않았습니다. 다시 입력하세요.');
        return true;
      }
      if (isCaptchaResolved(response)) {
        setCaptcha(null);
        setVisible(false);
        setBlocking(false);
        setMessage('캡차 인증이 완료되었습니다.');
        resolvePending();
        return true;
      }
      setCaptcha(null);
      setErrorMessage('캡차 상태가 만료되었거나 확인할 수 없습니다. 새로고침해 다시 시도해 주세요.');
      return false;
    } catch (error) {
      if (generation !== gateGenerationRef.current) return false;
      setErrorMessage(describeError(error));
      return false;
    } finally {
      if (generation === gateGenerationRef.current) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }, [api, authenticated, captcha, describeError, resolvePending]);

  /** 수동 입력으로 전환된 현재 challenge에 대해 자동 인식 횟수를 새로 시작한다. */
  const retryAutomatic = useCallback(async (): Promise<void> => {
    if (autoSolvingRef.current || submittingRef.current || loadingRef.current) return;
    if (!authenticated) {
      setErrorMessage('로그인 계정이 없습니다.');
      return;
    }
    if (captcha == null) {
      setErrorMessage('자동 인식할 캡차가 없습니다.');
      return;
    }

    const generation = gateGenerationRef.current;
    autoSolvingRef.current = true;
    setIsAutoSolving(true);
    setMessage(null);
    setErrorMessage(null);
    try {
      const response = await api.retryCaptchaAutomatically(captcha.id);
      if (generation !== gateGenerationRef.current) return;
      if (isCaptchaResolved(response)) {
        setCaptcha(null);
        setVisible(false);
        setBlocking(false);
        setMessage('캡차 자동 인증이 완료되었습니다.');
        resolvePending();
        return;
      }
      if (isCaptchaPending(response)) {
        setCaptcha(response);
        setMessage('자동 인식을 완료하지 못했습니다. 직접 입력하거나 다시 시도해 주세요.');
        return;
      }
      setCaptcha(null);
      setErrorMessage('캡차 상태가 만료되었거나 확인할 수 없습니다. 새로고침해 다시 시도해 주세요.');
    } catch (error) {
      if (generation !== gateGenerationRef.current) return;
      setErrorMessage(describeError(error));
    } finally {
      if (generation === gateGenerationRef.current) {
        autoSolvingRef.current = false;
        setIsAutoSolving(false);
      }
    }
  }, [api, authenticated, captcha, describeError, resolvePending]);

  /** 로그아웃 시 모달 상태와 대기 중 전투를 모두 종료한다. */
  const reset = useCallback((error: unknown) => {
    gateGenerationRef.current += 1;
    loadingRef.current = false;
    submittingRef.current = false;
    autoSolvingRef.current = false;
    rejectPending(error);
    setVisible(false);
    setBlocking(false);
    setCaptcha(null);
    setMessage(null);
    setErrorMessage(null);
    setIsLoading(false);
    setIsSubmitting(false);
    setIsAutoSolving(false);
  }, [rejectPending]);

  useEffect(() => () => {
    gateGenerationRef.current += 1;
    loadingRef.current = false;
    submittingRef.current = false;
    autoSolvingRef.current = false;
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    pending?.reject(new Error('로그인 계정이 변경되었습니다.'));
  }, []);

  return {
    visible,
    blocking,
    captcha,
    message,
    errorMessage,
    isLoading,
    isSubmitting,
    isAutoSolving,
    open,
    close,
    submitAnswer,
    retryAutomatic,
    waitForResolution,
    reset,
  };
}
