import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { AutomationConvergenceStatus, AutomationHistoryPage } from '../../main/types/api';
import { serveScenarioBackend } from './backendStub';
import { App, backHandler, deviceAlert, refreshTokenStorage, resetNativeAppState, ui } from './nativeApp';

const historyPath = '/api/automation/unified/history';
const convergencePath = '/api/automation/unified/convergence';
const observedAt = '2026-12-11T00:00:00Z';

afterEach(async () => {
  await resetNativeAppState();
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
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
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
    assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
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
  let historyReads = 0;
  const writes = serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) {
      historyReads += 1;
      return Response.json(
        stage === 'recorded' ? historyPage(20, '보류 해제 후 새 판단') : historyPage(10, '보류 이전 판단'),
      );
    }
    if (method === 'GET' && url.pathname === convergencePath) {
      if (stage === 'initial') return Response.json(heldStatus);
      if (stage === 'reading') return previousStatus.promise;
      return Response.json(releasedStatus);
    }
    if (method === 'POST' && url.pathname === releasePath) {
      stage = 'recorded';
      return Response.json(releasedStatus);
    }
  });
  const user = await openHistory();
  assert.ok(await ui.screen.findByText('보류 이전 판단'));
  assert.ok(await ui.screen.findByText('낚시 시작 보류'));

  stage = 'reading';
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
  assert.ok(ui.screen.getByLabelText('결과 확인 상태 불러오는 중'));
  const readsBeforeRelease = historyReads;
  await user.press(ui.screen.getByRole('button', { name: /새 행동 판단 허용/ }));
  const [title, message, buttons] = alert.mock.calls[0].arguments;
  assert.equal(title, '새 행동 판단 허용');
  assert.match(message ?? '', /낚시 시작\n대상 범위 · 낚시\n허용 전 확인 · 최신 HOF 화면에서/);
  const confirm = buttons?.find((button) => button.text === '새 판단 허용')?.onPress;
  assert.ok(confirm);
  await ui.act(() => confirm());
  await ui.waitFor(() => {
    assert.equal(ui.screen.queryByText('낚시 시작 보류'), null);
    assert.equal(ui.screen.queryByLabelText('자동화 결과 확인 상태'), null);
    assert.equal(ui.screen.queryByText('현재 결과를 재확인 중인 행동이 없습니다.'), null);
    assert.ok(ui.screen.getByText('보류 해제 후 새 판단'));
  });
  assert.ok(historyReads > readsBeforeRelease);

  await ui.act(() => previousStatus.resolve(Response.json(heldStatus)));
  assert.equal(ui.screen.queryByText('낚시 시작 보류'), null);
  assert.equal(ui.screen.queryByLabelText('자동화 결과 확인 상태'), null);
  assert.equal(ui.screen.queryByText('현재 결과를 재확인 중인 행동이 없습니다.'), null);
  assert.ok(ui.screen.getByText('보류 해제 후 새 판단 · 판단'));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh', releasePath]);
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
  await user.press(await ui.screen.findByRole('button', { name: '판단 이력 열기' }));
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

