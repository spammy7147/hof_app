import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type {
  AuctionExhibitResponse,
  AuctionResponse,
  BattleMapResponse,
  BattleResultResponse,
  CardPairResponse,
  ColosseumBattleResponse,
  FishingResponse,
  HofCharacter,
  PantheonDetailResponse,
  PantheonStreetResponse,
  PartyPresetCatalogResponse,
  RaidPubResponse,
  ShopResponse,
} from '../../main/types/api';
import { serveScenarioBackend } from './backendStub';
import { App, TownTabScreen, api, createTownApi, deviceAlert, refreshTokenStorage, resetNativeAppState, ui } from './nativeApp';

afterEach(async () => {
  await resetNativeAppState();
});

it('전송이 취소에 응답하지 않아도 수동 전투 대기와 전역 잠금이 끝난다', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const lateResponse = Promise.withResolvers<Response>();
  const send = t.mock.method(globalThis, 'fetch', (_url: RequestInfo | URL, _init?: RequestInit) => lateResponse.promise);
  const pending: boolean[] = [];
  const unsubscribe = api.subscribeManualActionState((value) => pending.push(value));
  t.after(unsubscribe);

  const input = { categoryId: 'battle_map', mapCode: '1', characterIds: ['1'] };
  let outcome: unknown;
  const battle = api.runBattle(input).catch((error: unknown) => { outcome = error; });
  await assert.rejects(api.runBattle(input), /다른 요청/);
  assert.deepEqual(pending, [false, true]);
  assert.equal(send.mock.callCount(), 1);

  try {
    t.mock.timers.tick(120_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual([...pending], [false, true, false]);
    assert.match(String(outcome), /결과 미확인/);
    assert.equal(send.mock.calls[0]?.arguments[1]?.signal?.aborted, true);
  } finally {
    lateResponse.resolve(Response.json({ outcome: 'WIN' }));
    await battle;
  }
  assert.match(String(outcome), /결과 미확인/);
  assert.equal(send.mock.callCount(), 1);
});

it('캡차 준비·답안·자동 인식 POST는 응답이 없어도 기한에 취소되고 늦은 인증 실패로 재전송되지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const late = Promise.withResolvers<Response>();
  const send = t.mock.method(globalThis, 'fetch', (_url: RequestInfo | URL, _init?: RequestInit) => late.promise);

  const operations = [
    api.prepareCurrentCaptcha(),
    api.submitCaptchaAnswer(17, { answer: 'test', preparationVersion: 1 }),
    api.retryCaptchaAutomatically(17),
  ];
  const expired = operations.map((operation) => assert.rejects(operation, /캡차 요청 확인 시간이 지났습니다/));
  t.mock.timers.tick(30_000);
  await Promise.all(expired);
  assert.equal(send.mock.callCount(), 3);
  assert.ok(send.mock.calls.every(({ arguments: [, init] }) => init?.signal?.aborted));

  late.resolve(new Response(null, { status: 401 }));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(send.mock.callCount(), 3);
});

it('새 로그인 세대로 전환하면 끝나지 않은 요청을 취소하고 늦은 인증 오류의 재전송을 막는다', async (t) => {
  const oldResponse = Promise.withResolvers<Response>();
  const paths: string[] = [];
  let oldSignal: AbortSignal | null | undefined;
  serveBackend(t, (path, init) => {
    paths.push(path);
    if (path === '/api/battles/run') {
      oldSignal = init?.signal;
      return oldResponse.promise;
    }
    if (path === '/api/town/fishing/actions/START') return Response.json({ primaryAction: 'CATCH' });
  });

  const oldBattle = api.runBattle({ categoryId: 'battle_map', mapCode: '1', characterIds: ['1'] });
  const discarded = assert.rejects(oldBattle, /로그인 세션이 변경/);
  await api.clearLocalSession();
  await discarded;
  await api.login({ loginId: 'scenario', password: 'scenario-password' });
  assert.equal(oldSignal?.aborted, true);
  assert.deepEqual(await api.submitTownAction('/api/town/fishing/actions/START', undefined), { primaryAction: 'CATCH' });
  oldResponse.resolve(Response.json({ code: 'AUTH_TOKEN_INVALID' }, { status: 401 }));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(paths, ['/api/battles/run', '/api/auth/login', '/api/town/fishing/actions/START']);
});

