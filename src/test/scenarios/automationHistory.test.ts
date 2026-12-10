import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { AutomationConvergenceStatus, AutomationHistoryPage } from '../../main/types/api';
import { App, api, deviceAlert, refreshTokenStorage, ui } from './nativeApp';

const historyPath = '/api/automation/unified/history';
const convergencePath = '/api/automation/unified/convergence';
const observedAt = '2026-12-11T00:00:00Z';

afterEach(async () => {
  await ui.cleanup();
  await api.clearLocalSession();
});

it('자동화 기록을 한 번 새로고침하면 최근 판단, 판단 이력, 결과 확인 상태가 갱신된다', async (t) => {
  let history = historyPage(10, '기존 낚시 판단', 9);
  let convergence = convergenceStatus('기존 결과 확인 상태');
  const writes = serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) {
      const cursor = url.searchParams.get('cursor');
      if (cursor === '9') return Response.json(historyPage(9, '기존 다음 페이지'));
      if (cursor === '19') return Response.json(historyPage(19, '갱신된 다음 페이지'));
      if (cursor == null) return Response.json(history);
    }
    if (method === 'GET' && url.pathname === convergencePath) return Response.json(convergence);
  });
  const user = await openHistory();
  assert.ok(await ui.screen.findByText('기존 낚시 판단'));
  assert.ok(await ui.screen.findByText('기존 결과 확인 상태'));
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 더 보기' }));
  assert.ok(await ui.screen.findByText('기존 다음 페이지 · 판단'));

  history = historyPage(20, '최신 낚시 판단', 19);
  convergence = convergenceStatus('최신 결과 확인 상태');
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));

  assert.ok(await ui.screen.findByText('최신 낚시 판단'));
  assert.ok(ui.screen.getByText('최신 낚시 판단 · 판단'));
  assert.ok(await ui.screen.findByText('최신 결과 확인 상태'));
  assert.equal(ui.screen.queryByText('기존 다음 페이지 · 판단'), null);
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 더 보기' }));
  assert.ok(await ui.screen.findByText('갱신된 다음 페이지 · 판단'));
  assert.deepEqual(writes, []);
});

for (const failedArea of ['판단 이력', '결과 확인 상태']) {
  it(`${failedArea} 조회에 실패해도 다른 영역을 먼저 갱신하고 다시 누르면 재조회한다`, async (t) => {
    const refreshHistory = Promise.withResolvers<Response>();
    const refreshConvergence = Promise.withResolvers<Response>();
    let stage = 'initial';
    const initialHistory = historyPage(10, '기존 판단');
    const initialConvergence = convergenceStatus('기존 상태');
    const failure = `${failedArea} 조회 실패`;
    t.after(() => {
      refreshHistory.resolve(Response.json(initialHistory));
      refreshConvergence.resolve(Response.json(initialConvergence));
    });
    const writes = serveBackend(t, (method, url) => {
      if (method === 'GET' && url.pathname === historyPath) {
        if (stage === 'initial') return Response.json(initialHistory);
        if (stage === 'refresh') return refreshHistory.promise;
        return Response.json(historyPage(30, '재조회한 판단'));
      }
      if (method === 'GET' && url.pathname === convergencePath) {
        if (stage === 'initial') return Response.json(initialConvergence);
        if (stage === 'refresh') return refreshConvergence.promise;
        return Response.json(convergenceStatus('재조회한 상태'));
      }
    });
    const user = await openHistory();
    assert.ok(await ui.screen.findByText('기존 판단'));
    assert.ok(await ui.screen.findByText('기존 상태'));

    stage = 'refresh';
    await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
    const historyFailed = failedArea === '판단 이력';
    const retained = historyFailed ? '기존 판단' : '기존 상태';
    const updated = historyFailed ? '갱신된 상태' : '갱신된 판단';
    await ui.act(() => {
      if (historyFailed) refreshConvergence.resolve(Response.json(convergenceStatus(updated)));
      else refreshHistory.resolve(Response.json(historyPage(20, updated)));
    });
    assert.ok(ui.screen.getByText(updated));
    assert.ok(ui.screen.getByText(retained));

    const failedRead = historyFailed ? refreshHistory : refreshConvergence;
    await ui.act(() => failedRead.resolve(Response.json({ message: failure }, { status: 503 })));
    assert.ok(ui.screen.getByText(failure));
    assert.ok(ui.screen.getByText(retained));
    assert.ok(ui.screen.getByText(updated));

    stage = 'retry';
    await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
    assert.ok(await ui.screen.findByText('재조회한 판단'));
    assert.ok(await ui.screen.findByText('재조회한 상태'));
    assert.equal(ui.screen.queryByText(failure), null);
    assert.deepEqual(writes, []);
  });
}

