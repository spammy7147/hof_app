import { ChevronDown, ChevronRight, Folder } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { PartyPresetRow } from './PartyPresetSearchResults';
import {
  countPartyPresetsInFolderTree,
  type PartyPresetCatalogIndex,
} from '../domain/partyPresetCatalog';
import { theme } from '../styles/theme';
import type { PartyPresetResponse } from '../types/api';

export type PartyPresetExpandedFolderIds = ReadonlySet<number | null>;

type PartyPresetTreeBaseProps = {
  disabled?: boolean;
  selectionLabels?: boolean;
  index: PartyPresetCatalogIndex;
  selectedPresetId: number | null;
  onSelectPreset: (preset: PartyPresetResponse) => void;
};

export type PartyPresetTreeProps = PartyPresetTreeBaseProps & {
  expandedFolderIds: PartyPresetExpandedFolderIds;
  onExpandedFolderIdsChange: (folderIds: PartyPresetExpandedFolderIds) => void;
};

type PartyPresetTreeRow =
  | { key: string; kind: 'folder'; count: number; depth: number; folderId: number; name: string; expanded: boolean }
  | { key: string; kind: 'unassigned'; count: number; expanded: boolean }
  | { key: string; kind: 'preset'; depth: number; preset: PartyPresetResponse }
  | { key: string; kind: 'empty'; depth: number; unassigned: boolean };

/** 여러 폴더를 독립적으로 확장할 수 있는 읽기 전용 카탈로그 트리다. */
export function PartyPresetTree({
  disabled = false,
  selectionLabels = false,
  index,
  expandedFolderIds,
  selectedPresetId,
  onExpandedFolderIdsChange,
  onSelectPreset,
}: PartyPresetTreeProps) {
  const validExpandedFolderIds = useMemo(
    () => validateExpandedFolderIds(index, expandedFolderIds),
    [expandedFolderIds, index],
  );
  const rows = useMemo(
    () => buildVisibleRows(index, validExpandedFolderIds),
    [index, validExpandedFolderIds],
  );

  useEffect(() => {
    if (!setsEqual(expandedFolderIds, validExpandedFolderIds)) {
      onExpandedFolderIdsChange(validExpandedFolderIds);
    }
  }, [expandedFolderIds, onExpandedFolderIdsChange, validExpandedFolderIds]);

  const handleToggleFolder = useCallback((folderId: number) => {
    const nextFolderIds = new Set(validExpandedFolderIds);
    if (nextFolderIds.has(folderId)) nextFolderIds.delete(folderId);
    else nextFolderIds.add(folderId);
    onExpandedFolderIdsChange(nextFolderIds);
  }, [onExpandedFolderIdsChange, validExpandedFolderIds]);
  const handleToggleUnassigned = useCallback(() => {
    const nextFolderIds = new Set(validExpandedFolderIds);
    if (nextFolderIds.has(null)) nextFolderIds.delete(null);
    else nextFolderIds.add(null);
    onExpandedFolderIdsChange(nextFolderIds);
  }, [onExpandedFolderIdsChange, validExpandedFolderIds]);
  const renderRow = useCallback(({ item }: { item: PartyPresetTreeRow }) => {
    switch (item.kind) {
      case 'folder':
        return (
          <PartyPresetFolderRow
            depth={item.depth}
            expanded={item.expanded}
            disabled={disabled}
            count={item.count}
            folderId={item.folderId}
            name={item.name}
            onToggle={handleToggleFolder}
          />
        );
      case 'unassigned':
        return <PartyPresetUnassignedRow count={item.count} disabled={disabled} expanded={item.expanded} onToggle={handleToggleUnassigned} />;
      case 'preset':
        return (
          <PartyPresetRow
            browsingDepth={item.depth}
            rowAccessibilityLabel={selectionLabels ? `${item.preset.name} 프리셋 선택` : undefined}
            selectionControl={selectionLabels}
            path={null}
            preset={item.preset}
            selected={item.preset.id === selectedPresetId}
            disabled={disabled}
            onSelect={onSelectPreset}
          />
        );
      case 'empty':
        return <PartyPresetBrowsingEmptyState unassigned={item.unassigned} />;
    }
  }, [disabled, handleToggleFolder, handleToggleUnassigned, onSelectPreset, selectedPresetId, selectionLabels]);

  return (
    <FlatList
      contentContainerStyle={styles.listContent}
      data={rows}
      keyExtractor={treeRowKeyExtractor}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      renderItem={renderRow}
      style={styles.list}
      windowSize={7}
    />
  );
}

type PartyPresetFolderRowProps = {
  count: number;
  disabled: boolean;
  depth: number;
  expanded: boolean;
  folderId: number;
  name: string;
  onToggle: (folderId: number) => void;
};

const PartyPresetFolderRow = memo(function PartyPresetFolderRow({
  count,
  depth,
  disabled,
  expanded,
  folderId,
  name,
  onToggle,
}: PartyPresetFolderRowProps) {
  const handlePress = useCallback(() => {
    onToggle(folderId);
  }, [folderId, onToggle]);

  return (
    <Pressable
      accessibilityLabel={`${name} 폴더, 프리셋 ${count}개, ${expanded ? '닫기' : '열기'}`}
      accessibilityRole="button"
      accessibilityState={{ expanded, ...(disabled ? { disabled: true } : {}) }}
      disabled={disabled}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.folderRow,
        depthStyles[Math.min(depth, depthStyles.length - 1)],
        expanded ? styles.folderRowExpanded : null,
        disabled ? styles.disabled : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
    >
      <Folder color={expanded ? theme.colors.primary : theme.colors.textMuted} size={16} />
      <Text numberOfLines={1} style={[styles.folderName, expanded ? styles.folderNameExpanded : null]}>{name}</Text>
      <Text style={styles.folderCount}>{count}</Text>
      {expanded
        ? <ChevronDown color={theme.colors.textMuted} size={17} />
        : <ChevronRight color={theme.colors.textMuted} size={17} />}
    </Pressable>
  );
});

