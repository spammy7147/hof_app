import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import React from 'react';

import { theme } from '../../main/styles/theme';
import { loadWithRnStubs, resetRnTestHarness } from './rnTestHarness';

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
  CompactSwitch,
  CompactSwitchWeb,
} = loadWithRnStubs(() => ({
  ScreenHeader: (require('../../main/components/ScreenHeader') as typeof import('../../main/components/ScreenHeader')).ScreenHeader,
  SegmentedControl: (require('../../main/components/SegmentedControl') as typeof import('../../main/components/SegmentedControl')).SegmentedControl,
  PrimaryButton: (require('../../main/components/PrimaryButton') as typeof import('../../main/components/PrimaryButton')).PrimaryButton,
  SectionCard: (require('../../main/components/SectionCard') as typeof import('../../main/components/SectionCard')).SectionCard,
  CardDivider: (require('../../main/components/SectionCard') as typeof import('../../main/components/SectionCard')).CardDivider,
  AppModal: (require('../../main/components/AppModal') as typeof import('../../main/components/AppModal')).AppModal,
  FormField: (require('../../main/components/FormField') as typeof import('../../main/components/FormField')).FormField,
  ThemedTextInput: (require('../../main/components/FormField') as typeof import('../../main/components/FormField')).ThemedTextInput,
  BottomTabBar: (require('../../main/components/BottomTabBar') as typeof import('../../main/components/BottomTabBar')).BottomTabBar,
  CompactSwitch: (require('../../main/components/CompactSwitch') as typeof import('../../main/components/CompactSwitch')).CompactSwitch,
  CompactSwitchWeb: (require('../../main/components/CompactSwitch.web') as typeof import('../../main/components/CompactSwitch.web')).CompactSwitch,
}));

afterEach(async () => {
  resetRnTestHarness();
  await ui.cleanup();
});

describe('ScreenHeader 공용 헤더', () => {
  it('제목·부제·우측 액션 슬롯을 표시하고 뒤로가기 버튼과 titleRef를 연결한다', async () => {
    let backed = 0;
    const titleRef = React.createRef<never>();
    await ui.render(
      React.createElement(ScreenHeader, {
        title: '설정',
        titleRef,
        subtitle: '통행증 및 계정 관리',
        right: React.createElement('Text', null, '우측슬롯'),
      }),
    );

    const header = ui.screen.getByRole('header', { name: '설정' });
    assert.ok(header);
    assert.equal(titleRef.current, header);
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

    await ui.cleanup();
    await ui.render(
      React.createElement(ScreenHeader, {
        title: '폴더 관리',
        onBack: () => {
          backed += 10;
        },
        backAccessibilityLabel: '폴더 편집 종료',
        backDisabled: true,
      }),
    );
    const disabledBack = ui.screen.getByRole('button', { name: '폴더 편집 종료' });
    assert.equal(disabledBack.props.accessibilityState?.disabled, true);
    await user.press(disabledBack);
    assert.equal(backed, 1);
  });
});

describe('SegmentedControl 공용 세그먼트 바', () => {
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

  it('containerRole과 itemRole을 tablist/tab으로 지정하고 disabled 시 전환을 막는다', async () => {
    const selectedValues: string[] = [];
    await ui.render(
      React.createElement(SegmentedControl<'a' | 'b'>, {
        options: [
          { value: 'a', label: '활성', accessibilityLabel: '활성 목록' },
          { value: 'b', label: '보관함' },
        ],
        value: 'b',
        disabled: true,
        onChange: (next) => {
          selectedValues.push(next);
        },
        containerRole: 'tablist',
        itemRole: 'tab',
      }),
    );

    const activeTab = ui.screen.getByRole('tab', { name: '보관함' });
    const inactiveTab = ui.screen.getByRole('tab', { name: '활성 목록' });
    assert.equal(activeTab.parent?.props.accessibilityRole, 'tablist');
    assert.equal(inactiveTab.props.accessibilityState?.selected, false);
    assert.equal(inactiveTab.props.accessibilityState?.disabled, true);
    assert.equal(activeTab.props.accessibilityState?.selected, true);

    const user = ui.userEvent.setup();
    await user.press(inactiveTab);
    assert.deepEqual(selectedValues, []);
  });
});

