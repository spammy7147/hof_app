import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { AutomationConvergenceStatus, ColosseumShopResponse, HofCharacter, SoulEchoResponse, TypedAutomationAggregateResponse } from '../../main/types/api';
import { serveScenarioBackend, type ScenarioBackendOptions } from './backendStub';
import { App, api, application, backHandler, deviceAlert, DeviceFile, installer, refreshTokenStorage, resetNativeAppState, ui } from './nativeApp';

afterEach(async () => {
  await resetNativeAppState();
});

it('로그인한 사용자가 홈에서 계정을 확인하고 설정에서 로그아웃한다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    reads: {
      '/api/captcha/pass-maintenance': {
        enabled: false, lifecycleState: 'DISABLED', passState: 'UNKNOWN', userActionRequired: false,
        nextAuthenticationAt: '2060-01-01T00:00:00Z', nextRefreshAt: '2060-01-01T01:00:00Z',
      },
    },
  });
  const alert = t.mock.method(deviceAlert, 'alert');
  const back = t.mock.method(backHandler, 'addEventListener', (_event: string, _listener: () => boolean) => ({ remove() {} }));
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.type(await ui.screen.findByPlaceholderText('HOF ID'), 'scenario');
  const password = ui.screen.getByPlaceholderText('비밀번호');
  await user.type(password, 'scenario-password');
  await ui.fireEvent(password, 'submitEditing', { nativeEvent: { isComposing: true } });
  await ui.fireEvent(password, 'submitEditing', { nativeEvent: { keyCode: 229 } });
  assert.equal(writes.length, 0);
  await ui.fireEvent(password, 'submitEditing', { nativeEvent: { isComposing: false, keyCode: 13 } });
  assert.ok(await ui.screen.findByText('시나리오 계정'));
  assert.equal(await refreshTokenStorage.load(), 'scenario-refresh');

  await user.press(ui.screen.getByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('동기화된 캐릭터가 없습니다'));
  assert.ok(ui.screen.getByRole('button', { name: '목록 동기화' }));

  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  assert.ok(await ui.screen.findByRole('switch', { name: '통행증 자동 갱신', checked: false }));
  assert.equal(ui.screen.queryByText('다음 인증'), null);
  assert.equal(ui.screen.queryByText('다음 상태 확인'), null);
  const closeSettings = back.mock.calls.at(-1)?.arguments[1];
  assert.ok(closeSettings);
  await ui.act(() => { assert.equal(closeSettings(), true); });
  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  const [, logoutMessage, logoutButtons] = alert.mock.calls.at(-1)?.arguments ?? [];
  assert.match(logoutMessage ?? '', /마지막 로그인 세션이면 자동화와 통행증 자동 갱신이 인증 일시중단됩니다/);
  assert.equal(logoutButtons?.[0].style, 'cancel');
  await ui.act(() => logoutButtons?.[0].onPress?.());
  assert.ok(ui.screen.getByRole('button', { name: '로그아웃' }));
  assert.equal(writes.some(({ path }) => path === '/api/auth/logout'), false);
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  await confirmDeviceAlert(alert, '로그아웃');
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(await refreshTokenStorage.load(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/login', body: { loginId: 'scenario', password: 'scenario-password', clientType: 'NATIVE' } },
    { method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'scenario-refresh' } },
  ]);
});

it('마을 탭을 다시 열면 검색어와 검색 결과가 남아 있다', async (t) => {
  serveScenarioBackend(t);
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.type(ui.screen.getByLabelText('마을 메뉴 검색'), '일반상점');
  assert.ok(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  assert.equal(ui.screen.queryByLabelText('마을 메뉴 검색'), null);
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  assert.ok(ui.screen.getByDisplayValue('일반상점'));
  assert.ok(ui.screen.getByRole('button', { name: '일반상점 열기' }));
});

it('저장된 세션으로 홈에 돌아와 자동화를 실행하고 일시정지·재개한 뒤 정지한다', async (t) => {
  const { writes } = serveScenarioBackend(t);
  const alert = t.mock.method(deviceAlert, 'alert');
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '시작' }));
  assert.ok(await ui.screen.findByText('실행 중'));
  await user.press(ui.screen.getByRole('button', { name: '일시정지' }));
  assert.ok(await ui.screen.findByText('일시정지'));
  assert.ok(ui.screen.getByText('일시정지 상태입니다. 재개하면 최신 상태에서 다시 판단합니다.'));
  await user.press(ui.screen.getByRole('button', { name: '재개' }));
  assert.ok(await ui.screen.findByText('실행 중'));
  await user.press(ui.screen.getByRole('button', { name: '정지' }));
  const [, stopMessage, stopButtons] = alert.mock.calls.at(-1)?.arguments ?? [];
  assert.match(stopMessage ?? '', /현재 행동.*대기 작업/);
  assert.equal(stopButtons?.[0].style, 'cancel');
  await ui.act(() => stopButtons?.[0].onPress?.());
  assert.equal(writes.some(({ path }) => path === '/api/automation/unified/stop'), false);
  await user.press(ui.screen.getByRole('button', { name: '정지' }));
  await confirmDeviceAlert(alert, '정지');
  assert.ok(await ui.screen.findByText('중지됨'));
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh', '/api/automation/unified/start', '/api/automation/unified/pause',
    '/api/automation/unified/resume', '/api/automation/unified/stop',
  ]);
});

async function confirmDeviceAlert(
  alert: { mock: { calls: ReadonlyArray<{ arguments: Parameters<typeof deviceAlert.alert> }> } },
  label: string,
) {
  const confirm = alert.mock.calls.at(-1)?.arguments[2]?.find((button) => button.text === label)?.onPress;
  assert.ok(confirm);
  await ui.act(() => confirm());
}

