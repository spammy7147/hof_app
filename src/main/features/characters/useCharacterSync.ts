import { useCallback, useEffect, useRef, useState } from 'react';

import {
  formatCharacterSyncProgress,
  characterSyncTitle,
  shouldCloseCharacterSyncSubscription,
} from '../../domain/characterSyncJobs';
import type { BackendApiClient } from '../../services/backendApi';
import type { SseSubscription } from '../../services/sseClient';
import type { CharacterManagementObservationSink } from '../../domain/characterManagementHubModule';
import type {
  CharacterSyncEventResponse,
  CharacterSyncJobResponse,
  HofCharacter,
  HofObservedStatusResponse,
  HofStatusResponse,
} from '../../types/api';
import { shouldStartAutomaticCharacterSync } from '../../domain/characterSyncPolicy';
import { pollRosterObservation, rosterObservationTime } from './rosterObservation';

type RosterObservation = {
  observedAt: number;
  read: Promise<HofCharacter[] | null> | null;
};

type RosterPoll = {
  controller: AbortController;
  requestedAt: number;
  result: Promise<HofCharacter[]>;
};

type UseCharacterSyncOptions = {
  api: BackendApiClient;
  describeError: (error: unknown) => string;
  observations: CharacterManagementObservationSink;
};

/**
 * 캐릭터 동기화 job과 SSE 연결의 전체 생명주기를 소유한다.
 *
 * roster와 개별 캐릭터 관측은 캐릭터 관리 허브로 전달한다. 연결 오류가 나면 snapshot으로 실제 job
 * 상태를 확인하고 진행 중일 때만 재연결하므로 SSE와 polling을 동시에 돌리지 않는다.
 */
