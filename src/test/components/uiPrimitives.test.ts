import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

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
  'lucide-react-native': new Proxy({}, { get: () => 'Icon' }),
};

function loadPrimitives() {
  type Loader = (request: string, parent: NodeModule | undefined, isMain: boolean) => unknown;
  const modules = Module as unknown as { _load: Loader };
  const originalLoad = modules._load;
  modules._load = (request, parent, isMain) => {
    if (Object.hasOwn(stubModules, request)) return stubModules[request];
    return originalLoad(request, parent, isMain);
  };
  try {
    const ui = require('@testing-library/react-native/pure') as typeof import('@testing-library/react-native/pure');
    const { ScreenHeader } = require('../../main/components/ScreenHeader') as typeof import('../../main/components/ScreenHeader');
    const { SegmentedControl } = require('../../main/components/SegmentedControl') as typeof import('../../main/components/SegmentedControl');
    const { PrimaryButton } = require('../../main/components/PrimaryButton') as typeof import('../../main/components/PrimaryButton');
    const { SectionCard, CardDivider } = require('../../main/components/SectionCard') as typeof import('../../main/components/SectionCard');
    const { AppModal } = require('../../main/components/AppModal') as typeof import('../../main/components/AppModal');
    const { FormField, ThemedTextInput } = require('../../main/components/FormField') as typeof import('../../main/components/FormField');
    const { BottomTabBar } = require('../../main/components/BottomTabBar') as typeof import('../../main/components/BottomTabBar');
    return {
      ui,
      ScreenHeader,
      SegmentedControl,
      PrimaryButton,
      SectionCard,
      CardDivider,
      AppModal,
      FormField,
      ThemedTextInput,
      BottomTabBar,
    };
  } finally {
    modules._load = originalLoad;
  }
}

const {
  ui,
  ScreenHeader,
  SegmentedControl,
  PrimaryButton,
  SectionCard,
  CardDivider,
  AppModal,
  FormField,
  ThemedTextInput,
  BottomTabBar,
} = loadPrimitives();

afterEach(async () => {
  await ui.cleanup();
});

describe('ScreenHeader', () => {
  it('제목·부제·우측 액션 슬롯을 표시하고 뒤로가기 버튼이 주어질 때만 렌더링한다', async () => {
    let backed = 0;
    await ui.render(
      React.createElement(ScreenHeader, {
        title: '설정',
        subtitle: '통행증 및 계정 관리',
        right: React.createElement('Text', null, '우측슬롯'),
      }),
    );

    assert.ok(ui.screen.getByRole('header', { name: '설정' }));
    assert.ok(ui.screen.getByText('통행증 및 계정 관리'));
    assert.ok(ui.screen.getByText('우측슬롯'));
    assert.equal(ui.screen.queryByRole('button', { name: '뒤로 가기' }), null);

    await ui.cleanup();
    await ui.render(
      React.createElement(ScreenHeader, {
        title: '설정',
        onBack: () => {
          backed += 1;
        },
        backAccessibilityLabel: '홈으로 돌아가기',
      }),
    );

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: '홈으로 돌아가기' }));
    assert.equal(backed, 1);
  });
});

