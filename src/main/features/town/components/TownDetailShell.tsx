import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';
import { relatedTownMenus, type TownMenu, type TownMenuId } from '../../../domain/townMenus';
import { TownFacilityContext, type TownConfirmation, type TownRefresh, type TownRefreshScope } from '../hooks/useTownFacility';
import { TownQuickSwitch } from './TownQuickSwitch';
import { focusAccessibilityTarget, getAccessibilityFocusTarget } from '../../../platform/accessibilityFocus';
import { theme } from '../../../styles/theme';

type TownDetailShellProps = {
  menu: TownMenu;
  onBack: () => void;
  onSwitch: (menuId: TownMenuId) => void;
  recoveryRefresh?: TownRefresh;
  children: ReactNode;
};

/** 하단 마을 탭을 유지하면서 기능별 panel을 담는 공통 상세 화면이다. */
export function TownDetailShell({ menu, onBack, onSwitch, recoveryRefresh, children }: TownDetailShellProps) {
  const [refreshes, setRefreshes] = useState<Partial<Record<TownRefreshScope, TownRefresh | null>>>({});
  const setRefresh = useCallback((scope: TownRefreshScope, next: TownRefresh | null) => {
    setRefreshes((current) => ({ ...current, [scope]: next }));
  }, []);
  const [confirmation, setConfirmation] = useState<TownConfirmation | null>(null);
  const confirmationRef = useRef<TownConfirmation | null>(null);
  const confirm = (next: TownConfirmation | null) => {
    confirmationRef.current = next;
    setConfirmation(next);
  };
  const refresh = recoveryRefresh ?? refreshes.detail ?? refreshes.facility;
  const related = relatedTownMenus(menu.id);
  const closeConfirmation = () => confirm(null);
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
          right={<PrimaryButton
            label="새로고침"
            variant="secondary"
            size="compact"
            disabled={!refresh || refresh.locked || confirmation != null}
            loading={refresh?.loading}
            onPress={() => { if (refresh) void refresh.reload().catch(() => undefined); }}
          />}
        />
      </View>

      {related.length > 0 ? <TownQuickSwitch
        menus={related}
        selectedId={menu.id}
        disabled={refresh?.locked || confirmation != null}
        onSelect={onSwitch}
      /> : null}
      <TownFacilityContext.Provider value={{ setRefresh, confirm }}>
        <View style={styles.body}>{children}</View>
      </TownFacilityContext.Provider>
      {confirmation ? <AppModal
        visible
        title={confirmation.label + ' 확인'}
        onClose={closeConfirmation}
        footer={<>
          <PrimaryButton label="취소" variant="secondary" onPress={closeConfirmation} />
          <PrimaryButton label={confirmation.label} variant="dangerSolid" onPress={() => {
            const pending = confirmationRef.current;
            closeConfirmation();
            pending?.execute();
          }} />
        </>}
      >
        <Text style={styles.confirmDetail}>{confirmation.detail}</Text>
      </AppModal> : null}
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
  confirmDetail: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
  },
  body: {
    flex: 1,
    minHeight: 0,
    gap: theme.spacing.xs,
  },
});