it('더 보기 응답이 새로고침보다 늦으면 새 첫 페이지와 다음 페이지 위치를 유지한다', async (t) => {
  let history = historyPage(10, '기존 첫 페이지', 9);
  const previousPage = Promise.withResolvers<Response>();
  const previousResponse = historyPage(9, '늦은 이전 페이지');
  t.after(() => previousPage.resolve(Response.json(previousResponse)));
  serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) {
      const cursor = url.searchParams.get('cursor');
      if (cursor === '9') return previousPage.promise;
      if (cursor === '19') return Response.json(historyPage(19, '새 다음 페이지'));
      if (cursor == null) return Response.json(history);
    }
    if (method === 'GET' && url.pathname === convergencePath) return Response.json(convergenceStatus('결과 확인 상태'));
  });
  const user = await openHistory();
  await user.press(await ui.screen.findByRole('button', { name: '자동화 기록 더 보기' }));
  assert.ok(ui.screen.getByLabelText('자동화 기록 불러오는 중'));

  history = historyPage(20, '새 첫 페이지', 19);
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
  assert.ok(await ui.screen.findByText('새 첫 페이지'));
  await ui.act(() => previousPage.resolve(Response.json(previousResponse)));

  assert.equal(ui.screen.queryByText('늦은 이전 페이지 · 판단'), null);
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 더 보기' }));
  assert.ok(await ui.screen.findByText('새 다음 페이지 · 판단'));
});

it('보류 해제 전에 시작한 상태 조회가 늦게 끝나도 해제 상태를 보존하고 새 판단을 읽는다', async (t) => {
  const releasePath = `${convergencePath}/42/allow-fresh-decision`;
  const heldStatus: AutomationConvergenceStatus = { battleGate: null, items: [{
    attemptId: 42, entryId: 1, actionKind: 'FISHING_START', scopeKind: 'FISHING_ENTRY', scopeKey: '1', result: 'HELD',
    successfulObservationCount: 5, nextProbeAt: null, reasonCode: null, reasonMessage: '낚시 시작 보류',
    evidenceCaseId: null, impactScope: '낚시', releaseCondition: '새 판단 허용', canAllowFreshDecision: true,
  }] };
  const releasedStatus: AutomationConvergenceStatus = { battleGate: null, items: [] };
  const previousStatus = Promise.withResolvers<Response>();
  t.after(() => previousStatus.resolve(Response.json(heldStatus)));
  const alert = t.mock.method(deviceAlert, 'alert');
  let stage = 'initial';
  const writes = serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) return Response.json(
      stage === 'recorded' ? historyPage(20, '보류 해제 후 새 판단') : historyPage(10, '보류 이전 판단'),
    );
    if (method === 'GET' && url.pathname === convergencePath) {
      if (stage === 'initial') return Response.json(heldStatus);
      if (stage === 'reading') return previousStatus.promise;
      return Response.json(releasedStatus);
    }
    if (method === 'POST' && url.pathname === releasePath) return Response.json(releasedStatus);
  });
  const user = await openHistory();
  assert.ok(await ui.screen.findByText('보류 이전 판단'));
  assert.ok(await ui.screen.findByText('낚시 시작 보류'));

  stage = 'reading';
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
  assert.ok(ui.screen.getByLabelText('결과 확인 상태 불러오는 중'));
  await user.press(ui.screen.getByRole('button', { name: /새 행동 판단 허용/ }));
  const [title, , buttons] = alert.mock.calls[0].arguments;
  assert.equal(title, '자동화 보류 해제');
  const confirm = buttons?.find((button) => button.text === '새 판단 허용')?.onPress;
  assert.ok(confirm);
  await ui.act(() => confirm());
  assert.ok(await ui.screen.findByText('현재 결과를 재확인 중인 행동이 없습니다.'));

  await ui.act(() => previousStatus.resolve(Response.json(heldStatus)));
  assert.equal(ui.screen.queryByText('낚시 시작 보류'), null);
  assert.ok(ui.screen.getByText('현재 결과를 재확인 중인 행동이 없습니다.'));

  stage = 'recorded';
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
  assert.ok(await ui.screen.findByText('보류 해제 후 새 판단'));
  assert.ok(ui.screen.getByText('보류 해제 후 새 판단 · 판단'));
  assert.deepEqual(writes, [releasePath]);
});

