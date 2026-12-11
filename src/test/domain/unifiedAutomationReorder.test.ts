import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  UnifiedAutomationReorderQueue,
  formatAutomationReorderAnnouncement,
  moveAutomationEntryByOffset,
} from '../../main/domain/unifiedAutomationReorder';

describe('통합 자동화 우선순위 저장 큐', () => {
  it('저장 요청을 한 번에 하나만 보내고 대기 중에는 마지막 순서만 보존한다', async () => {
    const requests: number[][] = [];
    const resolvers: Array<() => void> = [];
    const saved: number[][] = [];
    const persisted: number[][] = [];
    const queue = new UnifiedAutomationReorderQueue(
      async (ids) => {
        requests.push(ids);
        await new Promise<void>((resolve) => resolvers.push(resolve));
        return ids;
      },
      (ids) => saved.push(ids),
      async () => undefined,
      (_result, ids) => persisted.push(ids),
    );

    queue.enqueue([2, 1, 3]);
    queue.enqueue([2, 3, 1]);
    queue.enqueue([3, 2, 1]);
    await flushMicrotasks();
    assert.deepEqual(requests, [[2, 1, 3]]);

    resolvers.shift()?.();
    await flushMicrotasks();
    assert.deepEqual(requests, [[2, 1, 3], [3, 2, 1]]);
    assert.deepEqual(saved, []);
    assert.deepEqual(persisted, [[2, 1, 3]]);

    resolvers.shift()?.();
    await queue.whenIdle();
    assert.deepEqual(saved, [[3, 2, 1]]);
    assert.deepEqual(persisted, [[2, 1, 3], [3, 2, 1]]);
  });

  it('저장 실패 시 대기 순서를 버리고 서버 순서를 다시 불러온다', async () => {
    const failures: unknown[] = [];
    let attempts = 0;
    const queue = new UnifiedAutomationReorderQueue(
      async () => {
        attempts += 1;
        throw new Error('network address must not be shown');
      },
      () => assert.fail('실패한 순서를 확정하면 안 된다.'),
      async (error) => { failures.push(error); },
    );

    queue.enqueue([2, 1]);
    queue.enqueue([1, 2]);
    await queue.whenIdle();

    assert.equal(attempts, 1);
    assert.equal(failures.length, 1);
  });

  it('dispose 후에는 in-flight 결과와 pending·새 enqueue를 폐기하고 idle로 끝난다', async () => {
    const requests: number[][] = [];
    const saved: number[][] = [];
    const persisted: number[][] = [];
    let resolveFirst!: (value: number[]) => void;
    const firstRequest = new Promise<number[]>((resolve) => {
      resolveFirst = resolve;
    });
    const queue = new UnifiedAutomationReorderQueue(
      async (ids) => {
        requests.push(ids);
        return firstRequest;
      },
      (ids) => saved.push(ids),
      async () => assert.fail('폐기된 큐는 실패 callback도 실행하지 않는다.'),
      (_result, ids) => persisted.push(ids),
    );

    queue.enqueue([2, 1]);
    queue.enqueue([1, 2]);
    const idle = queue.whenIdle();
    queue.dispose();
    queue.enqueue([3, 2, 1]);
    resolveFirst([2, 1]);
    await idle;

    assert.deepEqual(requests, [[2, 1]]);
    assert.deepEqual(saved, []);
    assert.deepEqual(persisted, []);
    await queue.whenIdle();
  });

  it('실패 복구 중 들어온 새 순서까지 저장한 뒤 idle로 끝난다', async () => {
    const firstFailureRecovery = deferred<void>();
    const secondRequest = deferred<number[]>();
    const requests: number[][] = [];
    let idleResolved = false;
    const queue = new UnifiedAutomationReorderQueue(
      async (ids) => {
        requests.push(ids);
        if (requests.length === 1) throw new Error('first reorder failed');
        return secondRequest.promise;
      },
      () => undefined,
      async () => firstFailureRecovery.promise,
    );

    queue.enqueue([2, 1]);
    await flushMicrotasks();
    queue.enqueue([1, 2]);
    const idle = queue.whenIdle().then(() => {
      idleResolved = true;
    });

    firstFailureRecovery.resolve();
    await flushMicrotasks();
    assert.deepEqual(requests, [[2, 1], [1, 2]]);
    assert.equal(idleResolved, false);

    secondRequest.resolve([1, 2]);
    await idle;
    assert.equal(idleResolved, true);
  });

  it('항목을 위/아래 한 칸씩 이동하고 첫·마지막 경계에서는 null을 반환하며 원본 배열을 변경하지 않는다', () => {
    const entries = [
      { id: 10, name: '낚시' },
      { id: 20, name: '전투맵' },
      { id: 30, name: '레이드' },
    ];

    assert.equal(moveAutomationEntryByOffset(entries, 0, -1), null);
    assert.equal(moveAutomationEntryByOffset(entries, 2, 1), null);
    assert.equal(moveAutomationEntryByOffset(entries, -1, 1), null);
    assert.equal(moveAutomationEntryByOffset(entries, 3, -1), null);
    assert.equal(moveAutomationEntryByOffset([], 0, 1), null);
    assert.equal(moveAutomationEntryByOffset([{ id: 10 }], 0, -1), null);
    assert.equal(moveAutomationEntryByOffset([{ id: 10 }], 0, 1), null);

    const movedUp = moveAutomationEntryByOffset(entries, 1, -1);
    assert.deepEqual(movedUp, {
      entries: [entries[1], entries[0], entries[2]],
      fromIndex: 1,
      toIndex: 0,
    });
    assert.deepEqual(entries.map(({ id }) => id), [10, 20, 30]);

    const movedDown = moveAutomationEntryByOffset(entries, 1, 1);
    assert.deepEqual(movedDown, {
      entries: [entries[0], entries[2], entries[1]],
      fromIndex: 1,
      toIndex: 2,
    });
    assert.deepEqual(entries.map(({ id }) => id), [10, 20, 30]);
  });

  it('이동한 자동화 항목의 새 순번을 접근성 안내 문구로 포맷한다', () => {
    assert.equal(
      formatAutomationReorderAnnouncement('전투맵', 0, 3),
      '전투맵 항목을 3개 중 1번째로 이동했습니다.',
    );
    assert.equal(
      formatAutomationReorderAnnouncement('레이드', 2, 3),
      '레이드 항목을 3개 중 3번째로 이동했습니다.',
    );
  });
});

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}
