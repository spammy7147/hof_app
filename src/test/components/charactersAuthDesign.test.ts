import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import type { CharacterManagementHubResource } from '../../main/domain/characterManagementHubModule';
import type { CaptchaPassResource } from '../../main/features/captcha/useCaptchaPassMaintenance';
import type { HofCharacter, HofCharacterDetail } from '../../main/types/api';
import { focusedAccessibilityNodes, loadWithRnStubs, resetRnTestHarness } from './rnTestHarness';

const {
  ui,
  LoginScreen,
  SettingsTabScreen,
  CharacterList,
  CharacterSettingsTransferScreen,
} = loadWithRnStubs(() => ({
  LoginScreen: (require('../../main/screens/LoginScreen') as typeof import('../../main/screens/LoginScreen')).LoginScreen,
  SettingsTabScreen: (require('../../main/screens/SettingsTabScreen') as typeof import('../../main/screens/SettingsTabScreen')).SettingsTabScreen,
  CharacterList: (require('../../main/components/CharacterList') as typeof import('../../main/components/CharacterList')).CharacterList,
  CharacterSettingsTransferScreen: (
    require('../../main/features/characters/transfer/CharacterSettingsTransferScreen') as typeof import('../../main/features/characters/transfer/CharacterSettingsTransferScreen')
  ).CharacterSettingsTransferScreen,
}));

afterEach(async () => {
  resetRnTestHarness();
  await ui.cleanup();
});

function createCharacterHubStub(
  characters: HofCharacter[],
  detail: HofCharacterDetail | null = null,
): CharacterManagementHubResource {
  return {
    characters,
    selectedCharacter: null,
    detail,
    readPreview: undefined,
    isLoading: false,
    errorMessage: null,
    warningMessage: null,
    identityResolution: null,
    patternConflict: null,
    patternOperation: { pending: false, appliedVersion: 0, result: null },
    transfer: {
      sourceCharacter: null,
      targetCharacterId: null,
      request: null,
      preview: null,
      progress: null,
      result: null,
      status: 'idle',
      errorMessage: null,
    },
    deepSync: {
      status: 'idle',
      progress: null,
      job: null,
      preview: null,
      recoveryBusy: false,
      errorMessage: null,
    },
    actions: {
      select: async () => undefined,
      close: () => undefined,
      reloadStored: async () => undefined,
      refresh: async () => undefined,
      dismissPatternConflict: () => undefined,
      openTransfer: async () => undefined,
      clearTransfer: () => undefined,
    },
  };
}

describe('로그인 화면 동작', () => {
  it('상시 보이는 라벨과 접근성 라벨, 플레이스홀더로 입력해 로그인을 제출한다', async () => {
    const submitted: Array<{ loginId: string; password: string }> = [];
    await ui.render(
      React.createElement(LoginScreen, {
        errorMessage: null,
        isSubmitting: false,
        onSubmit: async (loginId, password) => {
          submitted.push({ loginId, password });
        },
      }),
    );

    assert.ok(ui.screen.getByText('HOF ID'));
    assert.ok(ui.screen.getByText('비밀번호'));
    const idInput = ui.screen.getByLabelText('HOF ID');
    const passwordInput = ui.screen.getByLabelText('비밀번호');
    assert.equal(idInput, ui.screen.getByPlaceholderText('HOF ID'));
    assert.equal(passwordInput, ui.screen.getByPlaceholderText('비밀번호'));

    const user = ui.userEvent.setup();
    await user.type(idInput, 'guild-master');
    await user.type(passwordInput, 'obsidian-secret');
    await user.press(ui.screen.getByRole('button', { name: '로그인' }));

    assert.deepEqual(submitted, [{ loginId: 'guild-master', password: 'obsidian-secret' }]);
  });

  it('입력이 비어 있으면 제출하지 않고 안내 오류를 표시한다', async () => {
    let calls = 0;
    await ui.render(
      React.createElement(LoginScreen, {
        errorMessage: null,
        isSubmitting: false,
        onSubmit: async () => {
          calls += 1;
        },
      }),
    );

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: '로그인' }));

    assert.equal(calls, 0);
    assert.ok(ui.screen.getByRole('alert'));
    assert.ok(ui.screen.getByText('아이디와 비밀번호를 입력하세요.'));
  });
});

