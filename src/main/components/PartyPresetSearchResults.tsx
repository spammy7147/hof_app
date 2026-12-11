import { Star } from 'lucide-react-native';
import { memo, useCallback } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import type { PartyPresetSearchResult } from '../domain/partyPresetCatalog';
import { theme } from '../styles/theme';
import type { PartyPresetResponse } from '../types/api';

export type PartyPresetSearchResultsProps = {
  disabled?: boolean;
  emptyTitle?: string;
  selectionLabels?: boolean;
  results: readonly PartyPresetSearchResult[];
  selectedPresetId: number | null;
  onSelectPreset: (preset: PartyPresetResponse) => void;
};

/** 현재 폴더 깊이와 무관한 전체 너비의 전역 프리셋 검색 결과다. */
export function PartyPresetSearchResults({
  disabled = false,
  emptyTitle,
  selectionLabels = false,
  results,
  selectedPresetId,
  onSelectPreset,
}: PartyPresetSearchResultsProps) {
  const renderResult = useCallback(({ item }: { item: PartyPresetSearchResult }) => (
    <PartyPresetRow
      path={item.path}
      preset={item.preset}
      selected={item.preset.id === selectedPresetId}
      disabled={disabled}
      rowAccessibilityLabel={selectionLabels ? `${item.preset.name} 프리셋 선택` : undefined}
      selectionControl={selectionLabels}
      onSelect={onSelectPreset}
    />
  ), [disabled, onSelectPreset, selectedPresetId, selectionLabels]);

  return (
    <FlatList
      contentContainerStyle={styles.searchListContent}
      data={results}
      keyExtractor={presetSearchResultKeyExtractor}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={12}
      ListEmptyComponent={<PartyPresetSearchEmptyState title={emptyTitle} />}
      renderItem={renderResult}
      maxToRenderPerBatch={12}
      style={styles.list}
      windowSize={7}
    />
  );
}

type PartyPresetRowProps = {
  browsingDepth?: number;
  rowAccessibilityLabel?: string;
  selectionControl?: boolean;
  disabled?: boolean;
  path: string | null;
  preset: PartyPresetResponse;
  selected: boolean;
  onSelect: (preset: PartyPresetResponse) => void;
};

export const PartyPresetRow = memo(function PartyPresetRow({
  browsingDepth,
  rowAccessibilityLabel,
  selectionControl = false,
  path,
  preset,
  selected,
  disabled = false,
  onSelect,
}: PartyPresetRowProps) {
  const handlePress = useCallback(() => {
    onSelect(preset);
  }, [onSelect, preset]);
  return (
    <Pressable
      accessibilityLabel={rowAccessibilityLabel ?? `${preset.name}${preset.isPrimary ? ', 대표 프리셋' : ''}`}
      accessibilityRole={selectionControl ? 'radio' : 'button'}
      accessibilityState={selectionControl
        ? { checked: selected, disabled }
        : { selected, ...(disabled ? { disabled: true } : {}) }}
      disabled={disabled}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.presetRow,
        browsingDepth == null ? styles.fullWidth : browsingDepthStyles[Math.min(browsingDepth, browsingDepthStyles.length - 1)],
        selected ? styles.selected : null,
        disabled ? styles.disabled : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
    >
      <View style={styles.presetCopy}>
        <View style={styles.presetTitleRow}>
          {browsingDepth != null ? <View style={styles.treeDot} /> : null}
          <Text numberOfLines={1} style={[styles.presetName, selected ? styles.presetNameSelected : null]}>
            {preset.name}
          </Text>
          {preset.isPrimary ? (
            <View accessibilityLabel="대표 프리셋" style={styles.primaryBadge}>
              <Star color={theme.colors.primary} fill={theme.colors.primary} size={13} />
              <Text style={styles.primaryText}>대표</Text>
            </View>
          ) : null}
        </View>
        {path != null ? <Text numberOfLines={1} style={styles.path}>{path}</Text> : null}
      </View>
    </Pressable>
  );
});

function PartyPresetSearchEmptyState({ title = '일치하는 프리셋이 없습니다.' }: { title?: string }) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.emptyState}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyCopy}>다른 프리셋 이름으로 검색해 보세요.</Text>
    </View>
  );
}

function presetSearchResultKeyExtractor(result: PartyPresetSearchResult): string {
  return String(result.preset.id);
}

const browsingDepthStyles = [
  { alignSelf: 'stretch' as const, marginLeft: theme.spacing.md },
  { alignSelf: 'stretch' as const, marginLeft: theme.spacing.xl },
  { alignSelf: 'stretch' as const, marginLeft: theme.spacing.xxl },
  { alignSelf: 'stretch' as const, marginLeft: theme.spacing.xxl + theme.spacing.sm },
  { alignSelf: 'stretch' as const, marginLeft: theme.spacing.xxl + theme.spacing.lg },
] as const;

const styles = StyleSheet.create({
  list: { flex: 1, flexShrink: 1, width: '100%' },
  searchListContent: { gap: theme.layout.rowGap, width: '100%' },
  presetRow: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  fullWidth: { alignSelf: 'stretch', marginLeft: 0, width: '100%' },
  selected: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primaryBorder },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  disabled: { opacity: 0.48 },
  presetCopy: { gap: theme.spacing.hairline, minWidth: 0 },
  presetTitleRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm },
  treeDot: {
    width: 4,
    height: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.textDisabled,
  },
  presetName: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  presetNameSelected: {
    color: theme.colors.primary,
  },
  primaryBadge: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.xs },
  primaryText: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  path: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  emptyState: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    gap: theme.spacing.xs,
    justifyContent: 'center',
    minHeight: 58,
    padding: theme.spacing.lg,
    width: '100%',
  },
  emptyTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    textAlign: 'center',
  },
  emptyCopy: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    textAlign: 'center',
  },
});
