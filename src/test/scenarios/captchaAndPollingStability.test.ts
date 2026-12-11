import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type {
  BattleMapResponse,
  BattleResultResponse,
  CaptchaChallengeResponse,
  FishingResponse,
  HofCharacter,
  HofStatusResponse,
  PartyPresetCatalogResponse,
  TypedAutomationAggregateResponse,
} from '../../main/types/api';
import { App, api, appState, BackendApiClient, deviceAlert, platform, refreshTokenStorage, RequiredUpdateGate, resetNativeAppState, ui } from './nativeApp';
import { UnifiedAutomationController } from '../../main/domain/unifiedAutomationController';
import { useAuthenticatedBootstrap, type AuthenticatedBootstrap } from '../../main/features/auth/useAuthenticatedBootstrap';
import { createSseConnection as createWebSseConnection } from '../../main/services/sseClient.web';

afterEach(resetNativeAppState);

it('수동 전투가 CAPTCHA_REQUIRED를 받으면 차단형 캡차 모달이 열리고 인증 후 전투가 한 번 재시도되어 성공한다', async (t) => {
  const { map, characters, presets } = battleFixtures();
  const pendingCaptcha = captchaFixture({ status: 'READY', preparationVersion: 1 });
  let battleCalls = 0;
  let prepareCalls = 0;
  let submittedAnswer: { answer: string; preparationVersion: number } | null = null;

  serveBackend(t, (method, path, init) => {
    if (path === '/api/battle/categories') {
      return Response.json([{ id: 'battle_map', label: '전투맵', description: '', order: 1, enabled: true }]);
    }
    if (path.endsWith('/maps/catalog') || path.endsWith('/maps/availability')) return Response.json([map]);
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/party-presets/catalog') return Response.json(presets);
    if (method === 'POST' && path === '/api/battles/run') {
      battleCalls += 1;
      if (battleCalls === 1) {
        return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 인증이 필요합니다.' }, { status: 409 });
      }
      return Response.json(battleVictory);
    }
    if (method === 'POST' && path === '/api/captcha/current/prepare') {
      prepareCalls += 1;
      return Response.json(pendingCaptcha);
    }
    if (method === 'POST' && path === `/api/captcha/${pendingCaptcha.id}/answer`) {
      submittedAnswer = JSON.parse(String(init?.body)) as { answer: string; preparationVersion: number };
      return Response.json({ ...pendingCaptcha, status: 'ANSWERED', answeredAt: '2026-12-11T00:01:00Z' });
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await selectManualBattle(user);
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));

  // 캡차 모달이 즉시 열려야 한다 (데드락 없음)
  assert.ok(await ui.screen.findByText('보안문자를 입력해 주세요.'));
  assert.equal(prepareCalls, 1);
  assert.equal(battleCalls, 1);

  await user.type(ui.screen.getByLabelText('보안문자 입력'), 'AB12');
  await user.press(ui.screen.getByRole('button', { name: '제출' }));

  // 인증 완료 뒤 전투가 한 번 재시도되어 승리가 표시된다
  assert.ok(await ui.screen.findByText('승리'));
  assert.equal(battleCalls, 2);
  assert.deepEqual(submittedAnswer, { answer: 'AB12', preparationVersion: 1 });
  assert.equal(ui.screen.queryByText('보안문자를 입력해 주세요.'), null);
});

it('마을 낚시는 인증 후 재시도하고 만료된 캡차는 같은 요청을 재전송하지 않고 대기를 해제한다', async (t) => {
  const pendingCaptcha = captchaFixture({ id: 55, status: 'READY', preparationVersion: 1 });
  const initialFishing: FishingResponse = {
    notice: null,
    remainingCasts: 3,
    waterStatus: null,
    baitCount: null,
    shiningBaitCount: null,
    combo: null,
    escapeSeconds: null,
    locationName: '평온한 호수',
    primaryAction: 'START',
    availableActions: ['START'],
    lastOutcome: null,
    blockedByBattle: false,
    battleTarget: null,
    catches: [],
    result: null,
  };
  const startedFishing: FishingResponse = {
    ...initialFishing,
    remainingCasts: 2,
    primaryAction: 'CATCH',
    availableActions: ['CATCH'],
    result: { status: 'SUCCESS', messages: ['찌를 던졌습니다.'], items: [], refreshRequired: false },
  };
  let startCalls = 0;
  let catchCalls = 0;

  serveBackend(t, (method, path) => {
    if (method === 'GET' && path === '/api/town/fishing') {
      return Response.json(initialFishing);
    }
    if (method === 'POST' && path === '/api/town/fishing/actions/START') {
      startCalls += 1;
      if (startCalls === 1) {
        return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 인증이 필요합니다.' }, { status: 409 });
      }
      return Response.json(startedFishing);
    }
    if (method === 'POST' && path === '/api/town/fishing/actions/CATCH') {
      catchCalls += 1;
      return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 인증이 필요합니다.' }, { status: 409 });
    }
    if (method === 'POST' && path === '/api/captcha/current/prepare') {
      return Response.json(catchCalls ? { ...pendingCaptcha, status: 'EXPIRED' } : pendingCaptcha);
    }
    if (method === 'POST' && path === `/api/captcha/${pendingCaptcha.id}/answer`) {
      return Response.json({ ...pendingCaptcha, status: 'ANSWERED', answeredAt: '2026-12-11T00:01:00Z' });
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '낚시를 시작한다' }));

  assert.ok(await ui.screen.findByText('보안문자를 입력해 주세요.'));
  assert.equal(startCalls, 1);
  assert.ok(ui.screen.getByRole('button', { name: '마을 작업 취소' }));

  await user.type(ui.screen.getByLabelText('보안문자 입력'), 'FISH');
  await user.press(ui.screen.getByRole('button', { name: '제출' }));

  assert.ok(await ui.screen.findByRole('button', { name: '낚는다' }));
  assert.ok(ui.screen.getByText('2회'));
  assert.equal(startCalls, 2);
  await user.press(ui.screen.getByRole('button', { name: '낚는다', disabled: false }));
  assert.ok(await ui.screen.findByText(/만료되었거나 확인할 수 없습니다/));
  assert.ok(!ui.screen.queryByRole('button', { name: '마을 작업 취소' }));
  assert.ok(ui.screen.getByRole('button', { name: '낚는다', disabled: false }));
  assert.equal(catchCalls, 1);
});

it('차단형 캡차 준비 오류는 취소할 수 있고, 만료 응답과 요청 기한 초과는 전투 대기를 해제한다', async (t) => {
  const { map, characters, presets } = battleFixtures();
  const pendingCaptcha = captchaFixture({ status: 'READY', preparationVersion: 2 });
  let battleCalls = 0;
  let prepareCalls = 0;

  serveBackend(t, (method, path) => {
    if (path === '/api/battle/categories') {
      return Response.json([{ id: 'battle_map', label: '전투맵', description: '', order: 1, enabled: true }]);
    }
    if (path.endsWith('/maps/catalog') || path.endsWith('/maps/availability')) return Response.json([map]);
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/party-presets/catalog') return Response.json(presets);
    if (method === 'POST' && path === '/api/battles/run') {
      battleCalls += 1;
      return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 인증이 필요합니다.' }, { status: 409 });
    }
    if (method === 'POST' && path === '/api/captcha/current/prepare') {
      prepareCalls += 1;
      if (prepareCalls === 1) {
        return Response.json({ message: '캡차를 준비하지 못했습니다.' }, { status: 503 });
      }
      if (prepareCalls === 3) return new Promise<Response>(() => {});
      return Response.json(pendingCaptcha);
    }
    if (method === 'POST' && path === `/api/captcha/${pendingCaptcha.id}/answer`) {
      return Response.json({ ...pendingCaptcha, status: 'EXPIRED' });
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await selectManualBattle(user);
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));

  // 준비 실패 시 오류와 취소·새로고침 버튼이 보인다
  assert.ok(await ui.screen.findByText('캡차를 준비하지 못했습니다.'));
  assert.ok(ui.screen.getByRole('button', { name: '전투 취소' }));
  assert.ok(ui.screen.getByRole('button', { name: '다시 확인' }));

  // 취소를 누르면 모달이 닫히고 대기가 해제된다
  await user.press(ui.screen.getByRole('button', { name: '전투 취소' }));
  await ui.waitFor(() => assert.equal(ui.screen.queryByRole('button', { name: '전투 취소' }), null));
  assert.equal(battleCalls, 1);

  // 다시 전투를 시도해 캡차가 준비된 뒤 EXPIRED 응답을 받으면 오류 안내를 표시하고 전투를 재시도하지 않는다
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  assert.ok(await ui.screen.findByText('보안문자를 입력해 주세요.'));
  await user.type(ui.screen.getByLabelText('보안문자 입력'), 'ZZ99');
  await user.press(ui.screen.getByRole('button', { name: '제출' }));

  assert.ok(await ui.screen.findByText(/만료되었거나 확인할 수 없습니다/));
  assert.equal(battleCalls, 2);
  assert.ok(!ui.screen.queryByRole('button', { name: '전투 취소' }));
  assert.ok(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));

  let expire: (() => void) | undefined;
  const setNativeTimeout = globalThis.setTimeout;
  const clock = t.mock.method(globalThis, 'setTimeout', (callback: () => void, delay?: number) => {
    if (delay !== 30_000) return setNativeTimeout(callback, delay);
    expire = callback;
    return setNativeTimeout(() => undefined, 0);
  });
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  assert.equal(prepareCalls, 3);
  assert.ok(ui.screen.getByRole('button', { name: '전투 취소' }));
  await ui.act(() => { assert.ok(expire); expire(); });
  clock.mock.restore();
  assert.equal(ui.screen.queryByRole('button', { name: '전투 취소' }), null);
  assert.ok(ui.screen.getByText('캡차 요청 확인 시간이 지났습니다. 현재 상태를 다시 확인해 주세요.'));
  assert.ok(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  assert.equal(battleCalls, 3);
});

it('캡차 제출 중 중복 제출과 새로고침이 차단되고, 닫힘 후 늦게 도착한 응답은 무시된다', async (t) => {
  const firstPrepare = Promise.withResolvers<Response>();
  const submitDeferred = Promise.withResolvers<Response>();
  const pendingCaptcha = captchaFixture({ status: 'READY', preparationVersion: 3 });
  let prepareCalls = 0;
  let submitCalls = 0;

  serveBackend(t, (method, path) => {
    if (method === 'GET' && path === '/api/captcha/pass-maintenance') {
      return Response.json({
        enabled: true,
        authSuspended: false,
        passState: 'REQUIRED',
        remainingSeconds: null,
        validUntil: null,
        observedAt: null,
        nextRefreshAt: null,
        lastAttemptAt: null,
        lastResult: 'MANUAL_REQUIRED',
        manualChallengeId: 99,
        lifecycleState: 'MANUAL_INPUT_REQUIRED',
        userActionRequired: true,
      });
    }
    if (method === 'POST' && path === '/api/captcha/current/prepare') {
      prepareCalls += 1;
      if (prepareCalls === 1) return firstPrepare.promise;
      return Response.json(pendingCaptcha);
    }
    if (method === 'POST' && path === `/api/captcha/${pendingCaptcha.id}/answer`) {
      submitCalls += 1;
      return submitDeferred.promise;
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  const openBtn = await ui.screen.findByRole('button', { name: /통행증 상태.*직접 인증 열기/ });
  await user.press(openBtn);
  assert.equal(prepareCalls, 1);

  // 로딩 중 닫기 후 늦게 도착한 prepare 응답은 무시되어야 한다
  await user.press(ui.screen.getByRole('button', { name: '닫기' }));
  await ui.act(async () => {
    firstPrepare.resolve(Response.json(pendingCaptcha));
  });
  assert.equal(ui.screen.queryByText('보안문자를 입력해 주세요.'), null);

  // 다시 열어서 제출 시작 후 제출 중 새로고침 비활성화 + 중복 제출 차단 검증
  await user.press(ui.screen.getByRole('button', { name: /통행증 상태.*직접 인증 열기/ }));
  assert.ok(await ui.screen.findByText('보안문자를 입력해 주세요.'));
  await user.type(ui.screen.getByLabelText('보안문자 입력'), 'ABCD');
  const submitButton = ui.screen.getByRole('button', { name: '제출' });
  await ui.act(async () => {
    await ui.fireEvent.press(submitButton);
    await ui.fireEvent.press(submitButton);
  });
  assert.equal(submitCalls, 1);
  assert.ok(ui.screen.getByRole('button', { name: '새로고침', disabled: true }));

  await ui.act(async () => {
    submitDeferred.resolve(Response.json({ ...pendingCaptcha, status: 'ANSWERED', answeredAt: '2026-12-11T00:02:00Z' }));
  });
  await ui.waitFor(() => assert.equal(ui.screen.queryByText('보안문자를 입력해 주세요.'), null));
});

it('최초 통행증 조회 실패를 표시하고 앱이 보이는 동안 간격을 늘려 재시도한다', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let reads = 0;
  serveBackend(t, (method, path) => {
    if (method !== 'GET' || path !== '/api/captcha/pass-maintenance') return;
    reads += 1;
    if (reads < 3) return Response.json({ message: '통행증 서버 오류' }, { status: 503 });
    return Response.json({ enabled: false, passState: 'UNKNOWN', lifecycleState: 'DISABLED', userActionRequired: false });
  });
  await refreshTokenStorage.save('stored-pass-session');
  await ui.render(React.createElement(App));
  await flushTimers(t, 0);
  assert.equal(reads, 1);
  assert.ok(ui.screen.getByText(/통행증 상태 조회 실패/));

  await flushTimers(t, 999);
  assert.equal(reads, 1);
  await flushTimers(t, 1);
  assert.equal(reads, 2);
  await flushTimers(t, 1_999);
  assert.equal(reads, 2);
  await flushTimers(t, 1);
  assert.equal(reads, 3);
  assert.ok(!ui.screen.queryByText(/통행증 상태 조회 실패/));
  await flushTimers(t, 20_000);
  assert.equal(reads, 3);
});

it('자동화 STOPPED와 통행증 비활성 상태에서는 주기 폴링이 멈추고, 백그라운드 및 RECOVERY_WAITING에서도 모든 폴링이 중단된다', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let automationReads = 0;
  let passReads = 0;
  let refreshFailing = false;
  let lifecycle: TypedAutomationAggregateResponse['runtime']['lifecycle'] = 'STOPPED';
  let passEnabled = false;

  serveBackend(t, (method, path) => {
    if (method === 'POST' && path === '/api/auth/refresh' && refreshFailing) {
      return Response.json({ message: '일시적 오류' }, { status: 429, headers: { 'Retry-After': '30' } });
    }
    if (method === 'GET' && path === '/api/automation/unified') {
      automationReads += 1;
      if (refreshFailing) {
        return Response.json({ code: 'AUTH_TOKEN_EXPIRED', message: '만료됨' }, { status: 401 });
      }
      return Response.json({
        entries: [],
        runtime: {
          lifecycle,
          stopReason: null,
          nextAttemptAt: null,
          warnings: [],
          lastError: null,
          currentAction: null,
          dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
        },
      });
    }
    if (method === 'GET' && path === '/api/captcha/pass-maintenance') {
      passReads += 1;
      return Response.json({
        enabled: passEnabled,
        authSuspended: false,
        passState: 'UNKNOWN',
        remainingSeconds: null,
        validUntil: null,
        observedAt: null,
        nextRefreshAt: null,
        lastAttemptAt: null,
        lastResult: null,
        manualChallengeId: null,
        lifecycleState: passEnabled ? 'CHECK_SCHEDULED' : 'DISABLED',
        userActionRequired: false,
      });
    }
    if (method === 'POST' && path === '/api/automation/unified/start') {
      lifecycle = 'RUNNING';
      return Response.json({
        entries: [],
        runtime: {
          lifecycle: 'RUNNING',
          stopReason: null,
          nextAttemptAt: null,
          warnings: [],
          lastError: null,
          currentAction: null,
          dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
        },
      });
    }
  });

  await refreshTokenStorage.save('stored-polling-session');
  await ui.render(React.createElement(App));
  await flushTimers(t, 0);
  assert.ok(ui.screen.getByText('안정화 계정'));
  assert.equal(automationReads, 1);
  assert.equal(passReads, 1);

  // STOPPED + 통행증 비활성 상태에서 30초가 지나도 추가 폴링이 없어야 한다
  await flushTimers(t, 30_000);
  assert.equal(automationReads, 1);
  assert.equal(passReads, 1);

  // 자동화를 RUNNING으로 시작하면 3초 폴링이 시작된다
  passEnabled = true;
  await ui.act(async () => {
    await ui.fireEvent.press(ui.screen.getByRole('button', { name: '시작' }));
  });
  await flushTimers(t, 3_000);
  assert.equal(automationReads, 2);

  // 앱이 백그라운드로 내려가면 폴링이 완전히 중단된다
  await ui.act(async () => {
    appState.emit('background');
  });
  await flushTimers(t, 30_000);
  assert.equal(automationReads, 2);
  assert.equal(passReads, 1);

  // 포그라운드로 복귀하면 1회 갱신 후 다시 폴링이 이어진다
  await ui.act(async () => {
    appState.emit('active');
  });
  await flushTimers(t, 0);
  assert.equal(automationReads, 3);
  assert.equal(passReads, 2);

  // RECOVERY_WAITING에 진입하면(401 -> refresh 429 Retry-After 30) 모든 백그라운드 폴링이 중단된다
  refreshFailing = true;
  await flushTimers(t, 3_000);
  assert.ok(ui.screen.getByText('로그인 상태 복구 중'));
  const automationCountAtRecovery = automationReads;
  const passCountAtRecovery = passReads;

  // Retry-After(30초) 이내 25초 동안 홈/통행증 백그라운드 폴링이 절대 발생하지 않아야 한다
  await flushTimers(t, 25_000);
  assert.equal(automationReads, automationCountAtRecovery);
  assert.equal(passReads, passCountAtRecovery);
});

it('UnifiedAutomationController.load({ silent: true })는 변경이 없으면 스냅샷을 재발행하지 않고 안내 문구를 유지한다', async () => {
  const aggregate: TypedAutomationAggregateResponse = {
    entries: [],
    runtime: {
      lifecycle: 'RUNNING',
      stopReason: null,
      nextAttemptAt: null,
      warnings: [],
      lastError: null,
      currentAction: null,
      dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };
  let response = aggregate;
  const controller = new UnifiedAutomationController({
    fetch: async () => structuredClone(response),
    create: async () => response,
    delete: async () => response,
    reorder: async () => response,
    updateQuest: async () => response,
    updateBattle: async () => response,
    updateAdventure: async () => response,
    fetchQuests: async () => [],
    changeState: async () => response,
  });

  await controller.load();
  controller.showMessage('임시 안내 메시지');

  let notifications = 0;
  controller.subscribe(() => { notifications += 1; });

  await controller.load({ silent: true });
  assert.equal(notifications, 0);
  assert.equal(controller.getSnapshot().loading, false);
  assert.equal(controller.getSnapshot().message, '임시 안내 메시지');

  response = {
    ...aggregate,
    runtime: { ...aggregate.runtime, lifecycle: 'PAUSED' },
  };
  await controller.load({ silent: true });
  assert.equal(notifications, 1);
  assert.equal(controller.getSnapshot().aggregate?.runtime.lifecycle, 'PAUSED');
  assert.equal(controller.getSnapshot().message, '임시 안내 메시지');
});

it('인증 세대가 바뀐 뒤 401 갱신은 이전 세대의 느린 refresh에 합류하지 않고 새 세대 refresh를 실행한다', async (t) => {
  await refreshTokenStorage.save('epoch-1-refresh');
  const staleRefresh = Promise.withResolvers<Response>();
  let refreshCount = 0;
  let statusCalls = 0;

  serveBackend(t, (method, path, init) => {
    if (method === 'POST' && path === '/api/auth/refresh') {
      refreshCount += 1;
      if (refreshCount === 1) return staleRefresh.promise;
      return Response.json({
        accessToken: 'epoch-2-refreshed',
        tokenType: 'Bearer',
        refreshToken: 'epoch-2-refresh-next',
        accessTokenExpiresAt: '2060-01-01T00:00:00Z',
        refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (method === 'POST' && path === '/api/auth/login') {
      return Response.json({
        accessToken: 'epoch-2-initial',
        tokenType: 'Bearer',
        refreshToken: 'epoch-2-refresh',
        accessTokenExpiresAt: '2060-01-01T00:00:00Z',
        refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (method === 'GET' && path === '/api/status') {
      statusCalls += 1;
      if (statusCalls === 1) {
        return Response.json({ code: 'AUTH_TOKEN_EXPIRED' }, { status: 401 });
      }
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer epoch-2-refreshed');
      return Response.json({
        accountId: 2,
        playerName: '새 세대 계정',
        funds: 100,
        timeCurrent: 50,
        timeMax: 100,
        work: '',
        auction: '',
        totalCharacterCount: 0,
        synchronizedCharacterCount: 0,
        characterSyncRequired: false,
        observedAt: '2026-12-11T00:00:00Z',
      });
    }
  });

  // 세대 1의 느린 restoreSession 시작 (아직 완료되지 않음)
  const staleRestore = api.restoreSession().catch(() => undefined);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(refreshCount, 1);

  // 세대 2로 로그인 전환
  await api.login({ loginId: 'next-user', password: 'pw' });

  // 세대 2에서 401이 발생하면 세대 1의 느린 refresh를 기다리지 않고 새 refresh를 실행해야 한다
  const status = await api.fetchStatus();
  assert.equal(status.playerName, '새 세대 계정');
  assert.equal(refreshCount, 2);

  // 세대 1의 늦은 refresh 응답이 뒤늦게 도착해도 세대 2 토큰을 덮어쓰지 않아야 한다
  staleRefresh.resolve(Response.json({
    accessToken: 'stale-epoch-1-token',
    tokenType: 'Bearer',
    refreshToken: 'stale-epoch-1-refresh',
    accessTokenExpiresAt: '2060-01-01T00:00:00Z',
    refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
  }));
  await staleRestore;
  assert.equal(api.getAccessToken(), 'epoch-2-refreshed');
  assert.equal(await refreshTokenStorage.load(), 'epoch-2-refresh-next');
});

it('로그아웃 실패 시 로그아웃 마무리 안내를 표시하고, 지금 다시 시도 연타를 단일 요청으로 합친 뒤 로그아웃을 완료한다', async (t) => {
  let logoutCalls = 0;
  const secondLogout = Promise.withResolvers<Response>();
  const alert = t.mock.method(deviceAlert, 'alert', () => {});

  serveBackend(t, (method, path) => {
    if (method === 'POST' && path === '/api/auth/logout') {
      logoutCalls += 1;
      if (logoutCalls === 1) {
        return Response.json({ message: '서버가 일시적으로 응답하지 않습니다.' }, { status: 503 });
      }
      return secondLogout.promise;
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  const confirm = alert.mock.calls[0]?.arguments[2]?.find(({ text }) => text === '로그아웃');
  assert.ok(confirm?.onPress);
  await ui.act(() => { confirm.onPress?.(); });

  assert.ok(await ui.screen.findByText('로그아웃 마무리 중'));
  assert.equal(logoutCalls, 1);

  const retryButton = ui.screen.getByRole('button', { name: '지금 다시 시도' });
  await ui.act(async () => {
    await ui.fireEvent.press(retryButton);
    await ui.fireEvent.press(retryButton);
    await ui.fireEvent.press(retryButton);
  });
  // 동시 재시도 호출이 단일 실행으로 합쳐져야 한다
  assert.equal(logoutCalls, 2);

  await ui.act(async () => {
    secondLogout.resolve(new Response(null, { status: 204 }));
  });
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
});

it('clearLocalSession은 androidPushTargetId를 초기화하고, 호출자 AbortSignal 취소는 시간 초과와 구분한다', async (t) => {
  const logoutBodies: Array<Record<string, unknown> | null> = [];
  serveBackend(t, (method, path, init) => {
    if (method === 'POST' && path === '/api/push/android/targets') {
      return Response.json({
        id: 777,
        platform: 'ANDROID',
        installationId: 'inst-1',
        active: true,
      });
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      logoutBodies.push(init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null);
      return new Response(null, { status: 204 });
    }
    if (method === 'GET' && path === '/api/characters') {
      return new Promise<Response>(() => undefined);
    }
  });

  await api.login({ loginId: 'u1', password: 'p1' });
  await api.registerAndroidPushTarget({ installationId: 'inst-1', nativeToken: 'tok' });
  await api.clearLocalSession();

  await api.login({ loginId: 'u2', password: 'p2' });
  await api.logout();
  const lastLogoutBody = logoutBodies.at(-1);
  assert.equal(lastLogoutBody?.pushTargetId, undefined);

  await api.login({ loginId: 'u2', password: 'p2' });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    api.listCharacters(controller.signal),
    (error: unknown) => error instanceof Error && error.name === 'AbortError' && !/시간이 지났습니다/.test(error.message),
  );
});

it('다른 웹 탭의 로그아웃 브로드캐스트를 받으면 즉시 AUTH_TOKEN_INVALID refresh-failed 이벤트를 발행한다', async (t) => {
  const previousOs = platform.OS;
  const previousBroadcastChannel = globalThis.BroadcastChannel;

  const channels: Array<{ onmessage: ((event: MessageEvent<unknown>) => void) | null; postMessage: (msg: unknown) => void; close: () => void }> = [];
  class FakeBroadcastChannel {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    constructor(_name: string) {
      channels.push(this);
    }
    postMessage(data: unknown) {
      for (const peer of channels) {
        if (peer !== this) peer.onmessage?.({ data } as MessageEvent<unknown>);
      }
    }
    close() {
      this.onmessage = null;
    }
  }

  platform.OS = 'web';
  (globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel = FakeBroadcastChannel;
  t.after(() => {
    platform.OS = previousOs;
    (globalThis as unknown as { BroadcastChannel: unknown }).BroadcastChannel = previousBroadcastChannel;
  });

  const memoryStorage = {
    load: async () => null,
    save: async () => undefined,
    remove: async () => undefined,
  };
  const clientA = new BackendApiClient('https://backend.test', memoryStorage);
  const clientB = new BackendApiClient('https://backend.test', memoryStorage);
  t.after(() => {
    clientA.dispose();
    clientB.dispose();
  });

  const eventsB: Array<{ type: string; code?: string | null; statusCode?: number }> = [];
  clientB.subscribeSessionRefreshEvents((event) => {
    if (event.type === 'refresh-failed') {
      const err = event.error as { code?: string | null; statusCode?: number };
      eventsB.push({ type: event.type, code: err.code, statusCode: err.statusCode });
    } else {
      eventsB.push({ type: event.type });
    }
  });

  // Tab A에서 로컬 세션 정리 -> { type: 'logout' } 브로드캐스트
  await clientA.clearLocalSession();

  assert.deepEqual(eventsB, [{ type: 'refresh-failed', code: 'AUTH_TOKEN_INVALID', statusCode: 401 }]);
});

it('useAuthenticatedBootstrap은 동시 재시도의 오래된 실패를 버리고 onHomeStatusReady 실패를 상태 오류로 오분류하지 않는다', async () => {
  const firstStatus = Promise.withResolvers<HofStatusResponse>();
  const firstCharacters = Promise.withResolvers<void>();
  let statusCalls = 0;
  let characterCalls = 0;
  let latest!: AuthenticatedBootstrap;

  const statusValue = {
    accountId: 1,
    playerName: '부트스트랩 계정',
    funds: 100,
    timeCurrent: 50,
    timeMax: 100,
    work: '',
    auction: '',
    totalCharacterCount: 0,
    synchronizedCharacterCount: 0,
    characterSyncRequired: false,
    observedAt: '2026-12-11T00:00:00Z',
  };

  function Harness() {
    latest = useAuthenticatedBootstrap({
      generation: 1,
      loadStatus: () => {
        statusCalls += 1;
        return statusCalls === 1 ? firstStatus.promise : Promise.resolve(statusValue);
      },
      loadCharacters: () => {
        characterCalls += 1;
        return characterCalls === 1 ? firstCharacters.promise : Promise.resolve();
      },
      onHomeStatusReady: async () => {
        throw new Error('자동 동기화 시작 실패');
      },
      describeError: (error) => String(error),
    });
    return null;
  }

  await ui.render(React.createElement(Harness));
  assert.equal(statusCalls, 1);
  assert.equal(characterCalls, 1);

  // 첫 요청이 아직 진행 중일 때 수동 재시도를 실행해 성공시킨다
  await ui.act(async () => {
    await latest.retryStatus();
    await latest.retryCharacters();
  });
  assert.equal(latest.status.kind, 'ready');
  assert.equal(latest.characters.kind, 'ready');

  // 뒤늦게 첫 요청들이 실패하더라도 최신 ready 상태를 덮어쓰지 않아야 한다
  await ui.act(async () => {
    firstStatus.reject(new Error('늦은 상태 실패'));
    firstCharacters.reject(new Error('늦은 캐릭터 실패'));
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
  assert.equal(latest.status.kind, 'ready');
  assert.equal(latest.characters.kind, 'ready');
});

it('sseClient.web는 credentials 옵션을 반영하고 청크 경계에 걸친 CRLF 이벤트를 정상 파싱한다', async (t) => {
  const encoder = new TextEncoder();
  const chunks = [
    encoder.encode('event: started\r'),
    encoder.encode('\ndata: {"step":1}\r\n\r'),
    encoder.encode('\nevent: completed\r\ndata: {"step":2}\r\n\r\n'),
  ];
  const seenCredentials: Array<RequestCredentials | undefined> = [];
  t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    seenCredentials.push(init?.credentials);
    let index = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks[index++];
        if (next) controller.enqueue(next);
        else controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  });

  const received: Array<{ type: string; data: string | null }> = [];
  const closed = Promise.withResolvers<void>();
  createWebSseConnection(
    'https://backend.test/api/characters/sync-jobs/1/events',
    {
      eventTypes: ['started', 'completed'],
      onMessage: (message) => received.push(message),
      onClose: () => closed.resolve(),
    },
    { credentials: 'omit' },
  );
  await closed.promise;

  assert.deepEqual(seenCredentials, ['omit']);
  assert.deepEqual(received, [
    { type: 'started', data: '{"step":1}' },
    { type: 'completed', data: '{"step":2}' },
  ]);
});

it('RequiredUpdateGate는 비-Android 또는 개발 모드에서 버전 확인 중 화면을 깜빡이지 않고 즉시 자식 화면을 렌더링한다', async (t) => {
  const previousOs = platform.OS;
  const previousEnv = process.env.NODE_ENV;
  platform.OS = 'web';
  process.env.NODE_ENV = 'production';
  t.after(() => {
    platform.OS = previousOs;
    if (previousEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else process.env.NODE_ENV = previousEnv;
  });

  const phases: string[] = [];
  let fetchCalled = false;
  const renderer = await ui.render(
    React.createElement(
      React.Profiler,
      {
        id: 'update-gate',
        onRender: (_id, phase) => {
          phases.push(phase);
        },
      },
      React.createElement(RequiredUpdateGate, {
        api: {
          fetchLatestAndroidRelease: async () => {
            fetchCalled = true;
            throw new Error('should not be called on web');
          },
        },
        children: React.createElement('Text', null, '즉시 렌더된 앱 본문'),
      }),
    ),
  );

  // 첫 커밋(mount)에서 바로 ready여야 하며, 버전 확인 중 -> ready 전환 업데이트가 없어야 한다
  assert.deepEqual(phases, ['mount']);
  assert.ok(renderer.getByText('즉시 렌더된 앱 본문'));
  assert.equal(renderer.queryByText('버전 확인 중'), null);
  assert.equal(fetchCalled, false);
});

async function flushTimers(t: TestContext, ms: number) {
  await ui.act(async () => {
    if (ms > 0) t.mock.timers.tick(ms);
    for (let i = 0; i < 6; i += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  });
}

async function selectManualBattle(user: ReturnType<typeof ui.userEvent.setup>) {
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  await user.press(await ui.screen.findByRole('button', { name: /전투맵/ }));
  await user.press(await ui.screen.findByRole('button', { name: /연습 지역/ }));
  await user.press(await ui.screen.findByRole('button', { name: /시나리오 전장/, disabled: false }));
  await user.press(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
  await user.press(await ui.screen.findByRole('radio', { name: '연습 파티 프리셋 선택' }));
}

async function openAuthenticatedApp() {
  await refreshTokenStorage.save('stored-stability-session');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText('안정화 계정'));
}

function captchaFixture(overrides: Partial<CaptchaChallengeResponse> = {}): CaptchaChallengeResponse {
  return {
    id: 42,
    accountId: 1,
    status: 'READY',
    prompt: '보안문자를 입력해 주세요.',
    imageUrl: '/api/captcha/42/image?version=1',
    sourceUrl: 'https://hof.test/battle',
    preparationVersion: 1,
    createdAt: '2026-12-11T00:00:00Z',
    answeredAt: null,
    ...overrides,
  };
}

function battleFixtures() {
  const map = {
    categoryId: 'battle_map',
    mapCode: '71',
    name: '시나리오 전장',
    groupName: '연습 지역',
    groupOrder: 0,
    mapOrder: 0,
    enabled: true,
    resolved: true,
    recommendedLevel: null,
    availableCount: null,
    attemptCount: null,
    winCount: null,
    cooldownRemainingText: null,
    cooldownRemainingSeconds: null,
    keyMode: 'NOT_REQUIRED',
    keyCount: null,
    requiredTime: null,
    supportsThreeBattles: true,
    iconUrl: null,
    rawHref: '/battle/71',
  } satisfies BattleMapResponse;
  const characters: HofCharacter[] = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1,
    hofCharacterId: String(index + 1),
    name: `모험가 ${index + 1}`,
    job: '전사',
    level: 30,
    patternSlotCount: 1,
    revision: '1',
  }));
  const presets: PartyPresetCatalogResponse = {
    folders: [],
    presets: [{
      id: 1,
      accountId: 1,
      name: '연습 파티',
      displayOrder: 0,
      isPrimary: true,
      folderId: null,
      members: characters.map((character, slotIndex) => ({
        characterId: character.hofCharacterId,
        slotIndex,
        patternSlot: 0,
      })),
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }],
  };
  return { map, characters, presets };
}

const battleSide = {
  hpCurrent: null,
  hpMax: null,
  survivorsAlive: null,
  survivorsMax: null,
  totalDamage: null,
  turnCurrent: null,
  turnMax: null,
};

const battleVictory = {
  outcome: 'VICTORY',
  title: '전투 승리',
  turns: 1,
  funds: 100,
  experience: null,
  loots: [],
  quest: null,
  enemy: battleSide,
  ally: battleSide,
  rawLogUrl: null,
} satisfies BattleResultResponse;

function serveBackend(
  t: TestContext,
  respond?: (method: string, path: string, init?: RequestInit) => Response | Promise<Response | undefined> | undefined,
) {
  const aggregate: TypedAutomationAggregateResponse = {
    entries: [],
    runtime: {
      lifecycle: 'STOPPED',
      stopReason: null,
      nextAttemptAt: null,
      warnings: [],
      lastError: null,
      currentAction: null,
      dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };
  const reads: Record<string, unknown> = {
    '/api/status': {
      accountId: 1,
      playerName: '안정화 계정',
      funds: 500,
      timeCurrent: 80,
      timeMax: 100,
      work: '',
      auction: '',
      totalCharacterCount: 0,
      synchronizedCharacterCount: 0,
      characterSyncRequired: false,
      observedAt: '2026-12-11T00:00:00Z',
    },
    '/api/automation/unified': aggregate,
    '/api/characters': [],
    '/api/characters/sync-jobs/current': null,
    '/api/characters/operation-jobs/current': { job: null },
    '/api/party-presets/catalog': { folders: [], presets: [] },
    '/api/captcha/pass-maintenance': {
      enabled: false,
      authSuspended: false,
      passState: 'UNKNOWN',
      remainingSeconds: null,
      validUntil: null,
      observedAt: null,
      nextRefreshAt: null,
      lastAttemptAt: null,
      lastResult: null,
      manualChallengeId: null,
      lifecycleState: 'DISABLED',
      userActionRequired: false,
    },
  };
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const method = init?.method ?? 'GET';
    const custom = await respond?.(method, path, init);
    if (custom) return custom;
    if (method === 'POST' && (path === '/api/auth/refresh' || path === '/api/auth/login')) {
      return Response.json({
        accessToken: 'stability-access',
        tokenType: 'Bearer',
        refreshToken: 'stability-refresh',
        accessTokenExpiresAt: '2060-01-01T00:00:00Z',
        refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (method === 'POST' && path === '/api/auth/logout') return new Response(null, { status: 204 });
    if (method === 'GET' && Object.hasOwn(reads, path)) return Response.json(reads[path]);
    return new Response(null, { status: 404 });
  });
}