it('보류 항목이 0건이면 빈 결과 확인 카드를 숨기고, 보류 항목이 있으면 진단 정보를 펼치고 접을 수 있다', async (t) => {
  let convergence: AutomationConvergenceStatus = { battleGate: null, items: [], localResults: [] };
  serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) {
      return Response.json(historyPage(30, '정상 순환 낚시'));
    }
    if (method === 'GET' && url.pathname === convergencePath) {
      return Response.json(convergence);
    }
  });

  const user = await openHistory();
  assert.ok(await ui.screen.findByText('정상 순환 낚시'));
  assert.equal(ui.screen.queryByLabelText('자동화 결과 확인 상태'), null);
  assert.equal(ui.screen.queryByText('현재 결과를 재확인 중인 행동이 없습니다.'), null);

  convergence = {
    battleGate: null,
    items: [{
      attemptId: 99,
      entryId: 1,
      actionKind: 'FISHING_START',
      scopeKind: 'FISHING_ENTRY',
      scopeKey: '1',
      result: 'HELD',
      successfulObservationCount: 5,
      nextProbeAt: null,
      reasonCode: 'FISHING_RESULT_AMBIGUOUS',
      reasonMessage: '낚시 결과 재확인이 필요합니다.',
      evidenceCaseId: 'ev-9912',
      impactScope: '낚시',
      releaseCondition: '새 판단 허용',
      canAllowFreshDecision: true,
    }],
  };
  await user.press(ui.screen.getByRole('button', { name: '자동화 기록 새로고침' }));
  assert.ok(await ui.screen.findByText('낚시 결과 재확인이 필요합니다.'));
  assert.ok(ui.screen.getByLabelText('자동화 결과 확인 상태'));
  assert.equal(ui.screen.queryByText('FISHING_RESULT_AMBIGUOUS'), null);
  assert.equal(ui.screen.queryByText('ev-9912'), null);

  const toggle = ui.screen.getAllByRole('button', { name: '진단 정보 보기' })[0];
  await user.press(toggle);
  assert.ok(ui.screen.getByText('FISHING_RESULT_AMBIGUOUS'));
  assert.ok(ui.screen.getByText('ev-9912'));

  await user.press(ui.screen.getByRole('button', { name: '진단 정보 접기' }));
  assert.equal(ui.screen.queryByText('FISHING_RESULT_AMBIGUOUS'), null);
  assert.equal(ui.screen.queryByText('ev-9912'), null);
});

it('자동화 기록은 연속 IDLE을 1줄 접힘으로 압축하고, 전투 관문 인증·진단 scopeKey·Android 뒤로가기를 지원한다', async (t) => {
  const back = t.mock.method(backHandler, 'addEventListener', (_event: string, _listener: () => boolean) => ({ remove() {} }));
  let prepareCalls = 0;
  serveBackend(t, (method, url) => {
    if (method === 'GET' && url.pathname === historyPath) {
      return Response.json({
        cycles: [
          {
            id: 103, result: 'IDLE', selectedEntryId: null,
            startedAt: '2026-12-11T00:05:00Z', finishedAt: '2026-12-11T00:05:00Z',
            events: [{
              id: 103, sequence: 1, entryId: 1, type: 'FISHING', entryDisplayName: '연속 유휴 1',
              kind: 'SKIPPED', reasonCode: 'NO_RUNNABLE_ACTION', message: '실행할 낚시가 없습니다.',
              targetKey: 'fishing:spot-1', targetName: '평온한 호수', actionKind: null,
              presetId: null, presetName: null, nextRunAt: null, occurredAt: '2026-12-11T00:05:00Z',
            }],
          },
          {
            id: 102, result: 'IDLE', selectedEntryId: null,
            startedAt: '2026-12-11T00:02:00Z', finishedAt: '2026-12-11T00:02:00Z',
            events: [{
              id: 102, sequence: 1, entryId: 1, type: 'FISHING', entryDisplayName: '연속 유휴 2',
              kind: 'SKIPPED', reasonCode: 'NO_RUNNABLE_ACTION', message: '실행할 낚시가 없습니다.',
              targetKey: null, targetName: null, actionKind: null,
              presetId: null, presetName: null, nextRunAt: null, occurredAt: '2026-12-11T00:02:00Z',
            }],
          },
        ],
        nextCursor: null,
      } satisfies AutomationHistoryPage);
    }
    if (method === 'GET' && url.pathname === convergencePath) {
      return Response.json({
        battleGate: {
          challengeId: 7,
          openedAt: observedAt,
          reason: '전투 캡차 확인 필요',
          impactScope: '모든 전투 자동화',
          releaseCondition: '통행증 발급',
        },
        items: [{
          attemptId: 77, entryId: 1, actionKind: 'RAID_BATTLE', scopeKind: 'RAID_ENTRY', scopeKey: 'raid:boss-77',
          result: 'HELD', successfulObservationCount: 5, nextProbeAt: null, reasonCode: 'RAID_UNOBSERVED',
          reasonMessage: '레이드 결과 확인 필요', evidenceCaseId: 'ev-77', impactScope: '레이드',
          releaseCondition: '새 판단 허용', canAllowFreshDecision: false,
        }],
      } satisfies AutomationConvergenceStatus);
    }
    if (method === 'POST' && url.pathname === '/api/captcha/current/prepare') {
      prepareCalls += 1;
      return Response.json({ code: 'RESOURCE_NOT_FOUND', message: '대기 중인 캡차가 없습니다.' }, { status: 404 });
    }
  });

  const user = await openHistory();
  // 연속 IDLE 2건이 1줄 접힘 요약으로 압축되고 개별 스텝은 숨겨져 있다
  const idleToggle = await ui.screen.findByRole('button', { name: '실행 없음 2회 연속, 펼치기' });
  assert.equal(ui.screen.queryByText('연속 유휴 2 · 스킵'), null);
  assert.equal(ui.screen.queryByText('해당 시점의 자동화 판단 결과'), null);
  assert.equal(ui.screen.queryByText('raid:boss-77'), null);

  // 진단 정보 펼침에서 reasonCode, evidenceCaseId, scopeKey 확인
  await user.press(ui.screen.getAllByRole('button', { name: '진단 정보 보기' })[0]);
  assert.ok(ui.screen.getByText('RAID_UNOBSERVED'));
  assert.ok(ui.screen.getByText('ev-77'));
  assert.ok(ui.screen.getByText('raid:boss-77'));

  // 연속 IDLE 펼치면 상세 스텝이 보이고 중복 시각/상투 문구는 제거된다
  await user.press(idleToggle);
  assert.ok(ui.screen.getByText('연속 유휴 1 · 스킵'));
  assert.ok(ui.screen.getByText('연속 유휴 2 · 스킵'));
  assert.equal(ui.screen.queryByText('현재 실행 조건을 만족하는 작업이 없음'), null);

  // 전투 관문 카드의 '지금 인증하기' 버튼으로 캡차 인증 열기
  await user.press(ui.screen.getByRole('button', { name: '캡차 인증 열기' }));
  assert.ok(await ui.screen.findByText('대기 중인 캡차가 없습니다.'));
  assert.equal(prepareCalls, 1);
  await user.press(ui.screen.getByRole('button', { name: '닫기' }));

  // Android BackHandler로 판단 이력에서 홈 대시보드로 복귀
  const onHardwareBack = back.mock.calls.filter(({ arguments: [event] }) => event === 'hardwareBackPress').at(-1)?.arguments[1];
  assert.ok(onHardwareBack);
  await ui.act(() => assert.equal(onHardwareBack(), true));
  assert.ok(await ui.screen.findByText('판단 순서'));
});