it('화면을 나갔다 다시 열면 이전 화면에서 시작한 응답을 표시하지 않는다', async (t) => {
  const previousHistory = Promise.withResolvers<Response>();
  const previousStatus = Promise.withResolvers<Response>();
  const lateHistory = historyPage(10, '이전 화면 판단');
  const lateStatus = convergenceStatus('이전 화면 상태');
  t.after(() => {
    previousHistory.resolve(Response.json(lateHistory));
    previousStatus.resolve(Response.json(lateStatus));
  });
  let reopened = false;
  serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) {
      return reopened ? Response.json(historyPage(20, '다시 연 화면 판단')) : previousHistory.promise;
    }
    if (method === 'GET' && url.pathname === convergencePath) {
      return reopened ? Response.json(convergenceStatus('다시 연 화면 상태')) : previousStatus.promise;
    }
  });
  const user = await openHistory();
  assert.ok(ui.screen.getByLabelText('자동화 기록 불러오는 중'));
  assert.ok(ui.screen.getByLabelText('결과 확인 상태 불러오는 중'));
  await user.press(ui.screen.getByRole('button', { name: '통합 자동화로' }));
  reopened = true;
  await user.press(await ui.screen.findByRole('button', { name: '기록' }));
  assert.ok(await ui.screen.findByText('다시 연 화면 판단'));
  assert.ok(await ui.screen.findByText('다시 연 화면 상태'));

  await ui.act(() => {
    previousHistory.resolve(Response.json(lateHistory));
    previousStatus.resolve(Response.json(lateStatus));
  });
  assert.equal(ui.screen.queryByText('이전 화면 판단'), null);
  assert.equal(ui.screen.queryByText('이전 화면 상태'), null);
  assert.ok(ui.screen.getByText('다시 연 화면 판단'));
  assert.ok(ui.screen.getByText('다시 연 화면 상태'));
});

async function openHistory() {
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '기록' }));
  return user;
}

function historyPage(id: number, entryDisplayName: string, nextCursor: number | null = null): AutomationHistoryPage {
  return { cycles: [{ id, result: 'IDLE', selectedEntryId: null, startedAt: observedAt, finishedAt: observedAt, events: [{
    id, sequence: 1, entryId: 1, type: 'FISHING', entryDisplayName, kind: 'EVALUATED', reasonCode: 'TEST',
    message: '낚시 항목을 확인했습니다.', targetKey: null, targetName: null, actionKind: null,
    presetId: null, presetName: null, nextRunAt: null, occurredAt: observedAt,
  }] }], nextCursor };
}

function convergenceStatus(reason: string): AutomationConvergenceStatus {
  return { battleGate: { challengeId: 1, openedAt: observedAt, reason, impactScope: '전투', releaseCondition: '통행증 발급' }, items: [] };
}

function serveBackend(t: TestContext, respond: (method: string, url: URL) => Response | Promise<Response> | undefined) {
  const writes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    assert.equal(url.origin, 'https://backend.test');
    if (method === 'POST' && url.pathname === '/api/auth/refresh') return Response.json({
      accessToken: 'scenario-access', tokenType: 'Bearer', refreshToken: 'stored-session',
      accessTokenExpiresAt: '2060-01-01T00:00:00Z', refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
    });
    if (method === 'GET' && url.pathname === '/api/app-releases/android/latest') return Response.json({ updateAvailable: false });
    if (method !== 'GET') writes.push(url.pathname);
    const response = respond(method, url);
    if (response) return response;
    switch (url.pathname) {
      case '/api/status': return Response.json({
        accountId: 1, playerName: '시나리오 계정', funds: 1000, timeCurrent: 80, timeMax: 100, work: '', auction: '',
        totalCharacterCount: 0, synchronizedCharacterCount: 0, characterSyncRequired: false, observedAt,
      });
      case '/api/automation/unified': return Response.json({ entries: [], runtime: {
        lifecycle: 'STOPPED', stopReason: null, nextAttemptAt: null, warnings: [], lastError: null,
        currentAction: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
      } });
      case '/api/characters': return Response.json([]);
      case '/api/characters/sync-jobs/current': return Response.json(null);
      case '/api/characters/operation-jobs/current': return Response.json({ job: null });
      case '/api/party-presets/catalog': return Response.json({ folders: [], presets: [] });
      case '/api/captcha/pass-maintenance': return Response.json({ enabled: false, lifecycleState: 'DISABLED', passState: 'UNKNOWN', userActionRequired: false });
      default: return new Response(null, { status: 404 });
    }
  });
  return writes;
}
