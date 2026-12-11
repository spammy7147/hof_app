import { Check, Folder, FolderOpen, Inbox, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ElementRef } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from 'react-native';

import { getAccessibilityFocusTarget, focusAccessibilityTarget } from '../platform/accessibilityFocus';
import {
  canMovePartyPresetFolder,
  getPartyPresetFolderPath,
  type PartyPresetCatalogIndex,
} from '../domain/partyPresetCatalog';
import { theme } from '../styles/theme';
import { AppModal } from './AppModal';
import { PrimaryButton } from './PrimaryButton';

type FolderChoice = {
  disabled: boolean;
  folderId: number | null;
  name: string;
  parentPath: string | null;
  path: string;
};

export type PartyPresetFolderPickerProps = {
  index: PartyPresetCatalogIndex;
  selectedFolderId: number | null;
  movingFolderId?: number;
  allowUnassigned?: boolean;
  onCancel: () => void;
  onConfirm: (folderId: number | null) => void;
};

/** 프리셋 위치 또는 폴더 이동 목적지를 확인 후에만 반환한다. */
export function PartyPresetFolderPicker({
  index,
  selectedFolderId,
  movingFolderId,
  allowUnassigned = true,
  onCancel,
  onConfirm,
}: PartyPresetFolderPickerProps) {
  const [pendingFolderId, setPendingFolderId] = useState<number | null>(selectedFolderId);
  const titleRef = useRef<ElementRef<typeof Text>>(null);
  useEffect(() => setPendingFolderId(selectedFolderId), [selectedFolderId]);
  useEffect(() => {
    const titleNode = getAccessibilityFocusTarget(titleRef.current);
    if (titleNode != null) focusAccessibilityTarget(titleNode);
  }, []);

  const choices = useMemo<FolderChoice[]>(() => {
    const nullChoice: FolderChoice = {
      disabled: false,
      folderId: null,
      name: movingFolderId == null ? '미지정' : '루트',
      parentPath: null,
      path: movingFolderId == null ? '미지정' : '루트',
    };
    const folders = orderedFolderIdsDepthFirst(index)
      .map((folderId): FolderChoice => {
        const folder = index.foldersById.get(folderId)!;
        return {
          disabled: movingFolderId != null
            && !canMovePartyPresetFolder(index, movingFolderId, folderId),
          folderId,
          name: folder.name,
          parentPath: folder.parentFolderId == null ? null : getPartyPresetFolderPath(index, folder.parentFolderId),
          path: getPartyPresetFolderPath(index, folderId),
        };
      });
    return allowUnassigned || movingFolderId != null ? [nullChoice, ...folders] : folders;
  }, [allowUnassigned, index, movingFolderId]);

  const selectChoice = useCallback((folderId: number | null) => setPendingFolderId(folderId), []);
  const renderChoice = useCallback(({ item }: ListRenderItemInfo<FolderChoice>) => (
    <FolderChoiceRow
      disabled={item.disabled}
      folderId={item.folderId}
      name={item.name}
      parentPath={item.parentPath}
      path={item.path}
      selected={pendingFolderId === item.folderId}
      onSelect={selectChoice}
    />
  ), [pendingFolderId, selectChoice]);
  const keyExtractor = useCallback((item: FolderChoice) => item.folderId?.toString() ?? 'null', []);
  const confirm = useCallback(() => onConfirm(pendingFolderId), [onConfirm, pendingFolderId]);

  return (
    <AppModal
      accessibilityLabel="폴더 위치 선택기"
      animationType="fade"
      cardStyle={styles.root}
      footer={
        <View style={styles.actions}>
          <PrimaryButton
            accessibilityLabel="폴더 위치 취소"
            label="취소"
            onPress={onCancel}
            size="compact"
            style={styles.actionButton}
            variant="secondary"
          />
          <PrimaryButton
            accessibilityLabel="폴더 위치 확인"
            icon={<Check color={theme.colors.primaryInk} size={16} />}
            label="선택 완료"
            onPress={confirm}
            size="compact"
            style={styles.actionButton}
          />
        </View>
      }
      onClose={onCancel}
      presentation="dialog"
      visible
    >
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text ref={titleRef} accessible accessibilityRole="header" style={styles.title}>
            폴더 위치
          </Text>
          <Text style={styles.description}>
            {movingFolderId == null ? '프리셋을 보관할 폴더를 선택하세요.' : '이동할 상위 폴더를 선택하세요.'}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="폴더 선택 닫기"
          accessibilityRole="button"
          onPress={onCancel}
          style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
        >
          <X color={theme.colors.textMuted} size={18} />
        </Pressable>
      </View>
      <FlatList
        contentContainerStyle={styles.listContent}
        data={choices}
        keyExtractor={keyExtractor}
        renderItem={renderChoice}
        style={styles.list}
      />
    </AppModal>
  );
}

function orderedFolderIdsDepthFirst(index: PartyPresetCatalogIndex): number[] {
  const result: number[] = [];
  const pending = [...(index.childFolderIdsByParent.get(null) ?? [])].reverse();
  while (pending.length > 0) {
    const folderId = pending.pop();
    if (folderId == null) break;
    result.push(folderId);
    const children = index.childFolderIdsByParent.get(folderId) ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) pending.push(children[index]!);
  }
  return result;
}

const FolderChoiceRow = memo(function FolderChoiceRow({
  disabled,
  folderId,
  name,
  parentPath,
  path,
  selected,
  onSelect,
}: FolderChoice & { selected: boolean; onSelect: (folderId: number | null) => void }) {
  const select = useCallback(() => onSelect(folderId), [folderId, onSelect]);
  return (
    <Pressable
      accessibilityLabel={selected ? `현재 폴더 위치 ${path}` : `폴더 위치 ${path}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      aria-checked={selected}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={select}
      style={({ pressed }) => [styles.choice, selected && styles.selectedChoice, disabled && styles.disabled,
        pressed && !disabled && styles.pressed]}
    >
      {folderId == null ? <Inbox color={selected ? theme.colors.primary : theme.colors.textMuted} size={18} />
        : selected ? <FolderOpen color={theme.colors.primary} size={18} />
          : <Folder color={theme.colors.textMuted} size={18} />}
      <View style={styles.choiceCopy}>
        <Text numberOfLines={2} style={[styles.choiceText, selected && styles.selectedText, disabled && styles.disabledText]}>{name}</Text>
        {parentPath ? <Text numberOfLines={2} style={styles.parentPath}>{parentPath}</Text> : null}
      </View>
      {selected ? <Check color={theme.colors.primary} size={18} /> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: { maxWidth: 520, maxHeight: '85%' },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  heading: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  description: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  closeButton: {
    minWidth: theme.control.touch,
    minHeight: theme.control.touch,
    borderRadius: theme.radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { flexGrow: 0, flexShrink: 1, maxHeight: 360 },
  listContent: { gap: theme.layout.rowGap },
  choice: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  selectedChoice: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primaryBorder },
  choiceCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  choiceText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.semibold,
    lineHeight: theme.lineHeight.body,
  },
  selectedText: { color: theme.colors.primary },
  parentPath: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  disabled: { opacity: 0.45 },
  disabledText: { color: theme.colors.textMuted },
  actions: { flex: 1, flexDirection: 'row', gap: theme.spacing.sm },
  actionButton: { flex: 1 },
});