it('홈에서 보류와 전투 관문을 확인하고 판단 이력과 전투 로그로 바로 이동한다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  const back = t.mock.method(backHandler, 'addEventListener', (_event: string, _listener: () => boolean) => ({ remove() {} }));
  const automationPath = '/api/automation/unified';
  const aggregate: TypedAutomationAggregateResponse = {
    entries: [{
      id: 1, type: 'FISHING', priority: 0, enabled: true, ready: true, warnings: [],
      battleMaps: [], battleMapProgress: [], adventureMaps: [], quests: [], fishingMaps: [],
    }],
    runtime: {
      lifecycle: 'STOPPED', currentAction: null, stopReason: null, nextAttemptAt: null,
      warnings: [], lastError: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };
  const convergence: AutomationConvergenceStatus = {
    battleGate: { challengeId: 5, reason: '캡차 인증 필요', openedAt: '2026-12-11T00:00:00Z',
      impactScope: '모든 전투 자동화', releaseCondition: '통행증 발급' },
    items: [{
      attemptId: 1, entryId: 1, actionKind: 'FISHING_START', scopeKind: 'FISHING_ENTRY', scopeKey: '1', result: 'HELD',
      successfulObservationCount: 5, nextProbeAt: null, reasonCode: null, reasonMessage: '낚시 시작 보류',
      evidenceCaseId: null, impactScope: '낚시 자동화 1', releaseCondition: '최신 상태 확인', canAllowFreshDecision: true,
    }],
  };
  let automationReads = 0;
  let logReads = 0;
  let statsReads = 0;
  const { writes } = serveScenarioBackend(t, {
    reads: {
      [`${automationPath}/presets/applied`]: { id: 8, name: '저녁 순환', revision: 'r8', matchesCurrent: true },
      [`${automationPath}/convergence`]: convergence,
      [`${automationPath}/history`]: { cycles: [], nextCursor: null },
    },
    respond: ({ method, path }) => {
      if (method === 'GET' && path === automationPath) {
        return ++automationReads === 1
          ? Response.json({ message: '상태 확인 실패' }, { status: 503 })
          : Response.json(aggregate);
      }
      if (method === 'GET' && path === '/api/battle/logs/page') {
        logReads++;
        return Response.json({ logs: [], nextCursor: null });
      }
      if (method === 'GET' && path === '/api/battle/stats') {
        statsReads++;
        return Response.json({ dailyFunds: 1, weeklyFunds: 2, monthlyFunds: 3 });
      }
      if (method === 'POST' && path === '/api/captcha/current/prepare') {
        return Response.json({ code: 'RESOURCE_NOT_FOUND', message: '대기 중인 캡차가 없습니다.' }, { status: 404 });
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  assert.ok(await ui.screen.findByText(/자동화 상태 조회 실패/));
  await user.press(ui.screen.getByRole('button', { name: '다시 확인' }));
  assert.ok(await ui.screen.findByText('프리셋 · 저녁 순환'));
  assert.ok(ui.screen.getByText('판단 순서'));
  assert.ok(ui.screen.getByRole('button', { name: /^1번 낚시, 보류, 일일 낚시/ }));
  await user.press(ui.screen.getByRole('button', { name: '캡차 인증 열기' }));
  assert.ok(await ui.screen.findByText('대기 중인 캡차가 없습니다.'));
  await user.press(ui.screen.getByRole('button', { name: '닫기' }));
  assert.equal(ui.screen.queryByText('Work - · Auction -'), null);
  await user.press(ui.screen.getByRole('button', { name: '자동화 실행 규칙 보기' }));
  assert.ok(ui.screen.getByText('실행 규칙'));
  const closeRules = back.mock.calls.filter(({ arguments: [event] }) => event === 'hardwareBackPress').at(-1)?.arguments[1];
  assert.ok(closeRules);
  await ui.act(() => assert.equal(closeRules(), true));
  assert.equal(ui.screen.queryByText('실행 규칙'), null);
  await user.press(ui.screen.getByRole('button', { name: '판단 이력, 확인할 상태 2건' }));
  assert.ok(await ui.screen.findByRole('header', { name: '판단 이력' }));
  assert.ok(await ui.screen.findByText('전투 관문 대기'));
  await user.press(ui.screen.getByRole('button', { name: '통합 자동화로' }));

  await user.press(ui.screen.getByRole('button', { name: '프리셋' }));
  assert.equal(ui.screen.queryByRole('tab', { name: '홈' }), null);
  await user.press(await ui.screen.findByRole('button', { name: '기본 프리셋 설정' }));
  assert.ok(await ui.screen.findByLabelText('자동화 프리셋 이름'));
  assert.equal(ui.screen.queryByRole('tab', { name: '홈' }), null);
  await user.press(ui.screen.getByRole('button', { name: '프리셋 목록으로' }));
  await confirmDeviceAlert(alert, '버리고 이동');
  await user.press(ui.screen.getByRole('button', { name: '통합 자동화로' }));

  await user.press(ui.screen.getByRole('button', { name: '전투 로그' }));
  assert.ok(await ui.screen.findByRole('header', { name: '전투 로그' }));
  await ui.waitFor(() => assert.equal(logReads, 1));
  assert.equal(statsReads, 0);
  assert.equal(ui.screen.queryByRole('tab', { name: '데이터' }), null);
  await user.press(ui.screen.getByRole('button', { name: '돌아가기' }));
  assert.ok(await ui.screen.findByRole('tab', { name: '홈', selected: true }));
  assert.equal(statsReads, 0);
  await user.press(ui.screen.getByRole('tab', { name: '데이터' }));
  assert.ok(await ui.screen.findByRole('header', { name: '데이터' }));
  await ui.waitFor(() => assert.equal(statsReads, 1));
  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  await user.press(ui.screen.getByRole('button', { name: '전투 로그' }));
  assert.ok(await ui.screen.findByRole('header', { name: '전투 로그' }));
  await ui.waitFor(() => assert.equal(logReads, 2));
  assert.equal(statsReads, 1);
  assert.equal(ui.screen.queryByRole('tab', { name: '데이터' }), null);
  const closeLogs = back.mock.calls.filter(({ arguments: [event] }) => event === 'hardwareBackPress').at(-1)?.arguments[1];
  assert.ok(closeLogs);
  await ui.act(() => assert.equal(closeLogs(), true));
  assert.ok(await ui.screen.findByRole('tab', { name: '홈', selected: true }));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh', '/api/captcha/current/prepare']);
});

it('앱 설정은 통행증 정책 확인 전 스위치를 숨기고 새로고침과 값 변경을 각각 표시한다', async (t) => {
  const path = '/api/captcha/pass-maintenance';
  const initial = Promise.withResolvers<Response>();
  const refresh = Promise.withResolvers<Response>();
  const toggle = Promise.withResolvers<Response>();
  const off = { enabled: false, passState: 'UNKNOWN', lifecycleState: 'DISABLED' };
  const on = { enabled: true, passState: 'UNKNOWN', lifecycleState: 'UNKNOWN' };
  t.after(() => {
    initial.resolve(Response.json(off));
    refresh.resolve(Response.json(off));
    toggle.resolve(Response.json(on));
  });
  serveScenarioBackend(t, { respond: ({ method, path: requestPath }) => {
    if (method === 'GET' && requestPath === path) return initial.promise;
    if (method === 'POST' && requestPath === `${path}/refresh`) return refresh.promise;
    if (method === 'PUT' && requestPath === path) return toggle.promise;
  } });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '앱 설정 열기' }));
  assert.equal(ui.screen.queryByRole('switch', { name: '통행증 자동 갱신' }), null);
  await ui.act(() => initial.resolve(Response.json(off)));
  assert.ok(await ui.screen.findByRole('switch', { name: '통행증 자동 갱신', checked: false }));

  await user.press(ui.screen.getByRole('button', { name: '상태 새로고침' }));
  assert.ok(ui.screen.getByRole('button', { name: '상태 새로고침', busy: true }));
  assert.ok(ui.screen.getByRole('switch', { name: '통행증 자동 갱신', checked: false, disabled: true }));
  await ui.act(() => refresh.resolve(Response.json(off)));

  await user.press(ui.screen.getByRole('switch', { name: '통행증 자동 갱신' }));
  assert.ok(ui.screen.getByLabelText('통행증 자동 갱신 설정 변경 중'));
  assert.ok(ui.screen.getByRole('button', { name: '상태 새로고침', busy: false }));
  await ui.act(() => toggle.resolve(Response.json(on)));
  assert.ok(await ui.screen.findByRole('switch', { name: '통행증 자동 갱신', checked: true }));
});

it('홈 명단 반영을 기다리는 동안 Funds와 Time, 저장 목록을 보고 완료되면 새 목록을 한 번 읽는다', async (t) => {
  const observedAt = '2060-01-01T00:00:00Z';
  const status = { playerName: '시나리오 계정', funds: 4200, timeCurrent: 62, timeMax: 100, work: '', auction: '', observedAt };
  const saved: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: observedAt,
  };
  const newCharacter: HofCharacter = { ...saved, id: 18, hofCharacterId: '102', name: '새로 반영된 캐릭터' };
  const observation = Promise.withResolvers<Response>();
  let committed = false;
  let statusReads = 0;
  let observationReads = 0;
  let rosterReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') {
        statusReads += 1;
        return Response.json({
          ...status, accountId: 1, totalCharacterCount: 1, synchronizedCharacterCount: 1,
          characterSyncRequired: false, characterRosterObservationPending: true,
          characterRosterObservationRequestedAt: observedAt,
        });
      }
      if (path === '/api/status/roster-observation') {
        observationReads += 1;
        return observationReads === 1 ? Response.json({ pending: true }) : observation.promise;
      }
      if (path === '/api/characters') {
        rosterReads += 1;
        return Response.json(committed ? [newCharacter] : [saved], committed ? {
          headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
        } : {});
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText('$4,200'));
  assert.ok(ui.screen.getByText('62/100'));
  const user = ui.userEvent.setup();
  await user.press(ui.screen.getByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));
  await ui.fireEvent.changeText(ui.screen.getByLabelText('캐릭터 검색'), '없는 캐릭터');
  assert.ok(ui.screen.getByText('저장된 캐릭터'));
  assert.ok(await ui.screen.findByText('“없는 캐릭터” 검색 결과가 없습니다.'));
  await user.press(ui.screen.getByRole('button', { name: '검색어 지우기' }));
  assert.ok(ui.screen.getByText('저장된 캐릭터'));
  await ui.waitFor(() => assert.equal(observationReads, 2), { timeout: 2_000 });

  committed = true;
  observation.resolve(Response.json({ pending: false }, {
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
  }));
  assert.ok(await ui.screen.findByText('새로 반영된 캐릭터'));
  assert.equal(ui.screen.queryByText('저장된 캐릭터'), null);
  assert.equal(statusReads, 1);
  assert.equal(rosterReads, 2);
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
});

it('명단 반영 중에 완료된 상세 동기화는 새 작업으로 다시 시작하지 않는다', async (t) => {
  const observedAt = '2060-01-01T00:00:00.000020Z';
  const status = { playerName: '시나리오 계정', funds: 4200, timeCurrent: 62, timeMax: 100, work: '', auction: '', observedAt };
  const saved: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: null,
  };
  const observation = Promise.withResolvers<Response>();
  let committed = false;
  let observationReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') {
        return Response.json({
          ...status, accountId: 1, totalCharacterCount: 1, synchronizedCharacterCount: 0,
          characterSyncRequired: true, characterRosterObservationPending: true,
          characterRosterObservationRequestedAt: observedAt,
        });
      }
      if (path === '/api/status/roster-observation') {
        observationReads += 1;
        return observation.promise;
      }
      if (path === '/api/characters') {
        return Response.json(committed ? [{ ...saved, name: '상세가 동기화된 캐릭터', detailSyncedAt: observedAt }] : [saved]);
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));
  await ui.waitFor(() => assert.equal(observationReads, 1));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);

  committed = true;
  observation.resolve(Response.json({ pending: false }, {
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
  }));
  assert.ok(await ui.screen.findByText('상세가 동기화된 캐릭터'));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
});

it('홈 응답 전에 명단 반영과 마지막 캐릭터 상세가 끝나면 새 상세 동기화를 시작하지 않는다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const saved: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: null,
  };
  const home = Promise.withResolvers<Response>();
  let completed = false;
  let observationReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') return home.promise;
      if (path === '/api/status/roster-observation') {
        observationReads += 1;
        return Response.json({ pending: false }, { headers });
      }
      if (path === '/api/characters') {
        return Response.json(completed ? [{ ...saved, name: '상세가 동기화된 캐릭터', detailSyncedAt: status.observedAt }] : [saved]);
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));

  completed = true;
  home.resolve(Response.json({
    ...status, synchronizedCharacterCount: 0, characterSyncRequired: true, characterRosterObservationPending: false,
  }, { headers }));
  assert.ok(await ui.screen.findByText('상세가 동기화된 캐릭터'));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
  assert.equal(observationReads, 0);
});

