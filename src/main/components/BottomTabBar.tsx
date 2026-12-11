import { BarChart3, Home, LucideIcon, Store, Swords, UsersRound } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MAIN_TABS, MainTabId } from '../domain/mainTabs';
import { useRovingWebFocus } from '../platform/webAccessibility';
import { theme } from '../styles/theme';

type BottomTabBarProps = {
  activeTabId: MainTabId;
  onChangeTab: (tabId: MainTabId) => void;
};

const tabIcons: Record<MainTabId, LucideIcon> = {
  home: Home,
  battle: Swords,
  characters: UsersRound,
  town: Store,
  data: BarChart3,
};

/**
 * Material 3 필 인디케이터를 갖춘 앱 하단 고정 5탭 바다.
 */
export function BottomTabBar({ activeTabId, onChangeTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const keyboard = useRovingWebFocus(
    MAIN_TABS.findIndex(tab => tab.id === activeTabId),
    index => onChangeTab(MAIN_TABS[index].id),
  );
  return (
    <View style={[styles.container, { paddingBottom: insets.bottom }]}>
      <View {...keyboard.groupProps} accessibilityRole="tablist" style={styles.tabRow}>
        {MAIN_TABS.map((tab, index) => {
          const Icon = tabIcons[tab.id];
          const active = tab.id === activeTabId;

          return (
            <Pressable
              {...keyboard.itemProps(index, 'tab')}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              aria-selected={Platform.OS === 'web' ? active : undefined}
              key={tab.id}
              onPress={() => onChangeTab(tab.id)}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            >
              <View style={[styles.iconPill, active && styles.iconPillActive]}>
                <Icon
                  color={active ? theme.colors.primary : theme.colors.textMuted}
                  size={19}
                  strokeWidth={active ? 2.2 : 1.75}
                />
              </View>
              <Text numberOfLines={1} style={[styles.label, active && styles.activeLabel]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.header,
    paddingTop: 0,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tab: {
    width: '20%',
    minHeight: theme.control.primary,
    minWidth: theme.control.touch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.sm,
  },
  iconPill: {
    width: 44,
    height: 24,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  iconPillActive: {
    backgroundColor: theme.colors.primarySoft,
  },
  pressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  activeLabel: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
});
