import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import {
  TOWN_CATEGORIES,
  type TownCategoryFilterId,
} from '../../../domain/townMenus';
import { useRovingWebFocus } from '../../../platform/webAccessibility';
import { theme } from '../../../styles/theme';

type TownCategoryChipsProps = {
  selectedCategoryId: TownCategoryFilterId;
  onSelectCategory: (categoryId: TownCategoryFilterId) => void;
};

const CATEGORY_FILTERS = [{ id: 'all' as const, label: '전체' }, ...TOWN_CATEGORIES];
const OVERFLOW_EPSILON = 4;

/** 좁은 모바일·사이드패널 화면에서도 숨겨진 마을 분류를 인지하고 이동할 수 있는 가로 칩 목록이다. */
export function TownCategoryChips({
  selectedCategoryId,
  onSelectCategory,
}: TownCategoryChipsProps) {
  const scrollRef = useRef<ScrollView>(null);
  const chipLayoutsRef = useRef<Partial<Record<TownCategoryFilterId, { x: number; width: number }>>>({});
  const scrollXRef = useRef(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [scrollX, setScrollX] = useState(0);
  const keyboard = useRovingWebFocus(
    CATEGORY_FILTERS.findIndex(({ id }) => id === selectedCategoryId),
    (index) => onSelectCategory(CATEGORY_FILTERS[index].id),
  );

  const maxScrollX = Math.max(0, contentWidth - containerWidth);
  const hasOverflow = contentWidth > containerWidth + OVERFLOW_EPSILON;
  const canScrollLeft = hasOverflow && scrollX > OVERFLOW_EPSILON;
  const canScrollRight = hasOverflow && scrollX < maxScrollX - OVERFLOW_EPSILON;

  const scrollChipIntoView = useCallback((categoryId: TownCategoryFilterId) => {
    const layout = chipLayoutsRef.current[categoryId];
    if (!layout || containerWidth <= 0) return;
    const currentX = scrollXRef.current;
    const chipStart = layout.x;
    const chipEnd = layout.x + layout.width;
    if (chipStart >= currentX && chipEnd <= currentX + containerWidth) return;
    const centeredX = chipStart - Math.max(0, (containerWidth - layout.width) / 2);
    const targetX = Math.max(0, Math.min(Math.max(0, contentWidth - containerWidth), centeredX));
    scrollXRef.current = targetX;
    setScrollX(targetX);
    scrollRef.current?.scrollTo({ x: targetX, animated: true });
  }, [containerWidth, contentWidth]);

  useEffect(() => {
    scrollChipIntoView(selectedCategoryId);
  }, [scrollChipIntoView, selectedCategoryId]);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextX = Math.max(0, event.nativeEvent.contentOffset.x);
    scrollXRef.current = nextX;
    setScrollX(nextX);
  }, []);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (Number.isFinite(nextWidth) && nextWidth > 0) {
      setContainerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    }
  }, []);

  const handleContentSizeChange = useCallback((nextWidth: number) => {
    if (Number.isFinite(nextWidth) && nextWidth > 0) {
      setContentWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    }
  }, []);

  const scrollByStep = useCallback((direction: -1 | 1) => {
    const step = Math.max(120, Math.round(containerWidth * 0.65));
    const targetX = Math.max(0, Math.min(maxScrollX, scrollXRef.current + direction * step));
    scrollXRef.current = targetX;
    setScrollX(targetX);
    scrollRef.current?.scrollTo({ x: targetX, animated: true });
  }, [containerWidth, maxScrollX]);

  return (
    <View style={styles.wrapper}>
      {canScrollLeft ? (
        <Pressable
          accessibilityLabel="이전 마을 분류 보기"
          accessibilityRole="button"
          onPress={() => scrollByStep(-1)}
          style={({ pressed }) => [styles.scrollCueButton, pressed && styles.pressed]}
        >
          <ChevronLeft color={theme.colors.textSecondary} size={18} />
        </Pressable>
      ) : null}

      <ScrollView
        {...keyboard.groupProps}
        accessibilityLabel="마을 메뉴 분류"
        accessibilityRole="tablist"
        contentContainerStyle={styles.content}
        horizontal
        onContentSizeChange={handleContentSizeChange}
        onLayout={handleLayout}
        onScroll={handleScroll}
        persistentScrollbar
        ref={scrollRef}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator
        style={styles.scroller}
      >
        {CATEGORY_FILTERS.map((category, index) => {
          const selected = selectedCategoryId === category.id;
          const keyboardProps = keyboard.itemProps(index, 'tab');
          return (
            <Pressable
              {...keyboardProps}
              accessibilityLabel={`${category.label} 분류`}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              aria-selected={keyboardProps.tabIndex == null ? undefined : selected}
              key={category.id}
              onFocus={() => {
                keyboardProps.onFocus?.();
                scrollChipIntoView(category.id);
              }}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                chipLayoutsRef.current[category.id] = { x, width };
              }}
              onPress={() => onSelectCategory(category.id)}
              style={({ pressed }) => [
                styles.chip,
                selected && styles.selectedChip,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.label, selected && styles.selectedLabel]}>{category.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {canScrollRight ? (
        <Pressable
          accessibilityLabel="다음 마을 분류 보기"
          accessibilityRole="button"
          onPress={() => scrollByStep(1)}
          style={({ pressed }) => [styles.scrollCueButton, pressed && styles.pressed]}
        >
          <ChevronRight color={theme.colors.primary} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.control.touchGap,
  },
  scroller: {
    flex: 1,
    minWidth: 0,
  },
  content: {
    gap: theme.control.touchGap,
    paddingBottom: theme.spacing.xs,
    paddingRight: theme.spacing.md,
  },
  scrollCueButton: {
    minWidth: theme.control.touchTarget,
    minHeight: theme.control.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  chip: {
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.xl,
  },
  selectedChip: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  selectedLabel: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  pressed: {
    opacity: 0.78,
  },
});