it('이전 로그인에서 끝나지 않은 작업은 다시 로그인한 화면에 표시되지 않지만 중복 제출을 막는다', async (t) => {
  const alert = t.mock.method(deviceAlert, 'alert');
  const oldResponse = Promise.withResolvers<Response>();
  const oldOutcome = Promise.withResolvers<unknown>();
  const writes: string[] = [];
  const fishingAction = '/api/town/fishing/actions/START';
  let accountSwitched = false;
  serveBackend(t, (path) => {
    if (path === '/api/auth/logout') return new Response(null, { status: 204 });
    if (path === '/api/auth/login') accountSwitched = true;
    if (path === '/api/status' && accountSwitched) {
      return Response.json({ accountId: 2, playerName: '새 수동 요청 계정', funds: 350, timeCurrent: 60, timeMax: 100 });
    }
    if (path === '/api/characters/patterns/load') {
      writes.push(path);
      return oldResponse.promise;
    }
    if (path === fishingAction) {
      writes.push(path);
      return Response.json({ primaryAction: 'CATCH' });
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await ui.act(() => {
    void api.runManualSequence(async (requests) => {
      await requests.loadSavedPattern(1, '1');
      return requests.loadSavedPattern(1, '2');
    }).then(oldOutcome.resolve, oldOutcome.resolve);
  });
  t.after(async () => {
    oldResponse.resolve(Response.json({}));
    await oldOutcome.promise;
  });
  assert.ok(ui.screen.getByRole('progressbar', { name: '요청 처리 중' }));

  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  const confirm = alert.mock.calls.at(-1)?.arguments[2]?.find((button) => button.text === '로그아웃')?.onPress;
  assert.ok(confirm);
  await ui.act(() => confirm());
  await user.type(await ui.screen.findByPlaceholderText('HOF ID'), 'another-account');
  await user.type(ui.screen.getByPlaceholderText('비밀번호'), 'scenario-password');
  await user.press(ui.screen.getByRole('button', { name: '로그인' }));
  assert.ok(await ui.screen.findByText('새 수동 요청 계정'));
  assert.ok(ui.screen.queryByRole('progressbar', { name: '요청 처리 중' }) == null);
  await assert.rejects(api.submitTownAction(fishingAction, undefined), { name: 'ManualActionBusyError' });
  assert.deepEqual(writes, ['/api/characters/patterns/load']);

  await ui.act(async () => {
    oldResponse.resolve(Response.json({}));
    assert.match(String(await oldOutcome.promise), /로그인 세션이 변경/);
    await api.submitTownAction(fishingAction, undefined);
  });
  assert.deepEqual(writes, ['/api/characters/patterns/load', fishingAction]);
});

it('인증 실패가 확인된 요청은 갱신 후 한 번 재시도하고 확인된 CAPTCHA 오류를 전달한다', async (t) => {
  await refreshTokenStorage.save('stored-manual-session');
  let writes = 0;
  serveBackend(t, (path) => {
    if (path !== '/api/battles/run') return;
    writes += 1;
    return writes === 1
      ? Response.json({ code: 'AUTH_TOKEN_INVALID' }, { status: 401 })
      : Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 확인이 필요합니다.' }, { status: 409 });
  });

  await assert.rejects(api.runBattle({ categoryId: 'battle_map', mapCode: '1', characterIds: ['1'] }), {
    name: 'BackendApiError', code: 'CAPTCHA_REQUIRED', statusCode: 409,
  });
  assert.equal(writes, 2);
});

it('수동 전투가 먼저 끝나도 인증 갱신은 유한하게 끝나고 새로 시도할 수 있다', async (t) => {
  await refreshTokenStorage.save('stored-manual-session');
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const initialBattle = Promise.withResolvers<Response>();
  const staleRefresh = Promise.withResolvers<Response>();
  let battleRequests = 0;
  let refreshRequests = 0;
  let staleSignal: AbortSignal | null | undefined;
  const token = { accessToken: 'fresh-access', refreshToken: 'fresh-refresh' };
  serveBackend(t, (path, init) => {
    if (path === '/api/battles/run') {
      battleRequests += 1;
      if (battleRequests === 1) return initialBattle.promise;
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fresh-access');
      return Response.json(battleVictory);
    }
    if (path === '/api/auth/refresh') {
      refreshRequests += 1;
      if (refreshRequests === 1) {
        staleSignal = init?.signal;
        return staleRefresh.promise;
      }
      return Response.json(token);
    }
  });

  const input = { categoryId: 'battle_map', mapCode: '1', characterIds: ['1'] };
  const expiredBattle = assert.rejects(api.runBattle(input), /로그인 복구 시간이 지났습니다/);
  t.mock.timers.tick(115_000);
  initialBattle.resolve(Response.json({ code: 'AUTH_TOKEN_INVALID' }, { status: 401 }));
  await new Promise<void>((resolve) => setImmediate(resolve));
  const recoveries = [api.restoreSession(), api.restoreSession()];
  let settled = 0;
  const failures = Promise.all(recoveries.map((recovery) =>
    assert.rejects(recovery, /로그인 복구 시간이 지났습니다/).then(() => { settled += 1; })));
  t.mock.timers.tick(5_000);
  await expiredBattle;
  assert.equal(refreshRequests, 1);
  assert.equal(battleRequests, 1);

  t.mock.timers.tick(10_000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(staleSignal?.aborted, true);
  assert.equal(settled, recoveries.length);
  await failures;
  await api.restoreSession();
  staleRefresh.resolve(Response.json({ accessToken: 'late-access', refreshToken: 'late-refresh' }));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(await refreshTokenStorage.load(), 'fresh-refresh');
  assert.equal((await api.runBattle(input)).outcome, 'VICTORY');
  assert.equal(refreshRequests, 2);
  assert.equal(battleRequests, 2);
});

it('전투 요청 전에 확인한 패턴 오류를 일반적인 503과 구분한다', async (t) => {
  let writes = 0;
  serveBackend(t, (path) => {
    if (path !== '/api/battles/run') return;
    const code = ++writes === 1 ? 'BATTLE_PATTERN_PRELOAD_FAILED' : 'HOF_TEMPORARILY_UNAVAILABLE';
    return Response.json({ code, message: '일시적 전투 요청 오류' }, { status: 503 });
  });
  const input = { categoryId: 'battle_map', mapCode: '1', characterIds: ['1'] };
  await assert.rejects(api.runBattle(input), { name: 'BackendApiError', code: 'BATTLE_PATTERN_PRELOAD_FAILED' });
  await assert.rejects(api.runBattle(input), { name: 'ManualResultUnconfirmedError' });
  assert.equal(writes, 2);
});

it('회차가 잘못된 전투 응답을 결과 미확인으로 처리한다', async (t) => {
  const responses = [
    { ...battleVictory, rounds: [null] },
    { ...battleVictory, rounds: 'malformed' },
    { ...battleVictory, rounds: [{ ...battleVictory, ally: null }] },
    { ...battleVictory, rounds: [{ ...battleVictory, outcome: 'UNRECOGNIZED' }] },
    { ...battleVictory, outcome: 'UNKNOWN' },
  ];
  serveBackend(t, (path) => {
    if (path === '/api/battles/run') return Response.json(responses.shift() ?? battleVictory);
  });
  const input = { categoryId: 'battle_map', mapCode: '1', characterIds: ['1'] };
  while (responses.length > 0) {
    await assert.rejects(api.runBattle(input), { name: 'ManualResultUnconfirmedError' });
  }
  assert.equal((await api.runBattle(input)).outcome, 'VICTORY');
});

for (const failure of ['응답 유실', 'UNKNOWN 응답']) {
  it(`구매 ${failure} 후 가게를 다시 열어도 최신 목록을 확인하고 품목을 다시 골라야 구매할 수 있다`, async (t) => {
    const shop = {
      shopId: 'general', stale: false, lastVerifiedAt: null, result: null,
      items: [{ id: 'potion', label: '회복 포션', selectable: true, price: 50, quantity: 2, type: null, detail: null, imageUrl: null }],
    } satisfies ShopResponse;
    const finishPurchase = Promise.withResolvers<void>();
    t.after(() => finishPurchase.resolve());
    let failShopRead = false;
    const writes: unknown[] = [];
    serveBackend(t, async (path, init) => {
      if (path === '/api/town/shops/general') {
        return failShopRead ? new Response(null, { status: 503 }) : Response.json(shop);
      }
      if (path === '/api/town/shops/general/purchase') {
        writes.push(JSON.parse(String(init?.body)));
        if (writes.length === 1) {
          await finishPurchase.promise;
          if (failure === '응답 유실') throw new TypeError('Network request failed');
          return Response.json({ ...shop, result: { status: 'UNKNOWN', messages: [], items: [], refreshRequired: true } });
        }
        return Response.json({ ...shop, result: { status: 'SUCCESS', messages: ['회복 포션 구매 완료'], items: [], refreshRequired: false } });
      }
    });
    const user = ui.userEvent.setup();
    await openAuthenticatedApp();
    await user.press(ui.screen.getByRole('tab', { name: '마을' }));
    await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
    await user.press(await ui.screen.findByRole('checkbox', { name: '회복 포션 선택' }));
    await user.press(ui.screen.getByRole('button', { name: '장바구니 구매' }));

    assert.ok(ui.screen.getByRole('progressbar', { name: '요청 처리 중' }));
    await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
    await user.press(ui.screen.getByRole('tab', { name: '홈' }));
    assert.ok(await ui.screen.findByText('수동 요청 계정'));
    assert.ok(ui.screen.getByRole('progressbar', { name: '요청 처리 중' }));
    await user.press(ui.screen.getByRole('tab', { name: '마을' }));
    await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
    await user.press(await ui.screen.findByRole('checkbox', { name: '회복 포션 선택' }));
    await user.press(ui.screen.getByRole('button', { name: '장바구니 구매' }));
    assert.ok(await ui.screen.findByText(/다른 요청/));
    assert.equal(writes.length, 1);

    await ui.act(() => finishPurchase.resolve());
    assert.ok(await ui.screen.findByText(/결과 미확인/));
    assert.equal(ui.screen.queryByText('요청 처리 중'), null);
    assert.equal(ui.screen.queryByRole('button', { name: '장바구니 구매', disabled: false }), null);
    await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
    await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
    assert.ok(ui.screen.getByText(/결과 미확인/));

    failShopRead = true;
    await user.press(ui.screen.getByRole('button', { name: '시설 상태 다시 확인' }));
    assert.ok(await ui.screen.findByText('최신 시설 상태를 확인하지 못했습니다.'));
    assert.equal(ui.screen.queryByRole('button', { name: '장바구니 구매', disabled: false }), null);
    assert.equal(writes.length, 1);

    failShopRead = false;
    await user.press(ui.screen.getByRole('button', { name: '시설 상태 다시 확인' }));
    const candidate = await ui.screen.findByRole('checkbox', { name: '회복 포션 선택', checked: false });
    assert.ok(ui.screen.getByRole('button', { name: '장바구니 구매', disabled: true }));
    await user.press(candidate);
    await user.press(ui.screen.getByRole('button', { name: '장바구니 구매' }));
    assert.ok(await ui.screen.findByText('회복 포션 구매 완료'));
    assert.deepEqual(writes, [
      { items: [{ itemId: 'potion', quantity: 1 }] },
      { items: [{ itemId: 'potion', quantity: 1 }] },
    ]);
  });
}

it('캡차를 취소하거나 대기 건이 사라지면 수동 전투를 재전송하지 않는다', async (t) => {
  const { map, characters, presets } = battleFixtures();
  const challenge = {
    id: 17, accountId: 1, status: 'READY', prompt: '보안문자를 확인하세요.',
    imageUrl: '/api/captcha/17/image?version=1', sourceUrl: '/battle/71',
    preparationVersion: 1, createdAt: '2026-12-11T00:00:00Z', answeredAt: null,
  };
  const answer = Promise.withResolvers<Response>();
  t.after(() => { answer.resolve(new Response(null, { status: 503 })); });
  let preparations = 0;
  const { writes } = serveBackend(t, (path) => {
    if (path === '/api/battle/categories') return Response.json([{ id: map.categoryId, label: '전투맵', description: '', order: 1, enabled: true }]);
    if (path.endsWith('/maps/catalog') || path.endsWith('/maps/availability')) return Response.json([map]);
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/party-presets/catalog') return Response.json(presets);
    if (path === '/api/battles/run') return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 확인이 필요합니다.' }, { status: 409 });
    if (path === '/api/captcha/pass-maintenance') return Response.json({
      enabled: false, lifecycleState: 'DISABLED', passState: 'REQUIRED', userActionRequired: true,
    });
    if (path === '/api/captcha/current/prepare') {
      preparations += 1;
      if (preparations === 1) return Response.json({ message: '일시적 서버 오류' }, { status: 503 });
      if (preparations === 2) return Response.json(challenge);
      if (preparations === 3) return Response.json({ code: 'RESOURCE_NOT_FOUND', message: '대기 중인 캡차가 없습니다.' }, { status: 404 });
      return Response.json(null);
    }
    if (path === '/api/captcha/17/answer') return answer.promise;
  });
  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  await user.press(await ui.screen.findByRole('button', { name: /전투맵/ }));
  await user.press(await ui.screen.findByRole('button', { name: /연습 지역/ }));
  await user.press(await ui.screen.findByRole('button', { name: /시나리오 전장/, disabled: false }));
  await user.press(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
  await user.press(await ui.screen.findByRole('radio', { name: '연습 파티 프리셋 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));

  assert.ok(await ui.screen.findByText('캡차를 확인하지 못했습니다.'));
  assert.equal(ui.screen.queryByText('대기 중인 캡차가 없습니다.'), null);
  await user.press(ui.screen.getByRole('button', { name: '다시 확인' }));
  assert.ok(await ui.screen.findByLabelText('보안문자 이미지'));
  await user.type(ui.screen.getByLabelText('보안문자 입력'), 'test');
  await user.press(ui.screen.getByRole('button', { name: '제출' }));
  assert.ok(ui.screen.getByRole('button', { name: '새로고침', disabled: true }));
  assert.ok(ui.screen.getByRole('button', { name: '자동 인식 다시 시도', disabled: true }));
  await user.press(ui.screen.getByRole('button', { name: '전투 취소' }));

  assert.ok(await ui.screen.findByText('수동 전투를 취소했습니다.'));
  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  assert.ok(await ui.screen.findByText('수동 요청 계정'));
  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '직접 인증', disabled: false }));
  assert.equal(preparations, 2);
  assert.equal(ui.screen.queryByText('대기 중인 캡차가 없습니다.'), null);
  await ui.act(async () => { answer.resolve(Response.json({ ...challenge, status: 'SOLVED' })); });
  assert.ok(await ui.screen.findByText('대기 중인 캡차가 없습니다.'));
  await ui.fireEvent(ui.screen.getByLabelText('캡차 입력'), 'requestClose');
  assert.equal(ui.screen.queryByLabelText('캡차 입력'), null);
  await user.press(ui.screen.getByRole('button', { name: '홈으로 돌아가기' }));
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  await user.press(await ui.screen.findByRole('button', { name: '1회 전투', disabled: false }));
  assert.ok(await ui.screen.findByText('대기 중인 캡차가 없습니다. 수동 전투를 다시 시작해 주세요.'));
  assert.ok(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  assert.deepEqual(writes.filter(({ path }) => path.startsWith('/api/captcha') || path === '/api/battles/run').map(({ path }) => path), [
    '/api/battles/run', '/api/captcha/current/prepare', '/api/captcha/current/prepare', '/api/captcha/17/answer', '/api/captcha/current/prepare',
    '/api/battles/run', '/api/captcha/current/prepare',
  ]);
  assert.equal(ui.screen.queryByLabelText('캡차 입력'), null);
});

it('홈을 확인하는 동안 끝난 수동 전투 결과와 맵 선택이 전투 탭에 남는다', async (t) => {
  const { map, characters, presets } = battleFixtures();
  const run = Promise.withResolvers<Response>();
  t.after(() => { run.resolve(Response.json(battleVictory)); });
  serveBackend(t, (path) => {
    if (path === '/api/battle/categories') return Response.json([{ id: map.categoryId, label: '전투맵', description: '', order: 1, enabled: true }]);
    if (path.endsWith('/maps/catalog') || path.endsWith('/maps/availability')) return Response.json([map]);
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/party-presets/catalog') return Response.json(presets);
    if (path === '/api/battles/run') return run.promise;
  });
  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(await ui.screen.findByRole('button', { name: '수동 전투' }));
  await user.press(await ui.screen.findByRole('button', { name: /전투맵/ }));
  await user.press(await ui.screen.findByRole('button', { name: /연습 지역/ }));
  await user.press(await ui.screen.findByRole('button', { name: /시나리오 전장/, disabled: false }));
  await user.press(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
  await user.press(await ui.screen.findByRole('radio', { name: '연습 파티 프리셋 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  assert.ok(ui.screen.getByRole('button', { name: '1회 전투', busy: true }));
  assert.ok(ui.screen.getByRole('button', { name: '3회 전투', busy: false, disabled: true }));

  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  assert.equal(ui.screen.queryByRole('button', { name: '1회 전투' }), null);
  await ui.act(async () => { run.resolve(Response.json(battleVictory)); });
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  assert.ok(await ui.screen.findByText('전투 승리'));
  assert.ok(await ui.screen.findByRole('button', { name: '1회 전투', disabled: false }));
  await user.press(ui.screen.getByRole('button', { name: /시나리오 전장/, expanded: true }));
  assert.equal(ui.screen.queryByRole('button', { name: '1회 전투' }), null);
  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  await user.press(await ui.screen.findByRole('button', { name: '최근 수동 전투 시나리오 전장 열기' }));
  assert.ok(await ui.screen.findByText('전투 승리'));
  await user.press(ui.screen.getByRole('button', { name: '최근 전투 시나리오 전장 선택' }));
  assert.ok(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
});

it('마을에서 선택한 전투 대상이 사라지면 목록을 다시 확인해 열 수 있다', async (t) => {
  const map = { ...battleFixtures().map, categoryId: 'raid' };
  let available = false;
  const raid: RaidPubResponse = {
    raids: [{
      id: 'raid-1', name: '시나리오 레이드', playable: true, difficulty: null, maxPartySize: null,
      rewardDamage: null, status: 'READY', statusText: null, waitSeconds: null, applicants: [],
      joined: true, actions: [], battleTarget: { categoryId: 'raid', mapCode: map.mapCode, cooldownRemainingSeconds: null },
    }],
    applied: false, applyWait: false, applyWaitSeconds: null, myStatus: null, globalActions: [], result: null,
  };
  serveBackend(t, (path) => {
    if (path === '/api/town/raid') return Response.json(raid);
    if (path === '/api/battle/categories') return Response.json([{ id: 'raid', label: '레이드', description: '', order: 1, enabled: true }]);
    if (path.endsWith('/maps/catalog')) return Response.json([map]);
    if (path.endsWith('/maps/availability')) return Response.json(available ? [map] : []);
  });
  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '전투 정보실 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: 'RAID 전투 화면 열기' }));

  assert.ok(await ui.screen.findByText('최신 맵 목록에서 전투 대상을 찾을 수 없습니다.'));
  available = true;
  await user.press(ui.screen.getByRole('button', { name: '다시 확인' }));
  assert.ok(await ui.screen.findByRole('button', { name: /시나리오 전장/, expanded: true, disabled: false }));
  assert.equal(ui.screen.queryByText('최신 맵 목록에서 전투 대상을 찾을 수 없습니다.'), null);
});

it('전투 제한 시간이 지나면 새로 선택하기 전까지 실행할 수 없고 늦은 응답은 다음 전투를 바꾸지 않는다', async (t) => {
  const { map, characters, presets, fishing } = battleFixtures();
  const requests = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
  let writes = 0;
  let cannotRead = false;
  let nextAvailability: Promise<Response> | null = null;
  let fishingAvailability: BattleMapResponse[] = [map];
  let currentFishing = fishing;
  serveBackend(t, (path) => {
    if (path === '/api/battle/categories') return Response.json([{ id: 'battle_map', label: '전투맵', description: '', order: 1, enabled: true }]);
    if (path.endsWith('/maps/catalog')) return Response.json([map]);
    if (path.endsWith('/maps/availability')) return nextAvailability
      ?? (cannotRead ? new Response(null, { status: 503 }) : Response.json(fishingAvailability));
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/town/fishing') return Response.json(currentFishing);
    if (path === '/api/party-presets/catalog') return Response.json(presets);
    if (path === '/api/battles/run') {
      const request = requests[writes++];
      assert.ok(request);
      return request.promise;
    }
  });
  const user = ui.userEvent.setup();
  const selectBattle = async () => {
    await user.press(await ui.screen.findByRole('button', { name: /연습 지역/ }));
    await user.press(await ui.screen.findByRole('button', { name: /시나리오 전장/, disabled: false }));
    await user.press(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
    await user.press(await ui.screen.findByRole('radio', { name: '연습 파티 프리셋 선택' }));
  };
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  await user.press(await ui.screen.findByRole('button', { name: /전투맵/ }));
  await selectBattle();
  const submit = ui.screen.getByRole('button', { name: '1회 전투', disabled: false });
  let expire: (() => void) | undefined;
  const setNativeTimeout = globalThis.setTimeout;
  const clock = t.mock.method(globalThis, 'setTimeout', (callback: () => void, delay?: number) => {
    if (delay !== 120_000) return setNativeTimeout(callback, delay);
    expire = callback;
    return setNativeTimeout(() => undefined, 0);
  });
  await user.press(submit);
  assert.ok(ui.screen.getByText('요청 처리 중'));
  await ui.act(() => { assert.ok(expire); expire(); });
  clock.mock.restore();

  assert.ok(ui.screen.getByText(/결과 미확인/));
  assert.ok(ui.screen.queryByText('요청 처리 중') == null);
  assert.ok(ui.screen.queryByRole('button', { name: '1회 전투', disabled: false }) == null);
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  assert.ok(await ui.screen.findByText(/결과 미확인/));
  assert.ok(ui.screen.queryByRole('button', { name: '전투 파티 프리셋 선택' }) == null);
  cannotRead = true;
  await user.press(ui.screen.getByRole('button', { name: '낚시 전투 상태 다시 확인' }));
  assert.ok(await ui.screen.findByText('최신 낚시 전투 상태를 확인하지 못했습니다.'));
  assert.ok(ui.screen.queryByRole('button', { name: '전투 파티 프리셋 선택' }) == null);
  assert.equal(writes, 1);
  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  assert.ok(ui.screen.getByText(/결과 미확인/));

  await user.press(ui.screen.getByRole('button', { name: '전투 가능 상태 다시 확인' }));
  assert.ok(ui.screen.getByText(/결과 미확인/));
  assert.ok(ui.screen.queryByRole('button', { name: '1회 전투', disabled: false }) == null);
  assert.equal(writes, 1);

  cannotRead = false;
  const departedCheck = Promise.withResolvers<Response>();
  nextAvailability = departedCheck.promise;
  await user.press(ui.screen.getByRole('button', { name: '전투 가능 상태 다시 확인' }));
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  nextAvailability = null;
  await ui.act(async () => { departedCheck.resolve(Response.json([map])); });
  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  assert.ok(await ui.screen.findByText(/결과 미확인/));

  const unavailable = [[{ ...map, enabled: false }], [], [{ ...map, resolved: false }]];
  for (const current of unavailable) {
    fishingAvailability = current;
    await user.press(ui.screen.getByRole('button', { name: '낚시 전투 상태 다시 확인' }));
    assert.ok(await ui.screen.findByText('현재 이 낚시 전투를 실행할 수 없습니다.'));
    assert.equal(ui.screen.queryByRole('button', { name: '전투 파티 프리셋 선택' }), null);
  }
  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  assert.ok(await ui.screen.findByText('현재 이 낚시 전투를 실행할 수 없습니다.'));
  assert.equal(writes, 1);

  currentFishing = { ...fishing, battleTarget: { categoryId: map.categoryId, mapCode: '72', name: '새로 출현한 전장' } };
  await user.press(ui.screen.getByRole('button', { name: '낚시 전투 상태 다시 확인' }));
  assert.ok(await ui.screen.findByText('새로 출현한 전장'));
  assert.ok(ui.screen.getByRole('button', { name: '전투 파티 프리셋 선택' }));
  assert.equal(ui.screen.queryByRole('button', { name: '낚시 전투 상태 다시 확인' }), null);
  currentFishing = fishing;
  await user.press(ui.screen.getByRole('button', { name: '낚시 상태 새로고침' }));
  assert.ok(await ui.screen.findByText('현재 이 낚시 전투를 실행할 수 없습니다.'));

  fishingAvailability = [map];
  await user.press(ui.screen.getByRole('button', { name: '낚시 전투 상태 다시 확인' }));
  assert.ok(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
  assert.equal(ui.screen.queryByRole('button', { name: '1회 전투', disabled: false }), null);
  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  await user.press(ui.screen.getByRole('tab', { name: '전투' }));
  await selectBattle();
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  const result = battleVictory;
  await ui.act(() => { requests[0].resolve(Response.json({ ...result, funds: 999 })); });
  assert.ok(ui.screen.getByText('요청 처리 중'));
  assert.ok(ui.screen.queryByText(/Funds \$999/) == null);
  await ui.act(() => { requests[1].resolve(Response.json(result)); });
  assert.ok(await ui.screen.findByText('승리'));
  assert.ok(ui.screen.queryByText('요청 처리 중') == null);
  assert.equal(writes, 2);
});

it('낚시 행동이 출현시킨 전투는 시설 조회 실패 후에도 같은 전투 상태를 다시 확인할 수 있다', async (t) => {
  const { map, characters, presets, fishing } = battleFixtures();
  const beforeBattle: FishingResponse = {
    ...fishing, primaryAction: 'START', availableActions: ['START'], blockedByBattle: false, battleTarget: null,
  };
  let fishingActions = 0;
  let battleRequests = 0;
  let availabilityReads = 0;
  let failFishingRead = false;
  serveBackend(t, (path) => {
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/party-presets/catalog') return Response.json(presets);
    if (path === '/api/town/fishing') {
      if (failFishingRead) return new Response(null, { status: 503 });
      return Response.json(fishingActions === 0 ? beforeBattle : fishing);
    }
    if (path === '/api/town/fishing/actions/START') {
      fishingActions += 1;
      return Response.json(fishing);
    }
    if (path === '/api/battles/run') {
      battleRequests += 1;
      return new Response(null, { status: 503 });
    }
    if (path.endsWith('/maps/availability')) {
      availabilityReads += 1;
      return Response.json([map]);
    }
  });

  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '낚시를 시작한다' }));
  await user.press(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
  await user.press(await ui.screen.findByRole('radio', { name: '연습 파티 프리셋 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  const retry = await ui.screen.findByRole('button', { name: '낚시 전투 상태 다시 확인' });

  failFishingRead = true;
  await user.press(retry);
  assert.ok(await ui.screen.findByText('최신 낚시 전투 상태를 확인하지 못했습니다.'));
  assert.equal(availabilityReads, 0);
  failFishingRead = false;
  await user.press(ui.screen.getByRole('button', { name: '낚시 전투 상태 다시 확인' }));
  assert.ok(await ui.screen.findByRole('button', { name: '전투 파티 프리셋 선택' }));
  assert.equal(availabilityReads, 1);
  assert.equal(fishingActions, 1);
  assert.equal(battleRequests, 1);
});

it('낚시 옥션 출품 준비 콜로세움 정상 응답은 UNKNOWN 잠금을 일으키지 않고 결과를 표시한다', async (t) => {
  const { fishing } = battleFixtures();
  const idleFishing: FishingResponse = {
    ...fishing,
    blockedByBattle: false,
    battleTarget: null,
    primaryAction: 'START',
    availableActions: ['START'],
    waterStatus: '수면이 잔잔하다.',
    battleObservationComplete: true,
  };
  const startedFishing: FishingResponse = {
    ...idleFishing,
    remainingCasts: 1,
    primaryAction: 'CATCH',
    availableActions: ['CATCH', 'STATUS', 'FILTER'],
    lastOutcome: 'STARTED',
    waterStatus: '물고기 그림자가 움직인다.',
    result: { status: 'SUCCESS', messages: ['물고기 그림자가 움직인다.'], items: [], refreshRequired: false },
  };
  const auction: AuctionResponse = {
    listings: [],
    actions: ['EXHIBIT'],
    capabilities: { bidActionId: null, exhibitEntryActionId: 'open-exhibit', claimItemActionId: null, claimFundsActionId: null },
    result: null,
  };
  const exhibit: AuctionExhibitResponse = {
    items: [{
      rowKey: 'item:1', candidateId: 'item-1', actionId: 'put-1', listingId: null, name: '강철 방패',
      type: 'armor', quantity: 2, totalPrice: 0, unitPrice: 0, action: 'EXHIBIT', kind: 'CURRENT',
    }],
    durations: [{ value: '24', label: '24시간' }],
    entryActionId: 'open-exhibit',
    actionId: 'put-1',
    result: null,
  };
  const fighters = Array.from({ length: 5 }, (_, i) => ({
    id: `fighter-${i + 1}`, characterId: String(i + 1), label: `기사${i + 1}`, detail: null, imageUrl: null, selected: true,
  }));
  const colosseum: ColosseumBattleResponse = {
    fighters,
    selectedTeam: fighters.map((f) => f.id),
    minTeamSize: 5,
    maxTeamSize: 5,
    topRankings: [],
    nearRankings: [],
    teamSaveAvailable: true,
    challengeAvailable: true,
    challengeNotice: null,
    battleResult: null,
    result: null,
  };
  const challenged: ColosseumBattleResponse = {
    ...colosseum,
    battleResult: {
      turns: 3, winner: '아군', summary: '아군 팀은 승리했다!', teams: [], reward: 'Order of Gladiator 5개', detailUrl: null,
    },
    result: { status: 'SUCCESS', messages: ['아군 팀은 승리했다!'], items: [], refreshRequired: false },
  };
  serveBackend(t, (path) => {
    if (path === '/api/town/fishing') return Response.json(idleFishing);
    if (path === '/api/town/fishing/actions/START') return Response.json(startedFishing);
    if (path === '/api/town/auction') return Response.json(auction);
    if (path === '/api/town/auction/exhibit/open') return Response.json(exhibit);
    if (path === '/api/town/pvp/colosseum') return Response.json(colosseum);
    if (path === '/api/town/pvp/colosseum/challenge') return Response.json(challenged);
  });

  await api.login({ loginId: 'town-ok', password: 'scenario-password' });
  const townApi = createTownApi(api);
  t.after(() => townApi.dispose());
  const user = ui.userEvent.setup();
  await ui.render(React.createElement(TownTabScreen, { townApi }));

  await user.press(ui.screen.getByRole('button', { name: '낚시터 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '낚시를 시작한다' }));
  assert.ok(await ui.screen.findByRole('button', { name: '낚는다' }));
  assert.equal(ui.screen.queryByText(/결과 미확인/), null);

  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  await user.press(ui.screen.getByRole('button', { name: '옥션 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '출품 준비' }));
  assert.ok(await ui.screen.findByText('강철 방패'));
  assert.equal(ui.screen.queryByText(/결과 미확인/), null);

  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  await user.press(ui.screen.getByRole('button', { name: '콜로세움 전투 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: 'Challenge' }));
  assert.ok((await ui.screen.findAllByText('아군 팀은 승리했다!')).length >= 1);
  assert.ok(ui.screen.getByText('Order of Gladiator 5개'));
  assert.equal(ui.screen.queryByText(/결과 미확인/), null);
});

it('일반상점은 조회 구매 복구 경로에서 CAPTCHA_REQUIRED를 받으면 resolveCaptcha를 호출하고 재시도한다', async (t) => {
  const shop: ShopResponse = {
    shopId: 'general', stale: false, lastVerifiedAt: null, result: null,
    items: [{ id: 'potion', label: '회복 포션', selectable: true, price: 50, quantity: 2, type: null, detail: null, imageUrl: null }],
  };
  let loadCalls = 0;
  let purchaseCalls = 0;
  let captchaCalls = 0;
  const purchaseCaptchaGate = Promise.withResolvers<void>();
  t.after(() => purchaseCaptchaGate.resolve());
  const resolveCaptcha = async () => {
    captchaCalls += 1;
    if (captchaCalls === 2) await purchaseCaptchaGate.promise;
  };

  serveBackend(t, (path) => {
    if (path === '/api/town/shops/general') {
      loadCalls += 1;
      if (loadCalls === 1 || loadCalls === 3) {
        return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 확인이 필요합니다.' }, { status: 409 });
      }
      return Response.json(shop);
    }
    if (path === '/api/town/shops/general/purchase') {
      purchaseCalls += 1;
      if (purchaseCalls === 1) {
        return Response.json({ code: 'CAPTCHA_REQUIRED', message: '캡차 확인이 필요합니다.' }, { status: 409 });
      }
      if (purchaseCalls === 2) {
        return Response.json({ ...shop, result: { status: 'SUCCESS', messages: ['회복 포션 구입 완료'], items: [], refreshRequired: false } });
      }
      return Response.json({ ...shop, result: { status: 'UNKNOWN', messages: [], items: [], refreshRequired: true } });
    }
  });

  await api.login({ loginId: 'shop-captcha', password: 'scenario-password' });
  const townApi = createTownApi(api);
  t.after(() => townApi.dispose());
  const user = ui.userEvent.setup();
  await ui.render(React.createElement(TownTabScreen, { townApi, resolveCaptcha }));

  await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(await ui.screen.findByRole('checkbox', { name: '회복 포션 선택' }));
  assert.equal(captchaCalls, 1);

  await user.press(ui.screen.getByRole('button', { name: '장바구니 구매' }));
  assert.ok(await ui.screen.findByText('HOF 인증을 기다리는 중...'));
  assert.equal(captchaCalls, 2);
  await ui.act(() => purchaseCaptchaGate.resolve());
  assert.ok(await ui.screen.findByText('회복 포션 구입 완료'));

  await user.press(await ui.screen.findByRole('checkbox', { name: '회복 포션 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '장바구니 구매' }));
  assert.ok(await ui.screen.findByText(/결과 미확인/));

  await user.press(ui.screen.getByRole('button', { name: '시설 상태 다시 확인' }));
  assert.ok(await ui.screen.findByRole('checkbox', { name: '회복 포션 선택' }));
  assert.equal(captchaCalls, 3);
});

it('신전 미확인 복구는 카탈로그가 아니라 실제 신전 상세를 재조회하고 notifyRecovery 구독 오류를 격리한다', async (t) => {
  const street: PantheonStreetResponse = {
    shrines: [{ id: 'marduk', name: '마르둑 신전', alias: null, color: null, imageUrl: null, actions: [] }],
  };
  const detail: PantheonDetailResponse = {
    complete: true, shrineId: 'marduk', name: '마르둑 신전', alias: null, description: '질서의 신전',
    imageUrl: null, deity: '마르둑', alignment: 'Law', domains: ['질서'], relation: '우호', currentJob: null,
    actions: [{ id: 'a'.repeat(32), type: 'DONATE_FIXED', label: '기부한다 (100 Funds)', costFunds: 100, fundsPercent: null, itemName: null, itemQuantity: null }],
    result: null,
  };
  const requestedPaths: string[] = [];
  serveBackend(t, (path) => {
    requestedPaths.push(path);
    if (path === '/api/town/pantheon') return Response.json(street);
    if (path === '/api/town/pantheon/marduk') return Response.json(detail);
    if (path === '/api/town/pantheon/marduk/actions') {
      return Response.json({ ...detail, result: { status: 'UNKNOWN', messages: [], items: [], refreshRequired: true } });
    }
  });

  await api.login({ loginId: 'pantheon-recovery', password: 'scenario-password' });
  const townApi = createTownApi(api);
  t.after(() => townApi.dispose());
  let secondListenerCalls = 0;
  townApi.subscribeRecovery(() => { throw new Error('broken recovery listener'); });
  townApi.subscribeRecovery(() => { secondListenerCalls += 1; });

  const user = ui.userEvent.setup();
  await ui.render(React.createElement(TownTabScreen, { townApi }));
  await user.press(ui.screen.getByRole('button', { name: '신전 거리 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '마르둑 신전 상세' }));
  await user.press(await ui.screen.findByRole('button', { name: /마르둑 신전 정액 기부/ }));
  await user.press(ui.screen.getByRole('button', { name: '정액 기부' }));

  assert.ok(await ui.screen.findByText(/결과 미확인/));
  assert.ok(secondListenerCalls >= 1);

  requestedPaths.length = 0;
  await user.press(ui.screen.getByRole('button', { name: '시설 상태 다시 확인' }));
  assert.ok(await ui.screen.findByRole('button', { name: '마르둑 신전 상세' }));
  assert.ok(requestedPaths.includes('/api/town/pantheon/marduk'), `expected detail path in ${JSON.stringify(requestedPaths)}`);
});

it('카드 강화 옵션은 조회 기한과 화면 경계에서 취소되고 다른 시설 읽기와 독립적이다', async (t) => {
  const base = { id: 'base-1', label: '불꽃 카드', selectable: true, owned: 2, rarity: '★', restrictions: [], detail: null, cost: 100 };
  const initial: CardPairResponse = {
    optionsRequired: true,
    selectionSlots: [{ id: 'base', label: '베이스 카드' }, { id: 'material', label: '추가 카드' }],
    baseCards: [base, { ...base, id: 'base-2', label: '얼음 카드' }],
    materialCards: [],
    minQuantity: 1,
    maxQuantity: 1,
    selectedBaseCandidateId: null,
    history: [],
    result: null,
  };
  const unrelatedRead = Promise.withResolvers<Response>();
  t.after(() => unrelatedRead.resolve(Response.json({ items: [], generatedAt: '2026-12-11T00:00:00Z' })));
  let unrelatedSignal: AbortSignal | null | undefined;
  const optionSignals: AbortSignal[] = [];

  serveBackend(t, (path, init) => {
    if (path === '/api/town/cards/upgrade') return Response.json(initial);
    if (path === '/api/town/cards/upgrade/options') {
      const signal = init?.signal;
      assert.ok(signal);
      optionSignals.push(signal);
      return new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    }
    if (path === '/api/town/auction-market') {
      unrelatedSignal = init?.signal;
      return unrelatedRead.promise;
    }
  });

  await api.login({ loginId: 'card-options', password: 'scenario-password' });
  const townApi = createTownApi(api);
  t.after(() => townApi.dispose());
  const user = ui.userEvent.setup();
  await ui.render(React.createElement(TownTabScreen, { townApi }));

  await user.press(ui.screen.getByRole('button', { name: '카드 강화 열기' }));
  const baseRadio = await ui.screen.findByRole('radio', { name: '베이스 카드 불꽃 카드 선택' });

  const inFlightRead = townApi.load('/api/town/auction-market');
  let expire: (() => void) | undefined;
  const setNativeTimeout = globalThis.setTimeout;
  const clock = t.mock.method(globalThis, 'setTimeout', (callback: () => void, delay?: number) => {
    if (delay !== 15_000) return setNativeTimeout(callback, delay);
    expire = callback;
    return setNativeTimeout(() => undefined, 0);
  });
  await user.press(baseRadio);
  await ui.act(() => { assert.ok(expire); expire(); });
  clock.mock.restore();
  assert.equal(optionSignals[0]?.aborted, true);
  assert.ok(ui.screen.getByText('조회 시간이 지났습니다. 다시 확인해 주세요.'));
  await user.press(ui.screen.getByRole('button', { name: '추가 카드 다시 불러오기' }));
  await user.press(ui.screen.getByRole('radio', { name: '베이스 카드 얼음 카드 선택' }));
  assert.equal(optionSignals[1]?.aborted, true);
  assert.equal(optionSignals[2]?.aborted, false);
  await user.press(ui.screen.getByRole('button', { name: '새로고침' }));
  assert.equal(optionSignals[2]?.aborted, true);
  await user.press(await ui.screen.findByRole('radio', { name: '베이스 카드 불꽃 카드 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '마을 메뉴 목록으로' }));
  assert.equal(optionSignals[3]?.aborted, true);
  assert.equal(unrelatedSignal?.aborted, false);
  assert.ok(!ui.screen.queryByText(/결과 미확인/));
  unrelatedRead.resolve(Response.json({ items: [], generatedAt: '2026-12-11T00:00:00Z' }));
  await inFlightRead;
});

function battleFixtures() {
  const map = {
    categoryId: 'battle_map', mapCode: '71', name: '시나리오 전장', groupName: '연습 지역', groupOrder: 0, mapOrder: 0,
    enabled: true, resolved: true, recommendedLevel: null, availableCount: null, attemptCount: null, winCount: null,
    cooldownRemainingText: null, cooldownRemainingSeconds: null, keyMode: 'NOT_REQUIRED', keyCount: null,
    requiredTime: null, supportsThreeBattles: true, iconUrl: null, rawHref: '/battle/71',
  } satisfies BattleMapResponse;
  const characters: HofCharacter[] = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1, hofCharacterId: String(index + 1), name: `모험가 ${index + 1}`, job: '전사', level: 30,
    patternSlotCount: 1, revision: '1',
  }));
  const presets: PartyPresetCatalogResponse = {
    folders: [], presets: [{ id: 1, accountId: 1, name: '연습 파티', displayOrder: 0, isPrimary: true, folderId: null,
      members: characters.map((character, slotIndex) => ({ characterId: character.hofCharacterId, slotIndex, patternSlot: 0 })),
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }],
  };
  const fishing: FishingResponse = {
    notice: null, remainingCasts: 2, waterStatus: null, baitCount: null, shiningBaitCount: null, combo: null,
    escapeSeconds: null, locationName: '시나리오 낚시터', primaryAction: 'NONE', availableActions: [], lastOutcome: null,
    blockedByBattle: true, battleTarget: { categoryId: map.categoryId, mapCode: map.mapCode, name: map.name }, catches: [], result: null,
  };
  return { map, characters, presets, fishing };
}

const battleSide = { hpCurrent: null, hpMax: null, survivorsAlive: null, survivorsMax: null, totalDamage: null, turnCurrent: null, turnMax: null };
const battleVictory = {
  outcome: 'VICTORY', title: '전투 승리', turns: 1, funds: 100, experience: null, loots: [], quest: null,
  enemy: battleSide, ally: battleSide, rawLogUrl: null,
} satisfies BattleResultResponse;

async function openAuthenticatedApp() {
  await refreshTokenStorage.save('stored-manual-session');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText('수동 요청 계정'));
}

function serveBackend(t: TestContext, respond: (path: string, init?: RequestInit) => Response | Promise<Response | undefined> | undefined) {
  return serveScenarioBackend(t, {
    accessToken: 'manual-access',
    refreshToken: 'manual-refresh',
    requireAuth: false,
    reads: {
      '/api/status': {
        accountId: 1, playerName: '수동 요청 계정', funds: 500, timeCurrent: 80, timeMax: 100, work: '', auction: '',
        totalCharacterCount: 0, synchronizedCharacterCount: 0, characterSyncRequired: false, observedAt: '2026-09-04T00:00:00Z',
      },
    },
    respond: ({ path, init }) => respond(path, init),
  });
}
