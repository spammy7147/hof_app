import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';

import { AppModal } from '../../../components/AppModal';
import { ThemedTextInput } from '../../../components/FormField';
import { PrimaryButton } from '../../../components/PrimaryButton';
import {
  buildQuestMapCatalogRows,
  type QuestMapCatalogRow,
} from '../../../domain/questMapCatalog';
import { theme } from '../../../styles/theme';
import type { BattleMapResponse } from '../../../types/api';

export type BattleMapPickerSheetProps = {
  visible: boolean;
  mode: 'ADD' | 'REPLACE';
  target: string | null;
  maps: BattleMapResponse[];
  selectedMapIdentities: string[];
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
  onToggle: (map: BattleMapResponse) => void;
};

export function BattleMapPickerSheet({
  visible,
  mode,
  target,
  maps,
  selectedMapIdentities,
  loading,
  error,
  onClose,
  onRetry,
  onToggle,
}: BattleMapPickerSheetProps) {
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(() => new Set());
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Set<string>>(() => new Set());
  const selectedIdentities = useMemo(() => new Set(selectedMapIdentities), [selectedMapIdentities]);
  const rows = useMemo(() => buildQuestMapCatalogRows({
    maps,
    selectedIdentities,
    expandedCategoryIds,
    expandedGroupKeys,
    query,
  }), [expandedCategoryIds, expandedGroupKeys, maps, query, selectedIdentities]);
  const subtitle = target?.trim() ? target : '실행할 맵을 선택해 주세요.';
  const title = mode === 'REPLACE' ? '전투맵 변경' : '전투맵 추가';
  const searching = query.trim().length > 0;

  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setExpandedCategoryIds(new Set());
    setExpandedGroupKeys(new Set());
  }, [visible]);

  function toggleCategory(categoryId: string) {
    if (searching) return;
    setExpandedCategoryIds((current) => toggleSetValue(current, categoryId));
  }

  function toggleGroup(groupKey: string) {
    if (searching) return;
    setExpandedGroupKeys((current) => toggleSetValue(current, groupKey));
  }

  function renderRow({ item }: { item: QuestMapCatalogRow }) {
    if (item.kind === 'SELECTED_HEADING') {
      return <Text accessibilityRole="header" style={styles.selectedHeading}>선택한 맵</Text>;
    }
    if (item.kind === 'CATEGORY') {
      const action = item.expanded ? '닫기' : '열기';
      return (
        <Pressable
          accessibilityLabel={searching ? `${item.label} 카테고리 검색 결과` : `${item.label} 카테고리 ${action}`}
          accessibilityRole="button"
          accessibilityState={searching ? { disabled: true, expanded: item.expanded } : { expanded: item.expanded }}
          disabled={searching}
          onPress={() => toggleCategory(item.categoryId)}
          style={({ pressed }) => [styles.categoryRow, pressed && !searching && styles.pressed]}
        >
          <Text style={styles.categoryName}>{item.label}</Text>
          <View style={styles.trailing}>
            <Text style={styles.count}>{item.count}개</Text>
            {item.expanded
              ? <ChevronDown color={theme.colors.textMuted} size={18} />
              : <ChevronRight color={theme.colors.textMuted} size={18} />}
          </View>
        </Pressable>
      );
    }
    if (item.kind === 'GROUP') {
      const action = item.expanded ? '닫기' : '열기';
      return (
        <Pressable
          accessibilityLabel={searching ? `${item.name} 그룹 검색 결과` : `${item.name} 그룹 ${action}`}
          accessibilityRole="button"
          accessibilityState={searching ? { disabled: true, expanded: item.expanded } : { expanded: item.expanded }}
          disabled={searching}
          onPress={() => toggleGroup(item.groupKey)}
          style={({ pressed }) => [styles.groupRow, pressed && !searching && styles.pressed]}
        >
          <View style={styles.rowCopy}>
            <Text numberOfLines={1} style={styles.groupName}>{item.name}</Text>
            <Text style={styles.meta}>{item.meta}</Text>
          </View>
          {item.expanded
            ? <ChevronDown color={theme.colors.textMuted} size={18} />
            : <ChevronRight color={theme.colors.textMuted} size={18} />}
        </Pressable>
      );
    }

    return renderMapCard(item.map, item.kind === 'SELECTED_MAP', loading, onToggle, onClose);
  }

  return (
    <AppModal
      accessibilityLabel="전투맵 선택"
      cardStyle={{ maxHeight: Math.min(height, height * 0.84) }}
      footer={(
        <PrimaryButton
          accessibilityLabel="전투맵 선택 닫기"
          label="닫기"
          onPress={onClose}
          size="compact"
          variant="secondary"
        />
      )}
      onClose={onClose}
      presentation="sheet"
      subtitle={subtitle}
      title={title}
      visible={visible}
    >
      <ThemedTextInput
        accessibilityLabel="전투맵 검색"
        onChangeText={setQuery}
        placeholder="맵 이름 또는 지역 검색"
        value={query}
      />

      {loading ? (
        <View accessibilityLiveRegion="polite" style={styles.state}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={styles.stateText}>전투맵을 불러오는 중입니다.</Text>
        </View>
      ) : error ? (
        <View accessibilityLiveRegion="polite" style={styles.state}>
          <Text style={styles.errorText}>전투맵을 불러오지 못했어요.</Text>
          <PrimaryButton
            accessibilityLabel="전투맵 다시 불러오기"
            label="다시 불러오기"
            onPress={onRetry}
            size="compact"
            variant="secondary"
          />
        </View>
      ) : (
        <FlatList
          contentContainerStyle={styles.listContent}
          data={rows}
          extraData={`${selectedMapIdentities.join('\u0001')}\u0000${loading}`}
          keyExtractor={({ key }) => key}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.emptyText}>검색 결과가 없습니다.</Text>}
          renderItem={renderRow}
          style={styles.list}
        />
      )}
    </AppModal>
  );
}