describe('SegmentedControl', () => {
  it('선택 상태를 접근성으로 노출하고 탭 시 새 값을 전달한다', async () => {
    const selectedValues: string[] = [];
    await ui.render(
      React.createElement(SegmentedControl<'characters' | 'presets'>, {
        options: [
          { value: 'characters', label: '캐릭터창' },
          { value: 'presets', label: '프리셋' },
        ],
        value: 'characters',
        onChange: (next) => {
          selectedValues.push(next);
        },
        itemRole: 'button',
      }),
    );

    const charBtn = ui.screen.getByRole('button', { name: '캐릭터창' });
    const presetBtn = ui.screen.getByRole('button', { name: '프리셋' });
    assert.equal(charBtn.props.accessibilityState?.selected, true);
    assert.equal(presetBtn.props.accessibilityState?.selected, false);

    const user = ui.userEvent.setup();
    await user.press(presetBtn);
    assert.deepEqual(selectedValues, ['presets']);
  });

  it('containerRole과 itemRole을 tablist/tab으로 지정할 수 있다', async () => {
    await ui.render(
      React.createElement(SegmentedControl<'a' | 'b'>, {
        options: [
          { value: 'a', label: '활성', accessibilityLabel: '활성 목록' },
          { value: 'b', label: '보관함' },
        ],
        value: 'b',
        onChange: () => {},
        containerRole: 'tablist',
        itemRole: 'tab',
      }),
    );

    const activeTab = ui.screen.getByRole('tab', { name: '보관함' });
    assert.equal(activeTab.parent?.props.accessibilityRole, 'tablist');
    assert.equal(ui.screen.getByRole('tab', { name: '활성 목록' }).props.accessibilityState?.selected, false);
    assert.equal(activeTab.props.accessibilityState?.selected, true);
  });
});

describe('PrimaryButton', () => {
  it('로딩 중에도 라벨과 접근성 이름을 유지하고 중복 입력을 막는다', async () => {
    let presses = 0;
    await ui.render(
      React.createElement(PrimaryButton, {
        label: '저장',
        loading: true,
        onPress: () => {
          presses += 1;
        },
      }),
    );

    const button = ui.screen.getByRole('button', { name: '저장' });
    assert.equal(button.props.accessibilityState?.disabled, true);
    assert.equal(button.props.accessibilityState?.busy, true);
    assert.ok(ui.screen.getByText('저장'));

    const user = ui.userEvent.setup();
    await user.press(button);
    assert.equal(presses, 0);
  });

  it('비활성 상태에서는 호출되지 않고 일반 상태에서는 onPress를 호출한다', async () => {
    let presses = 0;
    await ui.render(
      React.createElement(PrimaryButton, {
        label: '삭제',
        variant: 'danger',
        size: 'compact',
        disabled: true,
        onPress: () => {
          presses += 1;
        },
      }),
    );

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: '삭제' }));
    assert.equal(presses, 0);

    await ui.cleanup();
    await ui.render(
      React.createElement(PrimaryButton, {
        label: '적용',
        variant: 'ghost',
        size: 'compact',
        accessibilityLabel: '프리셋 적용',
        onPress: () => {
          presses += 1;
        },
      }),
    );
    await user.press(ui.screen.getByRole('button', { name: '프리셋 적용' }));
    assert.equal(presses, 1);
  });
});

describe('SectionCard', () => {
  it('제목·우측 슬롯·본문과 CardDivider를 함께 렌더링한다', async () => {
    await ui.render(
      React.createElement(
        SectionCard,
        {
          title: '통행증 상태',
          right: React.createElement('Text', null, '정상'),
          accessibilityLabel: '통행증 상태 카드',
        },
        React.createElement('Text', null, '첫 번째 행'),
        React.createElement(CardDivider),
        React.createElement('Text', null, '두 번째 행'),
      ),
    );

    assert.ok(ui.screen.getByLabelText('통행증 상태 카드'));
    assert.ok(ui.screen.getByText('통행증 상태'));
    assert.ok(ui.screen.getByText('정상'));
    assert.ok(ui.screen.getByText('첫 번째 행'));
    assert.ok(ui.screen.getByText('두 번째 행'));
  });
});

