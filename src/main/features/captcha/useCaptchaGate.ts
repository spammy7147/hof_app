import { useCallback, useEffect, useRef, useState } from 'react';

import { isCaptchaPending, isCaptchaResolved } from '../../domain/captchaGate';
import { BackendApiError, RequestDeadlineError, type BackendApiClient } from '../../services/backendApi';
import type { CaptchaChallengeResponse } from '../../types/api';

type PendingResume = {
  source: 'battle' | 'town';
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
type OperationFlight = { generation: number; settled: Promise<void>; controller: AbortController };

const NO_PENDING_CAPTCHA = '대기 중인 캡차가 없습니다.';
const INVALID_CAPTCHA = '캡차 상태가 만료되었거나 확인할 수 없습니다. 새로고침해 다시 시도해 주세요.';

/**
 * 앱 전역 캡차 모달과 중단된 전투의 재개 Promise를 한 생명주기로 관리한다.
 */
export function useCaptchaGate({ authenticated, api, describeError }: UseCaptchaGateOptions) {
  const [visible, setVisible] = useState(false);
  const [blockingSource, setBlockingSource] = useState<PendingResume['source'] | null>(null);
  const [captcha, setCaptcha] = useState<CaptchaChallengeResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [operation, setOperation] = useState<CaptchaOperation | null>(null);
  const operationRef = useRef<OperationFlight | null>(null);
  const modalGeneration = useRef(0);
  const pendingResumeRef = useRef<PendingResume | null>(null);

  const rejectPending = useCallback((error: unknown) => {
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    pending?.reject(error);
  }, []);

  const clearModal = useCallback(() => {
    modalGeneration.current += 1;
    setVisible(false);
    setBlockingSource(null);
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

  const finishWithoutChallenge = useCallback(() => {
    const pending = pendingResumeRef.current;
    if (pending) {
      const retry = pending.source === 'battle' ? '수동 전투를 다시 시작해 주세요.' : '마을 작업을 다시 시도해 주세요.';
      rejectPending(new Error(`${NO_PENDING_CAPTCHA} ${retry}`));
      clearModal();
    } else {
      setCaptcha(null);
    }
    return false;
  }, [clearModal, rejectPending]);

  const runOperation = useCallback(async (
    kind: CaptchaOperation,
    execute: (isCurrent: () => boolean, signal: AbortSignal) => Promise<boolean>,
  ): Promise<boolean> => {
    if (operationRef.current !== null) return false;
    const generation = modalGeneration.current;
    const isCurrent = () => modalGeneration.current === generation;
    let settle: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => { settle = resolve; });
    const controller = new AbortController();
    const flight = { generation, settled, controller };
    operationRef.current = flight;
    setOperation(kind);
    setMessage(null);
    setErrorMessage(null);
    try {
      return await execute(isCurrent, controller.signal);
    } catch (error) {
      if (isCurrent()) {
        // 계정 부재와 대기 건 없음은 같은 HTTP 상태를 사용한다.
        if (error instanceof BackendApiError && error.statusCode === 404 && error.message === NO_PENDING_CAPTCHA) {
          return finishWithoutChallenge();
        }
        if (error instanceof RequestDeadlineError && pendingResumeRef.current) {
          rejectPending(error);
          clearModal();
        } else {
          setErrorMessage(describeError(error));
        }
      }
      return false;
    } finally {
      if (operationRef.current === flight) {
        operationRef.current = null;
        setOperation(null);
      }
      settle();
    }
  }, [clearModal, describeError, finishWithoutChallenge, rejectPending]);

  const showInvalidCaptcha = useCallback(() => {
    if (pendingResumeRef.current) {
      rejectPending(new Error(INVALID_CAPTCHA));
      clearModal();
    } else {
      setCaptcha(null);
      setErrorMessage(INVALID_CAPTCHA);
    }
    return false;
  }, [clearModal, rejectPending]);

  /** 인증 시작과 새로고침은 같은 준비 요청으로 직렬화한다. */
  const open = useCallback(async () => {
    setVisible(true);
    setBlockingSource(pendingResumeRef.current?.source ?? null);
    if (!authenticated) {
      const error = new Error('로그인 계정이 없습니다.');
      rejectPending(error);
      setBlockingSource(null);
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

    await runOperation('prepare', async (isCurrent, signal) => {
      setCaptcha(null);
      const preparedCaptcha = await api.prepareCurrentCaptcha(signal);
      if (!isCurrent()) return false;
      if (preparedCaptcha == null) return finishWithoutChallenge();
      if (isCaptchaResolved(preparedCaptcha)) resolveChallenge();
      else if (isCaptchaPending(preparedCaptcha)) setCaptcha(preparedCaptcha);
      else return showInvalidCaptcha();
      return true;
    });
  }, [api, authenticated, finishWithoutChallenge, rejectPending, resolveChallenge, runOperation, showInvalidCaptcha]);

  /** 같은 캡차를 기다리는 요청은 하나의 모달과 완료 Promise를 공유한다. */
  const waitForResolution = useCallback((source: PendingResume['source']): Promise<void> => {
    if (pendingResumeRef.current) return pendingResumeRef.current.promise;

    let resolveWaiter: () => void = () => undefined;
    let rejectWaiter: (error: unknown) => void = () => undefined;
    const promise = new Promise<void>((resolve, reject) => {
      resolveWaiter = resolve;
      rejectWaiter = reject;
    });
    pendingResumeRef.current = { source, promise, resolve: resolveWaiter, reject: rejectWaiter };
    void open();
    return promise;
  }, [open]);

  const close = useCallback(() => {
    const message = pendingResumeRef.current?.source === 'town' ? '마을 작업을 취소했습니다.' : '수동 전투를 취소했습니다.';
    rejectPending(new Error(message));
    // 전송한 인증 요청은 응답 또는 API 기한까지 직렬화하고, 닫힌 모달에는 결과를 적용하지 않는다.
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

    return runOperation('submit', async (isCurrent, signal) => {
      const response = await api.submitCaptchaAnswer(captcha.id, {
        answer: trimmedAnswer,
        preparationVersion: captcha.preparationVersion,
      }, signal);
      if (!isCurrent()) return false;
      if (response == null) return finishWithoutChallenge();
      if (isCaptchaPending(response)) {
        setCaptcha(response);
        setMessage('캡차 인증이 아직 완료되지 않았습니다. 다시 입력하세요.');
        return true;
      }
      if (isCaptchaResolved(response)) {
        resolveChallenge();
        return true;
      }
      return showInvalidCaptcha();
    });
  }, [api, authenticated, captcha, finishWithoutChallenge, resolveChallenge, runOperation, showInvalidCaptcha]);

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

    await runOperation('autoSolve', async (isCurrent, signal) => {
      const response = await api.retryCaptchaAutomatically(captcha.id, signal);
      if (!isCurrent()) return false;
      if (response == null) return finishWithoutChallenge();
      if (isCaptchaResolved(response)) {
        resolveChallenge();
        return true;
      }
      if (!isCaptchaPending(response)) return showInvalidCaptcha();
      setCaptcha(response);
      setMessage('자동 인식을 완료하지 못했습니다. 직접 입력하거나 다시 시도해 주세요.');
      return false;
    });
  }, [api, authenticated, captcha, finishWithoutChallenge, resolveChallenge, runOperation, showInvalidCaptcha]);

  /** 로그아웃 시 모달 상태와 대기 중 전투를 모두 종료한다. */
  const reset = useCallback((error: unknown) => {
    rejectPending(error);
    clearModal();
    operationRef.current?.controller.abort();
    operationRef.current = null;
    setOperation(null);
  }, [clearModal, rejectPending]);

  useEffect(() => () => {
    modalGeneration.current += 1;
    operationRef.current?.controller.abort();
    operationRef.current = null;
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    pending?.reject(new Error('로그인 계정이 변경되었습니다.'));
  }, []);

  return {
    visible,
    blockingSource,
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