export function useCharacterSync({
  api,
  describeError,
  observations,
}: UseCharacterSyncOptions) {
  const [characterSyncLabel, setCharacterSyncLabel] = useState<string | null>(null);
  const [characterSyncJob, setCharacterSyncJob] = useState<CharacterSyncJobResponse | null>(null);
  const [characterSyncError, setCharacterSyncError] = useState<string | null>(null);
  const [characterRosterError, setCharacterRosterError] = useState<string | null>(null);
  const [characterRosterResult, setCharacterRosterResult] = useState<string | null>(null);
  const currentJobIdRef = useRef<number | null>(null);
  const subscriptionRef = useRef<SseSubscription | null>(null);
  const subscriptionGenerationRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rosterSyncPromiseRef = useRef<Promise<void> | null>(null);
  const fullSyncStartPromiseRef = useRef<Promise<void> | null>(null);
  const syncGenerationRef = useRef(0);
  const automaticSyncEvaluatedRef = useRef(false);
  const latestRosterObservationRef = useRef<RosterObservation | null>(null);
  const rosterPollRef = useRef<RosterPoll | null>(null);

  const cancelRosterPoll = useCallback(() => {
    const poll = rosterPollRef.current;
    rosterPollRef.current = null;
    poll?.controller.abort();
  }, []);

  /** 현재 SSE와 예약된 재연결을 함께 닫아 로그아웃·unmount 이후 event 반영을 막는다. */
  const closeSubscription = useCallback(() => {
    subscriptionGenerationRef.current += 1;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    subscriptionRef.current?.close();
    subscriptionRef.current = null;
  }, []);

  const applySnapshot = useCallback((
    snapshot: CharacterSyncJobResponse,
    acceptRoster: (characters: CharacterSyncJobResponse['characters']) => boolean,
    expectedSyncGeneration: number,
  ): boolean => {
    if (expectedSyncGeneration !== syncGenerationRef.current
      || (currentJobIdRef.current != null && snapshot.jobId !== currentJobIdRef.current)) return false;
    setCharacterSyncJob(snapshot);
    setCharacterSyncError(snapshot.status === 'failed' ? snapshot.message ?? `${characterSyncTitle(snapshot.syncMode)}에 실패했습니다.` : null);
    acceptRoster(snapshot.characters);
    if (snapshot.status === 'running' || snapshot.status === 'pending') {
      const progress = snapshot.rosterCount > 0
        ? `${snapshot.syncedCount.toLocaleString('en-US')}/${snapshot.rosterCount.toLocaleString('en-US')}`
        : '준비 중';
      const currentName = snapshot.characters.find((item) => item.hofCharacterId === snapshot.currentHofCharacterId)?.name;
      setCharacterSyncLabel(`${characterSyncTitle(snapshot.syncMode)} ${progress}${currentName ? ` · ${currentName}` : ''}`);
    } else {
      setCharacterSyncLabel(null);
      closeSubscription();
    }
    return true;
  }, [closeSubscription]);

  const openSubscriptionRef = useRef<(
    jobId: number,
    syncGeneration: number,
  ) => void>(() => undefined);

  const handleEvent = useCallback((
    event: CharacterSyncEventResponse,
    syncGeneration: number,
  ) => {
    if (syncGeneration !== syncGenerationRef.current) return;
    setCharacterSyncLabel(event.rosterCount > 0
      ? `${characterSyncTitle(event.syncMode)} ${formatCharacterSyncProgress(event)}`
      : `${characterSyncTitle(event.syncMode)} 준비 중`);
    if (event.character) observations.observeCharacter(event.character);
    setCharacterSyncJob((current) => current ? {
      ...current,
      syncMode: event.syncMode ?? current.syncMode,
      failedCharacterIds: event.failedCharacterIds,
      status: event.eventType === 'stopped' || event.eventType === 'completed' || event.eventType === 'failed' ? event.eventType : event.status,
      rosterCount: event.rosterCount,
      syncedCount: event.syncedCount,
      message: event.message,
    } : current);

    if (!shouldCloseCharacterSyncSubscription(event)) return;

    closeSubscription();
    setCharacterSyncLabel(null);
    if (event.eventType === 'failed') {
      setCharacterSyncError(event.message ?? '전체 캐릭터 상세 동기화가 실패했습니다.');
      return;
    }
    const terminalGeneration = subscriptionGenerationRef.current;
    const acceptRoster = observations.beginRosterObservation();
    api.fetchCharacterSyncJob(event.jobId)
      .then((snapshot) => {
        if (terminalGeneration !== subscriptionGenerationRef.current) return;
        applySnapshot(snapshot, acceptRoster, syncGeneration);
      })
      .catch((error: unknown) => {
        if (terminalGeneration === subscriptionGenerationRef.current
          && syncGeneration === syncGenerationRef.current) {
          setCharacterSyncError(describeError(error));
        }
      });
  }, [
    api,
    applySnapshot,
    closeSubscription,
    describeError,
    observations,
  ]);

  /** EOF와 오류를 같은 복구 경로로 모으고 최신 snapshot 확인 후에만 재구독한다. */
  const openSubscription = useCallback((
    jobId: number,
    syncGeneration: number,
  ) => {
    if (syncGeneration !== syncGenerationRef.current) return;
    closeSubscription();
    const subscriptionGeneration = subscriptionGenerationRef.current;
    const isCurrent = () => subscriptionGeneration === subscriptionGenerationRef.current
      && syncGeneration === syncGenerationRef.current && currentJobIdRef.current === jobId;
    const recover = () => {
      if (!isCurrent()) return;
      // close가 즉시 onClose를 불러도 이전 연결 세대를 먼저 무효화해 중복 복구하지 않는다.
      closeSubscription();
      const recoveryGeneration = subscriptionGenerationRef.current;
      const recoveryIsCurrent = () => recoveryGeneration === subscriptionGenerationRef.current
        && syncGeneration === syncGenerationRef.current && currentJobIdRef.current === jobId;
      let failedAttempts = 0;
      const inspect = async () => {
        if (!recoveryIsCurrent()) return;
        const acceptRoster = observations.beginRosterObservation();
        try {
          const snapshot = await api.fetchCharacterSyncJob(jobId);
          if (!recoveryIsCurrent() || !applySnapshot(snapshot, acceptRoster, syncGeneration)) return;
          if (snapshot.status === 'running' || snapshot.status === 'pending') {
            reconnectTimerRef.current = setTimeout(() => {
              if (recoveryIsCurrent()) openSubscriptionRef.current(jobId, syncGeneration);
            }, RECONNECT_DELAY_MS);
          }
        } catch (error: unknown) {
          if (!recoveryIsCurrent()) return;
          setCharacterSyncError(describeError(error));
          const delay = Math.min(RECONNECT_DELAY_MS * 2 ** Math.min(failedAttempts++, 5), 30_000);
          reconnectTimerRef.current = setTimeout(() => { void inspect(); }, delay);
        }
      };
      void inspect();
    };
    subscriptionRef.current = api.subscribeCharacterSyncJob(jobId, {
      onEvent: (event) => {
        if (isCurrent()) handleEvent(event, syncGeneration);
      },
      onError: recover,
      onClose: recover,
    });
  }, [api, applySnapshot, closeSubscription, describeError, handleEvent, observations]);

  useEffect(() => {
    openSubscriptionRef.current = openSubscription;
  }, [openSubscription]);

  const startFullSyncJob = useCallback((mode: 'DETAIL' | 'DEEP' = 'DETAIL'): Promise<void> => {
    if (fullSyncStartPromiseRef.current) return fullSyncStartPromiseRef.current;

    const syncGeneration = syncGenerationRef.current;
    closeSubscription();
    setCharacterSyncError(null);
    setCharacterSyncLabel(`${characterSyncTitle(mode)} 준비 중`);
    const startPromise = (async () => {
      try {
        const job = mode === 'DEEP' ? await api.startCharacterSyncJob(mode) : await api.startCharacterSyncJob();
        if (syncGeneration !== syncGenerationRef.current) return;
        currentJobIdRef.current = job.jobId;
        setCharacterSyncJob(job);
        openSubscription(
          job.jobId,
          syncGeneration,
        );
      } catch (error) {
        if (syncGeneration !== syncGenerationRef.current) return;
        setCharacterSyncLabel(null);
        setCharacterSyncError(describeError(error));
      }
    })();
    fullSyncStartPromiseRef.current = startPromise;
    void startPromise.finally(() => {
      if (fullSyncStartPromiseRef.current === startPromise) {
        fullSyncStartPromiseRef.current = null;
      }
    });
    return startPromise;
  }, [api, closeSubscription, describeError, openSubscription]);

  const startDeepSyncJob = useCallback(() => startFullSyncJob('DEEP'), [startFullSyncJob]);

  const loadSavedCharacters = useCallback(async () => {
    const acceptRoster = observations.beginRosterObservation();
    const incoming = await api.listCharacters();
    acceptRoster(incoming);
  }, [api, observations]);

  const readObservedRoster = useCallback((observation: RosterObservation) => {
    if (observation.read) return observation.read;
    const syncGeneration = syncGenerationRef.current;
    const acceptRoster = observations.beginRosterObservation();
    const read = api.listCharacters(rosterPollRef.current?.controller.signal).then((characters) => {
      if (syncGeneration !== syncGenerationRef.current || !acceptRoster(characters)) {
        observation.read = null;
        return null;
      }
      return characters;
    });
    observation.read = read;
    void read.catch(() => { observation.read = null; });
    return read;
  }, [api, observations]);

  const waitForRoster = useCallback((status: HofStatusResponse): Promise<HofCharacter[]> => {
    const requestedAt = rosterObservationTime(status.characterRosterObservationRequestedAt);
    if (!Number.isFinite(requestedAt)) return Promise.reject(new Error('캐릭터 목록의 관측 시각을 확인하지 못했습니다.'));
    const existing = rosterPollRef.current;
    if (existing) {
      existing.requestedAt = Math.max(existing.requestedAt, requestedAt);
      return existing.result;
    }

    const controller = new AbortController();
    let confirmedThrough = -Infinity;
    const result = pollRosterObservation(controller, async () => {
      const target = rosterPollRef.current?.requestedAt ?? requestedAt;
      if (target > confirmedThrough) {
        const pending = await api.isCharacterRosterObservationPending(controller.signal).catch(() => null);
        if (controller.signal.aborted || pending !== false || target !== rosterPollRef.current?.requestedAt) return null;
        const observedAt = latestRosterObservationRef.current?.observedAt ?? -Infinity;
        assertRosterObservationCommitted(target, observedAt);
        confirmedThrough = observedAt;
      }
      const observation = latestRosterObservationRef.current;
      if (!observation) return null;
      const characters = await readObservedRoster(observation).catch(() => null);
      if (observation !== latestRosterObservationRef.current || confirmedThrough < (rosterPollRef.current?.requestedAt ?? requestedAt)) return null;
      return characters;
    });
    const poll = { controller, requestedAt, result };
    rosterPollRef.current = poll;
    const finish = () => { if (rosterPollRef.current === poll) rosterPollRef.current = null; };
    void result.then(finish, finish);
    return result;
  }, [api, readObservedRoster]);

  /** HOF 홈 roster와 생명주기만 갱신하고 캐릭터별 상세 페이지는 조회하지 않는다. */
  const syncCharacterRoster = useCallback((): Promise<void> => {
    if (rosterSyncPromiseRef.current) return rosterSyncPromiseRef.current;

    const syncGeneration = syncGenerationRef.current;
    const acceptRoster = observations.beginRosterObservation();
    setCharacterRosterError(null);
    setCharacterRosterResult(null);
    setCharacterSyncLabel('목록 동기화 중');
    const syncPromise = (async () => {
      try {
        const incoming = await api.syncCharacterRoster(async (status) => {
          if (syncGeneration !== syncGenerationRef.current) return [];
          if (status.characterRosterObservationPending) return waitForRoster(status);
          const observation = latestRosterObservationRef.current;
          verifyHomeRosterCommit(status, observation);
          const characters = await api.listCharacters();
          if (syncGeneration === syncGenerationRef.current && acceptRoster(characters) && observation && !observation.read) {
            observation.read = Promise.resolve(characters);
          }
          return characters;
        });
        if (syncGeneration !== syncGenerationRef.current) return;
        setCharacterRosterResult(`목록 동기화 완료 · ${incoming.length}명 · ${new Date().toLocaleTimeString()} 확인`);
        setCharacterSyncLabel(null);
      } catch (error) {
        if (syncGeneration !== syncGenerationRef.current) return;
        setCharacterSyncLabel(null);
        setCharacterRosterError(describeError(error));
      }
    })();
    rosterSyncPromiseRef.current = syncPromise;
    void syncPromise.finally(() => {
      if (rosterSyncPromiseRef.current === syncPromise) {
        rosterSyncPromiseRef.current = null;
      }
    });
    return syncPromise;
  }, [api, describeError, observations, waitForRoster]);

  /** 새 로그인 홈 roster가 관측되면 같은 응답 헤더로 인한 재귀 호출 없이 저장 목록을 다시 읽는다. */
  const handleRosterObservation = useCallback((status: HofObservedStatusResponse) => {
    const observedAt = rosterObservationTime(status.characterRosterObservedAt);
    if (!Number.isFinite(observedAt)) return;
    const latest = latestRosterObservationRef.current;
    if (latest && (observedAt < latest.observedAt || (observedAt === latest.observedAt && latest.read))) return;

    const observation = latest?.observedAt === observedAt ? latest : { observedAt, read: null };
    latestRosterObservationRef.current = observation;
    if (rosterSyncPromiseRef.current || rosterPollRef.current) return;
    const syncGeneration = syncGenerationRef.current;
    void readObservedRoster(observation).then(
      (characters) => {
        if (characters && syncGeneration === syncGenerationRef.current && latestRosterObservationRef.current === observation) {
          setCharacterRosterError(null);
        }
      },
      (error: unknown) => {
        if (syncGeneration === syncGenerationRef.current && latestRosterObservationRef.current === observation && !rosterPollRef.current) {
          setCharacterRosterError(describeError(error));
        }
      },
    );
  }, [describeError, readObservedRoster]);

  useEffect(
    () => api.subscribeHofStatus(handleRosterObservation),
    [api, handleRosterObservation],
  );

  const startAutomaticSyncIfRequired = useCallback(async (required: boolean) => {
    if (!shouldStartAutomaticCharacterSync(required, automaticSyncEvaluatedRef.current)) return;
    automaticSyncEvaluatedRef.current = true;
    await startFullSyncJob();
  }, [startFullSyncJob]);

  const onHomeStatusReady = useCallback(async (status: HofStatusResponse) => {
    const generation = syncGenerationRef.current;
    try {
      if (!status.characterRosterObservationPending && status.characterRosterObservationRequestedAt == null) {
        await startAutomaticSyncIfRequired(status.characterSyncRequired);
        return;
      }

      const observation = latestRosterObservationRef.current;
      if (!status.characterRosterObservationPending) verifyHomeRosterCommit(status, observation);
      const characters = status.characterRosterObservationPending
        ? await waitForRoster(status)
        : observation && await readObservedRoster(observation);
      if (!characters || generation !== syncGenerationRef.current) return;
      setCharacterRosterError(null);
      if (!shouldStartAutomaticCharacterSync(needsCharacterDetails(characters), automaticSyncEvaluatedRef.current)
        || fullSyncStartPromiseRef.current) return;

      // 홈 조회 중 화면이나 다른 클라이언트가 시작한 상세 동기화를 다시 제출하지 않는다.
      const subscriptionGeneration = subscriptionGenerationRef.current;
      const current = await api.fetchLatestCharacterSyncJob();
      if (generation !== syncGenerationRef.current || subscriptionGeneration !== subscriptionGenerationRef.current) return;
      if (current?.status === 'running' || current?.status === 'pending' || current?.status === 'stopped') return;
      await startAutomaticSyncIfRequired(needsCharacterDetails(current?.characters ?? characters));
    } catch (error) {
      if (generation === syncGenerationRef.current) setCharacterRosterError(describeError(error));
    }
  }, [api, describeError, readObservedRoster, startAutomaticSyncIfRequired, waitForRoster]);

  const checkCharacterSync = useCallback(async () => {
    const subscriptionGeneration = subscriptionGenerationRef.current;
    const generation = syncGenerationRef.current;
    const acceptRoster = observations.beginRosterObservation();
    try {
      const snapshot = characterSyncJob
        ? await api.fetchCharacterSyncJob(characterSyncJob.jobId)
        : await api.fetchLatestCharacterSyncJob();
      if (!snapshot || generation !== syncGenerationRef.current
        || subscriptionGeneration !== subscriptionGenerationRef.current) return;
      currentJobIdRef.current = snapshot.jobId;
      if (!applySnapshot(snapshot, acceptRoster, generation)) return;
      if (snapshot.status === 'running' || snapshot.status === 'pending') {
        if (!subscriptionRef.current && !reconnectTimerRef.current) openSubscription(snapshot.jobId, generation);
      } else closeSubscription();
    } catch (error) {
      if (generation === syncGenerationRef.current) setCharacterSyncError(describeError(error));
    }
  }, [api, applySnapshot, characterSyncJob, closeSubscription, describeError, observations, openSubscription]);

  const stopCharacterSync = useCallback(async () => {
    if (!characterSyncJob) return;
    const generation = syncGenerationRef.current;
    const acceptRoster = observations.beginRosterObservation();
    try {
      applySnapshot(await api.stopCharacterSyncJob(characterSyncJob.jobId), acceptRoster, generation);
    } catch (error) {
      if (generation === syncGenerationRef.current) setCharacterSyncError(describeError(error));
    }
  }, [api, applySnapshot, characterSyncJob, describeError, observations]);

  const resumeCharacterSync = useCallback(async () => {
    if (!characterSyncJob) return;
    const generation = syncGenerationRef.current;
    const acceptRoster = observations.beginRosterObservation();
    try {
      const snapshot = await api.resumeCharacterSyncJob(characterSyncJob.jobId);
      if (applySnapshot(snapshot, acceptRoster, generation)) openSubscription(snapshot.jobId, generation);
    } catch (error) {
      if (generation === syncGenerationRef.current) setCharacterSyncError(describeError(error));
    }
  }, [api, applySnapshot, characterSyncJob, describeError, observations, openSubscription]);

  /** 로그아웃에서 화면 목록, 진행 표시와 연결을 원자적으로 초기화한다. */
  const resetCharacterSync = useCallback(() => {
    syncGenerationRef.current += 1;
    cancelRosterPoll();
    rosterSyncPromiseRef.current = null;
    fullSyncStartPromiseRef.current = null;
    closeSubscription();
    setCharacterSyncLabel(null);
    setCharacterSyncJob(null);
    currentJobIdRef.current = null;
    setCharacterSyncError(null);
    setCharacterRosterResult(null);
    setCharacterRosterError(null);
    automaticSyncEvaluatedRef.current = false;
    latestRosterObservationRef.current = null;
  }, [cancelRosterPoll, closeSubscription]);

  useEffect(() => () => {
    syncGenerationRef.current += 1;
    cancelRosterPoll();
    rosterSyncPromiseRef.current = null;
    fullSyncStartPromiseRef.current = null;
    closeSubscription();
  }, [cancelRosterPoll, closeSubscription]);

  return {
    characterSyncLabel,
    characterSyncJob,
    characterSyncError,
    characterRosterResult,
    characterRosterError,
    checkCharacterSync,
    syncCharacterRoster,
    startCharacterFullSync: startFullSyncJob,
    startCharacterDeepSync: startDeepSyncJob,
    stopCharacterSync,
    resumeCharacterSync,
    loadSavedCharacters,
    onHomeStatusReady,
    resetCharacterSync,
  };
}

const RECONNECT_DELAY_MS = 1200;

function needsCharacterDetails(characters: readonly HofCharacter[]): boolean {
  return characters.some((character) => character.lifecycle === 'ACTIVE' && character.detailSyncedAt == null);
}

function verifyHomeRosterCommit(status: HofStatusResponse, observation: RosterObservation | null): void {
  const requestedAt = status.characterRosterObservationRequestedAt;
  if (requestedAt != null) assertRosterObservationCommitted(rosterObservationTime(requestedAt), observation?.observedAt);
}

function assertRosterObservationCommitted(requestedAt: number, observedAt = -Infinity): void {
  if (!Number.isFinite(requestedAt) || observedAt < requestedAt) {
    throw new Error('캐릭터 목록을 반영하지 못했습니다. 목록 동기화를 다시 시도해 주세요.');
  }
}
