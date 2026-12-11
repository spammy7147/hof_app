const ROSTER_POLL_INTERVAL_MS = 750;
const ROSTER_POLL_TIMEOUT_MS = 60_000;

/** 서버 Instant의 밀리초 미만 자릿수를 남겨 명단 관측을 같은 순서로 비교한다. */
export function rosterObservationTime(instant: string | null | undefined): number {
  if (!instant) return NaN;
  const subMillisecond = /\.\d{3}(\d{1,3})\d*Z$/.exec(instant)?.[1];
  return Date.parse(instant) * 1_000 + Number(subMillisecond?.padEnd(3, '0') ?? 0);
}

/** 요청이 겹치지 않게 확인하고, 유한 시간 또는 로그인 세대 종료 시 전송과 예약을 취소한다. */
export function pollRosterObservation<T>(
  controller: AbortController,
  attempt: () => Promise<T | null>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let next: ReturnType<typeof setTimeout> | undefined;
    const { signal } = controller;
    const timeout = setTimeout(() => controller.abort(), ROSTER_POLL_TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(next);
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      reject(new Error('캐릭터 목록 반영 확인 시간이 지났습니다.'));
    };
    const run = async () => {
      try {
        const result = await attempt();
        if (signal.aborted) return;
        if (result === null) {
          next = setTimeout(() => { void run(); }, ROSTER_POLL_INTERVAL_MS);
        } else {
          cleanup();
          resolve(result);
        }
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    void run();
  });
}
