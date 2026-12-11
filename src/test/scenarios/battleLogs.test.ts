import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { BattleLogResponse, BattleSideResponse } from '../../main/types/api';
import { serveScenarioBackend } from './backendStub';
import { App, backHandler, clipboard, refreshTokenStorage, resetNativeAppState, ui } from './nativeApp';

afterEach(async () => {
  await resetNativeAppState();
});

it('전투 로그의 마지막 행을 기준으로 이전 기록을 이어서 표시한다', async (t) => {
  const requests = serveBattleLogs(t, (cursor) => cursor === null
    ? page([log(2, '첫 페이지 전투')], '이전-기록')
    : page([log(1, '이전 전투')], null));
  const user = await openBattleLogs();

  assert.ok(await ui.screen.findByText('첫 페이지 전투'));
  await user.press(ui.screen.getByRole('button', { name: '더 보기' }));

  assert.ok(await ui.screen.findByText('이전 전투'));
  assert.ok(ui.screen.getByText('첫 페이지 전투'));
  assert.ok(ui.screen.getByText('마지막 전투 기록입니다.'));
  assert.equal(ui.screen.queryByRole('button', { name: '더 보기' }), null);
  assert.deepEqual(requests, [[null, null], ['이전-기록', null]]);
});

it('전투 로그의 추가 조회가 실패하면 같은 위치에서 다시 시도한다', async (t) => {
  let failed = false;
  const requests = serveBattleLogs(t, (cursor) => {
    if (cursor === null) return page([log(5, '이미 확인한 전투')], '다음-위치');
    if (!failed) {
      failed = true;
      return Response.json({ message: '이전 기록을 읽을 수 없습니다.' }, { status: 503 });
    }
    return page([log(4, '다시 불러온 전투')], null);
  });
  const user = await openBattleLogs();
  await user.press(await ui.screen.findByRole('button', { name: '더 보기' }));

  assert.ok(await ui.screen.findByText('이전 기록을 읽을 수 없습니다.'));
  assert.ok(ui.screen.getByText('이미 확인한 전투'));
  await user.press(ui.screen.getByRole('button', { name: '다시 시도' }));

  assert.ok(await ui.screen.findByText('다시 불러온 전투'));
  assert.ok(ui.screen.getByText('이미 확인한 전투'));
  assert.equal(ui.screen.queryByText('이전 기록을 읽을 수 없습니다.'), null);
  assert.deepEqual(requests, [[null, null], ['다음-위치', null], ['다음-위치', null]]);
});

it('새로고침 직후 같은 커서로 이어 볼 때에도 새 조회의 응답을 사용한다', async (t) => {
  const oldNextPage = Promise.withResolvers<Response>();
  const newNextPage = Promise.withResolvers<Response>();
  let firstPages = 0;
  let nextPages = 0;
  const requests = serveBattleLogs(t, (cursor) => {
    if (cursor === null) {
      return ++firstPages === 1
        ? page([log(3, '기존 첫 페이지')], '같은-위치')
        : page([log(4, '새 첫 페이지'), log(3, '기존 첫 페이지')], '같은-위치');
    }
    return ++nextPages === 1 ? oldNextPage.promise : newNextPage.promise;
  });
  const user = await openBattleLogs();
  await user.press(await ui.screen.findByRole('button', { name: '더 보기' }));
  await user.press(ui.screen.getByRole('button', { name: '새로고침' }));
  assert.ok(await ui.screen.findByText('새 첫 페이지'));
  await user.press(ui.screen.getByRole('button', { name: '더 보기' }));

  await ui.act(async () => { oldNextPage.resolve(page([log(2, '새로고침 전의 추가 기록')], null)); });
  assert.equal(ui.screen.queryByText('새로고침 전의 추가 기록'), null);
  assert.ok(ui.screen.getByRole('button', { name: '더 보기', busy: true, disabled: true }));

  newNextPage.resolve(page([log(1, '새로고침 후의 추가 기록')], null));
  assert.ok(await ui.screen.findByText('새로고침 후의 추가 기록'));
  assert.deepEqual(requests, [[null, null], ['같은-위치', null], [null, null], ['같은-위치', null]]);
});