it('명단 반영이 끝나면 상세가 없는 캐릭터를 확인하고 진행 중인 상세 동기화를 보존한다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const character: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '상세가 없는 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'new', detailSyncedAt: null,
  };
  let complete = false;
  let jobChecks = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') return Response.json({ ...status, characterSyncRequired: true });
      if (path === '/api/status/roster-observation') {
        complete = true;
        return Response.json({ pending: false }, { headers });
      }
      if (path === '/api/characters') return Response.json(complete ? [character] : []);
      if (path === '/api/characters/sync-jobs/current') {
        jobChecks += 1;
        assert.equal(complete, true);
        return Response.json({
          jobId: 3, accountId: 1, status: 'running', rosterCount: 1, syncedCount: 0,
          failedCharacterIds: [], characters: [character], message: null, startedAt: status.observedAt,
          finishedAt: null, stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: '101',
        });
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('상세가 없는 캐릭터'));
  await ui.waitFor(() => assert.equal(jobChecks, 1));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
});

for (const needsDetail of [false, true]) {
  it(needsDetail
    ? '완료된 작업을 조회해도 최신 명단에 상세가 남아 있으면 동기화를 시작한다'
    : '저장 명단을 읽은 뒤 마지막 상세가 끝나면 완료 작업의 최신 명단으로 중복 제출을 막는다', async (t) => {
    const { status, headers } = rosterStatusFixture();
    const character: HofCharacter = {
      id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
      patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: null,
    };
    const current = Promise.withResolvers<Response>();
    let jobChecks = 0;
    const { writes } = serveScenarioBackend(t, {
      respond: ({ method, path }) => {
        if (method === 'POST' && path === '/api/characters/sync-jobs') {
          return Response.json({
            jobId: 4, accountId: 1, status: 'completed', rosterCount: 1, syncedCount: 1,
            failedCharacterIds: [], characters: [{ ...character, detailSyncedAt: status.observedAt }],
            message: null, startedAt: status.observedAt, finishedAt: status.observedAt,
            stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: null,
          });
        }
        if (method !== 'GET') return;
        if (path === '/api/status') return Response.json({ ...status, characterRosterObservationPending: false }, { headers });
        if (path === '/api/characters') return Response.json([character]);
        if (path === '/api/characters/sync-jobs/current') {
          jobChecks += 1;
          return current.promise;
        }
      },
    });
    await refreshTokenStorage.save('stored-session');
    await ui.render(React.createElement(App));
    await ui.waitFor(() => assert.equal(jobChecks, 1));
    assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);

    const latestCharacter = needsDetail ? character : { ...character, detailSyncedAt: status.observedAt };
    await ui.act(() => current.resolve(Response.json({
      jobId: 3, accountId: 1, status: 'completed', rosterCount: 1, syncedCount: 1,
      failedCharacterIds: [], characters: [latestCharacter], message: null, startedAt: status.observedAt,
      finishedAt: status.observedAt, stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: null,
    })));
    assert.deepEqual(writes.map(({ path }) => path), needsDetail
      ? ['/api/auth/refresh', '/api/characters/sync-jobs']
      : ['/api/auth/refresh']);
  });
}

it('명단 반영 뒤 저장 목록 읽기가 실패하면 홈을 다시 요청하지 않고 저장 목록을 재시도한다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const character: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '재시도 후 표시된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'new', detailSyncedAt: status.observedAt,
  };
  let statusReads = 0;
  let observationReads = 0;
  let rosterReads = 0;
  serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') {
        statusReads += 1;
        return Response.json(status);
      }
      if (path === '/api/status/roster-observation') {
        observationReads += 1;
        return Response.json({ pending: false }, { headers });
      }
      if (path === '/api/characters') {
        rosterReads += 1;
        if (rosterReads === 1) return Response.json([]);
        if (rosterReads === 2) return Response.json({ message: '목록을 읽지 못했습니다.' }, { status: 503, headers });
        return Response.json([character], { headers });
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('재시도 후 표시된 캐릭터', {}, { timeout: 2_000 }));
  assert.equal(statusReads, 1);
  assert.equal(observationReads, 1);
  assert.equal(rosterReads, 3);
});

it('같은 밀리초의 오래된 명단을 완료로 처리하지 않고 다음 정상 관측에서 복구한다', async (t) => {
  const { status, headers } = rosterStatusFixture('2060-01-01T00:00:00.000010Z');
  const recovery = rosterStatusFixture();
  let progressReads = 0;
  let statusReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') {
        statusReads += 1;
        return statusReads === 1 ? Response.json({ ...status, characterSyncRequired: true }) : Response.json({
          ...recovery.status, characterRosterObservationPending: false,
        }, { headers: recovery.headers });
      }
      if (path === '/api/status/roster-observation') {
        progressReads += 1;
        return Response.json({ pending: false }, { headers });
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('캐릭터 목록을 반영하지 못했습니다. 목록 동기화를 다시 시도해 주세요.'));
  await user.press(ui.screen.getByRole('button', { name: '목록 동기화' }));
  assert.ok(await ui.screen.findByText(/목록 동기화 완료/));
  assert.equal(statusReads, 2);
  assert.equal(progressReads, 1);
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
});

it('로그아웃하면 진행 중인 명단 확인을 취소하고 완료 응답도 다시 반영하지 않는다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  const { status, headers } = rosterStatusFixture();
  const observation = Promise.withResolvers<Response>();
  let observationSignal: AbortSignal | null | undefined;
  let rosterReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path, init }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') return Response.json({ ...status, characterSyncRequired: true });
      if (path === '/api/status/roster-observation') {
        observationSignal = init?.signal;
        return observation.promise;
      }
      if (path === '/api/characters') rosterReads += 1;
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await ui.waitFor(() => assert.ok(observationSignal));
  await user.press(await ui.screen.findByRole('button', { name: '앱 설정 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '로그아웃' }));
  await confirmDeviceAlert(alert, '로그아웃');
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(observationSignal?.aborted, true);

  observation.resolve(Response.json({ pending: false }, { headers }));
  await user.type(ui.screen.getByPlaceholderText('HOF ID'), 'new-account');
  assert.equal(rosterReads, 1);
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh', '/api/auth/logout']);
});

it('필수 APK를 Android 설치 화면에 넘기고 앱 재실행 시 설치된 버전을 확인한다', async (t) => {
  const { writes, versionChecks } = serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync');
  const open = t.mock.method(installer, 'startActivityAsync');
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText(/새 버전 1\.0\.47/));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  await ui.userEvent.setup().press(ui.screen.getByRole('button', { name: '업데이트' }));
  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
  assert.equal(open.mock.callCount(), 1);
  assert.deepEqual(download.mock.calls.map(({ arguments: [url, apk] }) => [url, apk.uri]), [
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
  ]);
  assert.deepEqual(open.mock.calls[0].arguments, [
    'android.intent.action.VIEW',
    { data: 'content://scenario/hof-update-47.apk', flags: 1, type: 'application/vnd.android.package-archive' },
  ]);

  await ui.screen.unmount();
  const previousVersion = application.nativeBuildVersion;
  application.nativeBuildVersion = '47';
  t.after(() => { application.nativeBuildVersion = previousVersion; });
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.deepEqual(versionChecks, [46, 47]);
  assert.deepEqual(writes, []);
});

it('파티 프리셋에 쓰인 새 ID는 안내를 표시하고 같은 입력으로 연결을 다시 시도할 수 있다', async (t) => {
  const oldCharacter: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '기존 캐릭터', job: '전사',
    level: 10, patternSlotCount: 1, lifecycle: 'MISSING', revision: 'old',
  };
  const linkedCharacter: HofCharacter = { ...oldCharacter, hofCharacterId: '202', lifecycle: 'ACTIVE', revision: 'new' };
  const detail = '새 캐릭터를 사용하는 파티 프리셋을 수정한 뒤 다시 시도해 주세요. 원정 파티';
  let referenced = true;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'GET' && path === '/api/characters') {
        return Response.json(referenced ? [oldCharacter] : [linkedCharacter]);
      }
      if (method === 'POST' && path === '/api/characters/identity/link') {
        return referenced
          ? Response.json({
            code: 'CHARACTER_LINK_PRESET_CONFLICT', message: detail,
            details: { affectedPresets: [{ id: 5, name: '원정 파티' }] },
          }, { status: 409 })
          : Response.json([linkedCharacter]);
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  await user.press(await ui.screen.findByRole('button', { name: '사라짐' }));
  await user.press(await ui.screen.findByRole('button', { name: '새 ID 연결' }));
  await user.press(ui.screen.getByRole('button', { name: '모달 배경 닫기' }));
  assert.equal(ui.screen.queryByText('새 HOF ID 연결'), null);
  await user.press(await ui.screen.findByRole('button', { name: '새 ID 연결' }));
  await user.type(ui.screen.getByLabelText('새 HOF 캐릭터 ID'), '202');
  await user.press(ui.screen.getByRole('button', { name: '연결' }));

  assert.ok(await ui.screen.findByText(detail));
  assert.ok(ui.screen.getByDisplayValue('202'));
  referenced = false;
  await user.press(ui.screen.getByRole('button', { name: '연결' }));

  await ui.waitFor(() => assert.equal(ui.screen.queryByText('새 HOF ID 연결'), null));
  assert.deepEqual(writes.filter(({ path }) => path === '/api/characters/identity/link'), [
    { method: 'POST', path: '/api/characters/identity/link', body: { characterId: 17, newHofCharacterId: '202' } },
    { method: 'POST', path: '/api/characters/identity/link', body: { characterId: 17, newHofCharacterId: '202' } },
  ]);
});

