import { Image } from 'expo-image';
import { FlatList, Platform, Pressable, StyleSheet, Text, View, type View as NativeView } from 'react-native';

import type { TownMenu, TownMenuId } from '../../../domain/townMenus';
import { TOWN_ICON_SOURCES } from '../../../screens/townAssets';
import { theme } from '../../../styles/theme';

type TownMenuGridProps = {
  menus: readonly TownMenu[];
  selectedMenuId: TownMenuId | null;
  onSelectMenu: (menuId: TownMenuId) => void;
  onMenuTriggerRef?: (menuId: TownMenuId, node: NativeView | null) => void;
};

/** 마을 기능을 긴 이름과 글자 확대에 맞춰 늘어나는 3열 카드로 표시한다. */
export function TownMenuGrid({
  menus,
  selectedMenuId,
  onSelectMenu,
  onMenuTriggerRef,
}: TownMenuGridProps) {
  return (
    <FlatList
      columnWrapperStyle={styles.row}
      data={[...menus]}
      // 외부 ScrollView가 이동을 맡으므로 복귀 직후에도 전체 메뉴 높이가 필요하다.
      initialNumToRender={menus.length}
      keyExtractor={({ id }) => id}
      ListEmptyComponent={<EmptyMenuList />}
      numColumns={3}
      renderItem={({ item }) => {
        const selected = item.id === selectedMenuId;
        return (
          <View style={styles.cell}>
            <Pressable
              accessibilityLabel={`${item.label} 열기`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onSelectMenu(item.id)}
              ref={(node) => onMenuTriggerRef?.(item.id, node)}
              style={({ pressed }) => [
                styles.card,
                selected && styles.selectedCard,
                pressed && styles.pressed,
              ]}
            >
              <Image
                accessible={false}
                contentFit="contain"
                source={TOWN_ICON_SOURCES[item.iconId]}
                style={styles.icon}
              />
              <Text
                style={[styles.label, selected && styles.selectedLabel]}
              >
                {item.label}
              </Text>
            </Pressable>
          </View>
        );
      }}
      scrollEnabled={false}
    />
  );
}

function EmptyMenuList() {
  return (
    <View accessibilityLiveRegion="polite" style={styles.empty}>
      <Text style={styles.emptyTitle}>검색 결과가 없습니다.</Text>
      <Text style={styles.emptyText}>다른 메뉴명이나 분류를 선택해 보세요.</Text>
    </View>
  );
}

const townTouch = Platform.OS === 'android' ? theme.control.touchAndroid : theme.control.touch;
const tileGap = Platform.OS === 'android' ? theme.spacing.lg : theme.layout.rowGap;

const styles = StyleSheet.create({
  row: {
    gap: tileGap,
    marginBottom: tileGap,
  },
  cell: {
    flex: 1,
    maxWidth: '33.333333%',
  },
  card: {
    flex: 1,
    minHeight: townTouch,
    minWidth: townTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
  },
  selectedCard: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  icon: {
    width: theme.icon.decoration,
    height: theme.icon.decoration,
  },
  label: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    textAlign: 'center',
  },
  selectedLabel: {
    color: theme.colors.primary,
  },
  empty: {
    minHeight: 77,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  emptyTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  emptyText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    textAlign: 'center',
  },
  pressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
});