describe('캐릭터 목록 생애주기 탭 및 포커스 복원', () => {
  const activeCharacter: HofCharacter = {
    id: 1,
    hofCharacterId: '101',
    name: '아르테',
    job: '기사',
    level: 25,
    patternSlotCount: 2,
    lifecycle: 'ACTIVE',
    revision: 'r1',
  };

  it('사라짐과 보관함 캐릭터가 모두 0명이면 생애주기 탭바를 숨긴다', async () => {
    await ui.render(
      React.createElement(CharacterList, {
        characterHub: createCharacterHubStub([activeCharacter]),
      }),
    );

    assert.ok(ui.screen.getByText('아르테'));
    assert.equal(ui.screen.queryByRole('button', { name: '캐릭터' }), null);
    assert.equal(ui.screen.queryByRole('button', { name: '사라짐' }), null);
    assert.equal(ui.screen.queryByRole('button', { name: '보관함' }), null);
  });

  it('생애주기 탭이 숨겨진 상태에서 돌아올 대상 행이 없으면 접근성 포커스를 검색 입력으로 복원한다', async () => {
    const otherCharacter: HofCharacter = {
      ...activeCharacter,
      id: 2,
      hofCharacterId: '102',
      name: '벨라',
    };
    const { rerender } = await ui.render(
      React.createElement(CharacterList, {
        characterHub: createCharacterHubStub([activeCharacter, otherCharacter]),
        active: true,
      }),
    );

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: /아르테/ }));

    await rerender(
      React.createElement(CharacterList, {
        characterHub: createCharacterHubStub([otherCharacter]),
        active: false,
      }),
    );
    await rerender(
      React.createElement(CharacterList, {
        characterHub: createCharacterHubStub([otherCharacter]),
        active: true,
      }),
    );

    const searchInput = ui.screen.getByLabelText('캐릭터 검색');
    assert.equal(focusedAccessibilityNodes.at(-1), searchInput);
  });

  it('사라짐 또는 보관함 캐릭터가 1명 이상이면 공용 SegmentedControl을 표시하고 전환한다', async () => {
    const missingCharacter: HofCharacter = {
      ...activeCharacter,
      id: 2,
      hofCharacterId: '102',
      name: '실종된 기사',
      lifecycle: 'MISSING',
    };

    await ui.render(
      React.createElement(CharacterList, {
        characterHub: createCharacterHubStub([activeCharacter, missingCharacter]),
      }),
    );

    const activeTab = ui.screen.getByRole('button', { name: '캐릭터' });
    const missingTab = ui.screen.getByRole('button', { name: '사라짐' });
    const archivedTab = ui.screen.getByRole('button', { name: '보관함' });
    assert.equal(activeTab.props.accessibilityState?.selected, true);
    assert.equal(missingTab.props.accessibilityState?.selected, false);
    assert.ok(ui.screen.getByText('캐릭터 1'));
    assert.ok(ui.screen.getByText('사라짐 1'));
    assert.ok(ui.screen.getByText('보관함 0'));
    assert.ok(archivedTab);

    const user = ui.userEvent.setup();
    await user.press(missingTab);
    assert.ok(ui.screen.getByText('실종된 기사'));
    assert.ok(ui.screen.getByRole('button', { name: '새 ID 연결' }));
    assert.ok(ui.screen.getByRole('button', { name: '설정 복사' }));
    assert.ok(ui.screen.getByRole('button', { name: '보관' }));
  });
});

