import type { AutomationHistoryCycle } from '../types/api';

export type AutomationHistoryDisplayEntry =
  | { kind: 'CYCLE'; key: string; cycle: AutomationHistoryCycle }
  | { kind: 'IDLE_GROUP'; key: string; cycles: AutomationHistoryCycle[] };

/**
 * 연속된 `IDLE`(실행 없음) 사이클 2건 이상을 하나의 접힘 요약 그룹으로 묶고,
 * 단독 사이클과 비-IDLE 사이클은 원래 순서대로 그대로 유지한다.
 */
export function groupConsecutiveIdleCycles(
  cycles: readonly AutomationHistoryCycle[],
): AutomationHistoryDisplayEntry[] {
  const result: AutomationHistoryDisplayEntry[] = [];
  let idleRun: AutomationHistoryCycle[] = [];

  const flushIdleRun = () => {
    if (idleRun.length === 0) return;
    if (idleRun.length === 1) {
      const only = idleRun[0];
      result.push({ kind: 'CYCLE', key: `cycle:${only.id}`, cycle: only });
    } else {
      result.push({ kind: 'IDLE_GROUP', key: `idle-group:${idleRun[0].id}`, cycles: idleRun });
    }
    idleRun = [];
  };

  for (const cycle of cycles) {
    if (cycle.result === 'IDLE') {
      idleRun.push(cycle);
    } else {
      flushIdleRun();
      result.push({ kind: 'CYCLE', key: `cycle:${cycle.id}`, cycle });
    }
  }
  flushIdleRun();
  return result;
}
