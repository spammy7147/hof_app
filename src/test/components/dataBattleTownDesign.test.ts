import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import type { BattleResource } from '../../main/features/battle/useBattleResource';
import type {
  AdventureMapStatsPeriod,
  BattleLogPageResponse,
  BattleLogQuery,
  BattleLogResponse,
  BattleSideResponse,
  BattleStatsResponse,
} from '../../main/types/api';

type PressableProps = Record<string, unknown> & {
  children?: React.ReactNode;
  disabled?: boolean;
  accessibilityState?: Record<string, unknown>;
};

const clipboardCopies: string[] = [];

const pressable = (props: PressableProps) =>
  React.createElement(
    'Pressable',
    {
      ...props,
      accessible: props.accessible ?? true,
      accessibilityState: { disabled: props.disabled, ...props.accessibilityState },
    },
    props.children,
  );

function flatList<T>({
  data,
  keyExtractor,
  renderItem,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
}: {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (info: { item: T; index: number }) => React.ReactNode;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  ListEmptyComponent?: React.ReactNode;
}) {
  return React.createElement(
    'ScrollView',
    null,
    ListHeaderComponent,
    data.length === 0
      ? ListEmptyComponent
      : data.map((item, index) =>
        React.createElement(React.Fragment, { key: keyExtractor(item, index) }, renderItem({ item, index })),
      ),
    ListFooterComponent,
  );
}

const stubModules: Record<string, unknown> = {
  'react-native': {
    View: 'View',
    Text: 'Text',
    TextInput: 'TextInput',
    ScrollView: 'ScrollView',
    FlatList: flatList,
    Pressable: pressable,
    ActivityIndicator: 'ActivityIndicator',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Linking: { openURL: async () => undefined },
    Modal: (props: { visible?: boolean; children?: React.ReactNode }) =>
      props.visible === false ? null : React.createElement('Modal', props, props.children),
    Platform: {
      OS: 'web',
      select: (values: { web?: unknown; default?: unknown }) => values.web ?? values.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      create: <T,>(styles: T) => styles,
      flatten: (style: unknown) =>
        Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : style,
    },
  },
  'react-native-safe-area-context': {
    SafeAreaProvider: 'View',
    SafeAreaView: 'View',
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  },
  'lucide-react-native': new Proxy({}, { get: () => 'Icon' }),
  'expo-clipboard': {
    setStringAsync: async (value: string) => {
      clipboardCopies.push(value);
      return true;
    },
  },
};

function loadModules() {
  type Loader = (request: string, parent: NodeModule | undefined, isMain: boolean) => unknown;
  const modules = Module as unknown as { _load: Loader };
  const originalLoad = modules._load;
  modules._load = (request, parent, isMain) => {
    if (Object.hasOwn(stubModules, request)) return stubModules[request];
    return originalLoad(request, parent, isMain);
  };
  try {
    const ui = require('@testing-library/react-native/pure') as typeof import('@testing-library/react-native/pure');
    const { DataTabScreen } = require('../../main/screens/DataTabScreen') as typeof import('../../main/screens/DataTabScreen');
    return { ui, DataTabScreen };
  } finally {
    modules._load = originalLoad;
  }
}

const { ui, DataTabScreen } = loadModules();

afterEach(async () => {
  clipboardCopies.length = 0;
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

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.flat(Infinity).filter(Boolean));
  return style as Record<string, unknown>;
}