it('Android 설치 화면을 열지 못하면 필수 업데이트 화면에서 다시 시도할 수 있다', async (t) => {
  serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync');
  let shouldReject = true;
  const open = t.mock.method(installer, 'startActivityAsync', async () => {
    if (shouldReject) {
      shouldReject = false;
      throw new Error('Installer launch failed');
    }
    return { resultCode: 0 };
  });
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '업데이트' }));

  assert.ok(await ui.screen.findByText('설치 화면을 열지 못했습니다.'));
  assert.ok(ui.screen.getByText('필수 업데이트'));
  assert.ok(ui.screen.getByText(/새 버전 1\.0\.47/));
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(download.mock.calls[0].arguments[1].exists, false);
  await user.press(ui.screen.getByRole('button', { name: '다시 시도', disabled: false }));

  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
  assert.equal(download.mock.callCount(), 2);
  assert.equal(open.mock.callCount(), 2);
});

it('다운로드 중 남은 임시 APK를 정리하고 같은 화면에서 다시 내려받아 설치할 수 있다', async (t) => {
  serveRequiredUpdate(t);
  let shouldReject = true;
  const download = t.mock.method(DeviceFile, 'downloadFileAsync', async (_url: string, apk: DeviceFile) => {
    apk.create();
    if (shouldReject) {
      shouldReject = false;
      throw new Error('APK transfer interrupted');
    }
    return apk;
  });
  const open = t.mock.method(installer, 'startActivityAsync');
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '업데이트' }));

  assert.ok(await ui.screen.findByText('업데이트 파일을 내려받지 못했습니다.'));
  assert.equal(download.mock.calls[0].arguments[1].exists, false);
  assert.equal(open.mock.callCount(), 0);
  assert.equal(exit.mock.callCount(), 0);
  await user.press(ui.screen.getByRole('button', { name: '다시 시도', disabled: false }));

  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
  assert.deepEqual(download.mock.calls.map(({ arguments: [url, apk] }) => [url, apk.uri]), [
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
  ]);
  assert.equal(open.mock.callCount(), 1);
});

it('필수 업데이트 버튼을 연달아 눌러도 APK 다운로드와 설치 화면 실행이 한 번만 시작된다', async (t) => {
  serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync');
  const installerReturn = Promise.withResolvers<{ resultCode: number }>();
  const open = t.mock.method(installer, 'startActivityAsync', () => installerReturn.promise);
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  const button = await ui.screen.findByRole('button', { name: '업데이트' });

  // 두 터치가 같은 React 렌더링 단계에 도착하는 경우를 재현한다.
  await ui.act(async () => {
    await ui.fireEvent.press(button);
    await ui.fireEvent.press(button);
  });
  assert.equal(download.mock.callCount(), 1);
  assert.equal(open.mock.callCount(), 1);
  assert.equal(exit.mock.callCount(), 0);

  installerReturn.resolve({ resultCode: 0 });
  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
});

it('로그인 API가 401로 거절하면 오류를 표시하고 토큰을 저장하지 않은 채 로그인 화면에 머문다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/auth/login') {
        return Response.json(
          { code: 'AUTH_INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' },
          { status: 401 },
        );
      }
    },
  });
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.type(await ui.screen.findByPlaceholderText('HOF ID'), 'wrong-user');
  await user.type(ui.screen.getByPlaceholderText('비밀번호'), 'wrong-password');
  await user.press(ui.screen.getByRole('button', { name: '로그인' }));

  assert.ok(await ui.screen.findByText('아이디 또는 비밀번호가 올바르지 않습니다.'));
  assert.ok(ui.screen.getByRole('button', { name: '로그인' }));
  assert.equal(ui.screen.queryByText('시나리오 계정'), null);
  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(api.getAccessToken(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/login', body: { loginId: 'wrong-user', password: 'wrong-password', clientType: 'NATIVE' } },
  ]);
});

it('저장된 세션 갱신이 401 AUTH_TOKEN_INVALID로 거절되면 로컬 세션을 정리하고 로그인 화면으로 돌아간다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/auth/refresh') {
        return Response.json(
          { code: 'AUTH_TOKEN_INVALID', message: '만료된 세션입니다.' },
          { status: 401 },
        );
      }
    },
  });
  await refreshTokenStorage.save('expired-session');

  await ui.render(React.createElement(App));

  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(ui.screen.queryByText('시나리오 계정'), null);
  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(api.getAccessToken(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/refresh', body: { refreshToken: 'expired-session' } },
  ]);
});

it('세션 갱신이 일시적 503이나 네트워크 오류로 실패하면 복구 대기 오버레이를 표시하고 재시도 시 홈으로 복구한다', async (t) => {
  let refreshAttempts = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'POST' || path !== '/api/auth/refresh') return;
      refreshAttempts += 1;
      if (refreshAttempts === 1) {
        return Response.json(
          { message: '서버를 점검 중입니다.' },
          { status: 503, headers: { 'Retry-After': '60' } },
        );
      }
      if (refreshAttempts === 2) {
        throw new TypeError('fetch failed');
      }
    },
  });
  await refreshTokenStorage.save('stored-session');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  assert.ok(await ui.screen.findByLabelText('로그인 상태 복구 중'));
  assert.ok(ui.screen.getByText(/서버를 점검 중입니다\./));
  assert.equal(await refreshTokenStorage.load(), 'stored-session');

  await user.press(ui.screen.getByRole('button', { name: '지금 다시 시도' }));
  assert.ok(await ui.screen.findByText(/서비스에 연결할 수 없습니다\. 잠시 후 다시 시도해주세요\./));
  assert.equal(ui.screen.queryByText(/fetch failed/i), null);
  assert.equal(await refreshTokenStorage.load(), 'stored-session');

  await user.press(ui.screen.getByRole('button', { name: '지금 다시 시도' }));
  assert.ok(await ui.screen.findByText('시나리오 계정'));
  assert.equal(ui.screen.queryByLabelText('로그인 상태 복구 중'), null);
  assert.equal(await refreshTokenStorage.load(), 'scenario-refresh');
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh',
    '/api/auth/refresh',
    '/api/auth/refresh',
  ]);
});

it('원격 로그아웃이 실패하면 보류 로그아웃을 유지하고 후속 세션 복구에서 원격 로그아웃을 마무리한다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  let logoutAttempts = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/auth/logout') {
        logoutAttempts += 1;
        if (logoutAttempts === 1) {
          return Response.json(
            { message: '로그아웃 서버에 연결할 수 없습니다.' },
            { status: 503, headers: { 'Retry-After': '60' } },
          );
        }
      }
    },
  });
  await refreshTokenStorage.save('stored-session');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  assert.ok(await ui.screen.findByText('시나리오 계정'));

  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  await confirmDeviceAlert(alert, '로그아웃');

  assert.ok(await ui.screen.findByLabelText('로그아웃 마무리 중'));
  assert.ok(ui.screen.getByText(/로그아웃 서버에 연결할 수 없습니다\./));
  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(api.getAccessToken(), null);
  assert.equal(await refreshTokenStorage.loadPendingLogout?.(), 'scenario-refresh');

  await ui.screen.unmount();
  await ui.render(React.createElement(App));

  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(await refreshTokenStorage.loadPendingLogout?.(), null);
  assert.equal(await refreshTokenStorage.load(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/refresh', body: { refreshToken: 'stored-session' } },
    { method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'scenario-refresh' } },
    { method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'scenario-refresh' } },
  ]);
});

it('자동화 일시정지 요청이 409 충돌로 거절되면 오류를 표시하되 실행 중 상태를 유지한다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/automation/unified/pause') {
        return Response.json(
          { code: 'AUTOMATION_STATE_CONFLICT', message: '다른 요청이 자동화 상태를 변경 중입니다.' },
          { status: 409 },
        );
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('button', { name: '시작' }));
  assert.ok(await ui.screen.findByText('실행 중'));

  await user.press(ui.screen.getByRole('button', { name: '일시정지' }));

  assert.ok(await ui.screen.findByText('다른 요청이 자동화 상태를 변경 중입니다.'));
  assert.ok(ui.screen.getByText('실행 중'));
  assert.ok(ui.screen.getByRole('button', { name: '일시정지', disabled: false }));
  assert.ok(ui.screen.getByRole('button', { name: '정지', disabled: false }));
  assert.equal(ui.screen.queryByRole('button', { name: '시작' }), null);
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh',
    '/api/automation/unified/start',
    '/api/automation/unified/pause',
  ]);
});

it('자동화 정지 요청이 서버 오류로 실패하면 오류를 표시하되 실행 중 상태를 유지한다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  const stop = Promise.withResolvers<Response>();
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/automation/unified/stop') {
        return stop.promise;
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('button', { name: '시작' }));
  assert.ok(await ui.screen.findByText('실행 중'));

  await user.press(ui.screen.getByRole('button', { name: '정지' }));
  await confirmDeviceAlert(alert, '정지');
  assert.ok(ui.screen.getByRole('button', { name: '정지', busy: true }));
  assert.ok(ui.screen.getByRole('button', { name: '일시정지', busy: false }));
  await ui.act(() => stop.resolve(Response.json({ message: '자동화 정지 처리 중 서버 오류가 발생했습니다.' }, { status: 500 })));

  assert.ok(await ui.screen.findByText('자동화 정지 처리 중 서버 오류가 발생했습니다.'));
  assert.ok(ui.screen.getByText('실행 중'));
  assert.equal(ui.screen.queryByText('중지됨'), null);
  assert.ok(ui.screen.getByRole('button', { name: '정지', disabled: false }));
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh',
    '/api/automation/unified/start',
    '/api/automation/unified/stop',
  ]);
});

