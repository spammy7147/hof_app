import { BarChart3, Home, LucideIcon, Store, Swords, UsersRound } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MAIN_TABS, MainTabId } from '../domain/mainTabs';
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
 * 앱 하단의 고정 탭 바다.
 */
export function BottomTabBar({ activeTabId, onChangeTab }: BottomTabBarProps) {
  return (
    <View style={styles.container}>
      <View style={styles.tabRow}>
        {MAIN_TABS.map((tab) => {
          const Icon = tabIcons[tab.id];
          const active = tab.id === activeTabId;

          return (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              key={tab.id}
              onPress={() => onChangeTab(tab.id)}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            >
              <View style={[styles.activeIndicator, active && styles.activeIndicatorVisible]} />
              <Icon
                color={active ? theme.colors.primary : theme.colors.textMuted}
                size={20}
                strokeWidth={active ? 2.2 : 1.75}
              />
              <Text style={[styles.label, active && styles.activeLabel]}>{tab.label}</Text>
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
    paddingBottom: 0,
    paddingTop: 0,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tab: {
    position: 'relative',
    width: '20%',
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    paddingVertical: theme.spacing.sm,
  },
  activeIndicator: {
    position: 'absolute',
    top: 0,
    width: 24,
    height: 2,
    borderRadius: theme.radius.pill,
    backgroundColor: 'transparent',
  },
  activeIndicatorVisible: {
    backgroundColor: theme.colors.primary,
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
