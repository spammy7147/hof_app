import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import type {
  AutomationConvergenceStatus,
  AutomationHistoryPage,
  TypedAutomationAggregateResponse,
} from '../../main/types/api';

type PressableProps = Record<string, unknown> & {
  children?: React.ReactNode;
  disabled?: boolean;
  accessibilityState?: Record<string, unknown>;
};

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

const stubModules: Record<string, unknown> = {
  'react-native': {
    View: 'View',
    Text: 'Text',
    TextInput: 'TextInput',
    ScrollView: 'ScrollView',
    Pressable: pressable,
    ActivityIndicator: 'ActivityIndicator',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: (props: { visible?: boolean; children?: React.ReactNode }) =>
      props.visible === false ? null : React.createElement('Modal', props, props.children),
    Alert: { alert: () => undefined },
    Platform: {
      OS: 'android',
      select: (values: { android?: unknown; default?: unknown }) => values.android ?? values.default,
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
  'react-native-draggable-flatlist': {
    NestableScrollContainer: 'ScrollView',
  },
  'lucide-react-native': new Proxy({}, { get: () => 'Icon' }),
};

function loadComponents() {
  type Loader = (request: string, parent: NodeModule | undefined, isMain: boolean) => unknown;
  const modules = Module as unknown as { _load: Loader };
  const originalLoad = modules._load;
  modules._load = (request, parent, isMain) => {
    if (Object.hasOwn(stubModules, request)) return stubModules[request];
    return originalLoad(request, parent, isMain);
  };
  try {
    const ui = require('@testing-library/react-native/pure') as typeof import('@testing-library/react-native/pure');
    const { UnifiedAutomationDashboard } = require('../../main/features/automation/components/UnifiedAutomationDashboard') as typeof import('../../main/features/automation/components/UnifiedAutomationDashboard');
    const {
      AutomationHistoryScreen,
      formatCompactHistoryTime,
    } = require('../../main/features/automation/components/AutomationHistoryScreen') as typeof import('../../main/features/automation/components/AutomationHistoryScreen');
    return {
      ui,
      UnifiedAutomationDashboard,
      AutomationHistoryScreen,
      formatCompactHistoryTime,
    };
  } finally {
    modules._load = originalLoad;
  }
}

const {
  ui,
  UnifiedAutomationDashboard,
  AutomationHistoryScreen,
  formatCompactHistoryTime,
} = loadComponents();

afterEach(async () => {
  await ui.cleanup();
});

function createAggregate(
  overrides: {
    lifecycle?: TypedAutomationAggregateResponse['runtime']['lifecycle'];
    warnings?: string[];
    entryWarnings?: string[];
  } = {},
): TypedAutomationAggregateResponse {
  return {
    entries: [
      {
        id: 1,
        type: 'FISHING',
        displayName: '일일 낚시',
        enabled: true,
        priority: 0,
        ready: (overrides.entryWarnings?.length ?? 0) === 0,
        warnings: overrides.entryWarnings ?? [],
        quests: [],
        battleMaps: [],
        battleMapProgress: [],
        adventureMaps: [],
        fishingMaps: [],
      },
    ],
    runtime: {
      lifecycle: overrides.lifecycle ?? 'STOPPED',
      warnings: overrides.warnings ?? [],
      dailyRefresh: {
        refreshDate: '2026-12-11',
        status: 'COMPLETE',
        refreshedAt: '2026-12-11T00:05:00+09:00',
      },
      currentAction: null,
      waitReason: null,
      nextAttemptAt: null,
      stopReason: null,
      lastError: null,
    },
    hofStatus: null,
  };
}

describe('UnifiedAutomationDashboard design & warning visibility', () => {
  it('hides 설정 경고 0개 when there are no warnings', async () => {
    await ui.render(
      React.createElement(UnifiedAutomationDashboard, {
        aggregate: createAggregate({ warnings: [] }),
        busy: false,
        onChangeState: () => undefined,
        onOpenCaptcha: () => undefined,
        onOpenHistory: () => undefined,
        onOpenModule: () => undefined,
        onOpenSettings: () => undefined,
      }),
    );

    assert.equal(ui.screen.queryByText('설정 경고 0개'), null);
    assert.ok(ui.screen.getByRole('button', { name: '실행' }));
    assert.ok(ui.screen.getByRole('button', { name: '설정' }));
    assert.ok(ui.screen.getByRole('button', { name: '기록' }));
  });

  it('renders warning toggle when warnings exist and expands warning rows on press', async () => {
    const openedModules: number[] = [];
    const warning = '대표 파티 프리셋을 설정해 주세요.';
    await ui.render(
      React.createElement(UnifiedAutomationDashboard, {
        aggregate: createAggregate({ warnings: [warning], entryWarnings: [warning] }),
        busy: false,
        onChangeState: () => undefined,
        onOpenCaptcha: () => undefined,
        onOpenHistory: () => undefined,
        onOpenModule: (entryId) => openedModules.push(entryId),
        onOpenSettings: () => undefined,
      }),
    );

    const user = ui.userEvent.setup();
    const toggle = ui.screen.getByRole('button', { name: /설정 경고 1개/ });
    assert.equal(toggle.props.accessibilityState?.expanded, false);

    await user.press(toggle);
    assert.equal(ui.screen.getByRole('button', { name: /설정 경고 1개/ }).props.accessibilityState?.expanded, true);

    const warningRow = ui.screen.getByRole('button', { name: new RegExp(warning) });
    await user.press(warningRow);
    assert.deepEqual(openedModules, [1]);
  });

  it('shows concise 대기 중 label with 일시정지 대기 accessibility label while draining', async () => {
    await ui.render(
      React.createElement(UnifiedAutomationDashboard, {
        aggregate: createAggregate({ lifecycle: 'DRAINING' }),
        busy: false,
        onChangeState: () => undefined,
        onOpenCaptcha: () => undefined,
        onOpenHistory: () => undefined,
        onOpenModule: () => undefined,
        onOpenSettings: () => undefined,
      }),
    );

    assert.ok(ui.screen.getByText('대기 중'));
    assert.ok(ui.screen.getByRole('button', { name: '일시정지 대기', disabled: true }));
  });
});

describe('AutomationHistoryScreen design & progressive disclosure', () => {
  it('hides empty convergence card when there are zero pending/held items', async () => {
    const emptyPage: AutomationHistoryPage = {
      cycles: [
        {
          id: 1,
          result: 'IDLE',
          selectedEntryId: null,
          startedAt: '2026-12-11T09:30:15.000Z',
          finishedAt: '2026-12-11T09:30:16.000Z',
          events: [
            {
              id: 11,
              sequence: 1,
              entryId: 1,
              type: 'FISHING',
              entryDisplayName: '일일 낚시',
              kind: 'EVALUATED',
              reasonCode: 'NO_RUNNABLE_ACTION',
              message: '실행할 항목이 없습니다.',
              targetKey: null,
              targetName: null,
              actionKind: null,
              presetId: null,
              presetName: null,
              nextRunAt: null,
              occurredAt: '2026-12-11T09:30:15.000Z',
            },
          ],
        },
      ],
      nextCursor: null,
    };
    const emptyConvergence: AutomationConvergenceStatus = {
      battleGate: null,
      items: [],
      localResults: [],
    };

    await ui.render(
      React.createElement(AutomationHistoryScreen, {
        onBack: () => undefined,
        load: async () => emptyPage,
        loadConvergence: async () => emptyConvergence,
      }),
    );

    assert.ok(await ui.screen.findByText('일일 낚시 · 판단'));
    assert.equal(ui.screen.queryByLabelText('자동화 결과 확인 상태'), null);
    assert.equal(ui.screen.queryByText('현재 결과를 재확인 중인 행동이 없습니다.'), null);
  });

  it('collapses internal diagnostic codes by default and toggles them open/closed', async () => {
    const convergence: AutomationConvergenceStatus = {
      battleGate: null,
      items: [
        {
          attemptId: 7,
          entryId: 1,
          actionKind: 'MAP_BATTLE',
          scopeKind: 'BATTLE_COOLDOWN_SCOPE',
          scopeKey: '1',
          result: 'HELD',
          successfulObservationCount: 5,
          nextProbeAt: null,
          reasonCode: 'BATTLE_RESULT_UNCONFIRMED',
          reasonMessage: '전투 결과를 재확인 중입니다.',
          evidenceCaseId: 'case-7001',
          impactScope: '전투맵',
          releaseCondition: '확인 후 자동 해제',
          canAllowFreshDecision: false,
        },
      ],
      localResults: [],
    };

    await ui.render(
      React.createElement(AutomationHistoryScreen, {
        onBack: () => undefined,
        load: async () => ({ cycles: [], nextCursor: null }),
        loadConvergence: async () => convergence,
      }),
    );

    assert.ok(await ui.screen.findByText('전투 결과를 재확인 중입니다.'));
    assert.equal(ui.screen.queryByText('BATTLE_RESULT_UNCONFIRMED'), null);
    assert.equal(ui.screen.queryByText('case-7001'), null);

    const user = ui.userEvent.setup();
    const openButton = ui.screen.getByRole('button', { name: '진단 정보 보기' });
    assert.equal(openButton.props.accessibilityState?.expanded, false);
    await user.press(openButton);

    assert.ok(ui.screen.getByText('BATTLE_RESULT_UNCONFIRMED'));
    assert.ok(ui.screen.getByText('case-7001'));
    const closeButton = ui.screen.getByRole('button', { name: '진단 정보 접기' });
    assert.equal(closeButton.props.accessibilityState?.expanded, true);

    await user.press(closeButton);
    assert.equal(ui.screen.queryByText('BATTLE_RESULT_UNCONFIRMED'), null);
    assert.equal(ui.screen.queryByText('case-7001'), null);
  });

  it('formats same-day timestamps as HH:mm:ss and earlier-day timestamps as MM/DD HH:mm:ss', () => {
    const now = new Date(2026, 11, 11, 15, 0, 0);
    const sameDay = new Date(2026, 11, 11, 9, 5, 7).toISOString();
    const earlierDay = new Date(2026, 11, 10, 23, 4, 9).toISOString();

    assert.equal(formatCompactHistoryTime(sameDay, now), '09:05:07');
    assert.equal(formatCompactHistoryTime(earlierDay, now), '12/10 23:04:09');
  });
});

describe('Home & automation static Obsidian Guild Ledger contract', () => {
  function collectFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      return entry.isDirectory()
        ? collectFiles(fullPath)
        : /\.[jt]sx?$/.test(entry.name)
          ? [fullPath]
          : [];
    });
  }

  const appRoot = path.resolve(__dirname, '../..');
  const ownedFiles = [
    path.join(appRoot, 'main/screens/HomeTabScreen.tsx'),
    path.join(appRoot, 'main/components/HomeStatusSummary.tsx'),
    ...collectFiles(path.join(appRoot, 'main/features/automation')),
  ];

  it('has 0 raw hex/rgb/rgba colors, 0 legacy color aliases, 0 800/900 fontWeights, 0 borderLeftWidth, 0 adjustsFontSizeToFit, and 0 ad-hoc Modal usages', () => {
    const violations: string[] = [];

    for (const file of ownedFiles) {
      const relative = path.relative(appRoot, file);
      const content = readFileSync(file, 'utf8');

      if (/(#[0-9a-fA-F]{3,8}\b|rgba?\()/g.test(content)) {
        violations.push(`${relative}: raw color literal found`);
      }
      if (/theme\.colors\.(accentGreen|accentBlue|accentAmber|accentAmberDark|statusGreen|buttonText)\b/.test(content)) {
        violations.push(`${relative}: legacy color alias found`);
      }
      if (/fontWeight:\s*['"](?:800|900)['"]/.test(content)) {
        violations.push(`${relative}: forbidden 800/900 fontWeight found`);
      }
      if (/borderLeftWidth/.test(content)) {
        violations.push(`${relative}: forbidden borderLeftWidth found`);
      }
      if (/adjustsFontSizeToFit/.test(content)) {
        violations.push(`${relative}: forbidden adjustsFontSizeToFit found`);
      }
      if (/<Modal\b/.test(content)) {
        violations.push(`${relative}: ad-hoc <Modal> found`);
      }
    }

    assert.deepEqual(violations, []);
  });
});