it('Android 필수 업데이트 버전 조회가 실패하면 다시 확인 버튼으로 재시도해 업데이트 화면을 연다', async (t) => {
  let versionCheckAttempts = 0;
  const { versionChecks, writes } = serveRequiredUpdate(t, {
    respond: ({ method, path }) => {
      if (method === 'GET' && path === '/api/app-releases/android/latest') {
        versionCheckAttempts += 1;
        if (versionCheckAttempts === 1) {
          return Response.json({ message: '릴리스 정보를 불러올 수 없습니다.' }, { status: 503 });
        }
      }
    },
  });
  const exit = t.mock.method(backHandler, 'exitApp');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  assert.ok(await ui.screen.findByRole('header', { name: '버전 확인 필요' }));
  assert.ok(ui.screen.getByText('최신 버전을 확인하지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.'));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  assert.equal(exit.mock.callCount(), 0);

  await user.press(ui.screen.getByRole('button', { name: '다시 확인' }));

  assert.ok(await ui.screen.findByRole('header', { name: '필수 업데이트' }));
  assert.ok(ui.screen.getByText(/새 버전 1\.0\.47/));
  assert.ok(ui.screen.getByRole('button', { name: '업데이트' }));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  assert.equal(versionCheckAttempts, 2);
  assert.deepEqual(versionChecks, [46]);
  assert.deepEqual(writes, []);
});

it('Android 필수 APK 다운로드가 HTTP 오류로 실패하면 부분 캐시 파일을 삭제하고 앱을 종료하지 않는다', async (t) => {
  serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync', async (_url: string, apk: DeviceFile) => {
    apk.create();
    throw new Error('Unable to download file: HTTP 503');
  });
  const open = t.mock.method(installer, 'startActivityAsync');
  const exit = t.mock.method(backHandler, 'exitApp');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '업데이트' }));

  assert.ok(await ui.screen.findByRole('alert'));
  assert.ok(ui.screen.getByText('업데이트 파일을 내려받지 못했습니다.'));
  assert.ok(ui.screen.getByRole('header', { name: '필수 업데이트' }));
  assert.ok(ui.screen.getByText(/새 버전 1\.0\.47/));
  assert.ok(ui.screen.getByRole('button', { name: '다시 시도', disabled: false }));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  assert.equal(download.mock.calls[0].arguments[1].exists, false);
  assert.equal(open.mock.callCount(), 0);
  assert.equal(exit.mock.callCount(), 0);
});

it('마을 전체 뷰는 카테고리별 그룹과 최근 방문을 표시하고 좁은 폭 칩 스크롤 단서와 필터를 제공한다', async (t) => {
  serveScenarioBackend(t, {
    reads: {
      '/api/town/shops/general': { kind: 'general', title: '일반상점', funds: 1000, categories: [], items: [] },
      '/api/town/shops/sundries': { kind: 'sundries', title: '잡화점', funds: 1000, categories: [], items: [] },
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  assert.ok(ui.screen.getByRole('header', { name: '생활' }));
  assert.ok(ui.screen.getByRole('header', { name: '시장' }));
  assert.ok(ui.screen.getByRole('header', { name: '대장간' }));
  assert.ok(ui.screen.getByRole('header', { name: '특수 시설' }));
  assert.equal(ui.screen.queryByRole('header', { name: '최근 방문' }), null);

  const chipScroller = ui.screen.getByLabelText('마을 메뉴 분류');
  await ui.act(async () => {
    ui.fireEvent(chipScroller, 'layout', { nativeEvent: { layout: { width: 308, height: 44, x: 0, y: 0 } } });
    ui.fireEvent(chipScroller, 'contentSizeChange', 680, 44);
  });
  assert.ok(ui.screen.getByRole('button', { name: '다음 마을 분류 보기' }));

  await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '마을 메뉴 목록으로' }));
  assert.ok(ui.screen.getByRole('header', { name: '최근 방문' }));
  assert.ok(ui.screen.getByRole('button', { name: '최근 방문 일반상점 열기' }));

  await user.press(ui.screen.getByRole('button', { name: '잡화점 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '마을 메뉴 목록으로' }));
  assert.ok(ui.screen.getByRole('button', { name: '최근 방문 잡화점 열기' }));
  assert.ok(ui.screen.getByRole('button', { name: '최근 방문 일반상점 열기' }));

  await user.press(ui.screen.getByRole('tab', { name: '대장간 분류' }));
  assert.equal(ui.screen.queryByRole('header', { name: '최근 방문' }), null);
  assert.equal(ui.screen.queryByRole('header', { name: '생활' }), null);
  assert.ok(ui.screen.getByRole('button', { name: '제련공방 열기' }));

  await user.press(ui.screen.getByRole('tab', { name: '전체 분류' }));
  assert.ok(ui.screen.getByRole('header', { name: '최근 방문' }));

  await user.type(ui.screen.getByLabelText('마을 메뉴 검색'), '재봉');
  await ui.waitFor(() => assert.ok(!ui.screen.queryByRole('header', { name: '최근 방문' })));
  assert.ok(ui.screen.getByRole('button', { name: '클라리스의 재봉실 열기' }));
  assert.ok(ui.screen.getByRole('button', { name: '작업장-재봉틀 열기' }));

  await user.press(ui.screen.getByRole('button', { name: '검색어 지우기' }));
  assert.ok(ui.screen.getByRole('header', { name: '최근 방문' }));
  assert.ok(ui.screen.getByRole('header', { name: '상점가' }));
});

it('대시보드 중지·경고 바로가기와 적용 프리셋 기준 편집, 자택·콜로세움 삭제 확인을 검증한다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  const automationPath = '/api/automation/unified';
  const aggregate: TypedAutomationAggregateResponse = {
    entries: [
      {
        id: 11, type: 'HOME_QUEST', priority: 0, enabled: true, ready: false,
        warnings: ['활성화된 자택 퀘스트가 없습니다.'],
        quests: [], homeQuests: [], battleMaps: [], battleMapProgress: [], adventureMaps: [],
      },
      {
        id: 12, type: 'COLOSSEUM', priority: 1, enabled: false, ready: true, warnings: [],
        quests: [], battleMaps: [], battleMapProgress: [], adventureMaps: [],
      },
    ],
    runtime: {
      lifecycle: 'STOPPED',
      stopReason: 'CAPTCHA',
      nextAttemptAt: null,
      warnings: ['캡차 인증이 필요합니다.', '활성화된 자택 퀘스트가 없습니다.'],
      lastError: '보안문자 입력 대기 중',
      currentAction: null,
      dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };
  let prepareCalls = 0;
  serveScenarioBackend(t, {
    reads: {
      [automationPath]: aggregate,
      [`${automationPath}/presets`]: [{ id: 8, name: '저녁 순환', entryCount: 2, updatedAt: '' }],
      [`${automationPath}/presets/applied`]: { id: 8, name: '저녁 순환', revision: 'r8', matchesCurrent: true },
      [`${automationPath}/presets/8`]: {
        id: 8,
        name: '저녁 순환',
        revision: 'r8',
        settings: {
          entries: [
            { sourceEntryId: 11, type: 'HOME_QUEST', enabled: true, displayName: null, minimumRemainingTime: null,
              quests: [], homeQuests: [], battleMaps: [], adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [] },
            { sourceEntryId: 12, type: 'COLOSSEUM', enabled: false, displayName: null, minimumRemainingTime: null,
              quests: [], homeQuests: [], battleMaps: [], adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [] },
          ],
        },
      },
      '/api/town/home': { mode: 'HOME', quests: [], actions: [], restStatus: null, result: null },
      '/api/town/pvp/colosseum': {
        fighters: [], selectedTeam: [], minTeamSize: 5, maxTeamSize: 5,
        topRankings: [], nearRankings: [], teamSaveAvailable: false, challengeAvailable: false,
        challengeNotice: null, battleResult: null, result: null,
      },
    },
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/captcha/current/prepare') {
        prepareCalls += 1;
        return Response.json({ code: 'RESOURCE_NOT_FOUND', message: '대기 중인 캡차가 없습니다.' }, { status: 404 });
      }
    },
  });

  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  // STOPPED + CAPTCHA 상태 문구와 직접 인증 버튼 노출, "다음 실행 작업을 확인하고 있어요" 미노출
  assert.ok(await ui.screen.findByText('캡차 인증이 필요해 자동화가 중지되었습니다. 인증 후 다시 시작해 주세요.'));
  assert.equal(ui.screen.queryByText('다음 실행 작업을 확인하고 있어요'), null);
  assert.ok(ui.screen.getByRole('button', { name: '캡차 인증 열기' }));
  // 판단 순서 번호 및 꺼짐/경고 텍스트 배지 확인
  assert.ok(ui.screen.getByText('1.'));
  assert.ok(ui.screen.getByText('2.'));
  assert.ok(ui.screen.getByRole('button', { name: /^1번 자택 관리, 경고,/ }));
  assert.ok(ui.screen.getByRole('button', { name: /^2번 콜로세움 전투, 꺼짐,/ }));

  // 경고 목록 확장 -> 캡차 경고는 캡차 모달로, 자택 관리 경고는 적용 프리셋(저녁 순환) 기준 자택 관리 편집기로 이동
  await user.press(ui.screen.getByRole('button', { name: /설정 경고 2개/ }));
  await user.press(ui.screen.getByRole('button', { name: /캡차 인증 설정 경고: 캡차 인증이 필요합니다\./ }));
  assert.ok(await ui.screen.findByText('대기 중인 캡차가 없습니다.'));
  assert.equal(prepareCalls, 1);
  await user.press(ui.screen.getByRole('button', { name: '닫기' }));

  await user.press(ui.screen.getByRole('button', { name: /자택 관리 설정 경고: 활성화된 자택 퀘스트가 없습니다\./ }));
  assert.ok(await ui.screen.findByRole('header', { name: '자택 관리 자동화' }));
  assert.ok(ui.screen.getByText('저녁 순환 · 변경은 이 구성의 초안에 반영돼요.'));
  // 5개 자택 관리 탭 접근성 role/label 확인
  const homeTabList = ui.screen.getByLabelText('자택 퀘스트 상태 분류');
  assert.equal(homeTabList.props.accessibilityRole, 'tablist');
  assert.ok(ui.screen.getByRole('tab', { name: '진행 중 0개 탭' }));
  assert.ok(ui.screen.getByRole('tab', { name: '완료 0개 탭' }));

  // 자택 관리 삭제 확인: 취소 시 유지, 삭제 확인 시 제거 후 프리셋 화면 복귀
  await user.press(ui.screen.getByRole('button', { name: '자택 관리 자동화 삭제' }));
  const [homeDeleteTitle, , homeDeleteButtons] = alert.mock.calls.at(-1)?.arguments ?? [];
  assert.equal(homeDeleteTitle, '자택 관리 자동화를 삭제할까요?');
  assert.equal(homeDeleteButtons?.[0].style, 'cancel');
  await ui.act(() => homeDeleteButtons?.[0].onPress?.());
  assert.ok(ui.screen.getByRole('header', { name: '자택 관리 자동화' }));
  await user.press(ui.screen.getByRole('button', { name: '자택 관리 자동화 삭제' }));
  await confirmDeviceAlert(alert, '삭제');
  assert.ok(await ui.screen.findByLabelText('자동화 프리셋 이름'));

  // 콜로세움 편집기 삭제 확인 대화상자
  await user.press(ui.screen.getByRole('button', { name: '콜로세움 전투 상세 설정' }));
  assert.ok(await ui.screen.findByRole('header', { name: '콜로세움 전투 자동화' }));
  await user.press(ui.screen.getByRole('button', { name: '콜로세움 자동화 삭제' }));
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '콜로세움 자동화를 삭제할까요?');
  await confirmDeviceAlert(alert, '삭제');
  assert.ok(await ui.screen.findByLabelText('자동화 프리셋 이름'));
});