function renderMapCard(
  map: BattleMapResponse,
  selected: boolean,
  loading: boolean,
  onToggle: (map: BattleMapResponse) => void,
  onClose: () => void,
) {
  const selectable = Boolean(map.mapCode?.trim());
  const disabled = loading || !selectable;
  const meta = [map.groupName?.trim() || null, map.recommendedLevel?.trim() ? `Lv ${map.recommendedLevel.trim()}` : null]
    .filter((part): part is string => part != null)
    .join(' · ');
  return (
    <Pressable
      accessibilityLabel={`${map.name} 맵 ${selected ? '선택 해제' : '선택'}`}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={() => {
        if (disabled) return;
        onToggle(map);
        if (!selected) onClose();
      }}
      style={({ pressed }) => [
        styles.mapRow,
        selected && styles.mapRowSelected,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text numberOfLines={2} style={styles.mapName}>{map.name}</Text>
      {meta ? <Text numberOfLines={1} style={styles.meta}>{meta}</Text> : null}
    </Pressable>
  );
}

function toggleSetValue(current: Set<string>, value: string): Set<string> {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

const styles = StyleSheet.create({
  list: { flexShrink: 1 },
  listContent: { gap: theme.spacing.xs, paddingBottom: theme.spacing.md },
  selectedHeading: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    paddingHorizontal: theme.spacing.hairline,
    paddingVertical: theme.spacing.hairline,
  },
  categoryRow: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    flexDirection: 'row',
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  categoryName: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  trailing: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.xs },
  count: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  groupRow: {
    alignItems: 'center',
    backgroundColor: theme.colors.header,
    borderRadius: theme.radius.sm,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    marginLeft: theme.spacing.md,
    minHeight: theme.control.input,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  rowCopy: { flex: 1, minWidth: 0 },
  groupName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  mapRow: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    marginLeft: theme.spacing.xl,
    minHeight: theme.control.denseRow,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
    justifyContent: 'center',
  },
  mapRowSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
    borderWidth: 1,
    marginLeft: 0,
  },
  mapName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  meta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
    marginTop: theme.spacing.hairline,
  },
  disabled: { opacity: 0.55 },
  state: { alignItems: 'center', gap: theme.spacing.md, justifyContent: 'center', minHeight: 79, paddingBottom: theme.spacing.xl },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  emptyText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    paddingVertical: theme.spacing.xl,
    textAlign: 'center',
  },
  pressed: { opacity: 0.72 },
});