const PartyPresetUnassignedRow = memo(function PartyPresetUnassignedRow({
  count,
  expanded,
  disabled,
  onToggle,
}: {
  count: number;
  expanded: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`미지정 폴더, 프리셋 ${count}개, ${expanded ? '닫기' : '열기'}`}
      accessibilityRole="button"
      accessibilityState={{ expanded, ...(disabled ? { disabled: true } : {}) }}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => [
        styles.folderRow,
        expanded ? styles.folderRowExpanded : null,
        disabled ? styles.disabled : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
    >
      <Folder color={expanded ? theme.colors.primary : theme.colors.textMuted} size={16} />
      <Text numberOfLines={1} style={[styles.folderName, expanded ? styles.folderNameExpanded : null]}>미지정</Text>
      <Text style={styles.folderCount}>{count}</Text>
      {expanded
        ? <ChevronDown color={theme.colors.textMuted} size={17} />
        : <ChevronRight color={theme.colors.textMuted} size={17} />}
    </Pressable>
  );
});

function PartyPresetBrowsingEmptyState({ unassigned }: { unassigned: boolean }) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.emptyState}>
      <Text style={styles.emptyText}>
        {unassigned ? '미지정 프리셋이 없습니다.' : '이 폴더에 프리셋이 없습니다.'}
      </Text>
    </View>
  );
}

function validateExpandedFolderIds(
  index: PartyPresetCatalogIndex,
  expandedFolderIds: PartyPresetExpandedFolderIds,
): PartyPresetExpandedFolderIds {
  const reachableFolderIds = new Set<number>();
  const pending = [...(index.childFolderIdsByParent.get(null) ?? [])];
  while (pending.length > 0) {
    const folderId = pending.pop();
    if (folderId == null || reachableFolderIds.has(folderId)) continue;
    reachableFolderIds.add(folderId);
    pending.push(...(index.childFolderIdsByParent.get(folderId) ?? []));
  }
  return new Set([...expandedFolderIds].filter((folderId) => (
    folderId === null || reachableFolderIds.has(folderId)
  )));
}

function buildVisibleRows(
  index: PartyPresetCatalogIndex,
  expandedFolderIds: PartyPresetExpandedFolderIds,
): PartyPresetTreeRow[] {
  const rows: PartyPresetTreeRow[] = [];

  function appendPresetRows(folderId: number | null, depth: number) {
    let presetCount = 0;
    for (const presetId of index.presetIdsByFolder.get(folderId) ?? []) {
      const preset = index.presetsById.get(presetId);
      if (preset == null) continue;
      rows.push({ key: `preset:${preset.id}`, kind: 'preset', depth, preset });
      presetCount += 1;
    }
    const hasChildFolders = folderId != null
      && (index.childFolderIdsByParent.get(folderId)?.length ?? 0) > 0;
    if (presetCount === 0 && !hasChildFolders) {
      rows.push({ key: `empty:${folderId ?? 'unassigned'}`, kind: 'empty', depth, unassigned: folderId == null });
    }
  }

  function appendFolderLevel(parentFolderId: number | null, depth: number) {
    const folderIds = index.childFolderIdsByParent.get(parentFolderId) ?? [];
    for (const folderId of folderIds) {
      const folder = index.foldersById.get(folderId);
      if (folder == null) continue;
      const expanded = expandedFolderIds.has(folder.id);
      rows.push({
        key: `folder:${folder.id}`,
        kind: 'folder',
        count: countPartyPresetsInFolderTree(index, folder.id),
        depth,
        folderId: folder.id,
        name: folder.name,
        expanded,
      });
      if (expanded) {
        appendFolderLevel(folder.id, depth + 1);
        appendPresetRows(folder.id, depth);
      }
    }
  }

  appendFolderLevel(null, 0);
  const unassignedExpanded = expandedFolderIds.has(null);
  rows.push({
    key: 'folder:unassigned',
    kind: 'unassigned',
    count: countPartyPresetsInFolderTree(index, null),
    expanded: unassignedExpanded,
  });
  if (unassignedExpanded) appendPresetRows(null, 0);
  return rows;
}

function setsEqual(left: PartyPresetExpandedFolderIds, right: PartyPresetExpandedFolderIds): boolean {
  return left.size === right.size && [...left].every((folderId) => right.has(folderId));
}

function treeRowKeyExtractor(row: PartyPresetTreeRow): string {
  return row.key;
}

const depthStyles = [
  { marginLeft: 0 },
  { marginLeft: theme.spacing.sm },
  { marginLeft: theme.spacing.md },
  { marginLeft: theme.spacing.lg },
  { marginLeft: theme.spacing.xl },
] as const;

const styles = StyleSheet.create({
  list: { flex: 1, flexShrink: 1, width: '100%' },
  listContent: { gap: theme.layout.rowGap, width: '100%' },
  folderRow: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.sm,
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  folderRowExpanded: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primaryBorder },
  folderName: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  folderNameExpanded: { color: theme.colors.primary },
  folderCount: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  disabled: { opacity: 0.48 },
  emptyState: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: theme.control.touch,
    padding: theme.spacing.md,
    width: '100%',
  },
  emptyText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    textAlign: 'center',
  },
});
