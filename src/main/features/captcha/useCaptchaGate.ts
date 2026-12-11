import { useCallback, useEffect, useRef, useState } from 'react';

import { isCaptchaPending, isCaptchaResolved } from '../../domain/captchaGate';
import { BackendApiError, type BackendApiClient } from '../../services/backendApi';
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

type CaptchaOperation = 'prepare' | 'submit' | 'autoSolve';
type OperationFlight = { generation: number; settled: Promise<void> };

const NO_PENDING_CAPTCHA = '대기 중인 캡차가 없습니다.';

/**
 * 앱 전역 캡차 모달과 중단된 전투의 재개 Promise를 한 생명주기로 관리한다.
 */
export function useCaptchaGate({ authenticated, api, describeError }: UseCaptchaGateOptions) {
  const [visible, setVisible] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [captcha, setCaptcha] = useState<CaptchaChallengeResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [operation, setOperation] = useState<CaptchaOperation | null>(null);
  const operationRef = useRef<OperationFlight | null>(null);
  const modalGeneration = useRef(0);
  const pendingResumeRef = useRef<PendingBattleResume | null>(null);

  const rejectPending = useCallback((error: unknown) => {
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    pending?.reject(error);
  }, []);

  const clearModal = useCallback(() => {
    modalGeneration.current += 1;
    setVisible(false);
    setBlocking(false);
    setCaptcha(null);
    setMessage(null);
    setErrorMessage(null);
  }, []);

  const resolveChallenge = useCallback(() => {
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    clearModal();
    pending?.resolve();
  }, [clearModal]);

  const runOperation = useCallback(async (
    kind: CaptchaOperation,
    execute: (isCurrent: () => boolean) => Promise<boolean>,
  ): Promise<boolean> => {
    if (operationRef.current !== null) return false;
    const generation = modalGeneration.current;
    const isCurrent = () => modalGeneration.current === generation;
    let settle: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => { settle = resolve; });
    const flight = { generation, settled };
    operationRef.current = flight;
    setOperation(kind);
    setMessage(null);
    setErrorMessage(null);
    try {
      return await execute(isCurrent);
    } catch (error) {
      if (isCurrent()) setErrorMessage(describeError(error));
      return false;
    } finally {
      if (operationRef.current === flight) {
        operationRef.current = null;
        setOperation(null);
      }
      settle();
    }
  }, [describeError]);

  /** 인증 시작과 새로고침은 같은 준비 요청으로 직렬화한다. */
  const open = useCallback(async (options?: { blocking?: boolean }) => {
    const nextBlocking = options?.blocking === true || pendingResumeRef.current !== null;
    setVisible(true);
    if (nextBlocking) setBlocking(true);
    if (!authenticated) {
      const error = new Error('로그인 계정이 없습니다.');
      rejectPending(error);
      setBlocking(false);
      setErrorMessage(error.message);
      return;
    }

    const previous = operationRef.current;
    const generation = modalGeneration.current;
    if (previous) {
      if (previous.generation === generation) return;
      await previous.settled;
      if (modalGeneration.current !== generation) return;
    }

    await runOperation('prepare', async (isCurrent) => {
      setCaptcha(null);
      try {
        const preparedCaptcha = await api.prepareCurrentCaptcha();
        if (!isCurrent()) return false;
        if (preparedCaptcha == null) return true;
        if (isCaptchaResolved(preparedCaptcha)) resolveChallenge();
        else setCaptcha(preparedCaptcha);
        return true;
      } catch (error) {
        // 준비 API는 대기 건 없음과 계정 부재에 같은 오류 코드를 사용한다.
        if (error instanceof BackendApiError && error.statusCode === 404 && error.message === NO_PENDING_CAPTCHA) return true;
        throw error;
      }
    });
  }, [api, authenticated, rejectPending, resolveChallenge, runOperation]);

  /** 이미 대기 중인 전투가 있으면 같은 Promise를 반환해 중복 retry 흐름을 만들지 않는다. */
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

  const close = useCallback(() => {
    rejectPending(new Error('수동 전투를 취소했습니다.'));
    // 이미 전송한 인증 요청은 완료까지 직렬화하되, 닫힌 모달이나 취소한 전투에 결과를 적용하지 않는다.
    clearModal();
  }, [clearModal, rejectPending]);

  /** 사용자 답안을 현재 challenge form에 제출하고 pending이면 새 이미지로, 성공이면 전투 재개로 전환한다. */
  const submitAnswer = useCallback(async (answer: string): Promise<boolean> => {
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

    return runOperation('submit', async (isCurrent) => {
      const response = await api.submitCaptchaAnswer(captcha.id, {
        answer: trimmedAnswer,
        preparationVersion: captcha.preparationVersion,
      });
      if (!isCurrent()) return false;
      if (isCaptchaPending(response)) {
        setCaptcha(response);
        setMessage('캡차 인증이 아직 완료되지 않았습니다. 다시 입력하세요.');
        return true;
      }
      if (isCaptchaResolved(response)) {
        resolveChallenge();
        return true;
      }
      return false;
    });
  }, [api, authenticated, captcha, resolveChallenge, runOperation]);

  /** 수동 입력으로 전환된 현재 challenge에 대해 자동 인식 횟수를 새로 시작한다. */
  const retryAutomatic = useCallback(async (): Promise<void> => {
    if (!authenticated) {
      setErrorMessage('로그인 계정이 없습니다.');
      return;
    }
    if (captcha == null) {
      setErrorMessage('자동 인식할 캡차가 없습니다.');
      return;
    }

    await runOperation('autoSolve', async (isCurrent) => {
      const response = await api.retryCaptchaAutomatically(captcha.id);
      if (!isCurrent()) return false;
      if (isCaptchaResolved(response)) {
        resolveChallenge();
        return true;
      }
      setCaptcha(response);
      setMessage('자동 인식을 완료하지 못했습니다. 직접 입력하거나 다시 시도해 주세요.');
      return false;
    });
  }, [api, authenticated, captcha, resolveChallenge, runOperation]);

  /** 로그아웃 시 모달 상태와 대기 중 전투를 모두 종료한다. */
  const reset = useCallback((error: unknown) => {
    rejectPending(error);
    clearModal();
    operationRef.current = null;
    setOperation(null);
  }, [clearModal, rejectPending]);

  useEffect(() => () => {
    modalGeneration.current += 1;
    operationRef.current = null;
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
    isLoading: operation === 'prepare',
    isSubmitting: operation === 'submit',
    isAutoSolving: operation === 'autoSolve',
    open,
    close,
    submitAnswer,
    retryAutomatic,
    waitForResolution,
    reset,
  };
}