it('추가 페이지의 로그나 커서가 손상되면 기존 목록과 재시도 위치를 유지한다', async (t) => {
  const badPages = [
    Response.json({ logs: [null], nextCursor: null }),
    Response.json({ logs: [{ ...log(6, '잘못된 전투'), loots: [null] }], nextCursor: null }),
    page([log(6, '빈 커서가 담긴 전투')], ''),
  ];
  const invalidPages = badPages.length;
  const requests = serveBattleLogs(t, (cursor) => {
    if (cursor === null) return page([log(7, '이미 읽은 전투')], '다음-전투');
    return badPages.shift() ?? page([log(6, '이전 전투')], null);
  });
  const user = await openBattleLogs();
  await user.press(await ui.screen.findByRole('button', { name: '더 보기' }));

  for (let attempt = 0; attempt < invalidPages; attempt += 1) {
    assert.ok(await ui.screen.findByText('전투 로그 페이지를 읽을 수 없습니다.'));
    assert.ok(ui.screen.getByText('이미 읽은 전투'));
    await user.press(ui.screen.getByRole('button', { name: '다시 시도' }));
  }

  assert.ok(await ui.screen.findByText('이전 전투'));
  assert.deepEqual(requests, [[null, null], ['다음-전투', null], ['다음-전투', null], ['다음-전투', null], ['다음-전투', null]]);
});

it('결과 필터를 변경하면 이전 목록의 늦은 응답을 버리고 새 필터로 이어서 조회한다', async (t) => {
  const oldNextPage = Promise.withResolvers<Response>();
  const requests = serveBattleLogs(t, (cursor, outcome) => {
    if (outcome === 'DEFEAT') return cursor === null
      ? page([log(4, '최근 패배 전투', 'DEFEAT')], '패배-위치')
      : page([log(1, '이전 패배 전투', 'DEFEAT')], null);
    return cursor === null ? page([log(3, '전체 목록의 첫 전투')], '전체-위치') : oldNextPage.promise;
  });
  const user = await openBattleLogs();
  await user.press(await ui.screen.findByRole('button', { name: '더 보기' }));
  await user.press(ui.screen.getByRole('tab', { name: '패배' }));
  assert.ok(await ui.screen.findByText('최근 패배 전투'));

  await ui.act(async () => { oldNextPage.resolve(page([log(2, '전체 목록의 이전 전투')], null)); });
  assert.equal(ui.screen.queryByText('전체 목록의 첫 전투'), null);
  assert.equal(ui.screen.queryByText('전체 목록의 이전 전투'), null);
  await user.press(ui.screen.getByRole('button', { name: '더 보기' }));

  assert.ok(await ui.screen.findByText('이전 패배 전투'));
  assert.deepEqual(requests, [[null, null], ['전체-위치', null], [null, 'DEFEAT'], ['패배-위치', 'DEFEAT']]);
});

