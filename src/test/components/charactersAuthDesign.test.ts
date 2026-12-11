import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import type { CharacterManagementHubResource } from '../../main/domain/characterManagementHubModule';
import type { CaptchaPassResource } from '../../main/features/captcha/useCaptchaPassMaintenance';
import type { HofCharacter } from '../../main/types/api';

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

type FlatListProps<T> = {
  data?: T[];
  renderItem?: (info: { item: T; index: number }) => React.ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ListEmptyComponent?: React.ReactNode;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
};

const flatList = <T,>(props: FlatListProps<T>) => {
  const items = props.data ?? [];
  return React.createElement(
    'View',
    { ...props, data: undefined, renderItem: undefined },
    props.ListHeaderComponent,
    items.length === 0
      ? props.ListEmptyComponent
      : items.map((item, index) =>
          React.createElement(
            React.Fragment,
            { key: props.keyExtractor ? props.keyExtractor(item, index) : String(index) },
            props.renderItem?.({ item, index }),
          ),
        ),
    props.ListFooterComponent,
  );
};

const stubModules: Record<string, unknown> = {
  'react-native': {
    View: 'View',
    Text: 'Text',
    TextInput: 'TextInput',
    ScrollView: 'ScrollView',
    Image: 'Image',
    FlatList: flatList,
    Pressable: pressable,
    Switch: 'Switch',
    ActivityIndicator: 'ActivityIndicator',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Keyboard: { dismiss: () => undefined },
    Modal: (props: { visible?: boolean; children?: React.ReactNode }) =>
      props.visible === false ? null : React.createElement('Modal', props, props.children),
    Platform: {
      OS: 'android',
      select: (values: { android?: unknown; default?: unknown }) => values.android ?? values.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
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
    const { LoginScreen } = require('../../main/screens/LoginScreen') as typeof import('../../main/screens/LoginScreen');
    const { SettingsTabScreen } = require('../../main/screens/SettingsTabScreen') as typeof import('../../main/screens/SettingsTabScreen');
    const { CharacterList } = require('../../main/components/CharacterList') as typeof import('../../main/components/CharacterList');
    return { ui, LoginScreen, SettingsTabScreen, CharacterList };
  } finally {
    modules._load = originalLoad;
  }
}

const { ui, LoginScreen, SettingsTabScreen, CharacterList } = loadModules();

afterEach(async () => {
  await ui.cleanup();
});

function createCharacterHubStub(characters: HofCharacter[]): CharacterManagementHubResource {
  return {
    characters,
    selectedCharacter: null,
    detail: null,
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

describe('LoginScreen Obsidian Guild Ledger design', () => {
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

describe('CharacterList lifecycle SegmentedControl visibility', () => {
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
  });
});

describe('SettingsTabScreen Obsidian Guild Ledger layout', () => {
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

describe('Ticket #15 static design-token contract across all owned files', () => {
  function listTsFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) return listTsFiles(fullPath);
      return /\.(ts|tsx)$/.test(entry.name) ? [fullPath] : [];
    });
  }

  const appRoot = path.resolve(__dirname, '..', '..', '..');
  const ownedFiles = [
    'src/main/App.tsx',
    'src/main/screens/LoginScreen.tsx',
    'src/main/screens/SettingsTabScreen.tsx',
    'src/main/screens/PlaceholderTabScreen.tsx',
    'src/main/components/CharacterList.tsx',
    'src/main/components/CharacterDetail.tsx',
    'src/main/components/PartyPresetFolderEditor.tsx',
    'src/main/components/PartyPresetFolderPicker.tsx',
    'src/main/components/PartyPresetList.tsx',
    'src/main/components/PartyPresetPickerModal.tsx',
    'src/main/components/PartyPresetSearchResults.tsx',
    'src/main/components/PartyPresetTree.tsx',
    'src/main/components/CaptchaChallengeModal.tsx',
    'src/main/features/update/RequiredUpdateGate.tsx',
  ]
    .map((rel) => path.join(appRoot, rel))
    .concat(listTsFiles(path.join(appRoot, 'src/main/features/characters')));

  it('소유 파일 전체에 원시 색상, 레거시 색상 별칭, 800/900 굵기, borderLeftWidth, 직접 Modal이 0건이다', () => {
    const violations: string[] = [];

    for (const file of ownedFiles) {
      const source = readFileSync(file, 'utf8');
      const rel = path.relative(appRoot, file);
      if (/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(source)) {
        violations.push(`${rel}: raw hex/rgb/rgba literal`);
      }
      if (/\btheme\.colors\.(accentGreen|accentBlue|accentAmber|accentAmberDark|statusGreen|buttonText)\b/.test(source)) {
        violations.push(`${rel}: legacy color alias`);
      }
      if (/fontWeight\s*:\s*['"](800|900)['"]/.test(source)) {
        violations.push(`${rel}: forbidden fontWeight 800/900`);
      }
      if (/\bborderLeftWidth\b/.test(source)) {
        violations.push(`${rel}: forbidden borderLeftWidth`);
      }
      if (/<Modal\b/.test(source)) {
        violations.push(`${rel}: direct <Modal> usage instead of AppModal`);
      }
    }

    assert.deepEqual(violations, []);
  });
});