describe('AppModal', () => {
  it('visible이 false면 내용을 렌더링하지 않고 true면 제목·부제·본문·푸터와 배경 닫기를 제공한다', async () => {
    let closed = 0;
    await ui.render(
      React.createElement(AppModal, {
        visible: false,
        onClose: () => {
          closed += 1;
        },
        title: '프리셋 삭제',
        children: React.createElement('Text', null, '숨겨진 본문'),
      }),
    );
    assert.equal(ui.screen.queryByText('숨겨진 본문'), null);

    await ui.cleanup();
    await ui.render(
      React.createElement(AppModal, {
        visible: true,
        onClose: () => {
          closed += 1;
        },
        title: '프리셋 삭제',
        subtitle: '되돌릴 수 없습니다.',
        footer: React.createElement(PrimaryButton, {
          label: '닫기',
          variant: 'secondary',
          onPress: () => {
            closed += 10;
          },
        }),
        children: React.createElement('Text', null, '정말 삭제할까요?'),
      }),
    );

    assert.ok(ui.screen.getByRole('header', { name: '프리셋 삭제' }));
    assert.ok(ui.screen.getByText('되돌릴 수 없습니다.'));
    assert.ok(ui.screen.getByText('정말 삭제할까요?'));

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: '닫기' }));
    assert.equal(closed, 10);

    await user.press(ui.screen.getByRole('button', { name: '모달 배경 닫기' }));
    assert.equal(closed, 11);
  });

  it('sheet와 fullscreen 프레젠테이션을 렌더링하고 backdropDismissible=false일 때 배경 탭을 막는다', async () => {
    let closed = 0;
    await ui.render(
      React.createElement(AppModal, {
        visible: true,
        onClose: () => {
          closed += 1;
        },
        presentation: 'sheet',
        backdropDismissible: false,
        title: '바텀 시트',
        children: React.createElement('Text', null, '시트 내용'),
      }),
    );

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('button', { name: '모달 배경 닫기' }));
    assert.equal(closed, 0);
    assert.ok(ui.screen.getByText('시트 내용'));

    await ui.cleanup();
    await ui.render(
      React.createElement(AppModal, {
        visible: true,
        onClose: () => {
          closed += 1;
        },
        presentation: 'fullscreen',
        title: '전체 모달',
        children: React.createElement('Text', null, '전체 화면 본문'),
      }),
    );

    assert.ok(ui.screen.getByRole('header', { name: '전체 모달' }));
    assert.ok(ui.screen.getByText('전체 화면 본문'));
    assert.equal(ui.screen.queryByRole('button', { name: '모달 배경 닫기' }), null);
  });
});

describe('FormField & ThemedTextInput', () => {
  it('상시 라벨·힌트·오류 알림과 입력 동작을 제공한다', async () => {
    const typed: string[] = [];
    await ui.render(
      React.createElement(FormField, {
        label: 'HOF ID',
        hint: '영문과 숫자만 입력합니다.',
        error: '아이디를 입력하세요.',
        children: React.createElement(ThemedTextInput, {
          accessibilityLabel: 'HOF ID',
          placeholder: 'HOF ID',
          value: '',
          error: true,
          onChangeText: (text) => {
            typed.push(text);
          },
        }),
      }),
    );

    assert.ok(ui.screen.getByText('HOF ID'));
    assert.ok(ui.screen.getByText('영문과 숫자만 입력합니다.'));
    assert.ok(ui.screen.getByRole('alert'));
    assert.ok(ui.screen.getByText('아이디를 입력하세요.'));

    const user = ui.userEvent.setup();
    await user.type(ui.screen.getByPlaceholderText('HOF ID'), 'abc');
    assert.deepEqual(typed, ['a', 'b', 'c']);
  });
});

describe('BottomTabBar', () => {
  it('활성 탭의 선택 상태를 노출하고 탭 선택 시 콜백을 호출한다', async () => {
    const changed: string[] = [];
    await ui.render(
      React.createElement(BottomTabBar, {
        activeTabId: 'home',
        onChangeTab: (tabId) => {
          changed.push(tabId);
        },
      }),
    );

    assert.equal(ui.screen.getByRole('tab', { name: '홈' }).props.accessibilityState?.selected, true);
    assert.equal(ui.screen.getByRole('tab', { name: '캐릭' }).props.accessibilityState?.selected, false);

    const user = ui.userEvent.setup();
    await user.press(ui.screen.getByRole('tab', { name: '캐릭' }));
    assert.deepEqual(changed, ['characters']);
  });
});
