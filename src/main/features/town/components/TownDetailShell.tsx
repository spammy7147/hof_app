import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ScreenHeader } from '../../../components/ScreenHeader';
import type { TownMenu } from '../../../domain/townMenus';
import { focusAccessibilityTarget, getAccessibilityFocusTarget } from '../../../platform/accessibilityFocus';
import { theme } from '../../../styles/theme';

type TownDetailShellProps = {
  menu: TownMenu;
  onBack: () => void;
  children: ReactNode;
};

/** 하단 마을 탭을 유지하면서 기능별 panel을 담는 공통 상세 화면이다. */
export function TownDetailShell({ menu, onBack, children }: TownDetailShellProps) {
  const titleRef = useRef<Text>(null);

  useEffect(() => {
    const headerHandle = getAccessibilityFocusTarget(titleRef.current);
    if (headerHandle != null) focusAccessibilityTarget(headerHandle);
  }, [menu.id]);

  return (
    <View style={styles.container}>
      <View style={styles.headerContainer}>
        <ScreenHeader
          title={menu.label}
          titleRef={titleRef}
          subtitle={`마을 · ${categoryLabel(menu.categoryId)}`}
          onBack={onBack}
          backAccessibilityLabel="마을 메뉴 목록으로"
        />
      </View>

      <View style={styles.body}>{children}</View>
    </View>
  );
}

function categoryLabel(categoryId: TownMenu['categoryId']): string {
  const labels: Record<TownMenu['categoryId'], string> = {
    life: '생활',
    market: '시장',
    pvp: 'PVP',
    agency: '알선소',
    home: '자택',
    smithy: '대장간',
    arcade: '상점가',
    card: '카드 가게',
    special: '특수 시설',
  };
  return labels[categoryId];
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: theme.spacing.sm,
  },
  headerContainer: {
    marginHorizontal: theme.layout.screenPadding,
    marginTop: theme.spacing.sm,
    paddingBottom: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.borderSubtle,
  },
  body: {
    flex: 1,
    minHeight: 0,
    gap: theme.spacing.xs,
  },
});
