import { Check, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ElementRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getAccessibilityFocusTarget, focusAccessibilityTarget } from '../platform/accessibilityFocus';
import { indexPartyPresetCatalog, searchPartyPresetCatalog } from '../domain/partyPresetCatalog';
import { theme } from '../styles/theme';
import type { PartyPresetCatalogResponse, PartyPresetResponse } from '../types/api';
import { AppModal } from './AppModal';
import { ThemedTextInput } from './FormField';
import { PartyPresetSearchResults } from './PartyPresetSearchResults';
import {
  PartyPresetTree,
  type PartyPresetExpandedFolderIds,
} from './PartyPresetTree';

export type PartyPresetPickerSyntheticOption = {
  key: string;
  accessibilityLabel?: string;
  label: string;
  description?: string;
  selected: boolean;
  onSelect: () => void;
};

export type PartyPresetPickerModalProps = {
  busyMessage?: string;
  catalog: PartyPresetCatalogResponse;
  disabled?: boolean;
  initialExpandedFolderIds?: readonly (number | null)[];
  onClose: () => void;
  onSelectPreset: (preset: PartyPresetResponse) => void;
  selectedPresetId: number | null;
  syntheticOptions?: readonly PartyPresetPickerSyntheticOption[];
  title: string;
  visible: boolean;
};

/** 모든 프리셋 선택 화면이 공유하는 읽기 전용 폴더 탐색 및 전역 검색 모달이다. */
export function PartyPresetPickerModal({
  busyMessage,
  catalog,
  disabled = false,
  initialExpandedFolderIds,
  onClose,
  onSelectPreset,
  selectedPresetId,
  syntheticOptions = [],
  title,
  visible,
}: PartyPresetPickerModalProps) {
  const [query, setQuery] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<PartyPresetExpandedFolderIds>(
    () => new Set(initialExpandedFolderIds ?? [null]),
  );
  const titleRef = useRef<ElementRef<typeof Text>>(null);
  const index = useMemo(() => indexPartyPresetCatalog(catalog), [catalog]);
  const searching = query.trim().length > 0;
  const results = useMemo(
    () => searching ? searchPartyPresetCatalog(index, query) : [],
    [index, query, searching],
  );

  useEffect(() => {
    if (!visible) {
      setQuery('');
      return;
    }
    const titleNode = getAccessibilityFocusTarget(titleRef.current);
    if (titleNode != null) focusAccessibilityTarget(titleNode);
  }, [visible]);

  const handleClose = useCallback(() => {
    if (disabled) return;
    setQuery('');
    onClose();
  }, [disabled, onClose]);

  return (
    <AppModal
      accessibilityLabel="파티 프리셋 선택기"
      animationType="slide"
      backdropDismissible={!disabled}
      cardStyle={styles.sheetCard}
      onClose={handleClose}
      presentation="sheet"
      visible={visible}
    >
      <View style={styles.headingRow}>
        <Text ref={titleRef} accessible accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Pressable
          accessibilityLabel="프리셋 선택기 닫기"
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={handleClose}
          style={({ pressed }) => [styles.closeButton, pressed && !disabled ? styles.pressed : null]}
        >
          <X color={theme.colors.textMuted} size={18} />
          <Text style={styles.closeText}>닫기</Text>
        </Pressable>
      </View>

      {syntheticOptions.length > 0 ? (
        <View accessibilityLabel="특수 선택" style={styles.syntheticSection}>
          <Text style={styles.sectionLabel}>빠른 선택</Text>
          {syntheticOptions.map((option) => (
            <SyntheticOptionRow disabled={disabled} key={option.key} option={option} />
          ))}
        </View>
      ) : null}

      <ThemedTextInput
        accessibilityLabel="프리셋 검색"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!disabled}
        onChangeText={setQuery}
        placeholder="프리셋 이름 검색"
        value={query}
      />

      {busyMessage != null ? (
        <View accessibilityLabel={busyMessage} accessibilityLiveRegion="polite" style={styles.busyState}>
          <ActivityIndicator color={theme.colors.primary} size="small" />
          <Text style={styles.busyText}>{busyMessage}</Text>
        </View>
      ) : null}

      <View style={styles.catalogArea}>
        {searching ? (
          <PartyPresetSearchResults
            disabled={disabled}
            emptyTitle="검색 결과가 없습니다"
            onSelectPreset={onSelectPreset}
            results={results}
            selectedPresetId={selectedPresetId}
            selectionLabels
          />
        ) : (
          <PartyPresetTree
            disabled={disabled}
            expandedFolderIds={expandedFolderIds}
            index={index}
            onExpandedFolderIdsChange={setExpandedFolderIds}
            onSelectPreset={onSelectPreset}
            selectedPresetId={selectedPresetId}
            selectionLabels
          />
        )}
      </View>
    </AppModal>
  );
}

const SyntheticOptionRow = memo(function SyntheticOptionRow({
  disabled,
  option,
}: {
  disabled: boolean;
  option: PartyPresetPickerSyntheticOption;
}) {
  return (
    <Pressable
      accessibilityLabel={option.accessibilityLabel ?? `${option.label} 선택`}
      accessibilityRole="radio"
      accessibilityState={{ checked: option.selected, disabled }}
      disabled={disabled}
      onPress={option.onSelect}
      style={({ pressed }) => [
        styles.syntheticOption,
        option.selected ? styles.selected : null,
        disabled ? styles.disabled : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
    >
      <View style={styles.headingRow}>
        {option.selected ? <Check aria-hidden color={theme.colors.primary} size={16} /> : null}
        <Text style={[styles.syntheticLabel, option.selected ? styles.selectedLabel : null]}>
          {option.label}
        </Text>
      </View>
      {option.description != null ? (
        <Text numberOfLines={2} style={styles.syntheticDescription}>{option.description}</Text>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  sheetCard: {
    maxHeight: '88%',
  },
  headingRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm },
  title: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  closeButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.xs,
    justifyContent: 'center',
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: theme.radius.sm,
    minWidth: theme.control.touch,
  },
  closeText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  syntheticSection: { gap: theme.layout.rowGap },
  sectionLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  syntheticOption: {
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  selected: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primaryBorder },
  selectedLabel: { color: theme.colors.primary },
  syntheticLabel: {
    flexShrink: 1,
    minWidth: 0,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  syntheticDescription: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  busyState: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm, minHeight: 32 },
  busyText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  catalogArea: { height: 340, flexShrink: 1, width: '100%' },
  disabled: { opacity: 0.48 },
  pressed: { backgroundColor: theme.colors.surfacePressed },
});