it('상세 조회 중인 카드만 진행을 표시하고 필터 변경이나 뒤로가기 이후 도착한 상세를 무시한다', async (t) => {
  const afterFilter = Promise.withResolvers<Response>();
  const afterBack = Promise.withResolvers<Response>();
  t.after(() => {
    afterFilter.resolve(new Response(null, { status: 503 }));
    afterBack.resolve(new Response(null, { status: 503 }));
  });
  let detailReads = 0;
  serveBattleLogs(t, (_, outcome) => outcome === 'DEFEAT'
    ? page([], null)
    : page([{ ...log(3, '상세 조회 전투'), hasArchivedHtml: true }, log(2, '다른 전투', 'DEFEAT')], null), {
    detail: () => (++detailReads === 1 ? afterFilter : afterBack).promise,
  });
  const user = await openBattleLogs();
  const openDetail = async () => user.press(await ui.screen.findByRole('button', { name: '상세 조회 전투 승리 상세 보기' }));
  const html = () => Response.json({ html: '<p>이전 상세</p>', archiveStatus: 'READY' });
  await openDetail();

  assert.ok(ui.screen.getByRole('button', { name: '상세 조회 전투 승리 상세 보기', busy: true }));
  assert.ok(ui.screen.getByRole('button', { name: '다른 전투 패배 상세 보기', busy: false, disabled: false }));
  await user.press(ui.screen.getByRole('tab', { name: '패배' }));
  await ui.act(async () => { afterFilter.resolve(html()); });

  assert.ok(await ui.screen.findByText('패배 전투 기록이 없습니다.'));
  assert.equal(ui.screen.queryByText('상세 조회 전투'), null);
  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  assert.equal(ui.screen.queryByRole('tab', { name: '패배' }), null);
  await user.press(ui.screen.getByRole('tab', { name: '데이터' }));
  assert.ok(ui.screen.getByRole('tab', { name: '패배', selected: true }));
  await user.press(ui.screen.getByRole('button', { name: '전체 기록 보기' }));
  assert.ok(await ui.screen.findByText('상세 조회 전투'));

  await openDetail();
  await user.press(ui.screen.getByRole('button', { name: '돌아가기' }));
  await ui.act(async () => { afterBack.resolve(html()); });
  assert.ok(ui.screen.getByRole('button', { name: '로그 보기' }));
  assert.equal(ui.screen.queryByText('상세 조회 전투'), null);
});

it('첫 로그 조회의 진행·실패·빈 상태를 구분하고 상세 링크 복사를 다시 시도할 수 있다', async (t) => {
  const initial = Promise.withResolvers<Response>();
  const liveUrl = 'https://hof.zerosic.com/log/1';
  let pageReads = 0;
  serveBattleLogs(t, () => {
    switch (++pageReads) {
      case 1: return initial.promise;
      case 2: return page([], null);
      default: return page([{ ...log(1, '복사 가능한 전투'), rawLogUrl: liveUrl }], null);
    }
  });
  let copies = 0;
  const write = t.mock.method(clipboard, 'setStringAsync', async () => {
    if (++copies === 1) throw new Error('clipboard unavailable');
    return copies > 2;
  });
  const back = t.mock.method(backHandler, 'addEventListener', (_event: string, _listener: () => boolean) => ({ remove() {} }));
  const user = await openBattleLogs();
  const empty = '저장된 전투 기록이 없습니다.';
  assert.ok(await ui.screen.findByText('전투 로그 확인 중'));
  assert.equal(ui.screen.queryByText(empty), null);
  initial.resolve(Response.json({ message: '로그 조회 실패' }, { status: 503 }));
  assert.ok(await ui.screen.findByText('로그 조회 실패'));
  assert.equal(ui.screen.queryByText(empty), null);

  await user.press(ui.screen.getByRole('button', { name: '새로고침' }));
  assert.ok(await ui.screen.findByText(empty));
  await user.press(ui.screen.getByRole('button', { name: '새로고침' }));
  await user.press(await ui.screen.findByRole('button', { name: '링크 복사' }));
  assert.ok(await ui.screen.findByRole('button', { name: /복사 실패/ }));
  await user.press(ui.screen.getByRole('button', { name: '복사 가능한 전투 승리 상세 보기' }));
  await user.press(ui.screen.getByRole('button', { name: '링크 복사' }));
  await user.press(await ui.screen.findByRole('button', { name: /복사 실패/ }));
  assert.ok(await ui.screen.findByRole('button', { name: '복사됨' }));
  assert.deepEqual(write.mock.calls.map(({ arguments: args }) => args), [[liveUrl], [liveUrl], [liveUrl]]);
  const closeDetail = back.mock.calls.at(-1)?.arguments[1];
  assert.ok(closeDetail);
  await ui.act(() => { assert.equal(closeDetail(), true); });
  assert.ok(ui.screen.getByText('전투 로그'));
});

