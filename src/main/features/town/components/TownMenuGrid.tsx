import { useCallback, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import {
  Dimensions,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type View as NativeView,
} from 'react-native';

import {
  TOWN_GRID_NARROW_BREAKPOINT,
  getTownMenuGridColumns,
  type TownMenu,
  type TownMenuId,
} from '../../../domain/townMenus';
import { TOWN_ICON_SOURCES } from '../../../screens/townAssets';
import { theme } from '../../../styles/theme';

type TownMenuGridProps = {
  menus: readonly TownMenu[];
  selectedMenuId: TownMenuId | null;
  onSelectMenu: (menuId: TownMenuId) => void;
  onMenuTriggerRef?: (menuId: TownMenuId, node: NativeView | null) => void;
  containerWidth?: number;
};

function readInitialWindowWidth(): number {
  const getter = (Dimensions as { get?: (dim: 'window') => { width: number } } | undefined)?.get;
  if (typeof getter !== 'function') return TOWN_GRID_NARROW_BREAKPOINT;
  const width = getter.call(Dimensions, 'window')?.width;
  return Number.isFinite(width) && width > 0 ? width : TOWN_GRID_NARROW_BREAKPOINT;
}

/** 마을 기능을 좁은 폭(360px 미만 2열)과 일반 폭(3열)에 맞춰 늘어나는 반응형 카드로 표시한다. */
export function TownMenuGrid({
  menus,
  selectedMenuId,
  onSelectMenu,
  onMenuTriggerRef,
  containerWidth,
}: TownMenuGridProps) {
  const [ownLayoutWidth, setOwnLayoutWidth] = useState<number | null>(null);
  const [windowWidth, setWindowWidth] = useState<number>(readInitialWindowWidth);

  useEffect(() => {
    const addListener = (Dimensions as {
      addEventListener?: (
        type: 'change',
        handler: (event: { window: { width: number } }) => void,
      ) => { remove?: () => void };
    } | undefined)?.addEventListener;
    if (typeof addListener !== 'function') return;
    const subscription = addListener.call(Dimensions, 'change', ({ window }) => {
      if (Number.isFinite(window.width) && window.width > 0) {
        setWindowWidth(window.width);
      }
    });
    return () => subscription?.remove?.();
  }, []);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (Number.isFinite(nextWidth) && nextWidth > 0) {
      setOwnLayoutWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    }
  }, []);

  const measuredWidth = (ownLayoutWidth != null && ownLayoutWidth > 0 ? ownLayoutWidth : null)
    ?? (containerWidth != null && containerWidth > 0 ? containerWidth : null)
    ?? windowWidth;
  const columns = getTownMenuGridColumns(measuredWidth);

  if (menus.length === 0) {
    return (
      <View onLayout={handleLayout}>
        <EmptyMenuList />
      </View>
    );
  }

  const rows: TownMenu[][] = [];
  for (let index = 0; index < menus.length; index += columns) {
    rows.push(menus.slice(index, index + columns));
  }

  const cellWidthStyle = columns === 2 ? styles.cellTwoColumns : styles.cellThreeColumns;

  return (
    <View onLayout={handleLayout} style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.row}>
          {row.map((item) => {
            const selected = item.id === selectedMenuId;
            return (
              <View key={item.id} style={[styles.cell, cellWidthStyle]}>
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
                  <Text style={[styles.label, selected && styles.selectedLabel]}>
                    {item.label}
                  </Text>
                </Pressable>
              </View>
            );
          })}
          {row.length < columns
            ? Array.from({ length: columns - row.length }, (_, spacerIndex) => (
                <View
                  key={`spacer-${row[0].id}-${spacerIndex}`}
                  style={[styles.cell, cellWidthStyle]}
                />
              ))
            : null}
        </View>
      ))}
    </View>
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
  grid: {
    gap: tileGap,
  },
  row: {
    flexDirection: 'row',
    gap: tileGap,
  },
  cell: {
    flex: 1,
    minWidth: 0,
  },
  cellTwoColumns: {
    maxWidth: '50%',
  },
  cellThreeColumns: {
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
