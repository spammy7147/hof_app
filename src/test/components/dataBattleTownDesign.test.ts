import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import type { TownMenu } from '../../main/domain/townMenus';
import type { BattleResource } from '../../main/features/battle/useBattleResource';
import type {
  AdventureMapStatsPeriod,
  BattleLogPageResponse,
  BattleLogQuery,
  BattleLogResponse,
  BattleSideResponse,
  BattleStatsResponse,
} from '../../main/types/api';
import {
  clipboardCopies,
  focusedAccessibilityNodes,
  loadWithRnStubs,
  resetRnTestHarness,
} from './rnTestHarness';

const { ui, DataTabScreen, TownDetailShell } = loadWithRnStubs(
  () => ({
    DataTabScreen: (require('../../main/screens/DataTabScreen') as typeof import('../../main/screens/DataTabScreen')).DataTabScreen,
    TownDetailShell: (
      require('../../main/features/town/components/TownDetailShell') as typeof import('../../main/features/town/components/TownDetailShell')
    ).TownDetailShell,
  }),
  { platform: 'web' },
);

afterEach(async () => {
  resetRnTestHarness();
  await ui.cleanup();
});

function createBattleResource(overrides: Partial<BattleResource> = {}): BattleResource {
  const defaultStats: BattleStatsResponse = {
    accountId: 1,
    dailyFunds: 1234,
    weeklyFunds: 56789,
    monthlyFunds: 234567,
    dailyBattles: 12,
    weeklyBattles: 84,
    monthlyBattles: 310,
    adventureMapOutcomes: [],
  };
  return {
    invalidateDisplays: () => {},
    categories: [],
    loaded: true,
    loading: false,
    errorMessage: null,
    loadCategories: async () => {},
    loadMaps: async () => [],
    loadMapCatalog: async () => [],
    categoriesToConfirm: new Set<string>(),
    hasUnconfirmedBattle: () => false,
    isBattleUnavailable: () => false,
    confirmBattleAvailability: async () => [],
    run: async () => {
      throw new Error('not implemented');
    },
    peekLogs: () => null,
    peekStats: () => null,
    loadLogs: async () => ({ logs: [], nextCursor: null }),
    loadLogHtml: async () => ({ html: '<html><body>ok</body></html>', archiveStatus: 'READY', kind: 'DETAIL' }),
    loadStats: async () => defaultStats,
    ...overrides,
  };
}

function createSampleLog(overrides: Partial<BattleLogResponse> = {}): BattleLogResponse {
  const side: BattleSideResponse = {
    hpCurrent: 100,
    hpMax: 100,
    survivorsAlive: 5,
    survivorsMax: 5,
    totalDamage: 500,
    turnCurrent: 3,
    turnMax: 20,
  };
  return {
    id: 101,
    accountId: 1,
    categoryId: 'battle_map',
    mapCode: '0001',
    mapName: '용의 둥지',
    characterIds: ['c1', 'c2'],
    characterNames: ['전사', '마법사'],
    outcome: 'VICTORY',
    title: '용의 둥지',
    turns: 3,
    funds: 450,
    experience: 120,
    loots: [],
    quest: '드래곤 토벌',
    enemy: side,
    ally: side,
    rawLogUrl: 'https://example.hof.test/log/101',
    createdAt: '2026-12-11T04:00:00Z',
    ...overrides,
  };
}