it('맵 묶음 미저장 중 맵 이동 보호, 낚시 맵 제거·재시도·이탈 확인, 프리셋 복사 오류 정리를 검증한다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  const automationPath = '/api/automation/unified';
  const battleMaps = [
    { categoryId: 'battle_map', mapCode: 'm1', name: '초원 전투', groupName: '일반', recommendedLevel: 10, resolved: true, supportsThreeBattles: true },
    { categoryId: 'battle_map', mapCode: 'm2', name: '동굴 전투', groupName: '일반', recommendedLevel: 20, resolved: true, supportsThreeBattles: true },
    { categoryId: 'battle_map', mapCode: 'f1', name: 'fishing-pond', groupName: '낚시', recommendedLevel: 5, resolved: true, supportsThreeBattles: false },
  ];
  const aggregate: TypedAutomationAggregateResponse = {
    entries: [
      {
        id: 21, type: 'BATTLE_MAP', displayName: '묶음 A', priority: 0, enabled: true, ready: true, warnings: [],
        quests: [], battleMapProgress: [], adventureMaps: [],
        battleMaps: [{ categoryId: 'battle_map', mapCode: 'm1', dailyTargetCount: 3, executionOrder: 0, presetMode: 'PRIMARY', partyPresetId: null }],
      },
      {
        id: 22, type: 'BATTLE_MAP', displayName: '묶음 B', priority: 1, enabled: true, ready: true, warnings: [],
        quests: [], battleMapProgress: [], adventureMaps: [],
        battleMaps: [{ categoryId: 'battle_map', mapCode: 'm2', dailyTargetCount: 2, executionOrder: 0, presetMode: 'PRIMARY', partyPresetId: null }],
      },
      {
        id: 23, type: 'FISHING', priority: 2, enabled: true, ready: true, warnings: [],
        quests: [], battleMaps: [], battleMapProgress: [], adventureMaps: [],
        fishingMaps: [{ categoryId: 'battle_map', mapCode: 'f1', displayName: 'fishing-pond', executionOrder: 0, presetMode: 'PRIMARY', partyPresetId: null }],
      },
    ],
    runtime: {
      lifecycle: 'STOPPED', stopReason: null, nextAttemptAt: null, warnings: [], lastError: null,
      currentAction: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };
  let raidCatalogCalls = 0;
  serveScenarioBackend(t, {
    reads: {
      [automationPath]: aggregate,
      [`${automationPath}/presets`]: [{ id: 1, name: '기본 구성', entryCount: 3, updatedAt: '' }],
      [`${automationPath}/presets/applied`]: { id: 1, name: '기본 구성', revision: 'r1', matchesCurrent: true },
      [`${automationPath}/presets/1`]: {
        id: 1,
        name: '기본 구성',
        revision: 'r1',
        settings: {
          entries: [
            { sourceEntryId: 21, type: 'BATTLE_MAP', enabled: true, displayName: '묶음 A', minimumRemainingTime: null,
              quests: [], homeQuests: [], battleMaps: aggregate.entries[0].battleMaps, adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [] },
            { sourceEntryId: 22, type: 'BATTLE_MAP', enabled: true, displayName: '묶음 B', minimumRemainingTime: null,
              quests: [], homeQuests: [], battleMaps: aggregate.entries[1].battleMaps, adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [] },
            { sourceEntryId: 23, type: 'FISHING', enabled: true, displayName: null, minimumRemainingTime: null,
              quests: [], homeQuests: [], battleMaps: [], adventureMaps: [], fishingMaps: aggregate.entries[2].fishingMaps, unionMaps: [], raidTargets: [] },
          ],
        },
      },
      '/api/battle/categories': [{ id: 'battle_map', label: '전투맵', description: '', order: 1, enabled: true }],
      '/api/battle/categories/battle_map/maps/catalog': battleMaps,
      '/api/party-presets/catalog': { presets: [], folders: [] },
    },
    respond: ({ method, path }) => {
      if (method === 'GET' && path === '/api/town/raid') {
        raidCatalogCalls += 1;
        if (raidCatalogCalls === 1) {
          return Response.json({ message: '레이드 목록 조회 실패' }, { status: 503 });
        }
        return Response.json({
          raids: [{
            id: 'r1', name: '고대 드래곤', playable: true, difficulty: '상', maxPartySize: 5,
            rewardDamage: null, status: 'RECRUITING', statusText: null, waitSeconds: null,
            applicants: [], joined: false, actions: [], battleTarget: null,
          }],
          applied: false, applyWait: false, applyWaitSeconds: null, myStatus: null, globalActions: [], result: null,
        });
      }
    },
  });

  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  // 1. 전투 맵 묶음 A에서 이름 변경(미저장 + 앞뒤 공백) 상태에서 묶음 B 맵 이동 -> 저장 후 이동으로 변경 유실 방지
  await user.press(await ui.screen.findByRole('button', { name: /^1번 묶음 A,/ }));
  const nameInput = await ui.screen.findByLabelText('전투 맵 묶음 이름');
  await user.clear(nameInput);
  await user.type(nameInput, '  묶음 A 수정  ');
  await user.press(ui.screen.getByRole('tab', { name: /맵 추가/ }));
  await user.press(ui.screen.getByRole('button', { name: /전투맵/ }));
  await user.press(ui.screen.getByRole('button', { name: /일반/ }));
  await user.press(ui.screen.getByRole('button', { name: /동굴 전투/ }));
  assert.match(alert.mock.calls.at(-1)?.arguments[1] ?? '', /저장하지 않은 변경 사항이 있습니다/);
  await confirmDeviceAlert(alert, '저장 후 이동');
  // 공백이 trim된 이름과 이동된 맵이 모두 유지되며 미저장 경고가 뜨지 않고 뒤로 복귀한다
  await ui.waitFor(() => assert.equal(ui.screen.getByLabelText('전투 맵 묶음 이름').props.value, '묶음 A 수정'));
  await user.press(ui.screen.getByRole('tab', { name: /선택 맵/ }));
  assert.ok(ui.screen.getByText('동굴 전투'));
  const alertCountBeforeBack = alert.mock.callCount();
  await user.press(ui.screen.getByRole('button', { name: '전투 맵 자동화 뒤로' }));
  assert.equal(alert.mock.callCount(), alertCountBeforeBack);

  // 2. 프리셋 복사 모달에서 중복 이름 오류 발생 후 취소 시 배경 푸터로 오류가 누수되지 않는다
  await user.press(await ui.screen.findByRole('button', { name: '다른 이름으로 프리셋 전체 저장' }));
  await user.type(ui.screen.getByLabelText('새 프리셋 이름'), '기본 구성');
  await user.press(ui.screen.getByRole('button', { name: '새 이름으로 저장' }));
  assert.ok(await ui.screen.findByText(/같은 이름의 프리셋이 있어요/));
  await user.press(ui.screen.getByRole('button', { name: '다른 이름으로 저장 취소' }));
  assert.equal(ui.screen.queryByText(/같은 이름의 프리셋이 있어요/), null);
  // 묶음 B에서 맵이 이동해 비어 있으므로 프리셋 초안 경고를 확인한다 (비활성화됐으므로 새 빈 항목을 켜서 확인)
  await user.press(ui.screen.getByRole('button', { name: '자동화 추가' }));
  await user.press(await ui.screen.findByRole('button', { name: /레이드/ }));
  await user.press(await ui.screen.findByRole('switch', { name: '레이드 켜기' }));
  assert.ok(await ui.screen.findByText('초안 설정 경고 1건'));
  assert.ok(ui.screen.getAllByText('레이드 설정이 없습니다.').length >= 1);

  // 3. 낚시 에디터: 선택 맵 제거 버튼, 미저장 이탈 확인
  await user.press(ui.screen.getByRole('button', { name: '낚시 상세 설정' }));
  assert.ok(await ui.screen.findByRole('button', { name: 'fishing-pond 제거' }));
  await user.press(ui.screen.getByRole('button', { name: 'fishing-pond 제거' }));
  assert.ok(ui.screen.getByText('대상을 하나 이상 선택해 주세요.'));
  await user.press(ui.screen.getByRole('button', { name: '자동화 설정으로' }));
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '변경 사항을 버릴까요?');
  await confirmDeviceAlert(alert, '나가기');
  assert.ok(await ui.screen.findByLabelText('자동화 프리셋 이름'));

  // 4. 레이드 에디터: 카탈로그 오류 재시도 버튼
  await user.press(ui.screen.getByRole('button', { name: '레이드 상세 설정' }));
  await user.press(await ui.screen.findByRole('tab', { name: /맵 추가/ }));
  assert.ok(await ui.screen.findByText('레이드 목록 조회 실패'));
  await user.press(ui.screen.getByRole('button', { name: '목록 다시 불러오기' }));
  assert.ok(await ui.screen.findByRole('button', { name: /고대 드래곤 레이드 선택/ }));
});