async function openHistory() {
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '판단 이력 열기' }));
  return user;
}

function historyPage(
  id: number,
  entryDisplayName: string,
  nextCursor: number | null = null,
  result: AutomationHistoryPage['cycles'][number]['result'] = 'ACTION_SELECTED',
): AutomationHistoryPage {
  return { cycles: [{ id, result, selectedEntryId: null, startedAt: observedAt, finishedAt: observedAt, events: [{
    id, sequence: 1, entryId: 1, type: 'FISHING', entryDisplayName, kind: 'EVALUATED', reasonCode: 'TEST',
    message: '낚시 항목을 확인했습니다.', targetKey: null, targetName: null, actionKind: null,
    presetId: null, presetName: null, nextRunAt: null, occurredAt: observedAt,
  }] }], nextCursor };
}

function convergenceStatus(reason: string): AutomationConvergenceStatus {
  return { battleGate: { challengeId: 1, openedAt: observedAt, reason, impactScope: '전투', releaseCondition: '통행증 발급' }, items: [] };
}

function serveBackend(t: TestContext, respond: (method: string, url: URL) => Response | Promise<Response> | undefined) {
  return serveScenarioBackend(t, {
    refreshToken: 'stored-session',
    reads: {
      '/api/status': {
        accountId: 1, playerName: '시나리오 계정', funds: 1000, timeCurrent: 80, timeMax: 100, work: '', auction: '',
        totalCharacterCount: 0, synchronizedCharacterCount: 0, characterSyncRequired: false, observedAt,
      },
    },
    respond: ({ method, url }) => respond(method, url),
  }).writes;
}
