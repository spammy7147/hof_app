import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';

import { formatAutomationMapListMeta, formatAutomationMapListName, type BattleMapGroup } from '../../../domain/battleMaps';
import { theme } from '../../../styles/theme';
import type { BattleCategoryResponse, BattleMapResponse } from '../../../types/api';

type BattleMapCatalogCategoryRowProps = {
  category: BattleCategoryResponse;
  expanded: boolean;
  interactionDisabled?: boolean;
  mapCount: number | null;
  onPress: () => void;
};

export function BattleMapCatalogCategoryRow({
  category,
  expanded,
  interactionDisabled = false,
  mapCount,
  onPress,
}: BattleMapCatalogCategoryRowProps) {
  const action = expanded ? '닫기' : '열기';
  const accessibilityLabel = interactionDisabled
    ? `${category.label} 카테고리 검색 결과`
    : `${category.label} 카테고리 ${action}`;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={interactionDisabled ? { disabled: true, expanded } : { expanded }}
      disabled={interactionDisabled}
      onPress={() => { if (!interactionDisabled) onPress(); }}
      style={styles.category}
    >
      <View style={styles.rowContent}>
        <Text numberOfLines={2} style={styles.categoryName}>{category.label}</Text>
        {category.description ? <Text style={styles.description}>{category.description}</Text> : null}
      </View>
      <View style={styles.trailing}>
        <Text style={styles.count}>{mapCount == null ? '확인 중' : `${mapCount}개`}</Text>
        {expanded
          ? <ChevronDown color={theme.colors.textMuted} size={18} />
          : <ChevronRight color={theme.colors.textMuted} size={18} />}
      </View>
    </Pressable>
  );
}

type BattleMapCatalogGroupRowProps = {
  group: BattleMapGroup;
  expanded: boolean;
  interactionDisabled?: boolean;
  onPress: () => void;
};

export function BattleMapCatalogGroupRow({ group, expanded, interactionDisabled = false, onPress }: BattleMapCatalogGroupRowProps) {
  const action = expanded ? '닫기' : '열기';
  const accessibilityLabel = interactionDisabled
    ? `${group.name} 그룹 검색 결과`
    : `${group.name} 그룹 ${action}`;
  const details = [group.recommendedLevel == null ? null : `Lv ${group.recommendedLevel}`, `${group.maps.length}개`]
    .filter((detail): detail is string => detail != null)
    .join(' · ');

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={interactionDisabled ? { disabled: true, expanded } : { expanded }}
      disabled={interactionDisabled}
      onPress={() => { if (!interactionDisabled) onPress(); }}
      style={styles.group}
    >
      <View style={styles.rowContent}>
        <Text numberOfLines={2} style={styles.groupName}>{group.name}</Text>
        <Text style={styles.meta}>{details}</Text>
      </View>
      {expanded
        ? <ChevronDown color={theme.colors.textMuted} size={18} />
        : <ChevronRight color={theme.colors.textMuted} size={18} />}
    </Pressable>
  );
}

type BattleMapCatalogMapRowProps = {
  map: BattleMapResponse;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
};

export function BattleMapCatalogMapRow({ map, selected, disabled, onPress }: BattleMapCatalogMapRowProps) {
  const name = formatAutomationMapListName(map);
  const meta = formatAutomationMapListMeta(map);

  return (
    <Pressable
      accessibilityLabel={`${name} 맵 ${selected ? '선택 해제' : '선택'}`}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={() => { if (!disabled) onPress(); }}
      style={[styles.map, selected && styles.mapSelected, disabled && styles.disabled]}
    >
      <View style={styles.rowContent}>
        <Text numberOfLines={2} style={styles.mapName}>{name}</Text>
        {selected || meta ? (
          <View style={styles.metaRow}>
            {selected ? <Text style={styles.selectedMeta}>선택한 맵</Text> : null}
            {meta ? <Text numberOfLines={1} style={styles.meta}>{meta}</Text> : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

type BattleMapCatalogStateRowProps = {
  category: BattleCategoryResponse;
  state: 'loading' | 'error' | 'empty';
  error: string | null;
  onRetry: () => void;
};

export function BattleMapCatalogStateRow({ category, state, error, onRetry }: BattleMapCatalogStateRowProps) {
  if (state === 'loading') {
    return (
      <View style={styles.state}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text style={styles.stateText}>{category.label} 맵 불러오는 중</Text>
      </View>
    );
  }

  if (state === 'error') {
    return (
      <View style={styles.state}>
        <Text style={styles.errorText}>{error?.trim() || `${category.label} 맵을 불러오지 못했어요.`}</Text>
        <Pressable
          accessibilityLabel={`${category.label} 맵 다시 불러오기`}
          accessibilityRole="button"
          onPress={onRetry}
          style={styles.retry}
        >
          <Text style={styles.retryText}>다시 시도</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.state}>
      <Text style={styles.stateText}>{category.label} 맵이 없습니다.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  category: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  categoryName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  count: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  description: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    marginTop: theme.spacing.hairline,
  },
  disabled: { opacity: 0.55 },
  errorText: {
    color: theme.colors.warning,
    flex: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  group: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    marginLeft: theme.spacing.lg,
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  groupName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  map: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    marginLeft: theme.spacing.xl,
    minHeight: theme.control.input,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  mapName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  mapSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  meta: {
    color: theme.colors.textMuted,
    flexShrink: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  metaRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.xs, marginTop: theme.spacing.hairline },
  retry: { justifyContent: 'center', minHeight: theme.control.touch, paddingHorizontal: theme.spacing.sm, minWidth: theme.control.touch },
  retryText: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  rowContent: { flex: 1, minWidth: 0 },
  selectedMeta: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  state: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm, minHeight: theme.control.touch, paddingHorizontal: theme.spacing.xl },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  trailing: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.xs },
});
