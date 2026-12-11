import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import type {
  AutomationConvergenceStatus,
  AutomationHistoryPage,
  TypedAutomationAggregateResponse,
} from '../../main/types/api';
import { loadWithRnStubs, resetRnTestHarness } from './rnTestHarness';

const {
  ui,
  UnifiedAutomationDashboard,
  AutomationHistoryScreen,
} = loadWithRnStubs(() => ({
  UnifiedAutomationDashboard: (
    require('../../main/features/automation/components/UnifiedAutomationDashboard') as typeof import('../../main/features/automation/components/UnifiedAutomationDashboard')
  ).UnifiedAutomationDashboard,
  AutomationHistoryScreen: (
    require('../../main/features/automation/components/AutomationHistoryScreen') as typeof import('../../main/features/automation/components/AutomationHistoryScreen')
  ).AutomationHistoryScreen,
}));

afterEach(async () => {
  resetRnTestHarness();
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

describe('통합 자동화 대시보드 동작', () => {
  it('설정에 경고가 없으면 설정 경고 0개 문구를 숨기고 주요 제어 버튼을 표시한다', async () => {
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

  it('경고가 있으면 토글 버튼을 표시하고 펼친 뒤 해당 자동화 설정으로 이동한다', async () => {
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

  it('일시정지 대기(DRAINING) 상태에서는 간결한 대기 중 라벨과 비활성 접근성 상태를 노출한다', async () => {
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

describe('자동화 기록 화면 동작', () => {
  it('보류·재확인 항목이 모두 비어 있으면 중복 실행 방지 카드를 숨긴다', async () => {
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

  it('내부 진단 코드는 기본으로 접어 두고 진단 정보 토글로 열고 닫는다', async () => {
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
});