it('상점에서 수량과 잔액을 확인하고 판매로 전환한 뒤 확인한 거래만 제출한다', async (t) => {
  const item = { id: 'ore', label: '철광석', selectable: true, detail: null, imageUrl: null, price: 200, quantity: 1, type: 'Material' };
  let shopReads = 0;
  let sellReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (path === '/api/town/shops/general' && method === 'GET') {
        shopReads += 1;
        return Response.json({ shopId: 'general', items: [item], stale: false, lastVerifiedAt: null, result: null });
      }
      if (path === '/api/town/sell' && method === 'GET') {
        sellReads += 1;
        return Response.json({ items: sellReads === 1 ? [item] : [], result: null });
      }
      if (path === '/api/town/sell' && method === 'POST') {
        return Response.json({ items: [], result: { status: 'SUCCESS', messages: ['철광석 판매 완료'], items: [], refreshRequired: true } });
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(await ui.screen.findByRole('checkbox', { name: '철광석 선택' }));
  assert.ok(ui.screen.getByText(/마지막 확인 .*한국 시각/));
  await user.press(ui.screen.getByRole('button', { name: '+10' }));
  assert.ok(ui.screen.getByText(/Funds가 .* 부족합니다/));
  assert.equal(ui.screen.getByRole('button', { name: '장바구니 구매' }).props.accessibilityState.disabled, true);
  await user.press(ui.screen.getByRole('button', { name: '최대' }));
  assert.ok(ui.screen.getByText(/예상 잔액 0$/));
  await user.press(ui.screen.getByRole('button', { name: '새로고침' }));
  await ui.waitFor(() => assert.equal(shopReads, 2));

  await user.press(ui.screen.getByRole('tab', { name: '판매' }));
  await user.press(await ui.screen.findByRole('checkbox', { name: '철광석 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '선택 품목 판매' }));
  await user.press(ui.screen.getByRole('button', { name: '취소' }));
  assert.equal(writes.filter((write) => write.path === '/api/town/sell').length, 0);
  await user.press(ui.screen.getByRole('button', { name: '선택 품목 판매' }));
  await user.press(ui.screen.getByRole('button', { name: '판매' }));
  assert.ok(await ui.screen.findByText('철광석 판매 완료'));
  assert.equal(ui.screen.queryByRole('checkbox', { name: '철광석 선택' }), null);
  await user.press(ui.screen.getByRole('button', { name: '마을 정보 새로고침' }));
  await ui.waitFor(() => assert.equal(sellReads, 2));
  assert.deepEqual(writes.filter((write) => write.path === '/api/town/sell'), [
    { method: 'POST', path: '/api/town/sell', body: { items: [{ candidateId: 'ore', quantity: 1 }] } },
  ]);
});

it('일일 낚시를 완료하면 시작 대신 초기화 안내를 표시하고 낚시 교환 수량 상한을 적용한다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    reads: {
      '/api/town/fishing': {
        notice: null, remainingCasts: 0, waterStatus: null, baitCount: null, shiningBaitCount: null,
        escapeSeconds: null, combo: null, locationName: '시나리오 부두', primaryAction: 'START',
        availableActions: ['START'], lastOutcome: null, blockedByBattle: false, battleTarget: null, catches: [], result: null,
      },
      '/api/town/fishing-exchange': {
        categories: [{ id: 'fish', label: '어류', current: true }], currentCategoryId: 'fish', result: null,
        items: [{ id: 'salmon', label: '연어', selectable: true, detail: null, imageUrl: null, price: null, quantity: null, materials: [] }],
      },
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  assert.ok(await ui.screen.findByText(/오늘 낚시를 완료했습니다/));
  assert.ok(ui.screen.getByText('시나리오 부두'));
  assert.equal(ui.screen.queryByRole('button', { name: '낚시를 시작한다' }), null);
  await user.press(ui.screen.getByRole('tab', { name: '낚시 교환소' }));
  await user.press(await ui.screen.findByRole('radio', { name: '연어 선택' }));
  const input = ui.screen.getByLabelText('교환 수량');
  await ui.act(() => ui.fireEvent.changeText(input, '2147483648'));
  assert.equal(ui.screen.getByRole('button', { name: '선택한 낚시 품목 교환' }).props.disabled, true);
  await ui.act(() => ui.fireEvent.changeText(input, '2147483647'));
  assert.equal(ui.screen.getByRole('button', { name: '선택한 낚시 품목 교환' }).props.disabled, false);
  assert.equal(writes.filter((write) => write.path.startsWith('/api/town/')).length, 0);
});

it('옥션 검색은 목록을 다시 읽지 않고 낙찰 시세는 완성된 검색어를 조회한다', async (t) => {
  const auctionQueries: Array<string | null> = [];
  const marketQueries: Array<string | null> = [];
  serveScenarioBackend(t, {
    respond: ({ method, path, url }) => {
      if (method !== 'GET') return;
      if (path === '/api/town/auction') {
        auctionQueries.push(url.searchParams.get('query'));
        return Response.json({
          listings: [
            { rowKey: 'ore', actionId: 'bid', listingId: '1', name: '철광석', type: 'Material', quantity: 2, totalPrice: 100, unitPrice: 50 },
            { rowKey: 'wood', actionId: 'bid', listingId: '2', name: '참나무', type: 'Material', quantity: 1, totalPrice: 100, unitPrice: 100 },
          ],
          actions: ['BID'], capabilities: {}, result: null,
        });
      }
      if (path === '/api/town/auction-market') {
        marketQueries.push(url.searchParams.get('query'));
        return Response.json({ items: [], generatedAt: '2026-12-12T00:00:00Z' });
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '옥션 열기' }));
  await user.type(await ui.screen.findByLabelText('옥션 검색어'), '철광석');
  await ui.waitFor(() => assert.ok(!ui.screen.queryByRole('radio', { name: /참나무 입찰/ })));
  assert.ok(ui.screen.getByRole('radio', { name: /철광석 입찰/ }));
  assert.deepEqual(auctionQueries, [null]);

  await user.press(ui.screen.getByRole('tab', { name: '낙찰 시세' }));
  assert.ok(await ui.screen.findByText('낙찰 시세가 0건입니다.'));
  await user.type(ui.screen.getByLabelText('낙찰 시세 검색어'), '철광석');
  await ui.waitFor(() => assert.deepEqual(marketQueries, [null, '철광석']));
});

it('카드 감정은 보유량이 없는 후보를 허용하고 카드 판매는 빠른 수량을 적용한 뒤 품절 선택을 해제한다', async (t) => {
  const card = { id: 'card-1', label: '미확인 카드', selectable: true, owned: null, maxQuantity: null, rarity: null, restrictions: [], detail: null, cost: null };
  const sale = { ...card, label: '판매 카드', owned: 15, maxQuantity: 15, blankCardValue: 2 };
  const sellPage = { cards: [sale], multiSelect: true, rewardKind: 'BLANK_CARD', blankCardsOwned: 0, result: null };
  const { writes } = serveScenarioBackend(t, {
    reads: {
      '/api/town/cards/identify': { selectionSlots: 1, cards: [card], result: null },
      '/api/town/cards/sell': sellPage,
    },
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/town/cards/sell') return Response.json({
        ...sellPage, cards: [{ ...sale, owned: 0 }],
        result: { status: 'SUCCESS', messages: ['카드 판매 완료'], items: [], refreshRequired: false },
      });
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '카드 감정 열기' }));
  await user.press(await ui.screen.findByRole('radio', { name: '미확인 카드 선택' }));
  assert.ok(ui.screen.getByRole('button', { name: '선택 카드 감정', disabled: false }));

  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  await user.press(ui.screen.getByRole('button', { name: '카드 판매 열기' }));
  await user.press(await ui.screen.findByRole('checkbox', { name: '판매 카드 선택' }));
  for (const [label, expected] of [['+10', '11'], ['-1', '10'], ['+1', '11'], ['전부-1', '14'], ['최대', '15']]) {
    await user.press(ui.screen.getByRole('button', { name: label }));
    assert.equal(ui.screen.getByLabelText('판매 카드 판매 수량').props.value, expected);
  }
  await user.press(ui.screen.getByRole('button', { name: '선택 카드 판매' }));
  await user.press(ui.screen.getByRole('button', { name: '카드 판매' }));
  assert.ok(await ui.screen.findByText('카드 판매 완료'));
  assert.ok(ui.screen.getByRole('checkbox', { name: '판매 카드 선택 불가', checked: false, disabled: true }));
  assert.ok(!ui.screen.queryByLabelText('판매 카드 판매 수량'));
  assert.deepEqual(writes.filter((write) => write.path === '/api/town/cards/sell'), [
    { method: 'POST', path: '/api/town/cards/sell', body: { cards: [{ candidateId: 'card-1', quantity: 15 }] } },
  ]);
});

it('소울 에코는 선택한 원본 분류로 조회하고 실패한 분류를 다시 확인한 뒤 해당 레시피만 융합한다', async (t) => {
  const path = '/api/town/cards/soul-echo';
  const categories = [
    { id: 'type:weapon', label: '무기' },
    { id: 'type:armor', label: '방어구' },
    { id: 'type:special:card', label: '특수 카드' },
  ];
  function snapshot(category: string, recipes: Array<{ id: string; label: string; material: string }>): SoulEchoResponse {
    return {
      categories,
      currentCategoryId: category,
      recipes: recipes.map(({ id, label, material }) => ({
        id, label, category, selectable: true, requiredEchoes: [material], cost: 500, successBonus: null,
      })),
      ownedEchoes: [], history: [], result: null,
    };
  }
  const armor = Promise.withResolvers<Response>();
  t.after(() => { armor.resolve(Response.json(snapshot('type:armor', []))); });
  const special = snapshot('type:special:card', [
    { id: 'recipe:rare', label: '특수 희귀 에코', material: '월광 가루' },
    { id: 'recipe:normal', label: '특수 일반 에코', material: '별빛 가루' },
  ]);
  const reads: string[] = [];
  let attempts = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path: requestPath, url }) => {
      if (requestPath !== path) return;
      if (method === 'POST') return Response.json({
        ...special,
        result: { status: 'SUCCESS', messages: ['특수 희귀 에코 융합 완료'], items: [], refreshRequired: false },
      });
      reads.push(url.search);
      const category = url.searchParams.get('categoryCandidateId');
      if (category === 'type:armor') return armor.promise;
      if (category === 'type:special:card') {
        attempts += 1;
        if (attempts === 1) return Response.json({ message: '특수 카드 분류를 확인하지 못했습니다.' }, { status: 503 });
        return Response.json(special);
      }
      return Response.json(snapshot('type:weapon', [{ id: 'recipe:weapon', label: '무기 에코', material: '철 조각' }]));
    },
  });

  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '소울 에코 교환 열기' }));
  assert.ok(await ui.screen.findByRole('radio', { name: '무기 에코 선택' }));

  async function selectCategory(label: string) {
    await user.press(ui.screen.getByRole('button', { name: '소울 에코 분류 선택' }));
    await user.press(ui.screen.getByRole('radio', { name: `${label} 분류` }));
  }
  await selectCategory('방어구');
  assert.deepEqual(reads, ['', '?categoryCandidateId=type%3Aarmor']);
  assert.ok(!ui.screen.queryByText('무기 에코'));
  await selectCategory('특수 카드');
  assert.ok(await ui.screen.findByText('특수 카드 분류를 확인하지 못했습니다.'));
  assert.ok(ui.screen.getByRole('button', { name: '소울 에코 융합', disabled: true }));
  await user.press(ui.screen.getByRole('button', { name: '레시피 다시 불러오기' }));
  assert.ok(await ui.screen.findByRole('radio', { name: '특수 일반 에코 선택' }));
  await ui.act(() => {
    armor.resolve(Response.json(snapshot('type:armor', [{ id: 'recipe:armor', label: '방어구 에코', material: '갑옷 조각' }])));
  });
  assert.ok(!ui.screen.queryByText('방어구 에코'));

  await user.type(ui.screen.getByLabelText('소울 에코 레시피 및 보유 검색'), '월광');
  await ui.waitFor(() => assert.ok(!ui.screen.queryByText('특수 일반 에코')));
  await user.press(ui.screen.getByRole('radio', { name: '특수 희귀 에코 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '소울 에코 융합', disabled: false }));
  assert.ok(await ui.screen.findByText('특수 희귀 에코 융합 완료'));
  assert.deepEqual(reads, ['', '?categoryCandidateId=type%3Aarmor', '?categoryCandidateId=type%3Aspecial%3Acard', '?categoryCandidateId=type%3Aspecial%3Acard']);
  assert.deepEqual(writes.filter((write) => write.path === path), [
    { method: 'POST', path, body: { categoryCandidateId: 'type:special:card', recipeCandidateId: 'recipe:rare' } },
  ]);
});

it('콜로세움 교환소는 품목 이미지와 수량 범위를 사용하고 상한이 없는 품목은 정수 범위에서 교환한다', async (t) => {
  const path = '/api/town/pvp/colosseum-shop';
  const imageUrl = 'https://hof.zerosic.com/image/icon/potion.png';
  const shop: ColosseumShopResponse = {
    categories: [{ id: 'type:armor', label: '방어구', current: true }], currentCategoryId: 'type:armor',
    items: [
      { id: '10', label: '교환 물약', selectable: true, detail: null, cost: 10, owned: null, imageUrl, minQuantity: 2, maxQuantity: 4 },
      { id: '11', label: '교환 재료', selectable: true, detail: null, cost: 1, owned: null, imageUrl: null, minQuantity: 1, maxQuantity: null },
    ],
    currencies: [], result: null,
  };
  const { writes } = serveScenarioBackend(t, {
    reads: { [path]: shop },
    respond: ({ method, path: requestPath }) => {
      if (method === 'POST' && requestPath === `${path}/trade`) return Response.json({
        ...shop,
        result: { status: 'SUCCESS', messages: ['교환 완료'], items: [], refreshRequired: false },
      });
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '콜로세움 교환소 열기' }));
  const potion = await ui.screen.findByRole('radio', { name: '교환 물약 선택' });
  assert.deepEqual(potion.queryAll((node) => node.type === 'Image').map((node) => node.props.source), [{ uri: imageUrl }]);
  await user.press(potion);
  assert.ok(ui.screen.getByText('2~4개'));

  function changeQuantity(value: string) {
    return ui.fireEvent.changeText(ui.screen.getByLabelText('교환 수량'), value);
  }
  assert.ok(ui.screen.getByRole('button', { name: '교환', disabled: true }));
  await changeQuantity('5');
  assert.ok(ui.screen.getByRole('button', { name: '교환', disabled: true }));
  await changeQuantity('4');
  assert.ok(ui.screen.getByRole('button', { name: '교환', disabled: false }));

  await user.press(ui.screen.getByRole('radio', { name: '교환 재료 선택' }));
  await changeQuantity('2147483648');
  assert.ok(ui.screen.getByRole('button', { name: '교환', disabled: true }));
  await changeQuantity('1000');
  await user.press(ui.screen.getByRole('button', { name: '교환', disabled: false }));
  assert.ok(await ui.screen.findByText('교환 완료'));
  assert.deepEqual(writes.filter((write) => write.path === `${path}/trade`), [
    { method: 'POST', path: `${path}/trade`, body: { candidateId: '11', categoryCandidateId: 'type:armor', quantity: 1000 } },
  ]);
});

function serveRequiredUpdate(t: TestContext, options: ScenarioBackendOptions = {}) {
  const previousEnv = process.env.NODE_ENV;
  t.after(() => {
    if (previousEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else process.env.NODE_ENV = previousEnv;
  });
  process.env.NODE_ENV = 'production';
  return serveScenarioBackend(t, { versionCode: 47, ...options });
}

function rosterStatusFixture(committedAt = '2060-01-01T00:00:00.000020Z') {
  const observedAt = '2060-01-01T00:00:00.000020Z';
  const display = { playerName: '시나리오 계정', funds: 4200, timeCurrent: 62, timeMax: 100, work: '', auction: '', observedAt };
  return {
    status: {
      ...display, accountId: 1, totalCharacterCount: 1, synchronizedCharacterCount: 1, characterSyncRequired: false,
      characterRosterObservationPending: true, characterRosterObservationRequestedAt: observedAt,
    },
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...display, characterRosterObservedAt: committedAt })) },
  };
}