describe('PrimaryButton 공용 버튼', () => {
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

describe('SectionCard 공용 카드', () => {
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

describe('AppModal 공용 모달', () => {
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

describe('FormField와 ThemedTextInput 공용 입력', () => {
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

type JsonElement = {
  type: string;
  props: Record<string, unknown>;
  children?: unknown[] | null;
};

function findJsonNodes(node: unknown, targetType: string): JsonElement[] {
  if (node == null || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap((child) => findJsonNodes(child, targetType));
  const element = node as JsonElement;
  const matches = element.type === targetType ? [element] : [];
  const childMatches = Array.isArray(element.children)
    ? element.children.flatMap((child) => findJsonNodes(child, targetType))
    : [];
  return [...matches, ...childMatches];
}

describe('CompactSwitch 공용 스위치', () => {
  it('네이티브 스위치에서 trackColor와 thumbColor를 생략하면 옵시디언 기본 토큰을 적용하고 상태를 전환한다', async () => {
    const toggled: boolean[] = [];
    const { rerender } = await ui.render(
      React.createElement(CompactSwitch, {
        accessibilityLabel: '자동 갱신',
        value: false,
        onValueChange: (next) => {
          toggled.push(next);
        },
      }),
    );

    const switchControl = ui.screen.getByRole('switch', { name: '자동 갱신' });
    const [nativeSwitchOff] = findJsonNodes(ui.screen.toJSON(), 'Switch');
    assert.ok(nativeSwitchOff);
    assert.deepEqual(nativeSwitchOff.props.trackColor, {
      false: theme.colors.borderDefault,
      true: theme.colors.primary,
    });
    assert.equal(nativeSwitchOff.props.thumbColor, theme.colors.textMuted);

    const user = ui.userEvent.setup();
    await user.press(switchControl);
    assert.deepEqual(toggled, [true]);

    await rerender(
      React.createElement(CompactSwitch, {
        accessibilityLabel: '자동 갱신',
        value: true,
        onValueChange: (next) => {
          toggled.push(next);
        },
      }),
    );
    const [nativeSwitchOn] = findJsonNodes(ui.screen.toJSON(), 'Switch');
    assert.ok(nativeSwitchOn);
    assert.equal(nativeSwitchOn.props.thumbColor, theme.colors.primaryInk);
  });

  it('웹 스위치에서 꺼짐 상태의 트랙과 썸에 어두운 primaryInk 대신 대비되는 기본 토큰을 적용한다', async () => {
    const { rerender } = await ui.render(
      React.createElement(CompactSwitchWeb, {
        accessibilityLabel: '웹 자동 갱신',
        value: false,
        onValueChange: () => undefined,
      }),
    );

    const spansOff = findJsonNodes(ui.screen.toJSON(), 'span');
    assert.equal((spansOff[0].props.style as { background?: string }).background, theme.colors.borderDefault);
    assert.equal((spansOff[1].props.style as { background?: string }).background, theme.colors.textMuted);

    await rerender(
      React.createElement(CompactSwitchWeb, {
        accessibilityLabel: '웹 자동 갱신',
        value: true,
        onValueChange: () => undefined,
      }),
    );

    const spansOn = findJsonNodes(ui.screen.toJSON(), 'span');
    assert.equal((spansOn[0].props.style as { background?: string }).background, theme.colors.primary);
    assert.equal((spansOn[1].props.style as { background?: string }).background, theme.colors.primaryInk);
  });
});

describe('BottomTabBar 하단 탭 바', () => {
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
