import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupConsecutiveIdleCycles } from '../../main/domain/automationHistory';
import type { AutomationDecisionResult, AutomationHistoryCycle } from '../../main/types/api';

function cycle(id: number, result: AutomationDecisionResult): AutomationHistoryCycle {
  return {
    id,
    result,
    selectedEntryId: null,
    startedAt: `2026-12-11T00:0${id}:00Z`,
    finishedAt: `2026-12-11T00:0${id}:05Z`,
    events: [],
  };
}

describe('groupConsecutiveIdleCycles', () => {
  it('빈 목록과 단독 IDLE 사이클은 그룹으로 묶지 않고 그대로 유지한다', () => {
    assert.deepEqual(groupConsecutiveIdleCycles([]), []);
    const single = [cycle(1, 'IDLE')];
    const grouped = groupConsecutiveIdleCycles(single);
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0].kind, 'CYCLE');
    if (grouped[0].kind === 'CYCLE') assert.equal(grouped[0].cycle.id, 1);
  });

  it('연속된 2건 이상의 IDLE 사이클만 하나의 접힘 그룹으로 압축하고 비-IDLE 사이클은 경계로 보존한다', () => {
    const cycles = [
      cycle(9, 'IDLE'),
      cycle(8, 'IDLE'),
      cycle(7, 'ACTION_SELECTED'),
      cycle(6, 'IDLE'),
      cycle(5, 'WAITING'),
      cycle(4, 'IDLE'),
      cycle(3, 'IDLE'),
      cycle(2, 'IDLE'),
    ];
    const grouped = groupConsecutiveIdleCycles(cycles);
    assert.deepEqual(
      grouped.map((entry) => entry.kind === 'IDLE_GROUP'
        ? ['IDLE_GROUP', entry.cycles.map(({ id }) => id)]
        : ['CYCLE', entry.cycle.id]),
      [
        ['IDLE_GROUP', [9, 8]],
        ['CYCLE', 7],
        ['CYCLE', 6],
        ['CYCLE', 5],
        ['IDLE_GROUP', [4, 3, 2]],
      ],
    );
  });
});