describe('캐릭터 설정 가져오기 화면', () => {
  it('공용 ScreenHeader와 SegmentedControl 탭으로 원본 생애주기를 전환하고 뒤로 돌아간다', async () => {
    let backed = 0;
    const targetCharacter: HofCharacter = {
      id: 1,
      hofCharacterId: '101',
      name: '아르테',
      job: '기사',
      level: 25,
      patternSlotCount: 2,
      lifecycle: 'ACTIVE',
      revision: 'r1',
    };
    const archivedSource: HofCharacter = {
      ...targetCharacter,
      id: 2,
      hofCharacterId: '102',
      name: '보관 기사',
      lifecycle: 'ARCHIVED',
    };
    const detail = {
      id: 1,
      hofCharacterId: '101',
      name: '아르테',
      job: '기사',
      level: 25,
      lifecycle: 'ACTIVE',
      revision: 'r1',
      patternSlots: [],
      learnedSkills: [],
      learnableSkills: [],
      positionGuard: { position: 'front', guardValue: '', guardText: '' },
    } as unknown as HofCharacterDetail;

    await ui.render(
      React.createElement(CharacterSettingsTransferScreen, {
        characterHub: createCharacterHubStub([targetCharacter, archivedSource], detail),
        onBack: () => {
          backed += 1;
        },
        backLabel: '패턴',
      }),
    );

    assert.ok(ui.screen.getByRole('header', { name: '설정 가져오기' }));
    const archivedTab = ui.screen.getByRole('tab', { name: '보관함' });
    assert.equal(archivedTab.parent?.props.accessibilityRole, 'tablist');

    const user = ui.userEvent.setup();
    await user.press(archivedTab);
    assert.ok(ui.screen.getByText('보관 기사'));

    await user.press(ui.screen.getByRole('button', { name: '패턴으로 돌아가기' }));
    assert.equal(backed, 1);
  });
});

describe('설정 탭 화면 레이아웃 및 동작', () => {
  it('공용 ScreenHeader와 3개 통행증 상태 그룹, 로그아웃 동작을 제공한다', async () => {
    let backed = 0;
    let loggedOut = 0;
    const passState = {
      enabled: true,
      authSuspended: false,
      passState: 'VALID' as const,
      remainingSeconds: 600,
      validUntil: new Date(Date.now() + 600_000).toISOString(),
      observedAt: '2026-12-11T08:00:00Z',
      nextRefreshAt: '2026-12-11T08:45:00Z',
      nextAuthenticationAt: '2026-12-11T09:00:00Z',
      lastAttemptAt: '2026-12-11T08:00:00Z',
      lastResult: 'VALID_CONFIRMED' as const,
      manualChallengeId: null,
      lifecycleState: 'VALID' as const,
      userActionRequired: false,
    };
    const passResource: CaptchaPassResource = {
      state: passState,
      busy: false,
      errorMessage: null,
      warning: null,
      manualAvailable: true,
      load: async () => passState,
      refresh: async () => passState,
      updateEnabled: async () => passState,
    };

    await ui.render(
      React.createElement(SettingsTabScreen, {
        authenticated: true,
        onBack: () => {
          backed += 1;
        },
        onLogout: () => {
          loggedOut += 1;
        },
        onOpenCaptcha: () => undefined,
        passMaintenance: passResource,
      }),
    );

    assert.ok(ui.screen.getByRole('header', { name: '설정' }));
    assert.ok(ui.screen.getByText('핵심 상태'));
    assert.ok(ui.screen.getByText('예정 시각'));
    assert.equal(ui.screen.getAllByText('최근 관측').length, 2);
    assert.ok(ui.screen.getByText('정책'));
    assert.ok(ui.screen.getByText('다음 인증'));
    assert.ok(ui.screen.getByText('최근 결과'));

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: '홈으로 돌아가기' }));
    await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
    assert.equal(backed, 1);
    assert.equal(loggedOut, 1);
  });
});