it('이전 통계를 보존한 갱신 실패와 날짜 빠른 조회를 구분한다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-11T15:00:00Z') });
  let refreshed = false;
  const dateRequests: string[] = [];
  const fundsSummaryOptions: Array<string | null> = [];
  serveBattleLogs(t, () => page([], null), {
    stats: (date, includeFundsSummary) => {
      fundsSummaryOptions.push(includeFundsSummary);
      if (date) dateRequests.push(date);
      if (!date && refreshed) return Response.json({ message: '통계 서버 오류' }, { status: 503 });
      refreshed = true;
      return Response.json(statsFixture);
    },
  });
  await refreshTokenStorage.save('battle-logs-refresh');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '데이터' }));
  await user.press(await ui.screen.findByRole('button', { name: '새로고침', disabled: false }));
  assert.ok(await ui.screen.findByText('이전 통계 · 갱신 실패'));
  assert.equal(ui.screen.queryByText('이전 통계 · 최신 확인 중...'), null);

  await user.press(ui.screen.getByRole('button', { name: '통계 보기' }));
  await user.press(await ui.screen.findByRole('button', { name: /조회 날짜 .* 오늘 변경/ }));
  const today = dateRequests[0];
  assert.equal(today, '2026-12-12');
  assert.ok(ui.screen.getByRole('button', { name: '오늘' }));
  assert.ok(ui.screen.getByRole('button', { name: '2일 전' }));
  await user.press(ui.screen.getByRole('button', { name: '어제' }));

  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  assert.ok(await ui.screen.findByRole('button', { name: `조회 날짜 ${yesterday} 변경` }));
  assert.deepEqual([...new Set(dateRequests)], [today, yesterday]);
  assert.deepEqual(fundsSummaryOptions, [null, null, 'false', 'false']);
});

async function openBattleLogs() {
  await refreshTokenStorage.save('battle-logs-refresh');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '데이터' }));
  await user.press(await ui.screen.findByRole('button', { name: '로그 보기' }));
  return user;
}

function serveBattleLogs(
  t: TestContext,
  respond: (cursor: string | null, outcome: string | null) => Response | Promise<Response>,
  overrides?: {
    detail?: () => Response | Promise<Response>;
    stats?: (date: string | null, includeFundsSummary: string | null) => Response;
  },
) {
  const requests: [string | null, string | null][] = [];
  serveScenarioBackend(t, {
    accessToken: 'battle-logs-access',
    refreshToken: 'battle-logs-refresh',
    reads: {
      '/api/status': {
        accountId: 1, playerName: '전투 계정', funds: 1000, timeCurrent: 80, timeMax: 100, work: '', auction: '',
        totalCharacterCount: 0, synchronizedCharacterCount: 0, characterSyncRequired: false, observedAt: '2026-12-11T00:00:00Z',
      },
      '/api/battle/stats': statsFixture,
    },
    respond: ({ method, path, url }) => {
      if (method === 'GET' && path === '/api/battle/logs/3/html') return overrides?.detail?.();
      if (method === 'GET' && path === '/api/battle/stats') return overrides?.stats?.(url.searchParams.get('date'), url.searchParams.get('includeFundsSummary'));
      if (method === 'GET' && path === '/api/battle/logs/page') {
        const request: (typeof requests)[number] = [url.searchParams.get('cursor'), url.searchParams.get('outcome')];
        requests.push(request);
        return respond(...request);
      }
      return undefined;
    },
  });
  return requests;
}

const statsFixture = {
  accountId: 1, dailyFunds: 0, weeklyFunds: 0, monthlyFunds: 0,
  dailyBattles: 0, weeklyBattles: 0, monthlyBattles: 0, adventureMapOutcomes: [],
};

function page(logs: BattleLogResponse[], nextCursor: string | null): Response {
  return Response.json({ logs, nextCursor });
}

function log(id: number, mapName: string, outcome = 'VICTORY'): BattleLogResponse {
  const side: BattleSideResponse = {
    hpCurrent: null, hpMax: null, survivorsAlive: null, survivorsMax: null,
    totalDamage: null, turnCurrent: null, turnMax: null,
  };
  return {
    id, accountId: 1, categoryId: 'battle', mapCode: '0001', mapName, characterIds: [], characterNames: [],
    outcome, title: mapName, turns: 1, funds: 1, experience: 0, loots: [], quest: null, enemy: side, ally: side,
    rawLogUrl: null, createdAt: '2026-12-11T00:00:00Z',
  };
}