describe('DataTabScreen Obsidian Guild Ledger & UX', () => {
  it('3열 펀드 요약이 일일·주간·월간 수치와 전투 수를 tabular-nums로 렌더링한다', async () => {
    const battle = createBattleResource();

    await ui.render(React.createElement(DataTabScreen, { authenticated: true, battle }));

    assert.ok(await ui.screen.findByText('일일 펀드'));
    assert.ok(ui.screen.getByText('주간 펀드'));
    assert.ok(ui.screen.getByText('월간 펀드'));

    const dailyValue = ui.screen.getByText('$ 1,234');
    const weeklyValue = ui.screen.getByText('$ 56,789');
    const monthlyValue = ui.screen.getByText('$ 234,567');
    const dailyBattles = ui.screen.getByText('총 12전');

    assert.deepEqual(flattenStyle(dailyValue.props.style).fontVariant, ['tabular-nums']);
    assert.deepEqual(flattenStyle(weeklyValue.props.style).fontVariant, ['tabular-nums']);
    assert.deepEqual(flattenStyle(monthlyValue.props.style).fontVariant, ['tabular-nums']);
    assert.deepEqual(flattenStyle(dailyBattles.props.style).fontVariant, ['tabular-nums']);

    // 3열 수평 flex-wrap 스트립 확인
    const statCard = dailyValue.parent;
    const fundsGrid = statCard?.parent;
    const gridStyle = flattenStyle(fundsGrid?.props.style);
    assert.equal(gridStyle.flexDirection, 'row');
    assert.equal(gridStyle.flexWrap, 'wrap');
  });

  it('맵 전투 통계에서 단일 행 날짜 전환(< 이전 · 날짜 · 다음 >)과 날짜 선택 모달이 동작한다', async () => {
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

    // 오늘 날짜에서는 '오늘' 배지가 보이고 '다음 날' 버튼이 비활성화된다.
    assert.ok(ui.screen.getByText('오늘'));
    const nextButton = ui.screen.getByRole('button', { name: '다음 날' });
    assert.equal(nextButton.props.accessibilityState?.disabled, true);

    // 이전 날 이동 시 새 날짜를 조회하고 '다음 날'이 활성화된다.
    const prevButton = ui.screen.getByRole('button', { name: '이전 날' });
    await user.press(prevButton);
    assert.equal(ui.screen.queryByText('오늘'), null);
    assert.equal(ui.screen.getByRole('button', { name: '다음 날' }).props.accessibilityState?.disabled, false);

    // 중앙 날짜 필 탭 시 날짜 선택 모달이 열리고, 유효한 날짜 입력 후 조회된다.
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

    // ScreenHeader 뒤로가기 버튼으로 데이터 탭 복귀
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

    // 카드 안에 기존 대형 '세부 로그 보기' CTA가 제거되었는지 확인
    assert.equal(ui.screen.queryByRole('button', { name: '세부 로그 보기' }), null);

    // 우측 콤팩트 복사 버튼으로 링크 복사
    const copyButton = ui.screen.getByRole('button', { name: '링크 복사' });
    await user.press(copyButton);
    assert.deepEqual(clipboardCopies, ['https://example.hof.test/log/101']);
    assert.ok(ui.screen.getByRole('button', { name: '복사됨' }));

    // 카드 본문 탭으로 상세 로그 화면 진입
    const cardButton = ui.screen.getByRole('button', { name: /용의 둥지.*승리.*상세 보기/ });
    await user.press(cardButton);
    assert.ok(await ui.screen.findByRole('header', { name: '용의 둥지' }));

    // ScreenHeader 돌아가기로 목록 복귀
    await user.press(ui.screen.getByRole('button', { name: '돌아가기' }));
    assert.ok(await ui.screen.findByRole('header', { name: '전투 로그' }));
  });
});

describe('전투·마을·데이터 소유 파일 정적 디자인 계약', () => {
  function collectFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      return entry.isDirectory() ? collectFiles(fullPath) : /\.[jt]sx?$/.test(fullPath) ? [fullPath] : [];
    });
  }

  const appRoot = path.resolve(__dirname, '../..');
  const ownedFiles = [
    path.join(appRoot, 'main/screens/BattleTabScreen.tsx'),
    path.join(appRoot, 'main/screens/TownTabScreen.tsx'),
    path.join(appRoot, 'main/screens/TownTabScrollContainer.tsx'),
    path.join(appRoot, 'main/screens/DataTabScreen.tsx'),
    path.join(appRoot, 'main/screens/BattleLogDetailScreen.tsx'),
    path.join(appRoot, 'main/screens/BattleLogDetailScreen.native.tsx'),
    path.join(appRoot, 'main/components/BattlePartySelector.tsx'),
    ...collectFiles(path.join(appRoot, 'main/features/battle')),
    ...collectFiles(path.join(appRoot, 'main/features/town')),
  ];

  it('원시 hex/rgba, 레거시 색상 별칭, 800/900 굵기, borderLeftWidth, 비표준 <Modal>이 0건이다', () => {
    const violations: string[] = [];

    for (const filePath of ownedFiles) {
      const relative = path.relative(appRoot, filePath).replaceAll('\\', '/');
      const content = readFileSync(filePath, 'utf8');
      const lines = content.split(/\r?\n/);

      lines.forEach((line, index) => {
        const lineNo = index + 1;
        if (/#[0-9a-fA-F]{3,8}\b/.test(line) || /\brgba?\s*\(/.test(line)) {
          violations.push(`${relative}:${lineNo} raw color literal`);
        }
        if (/theme\.colors\.(?:accentGreen|accentBlue|accentAmber|accentAmberDark|statusGreen|buttonText)\b/.test(line)) {
          violations.push(`${relative}:${lineNo} legacy color alias`);
        }
        if (/fontWeight\s*:\s*['"]?(?:800|900)['"]?/.test(line)) {
          violations.push(`${relative}:${lineNo} forbidden fontWeight 800/900`);
        }
        if (/\bborderLeftWidth\b/.test(line)) {
          violations.push(`${relative}:${lineNo} forbidden borderLeftWidth`);
        }
        if (/<Modal\b/.test(line)) {
          violations.push(`${relative}:${lineNo} ad-hoc <Modal> (use AppModal)`);
        }
      });
    }

    assert.deepEqual(violations, []);
  });
});
