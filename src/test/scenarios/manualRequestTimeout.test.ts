import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { BattleMapResponse, BattleResultResponse, FishingResponse, HofCharacter, PartyPresetCatalogResponse, ShopResponse } from '../../main/types/api';
import { App, api, refreshTokenStorage, ui } from './nativeApp';

afterEach(async () => {
  await ui.cleanup();
  await api.clearLocalSession();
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
  assert.deepEqual(paths, ['/api/battles/run', '/api/town/fishing/actions/START']);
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

it('구매 응답이 유실되면 가게를 다시 열어도 최신 목록을 확인하고 품목을 다시 골라야 구매할 수 있다', async (t) => {
  const shop = {
    shopId: 'general', stale: false, lastVerifiedAt: null, result: null,
    items: [{ id: 'potion', label: '회복 포션', selectable: true, price: 50, quantity: 2, type: null, detail: null, imageUrl: null }],
  } satisfies ShopResponse;
  let failShopRead = false;
  const writes: unknown[] = [];
  serveBackend(t, (path, init) => {
    if (path === '/api/town/shops/general') {
      return failShopRead ? new Response(null, { status: 503 }) : Response.json(shop);
    }
    if (path === '/api/town/shops/general/purchase') {
      writes.push(JSON.parse(String(init?.body)));
      if (writes.length === 1) throw new TypeError('Network request failed');
      return Response.json({ ...shop, result: { status: 'SUCCESS', messages: ['회복 포션 구매 완료'], items: [], refreshRequired: false } });
    }
  });
  const user = ui.userEvent.setup();
  await openAuthenticatedApp();
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(await ui.screen.findByRole('checkbox', { name: '회복 포션 선택' }));
  await user.press(ui.screen.getByRole('button', { name: '장바구니 구매' }));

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

it('전투 제한 시간이 지나면 새로 선택하기 전까지 실행할 수 없고 늦은 응답은 다음 전투를 바꾸지 않는다', async (t) => {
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
  const requests = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
  const fishing = {
    notice: null, remainingCasts: 2, waterStatus: null, baitCount: null, shiningBaitCount: null, combo: null,
    escapeSeconds: null, locationName: '시나리오 낚시터', primaryAction: 'NONE', availableActions: [], lastOutcome: null,
    blockedByBattle: true, battleTarget: { categoryId: map.categoryId, mapCode: map.mapCode, name: map.name }, catches: [], result: null,
  } satisfies FishingResponse;
  let writes = 0;
  let cannotRead = false;
  serveBackend(t, (path) => {
    if (path === '/api/battle/categories') return Response.json([{ id: 'battle_map', label: '전투맵', description: '', order: 1, enabled: true }]);
    if (path.endsWith('/maps/catalog')) return Response.json([map]);
    if (path.endsWith('/maps/availability')) return cannotRead ? new Response(null, { status: 503 }) : Response.json([map]);
    if (path === '/api/characters') return Response.json(characters);
    if (path === '/api/town/fishing') return Response.json(fishing);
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
  await user.press(await ui.screen.findByRole('button', { name: /전투맵/ }));
  assert.ok(ui.screen.getByText(/결과 미확인/));

  await user.press(ui.screen.getByRole('button', { name: '전투 가능 상태 다시 확인' }));
  assert.ok(ui.screen.getByText(/결과 미확인/));
  assert.ok(ui.screen.queryByRole('button', { name: '1회 전투', disabled: false }) == null);
  assert.equal(writes, 1);

  cannotRead = false;
  await user.press(ui.screen.getByRole('button', { name: '전투 가능 상태 다시 확인' }));
  await selectBattle();
  await user.press(ui.screen.getByRole('button', { name: '1회 전투', disabled: false }));
  const side = { hpCurrent: null, hpMax: null, survivorsAlive: null, survivorsMax: null, totalDamage: null, turnCurrent: null, turnMax: null };
  const result = { outcome: 'VICTORY', title: '전투 승리', turns: 1, funds: 100, experience: null, loots: [], quest: null, enemy: side, ally: side, rawLogUrl: null } satisfies BattleResultResponse;
  await ui.act(() => { requests[0].resolve(Response.json({ ...result, funds: 999 })); });
  assert.ok(ui.screen.getByText('요청 처리 중'));
  assert.ok(ui.screen.queryByText(/Funds 999/) == null);
  await ui.act(() => { requests[1].resolve(Response.json(result)); });
  assert.ok(await ui.screen.findByText('승리'));
  assert.ok(ui.screen.queryByText('요청 처리 중') == null);
  assert.equal(writes, 2);
});

async function openAuthenticatedApp() {
  await refreshTokenStorage.save('stored-manual-session');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText('수동 요청 계정'));
}

function serveBackend(t: TestContext, respond: (path: string, init?: RequestInit) => Response | Promise<Response> | undefined) {
  const reads: Record<string, unknown> = {
    '/api/status': { accountId: 1, playerName: '수동 요청 계정', funds: 500, timeCurrent: 80, timeMax: 100 },
    '/api/automation/unified': { entries: [], runtime: { lifecycle: 'STOPPED', warnings: [], dailyRefresh: { status: 'PENDING' } } },
    '/api/characters': [], '/api/characters/sync-jobs/current': null, '/api/characters/operation-jobs/current': { job: null },
    '/api/party-presets/catalog': { folders: [], presets: [] },
    '/api/captcha/pass-maintenance': { enabled: false, lifecycleState: 'DISABLED', passState: 'UNKNOWN', userActionRequired: false },
  };
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/auth/refresh' || path === '/api/auth/login') return Response.json({
      accessToken: 'manual-access', tokenType: 'Bearer', refreshToken: 'manual-refresh',
      accessTokenExpiresAt: '2060-01-01T00:00:00Z', refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
    });
    return await respond(path, init) ?? (Object.hasOwn(reads, path)
      ? Response.json(reads[path])
      : new Response(null, { status: 404 }));
  });
}