describe('데이터 탭 화면 동작', () => {
  it('일일·주간·월간 펀드 요약과 총 전투 수를 표시한다', async () => {
    const battle = createBattleResource();

    await ui.render(React.createElement(DataTabScreen, { authenticated: true, battle }));

    assert.ok(await ui.screen.findByText('일일 펀드'));
    assert.ok(ui.screen.getByText('주간 펀드'));
    assert.ok(ui.screen.getByText('월간 펀드'));
    assert.ok(ui.screen.getByText('$ 1,234'));
    assert.ok(ui.screen.getByText('$ 56,789'));
    assert.ok(ui.screen.getByText('$ 234,567'));
    assert.ok(ui.screen.getByText('총 12전'));
    assert.ok(ui.screen.getByText('총 84전'));
    assert.ok(ui.screen.getByText('총 310전'));
  });

  it('맵 전투 통계에서 단일 행 날짜 전환과 날짜 선택 모달이 동작한다', async () => {
    const loadedQueries: Array<[AdventureMapStatsPeriod | undefined, string | undefined]> = [];
    const battle = createBattleResource({
      loadStats: async (period, date) => {
        loadedQueries.push([period, date]);
        return {
          accountId: 1,
          dailyFunds: 100,
          weeklyFunds: 200,
          monthlyFunds: 300,
          dailyBattles: 1,
          weeklyBattles: 2,
          monthlyBattles: 3,
          adventureMapOutcomes: date === '2026-12-01'
            ? [{ categoryId: 'adventure_map', mapCode: 'a1', mapName: '고대 유적', totalBattles: 15, defeats: 2, draws: 1 }]
            : [],
        };
      },
    });

    await ui.render(React.createElement(DataTabScreen, { authenticated: true, battle }));
    const user = ui.userEvent.setup();

    await user.press(await ui.screen.findByRole('button', { name: '통계 보기' }));
    assert.ok(await ui.screen.findByRole('header', { name: '맵 전투 통계' }));

    assert.ok(ui.screen.getByText('오늘'));
    const nextButton = ui.screen.getByRole('button', { name: '다음 날' });
    assert.equal(nextButton.props.accessibilityState?.disabled, true);

    const prevButton = ui.screen.getByRole('button', { name: '이전 날' });
    await user.press(prevButton);
    assert.equal(ui.screen.queryByText('오늘'), null);
    assert.equal(ui.screen.getByRole('button', { name: '다음 날' }).props.accessibilityState?.disabled, false);

    const datePill = ui.screen.getByRole('button', { name: /조회 날짜 .* 변경/ });
    await user.press(datePill);
    assert.ok(await ui.screen.findByRole('header', { name: '날짜 선택' }));

    const input = ui.screen.getByLabelText('조회 날짜');
    await user.clear(input);
    await user.type(input, '9999-99-99');
    await user.press(ui.screen.getByRole('button', { name: '조회' }));
    assert.ok(await ui.screen.findByText('오늘 또는 이전 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.'));

    await user.clear(input);
    await user.type(input, '2026-12-01');
    await user.press(ui.screen.getByRole('button', { name: '조회' }));
    assert.ok(await ui.screen.findByText('고대 유적'));
    assert.equal(ui.screen.queryByRole('header', { name: '날짜 선택' }), null);
    assert.ok(loadedQueries.some(([period, date]) => period === 'DAY' && date === '2026-12-01'));

    await user.press(ui.screen.getByRole('button', { name: '돌아가기' }));
    assert.ok(await ui.screen.findByRole('header', { name: '데이터' }));
  });

  it('전투 로그 카드 탭으로 상세를 열고 우측 콤팩트 복사 버튼으로 링크를 복사한다', async () => {
    const sampleLog = createSampleLog();
    const battle = createBattleResource({
      loadLogs: async (_query?: BattleLogQuery): Promise<BattleLogPageResponse> => ({
        logs: [sampleLog],
        nextCursor: null,
      }),
    });

    await ui.render(React.createElement(DataTabScreen, { authenticated: true, battle }));
    const user = ui.userEvent.setup();

    await user.press(await ui.screen.findByRole('button', { name: '로그 보기' }));
    assert.ok(await ui.screen.findByRole('header', { name: '전투 로그' }));
    assert.ok(await ui.screen.findByText('용의 둥지'));
    assert.equal(ui.screen.queryByRole('button', { name: '세부 로그 보기' }), null);

    const copyButton = ui.screen.getByRole('button', { name: '링크 복사' });
    await user.press(copyButton);
    assert.deepEqual(clipboardCopies, ['https://example.hof.test/log/101']);
    assert.ok(ui.screen.getByRole('button', { name: '복사됨' }));

    const cardButton = ui.screen.getByRole('button', { name: /용의 둥지.*승리.*상세 보기/ });
    await user.press(cardButton);
    assert.ok(await ui.screen.findByRole('header', { name: '용의 둥지' }));

    await user.press(ui.screen.getByRole('button', { name: '돌아가기' }));
    assert.ok(await ui.screen.findByRole('header', { name: '전투 로그' }));
  });
});

describe('마을 상세 헤더 접근성 포커스', () => {
  it('상세 화면이 열리면 ScreenHeader의 접근 가능한 제목 헤더로 포커스를 이동한다', async () => {
    const menu: TownMenu = {
      id: 'generalShop',
      categoryId: 'market',
      label: '잡화 상점',
      featureKind: 'shop',
      apkMenu: null,
      iconId: 'coin',
    };

    await ui.render(
      React.createElement(TownDetailShell, {
        menu,
        onBack: () => undefined,
        children: React.createElement('Text', null, '상점 본문'),
      }),
    );

    const header = ui.screen.getByRole('header', { name: '잡화 상점' });
    assert.equal(focusedAccessibilityNodes.at(-1), header);
    assert.equal(header.props.accessible, true);
    assert.equal(header.props.accessibilityRole, 'header');
  });
});
