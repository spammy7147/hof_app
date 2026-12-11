import { ArrowLeft, ChevronDown, ChevronUp, Download, FolderCog, GripVertical, Plus, Save, Star, Trash2 } from 'lucide-react-native';
import type { ElementRef, ReactNode, Ref } from 'react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { FlatList } from 'react-native-gesture-handler';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import DraggableFlatList, { type RenderItemParams } from 'react-native-draggable-flatlist';

import { getAccessibilityFocusTarget, focusAccessibilityTarget } from '../platform/accessibilityFocus';
import { usePickerFocusReturn } from '../platform/usePickerFocusReturn';

import { BattlePartySelector } from './BattlePartySelector';
import { scrollFocusedInputIntoView } from './keyboardAwareScroll';
import { PartyPresetFolderEditor } from './PartyPresetFolderEditor';
import { PartyPresetFolderPicker } from './PartyPresetFolderPicker';
import { PartyPresetSearchResults } from './PartyPresetSearchResults';
import { PartyPresetTree, type PartyPresetExpandedFolderIds } from './PartyPresetTree';
import { BATTLE_PARTY_SIZE, replaceBattlePartyCharacterIds, type BattlePartyMember } from '../domain/battleParty';
import {
  buildCreatePartyPresetRequest,
  createPartyFromPreset,
  emptyPartyMembers,
  formatPartyPresetSummary,
} from '../domain/partyPresets';
import { toUserFacingErrorMessage } from '../domain/userFacingErrors';
import type { PartyPresetCatalogResource } from '../domain/partyPresetCatalogModule';
import { getPartyPresetFolderPath, indexPartyPresetCatalog, searchPartyPresetCatalog } from '../domain/partyPresetCatalog';
import { theme } from '../styles/theme';
import { FixedBottomAction } from './FixedBottomAction';
import type {
  CreatePartyPresetFolderRequest,
  HofCharacter,
  MovePartyPresetFolderRequest,
  PartyPresetCatalogResponse,
  PartyPresetResponse,
  RenamePartyPresetFolderRequest,
} from '../types/api';

type PartyPresetListProps = {
  authenticated: boolean;
  characters: HofCharacter[];
  partyPresetCatalog: PartyPresetCatalogResource;
  onLoadPresetPatterns?: (preset: PartyPresetResponse, characters: HofCharacter[]) => Promise<string>;
};

type ExpandedPresetId = number | 'new' | null;
type NewPresetDraft = { name: string; party: BattlePartyMember[]; folderId: number | null };

/** 캐릭터 탭의 저장 파티 프리셋을 편집하고 정렬한다. */
export function PartyPresetList({
  authenticated,
  characters,
  partyPresetCatalog,
  onLoadPresetPatterns,
}: PartyPresetListProps) {
  const [expandedPresetId, setExpandedPresetId] = useState<ExpandedPresetId>(null);
  const [newDraft, setNewDraft] = useState<NewPresetDraft | null>(null);
  const [activeSlotIndex, setActiveSlotIndex] = useState(0);
  const [draftName, setDraftName] = useState('');
  const [draftParty, setDraftParty] = useState<BattlePartyMember[]>(emptyPartyMembers());
  const previousCharactersRef = useRef(characters);
  useEffect(() => {
    const previousCharacters = previousCharactersRef.current;
    previousCharactersRef.current = characters;
    setDraftParty((party) => replaceBattlePartyCharacterIds(party, previousCharacters, characters));
    setNewDraft((draft) => draft == null ? null : {
      ...draft, party: replaceBattlePartyCharacterIds(draft.party, previousCharacters, characters),
    });
  }, [characters]);
  const [draftFolderId, setDraftFolderId] = useState<number | null>(null);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<PartyPresetExpandedFolderIds>(() => new Set());
  const [folderEditMode, setFolderEditMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadingPatterns, setLoadingPatterns] = useState(false);
  const [patternLoadResult, setPatternLoadResult] = useState<{ presetId: number; message: string } | null>(null);
  const patternLoadPendingRef = useRef(false);
  const isSaving = partyPresetCatalog.mutating || loadingPatterns;
  const {
    createPreset,
    updatePreset,
    makePresetPrimary,
    reorderPresets: reorderCatalogPresets,
    deletePreset,
    createFolder: createCatalogFolder,
    renameFolder: renameCatalogFolder,
    moveFolder: moveCatalogFolder,
    deleteFolder: deleteCatalogFolder,
  } = partyPresetCatalog.actions;
  const canonicalPresets = authenticated ? partyPresetCatalog.catalog.presets : [];
  const canonicalFolders = authenticated ? partyPresetCatalog.catalog.folders : [];
  const presets = canonicalPresets;
  const folders = canonicalFolders;
  const mutationPendingRef = useRef(false);
  const authenticatedRef = useRef(authenticated);
  const previousAuthenticatedRef = useRef(authenticated);
  const accountGenerationRef = useRef(0);
  const mountedRef = useRef(true);
  const openSwipeableRef = useRef<SwipeableMethods | null>(null);
  const swipeableNodesRef = useRef(new Map<number, SwipeableMethods>());
  const presetFolderTriggerRef = useRef<ElementRef<typeof Pressable>>(null);
  const presetDragRefs = useRef(new Map<number, () => void>());
  const pickerVisibleRef = useRef(false);
  const presetListRef = useRef<FlatList<PartyPresetResponse>>(null);
  const presetEditorNameInputRef = useRef<ElementRef<typeof TextInput>>(null);
  const editorFocusGenerationRef = useRef(0);
  const editorFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const presetScrollRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  pickerVisibleRef.current = folderPickerOpen;
  const catalogIndex = useMemo(() => indexPartyPresetCatalog({ folders, presets }), [folders, presets]);
  const activePresetFolderId = expandedPresetId === 'new'
    ? newDraft?.folderId ?? null
    : typeof expandedPresetId === 'number'
      ? catalogIndex.presetsById.get(expandedPresetId)?.folderId ?? null
      : null;
  const visiblePresets = useMemo(
    () => (catalogIndex.presetIdsByFolder.get(activePresetFolderId) ?? [])
        .map((id) => catalogIndex.presetsById.get(id))
        .filter((preset): preset is PartyPresetResponse => preset != null),
    [activePresetFolderId, catalogIndex],
  );
  const visiblePresetsRef = useRef(visiblePresets);
  visiblePresetsRef.current = visiblePresets;
  const searchResults = useMemo(
    () => searchPartyPresetCatalog(catalogIndex, catalogQuery),
    [catalogIndex, catalogQuery],
  );
  useLayoutEffect(() => {
    authenticatedRef.current = authenticated;
    if (previousAuthenticatedRef.current === authenticated) return;
    previousAuthenticatedRef.current = authenticated;
    accountGenerationRef.current += 1;
    mutationPendingRef.current = false;
  }, [authenticated]);

  const isCurrentAccountGeneration = useCallback((generation: number) => (
    mountedRef.current
    && authenticatedRef.current
    && accountGenerationRef.current === generation
  ), []);

  const { open: capturePickerFocus, close: restorePickerFocus, cancel: cancelPickerFocus } = usePickerFocusReturn<{
    generation: number; presetId: ExpandedPresetId;
  }>({
    getTarget: () => presetFolderTriggerRef.current,
    canRestore: ({ generation, presetId }) => isCurrentAccountGeneration(generation) && presetId === expandedPresetId
      && !pickerVisibleRef.current && !isSaving && !mutationPendingRef.current,
  });

  const closeOpenSwipeable = useCallback(() => {
    openSwipeableRef.current?.close();
    openSwipeableRef.current = null;
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setExpandedPresetId(null);
      setNewDraft(null);
      setCatalogQuery('');
      setExpandedFolderIds(new Set());
      setFolderPickerOpen(false);
      setFolderEditMode(false);
      setErrorMessage(null);
      setPatternLoadResult(null);
    }
  }, [authenticated]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      closeOpenSwipeable();
      swipeableNodesRef.current.clear();
      presetDragRefs.current.clear();
      editorFocusGenerationRef.current += 1;
      if (editorFocusTimerRef.current) clearTimeout(editorFocusTimerRef.current);
      if (presetScrollRetryTimerRef.current) clearTimeout(presetScrollRetryTimerRef.current);
    };
  }, [closeOpenSwipeable]);

  useEffect(() => {
    mutationPendingRef.current = false;
    setExpandedPresetId(null);
    setNewDraft(null);
    setCatalogQuery('');
    setExpandedFolderIds(new Set());
    setFolderPickerOpen(false);
    setFolderEditMode(false);
    setErrorMessage(null);
    cancelPickerFocus();
    editorFocusGenerationRef.current += 1;
    if (editorFocusTimerRef.current) clearTimeout(editorFocusTimerRef.current);
    if (presetScrollRetryTimerRef.current) clearTimeout(presetScrollRetryTimerRef.current);
  }, [authenticated, cancelPickerFocus]);

  useEffect(() => {
    closeOpenSwipeable();
  }, [closeOpenSwipeable, presets, isSaving]);

  useEffect(() => {
    if (typeof expandedPresetId !== 'number') return;
    const index = visiblePresets.findIndex(({ id }) => id === expandedPresetId);
    if (index < 0) return;
    const generation = ++editorFocusGenerationRef.current;
    presetListRef.current?.scrollToIndex({ animated: true, index, viewPosition: 0.1 });
    if (editorFocusTimerRef.current) clearTimeout(editorFocusTimerRef.current);
    editorFocusTimerRef.current = setTimeout(() => {
      editorFocusTimerRef.current = null;
      if (!mountedRef.current || editorFocusGenerationRef.current !== generation) return;
      const handle = getAccessibilityFocusTarget(presetEditorNameInputRef.current);
      if (handle != null) focusAccessibilityTarget(handle);
    }, 100);
  }, [expandedPresetId, visiblePresets]);

  function openPreset(preset: PartyPresetResponse) {
    if (patternLoadPendingRef.current) return;
    setPatternLoadResult(null);
    setExpandedPresetId((current) => {
      if (current === preset.id) return null;
      setDraftName(preset.name);
      setDraftParty(createPartyFromPreset(preset));
      setDraftFolderId(preset.folderId);
      setActiveSlotIndex(0);
      return preset.id;
    });
  }

  function openNewPreset() {
    if (patternLoadPendingRef.current) return;
    if (newDraft == null) {
      const request = buildCreatePartyPresetRequest();
      setNewDraft({ name: request.name, party: request.members, folderId: null });
    }
    setActiveSlotIndex(0);
    setExpandedPresetId('new');
  }

  function toggleNewPreset() {
    setExpandedPresetId((current) => current === 'new' ? null : 'new');
  }

  function openPresetFolderPicker() {
    if (!authenticatedRef.current || isSaving || mutationPendingRef.current) return;
    capturePickerFocus({ generation: accountGenerationRef.current, presetId: expandedPresetId });
    Keyboard.dismiss();
    pickerVisibleRef.current = true;
    setFolderPickerOpen(true);
  }

  function closePresetFolderPicker() {
    pickerVisibleRef.current = false;
    setFolderPickerOpen(false);
    restorePickerFocus();
  }

  function retryCatalog() {
    setErrorMessage(null);
    partyPresetCatalog.retry();
  }

  async function savePreset() {
    if (!authenticated || mutationPendingRef.current || patternLoadPendingRef.current) return;
    const accountGeneration = accountGenerationRef.current;
    const editingNew = expandedPresetId === 'new';
    const name = editingNew ? newDraft?.name ?? '' : draftName;
    const party = editingNew ? newDraft?.party ?? emptyPartyMembers() : draftParty;
    const folderId = editingNew ? newDraft?.folderId ?? null : draftFolderId;
    const request = { name: name.trim(), members: normalizeDraftParty(party), folderId };
    if (!request.name) {
      setErrorMessage('프리셋 이름을 입력하세요.');
      return;
    }

    mutationPendingRef.current = true;
    setErrorMessage(null);
    try {
      if (editingNew) {
        await createPreset(request);
        if (!isCurrentAccountGeneration(accountGeneration)) return;
        setNewDraft(null);
        setExpandedPresetId(null);
      } else if (typeof expandedPresetId === 'number') {
        await updatePreset(expandedPresetId, request);
        if (!isCurrentAccountGeneration(accountGeneration)) return;
        setExpandedPresetId(null);
      }
    } catch (error) {
      if (isCurrentAccountGeneration(accountGeneration)) setErrorMessage(toUserFacingErrorMessage(error));
    } finally {
      if (isCurrentAccountGeneration(accountGeneration)) {
        mutationPendingRef.current = false;
      }
    }
  }

  function discardNewPreset() {
    if (mutationPendingRef.current) return;
    setNewDraft(null);
    setExpandedPresetId(null);
  }

  async function deletePresetById(presetId: number) {
    if (!authenticated || mutationPendingRef.current) return;
    const accountGeneration = accountGenerationRef.current;
    closeOpenSwipeable();
    mutationPendingRef.current = true;
    setErrorMessage(null);
    try {
      await deletePreset(presetId);
      if (!isCurrentAccountGeneration(accountGeneration)) return;
      setExpandedPresetId((current) => current === presetId ? null : current);
    } catch (error) {
      if (isCurrentAccountGeneration(accountGeneration)) setErrorMessage(toUserFacingErrorMessage(error));
    } finally {
      if (isCurrentAccountGeneration(accountGeneration)) {
        mutationPendingRef.current = false;
      }
    }
  }

  async function makePrimary(presetId: number) {
    if (!authenticated || mutationPendingRef.current) return;
    const accountGeneration = accountGenerationRef.current;
    const target = catalogIndex.presetsById.get(presetId);
    if (target?.isPrimary) return;
    mutationPendingRef.current = true;
    setErrorMessage(null);
    try {
      await makePresetPrimary(presetId);
      if (!isCurrentAccountGeneration(accountGeneration)) return;
    } catch (error) {
      if (isCurrentAccountGeneration(accountGeneration)) setErrorMessage(toUserFacingErrorMessage(error));
    } finally {
      if (isCurrentAccountGeneration(accountGeneration)) {
        mutationPendingRef.current = false;
      }
    }
  }

  async function reorderPresets(orderedPresets: PartyPresetResponse[], previous: PartyPresetResponse[]) {
    if (!authenticated || mutationPendingRef.current) return;
    const accountGeneration = accountGenerationRef.current;
    const live = visiblePresetsRef.current;
    if (live.length !== previous.length || live.some((preset, index) => preset !== previous[index])) return;
    const optimistic = orderedPresets.map((preset, displayOrder) => ({ ...preset, displayOrder }));
    mutationPendingRef.current = true;
    setErrorMessage(null);
    try {
      await reorderCatalogPresets({
        folderId: activePresetFolderId,
        presetIds: optimistic.map(({ id }) => id),
      });
    } catch (error) {
      if (isCurrentAccountGeneration(accountGeneration)) {
        setErrorMessage(toUserFacingErrorMessage(error));
      }
    } finally {
      if (isCurrentAccountGeneration(accountGeneration)) {
        mutationPendingRef.current = false;
      }
    }
  }

  async function mutateFolder(operation: () => Promise<PartyPresetCatalogResponse>): Promise<boolean> {
    if (!authenticated || mutationPendingRef.current) return false;
    const accountGeneration = accountGenerationRef.current;
    mutationPendingRef.current = true;
    setErrorMessage(null);
    try {
      await operation();
      if (!isCurrentAccountGeneration(accountGeneration)) return false;
      return true;
    } catch (error) {
      if (isCurrentAccountGeneration(accountGeneration)) setErrorMessage(toUserFacingErrorMessage(error));
      return false;
    } finally {
      if (isCurrentAccountGeneration(accountGeneration)) {
        mutationPendingRef.current = false;
      }
    }
  }

  async function createFolder(request: CreatePartyPresetFolderRequest) {
    return mutateFolder(() => createCatalogFolder(request));
  }

  async function renameFolder(folderId: number, request: RenamePartyPresetFolderRequest) {
    return mutateFolder(() => renameCatalogFolder(folderId, request));
  }

  async function deleteFolder(folderId: number) {
    return mutateFolder(() => deleteCatalogFolder(folderId));
  }

  async function moveFolder(folderId: number, request: MovePartyPresetFolderRequest) {
    return mutateFolder(() => moveCatalogFolder(folderId, request));
  }

  function movePreset(presetId: number, offset: -1 | 1) {
    const previous = visiblePresetsRef.current;
    const from = previous.findIndex(({ id }) => id === presetId);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= previous.length) return;
    const ordered = [...previous];
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved!);
    void reorderPresets(ordered, previous);
  }

  const presetRowActionsRef = useRef({
    deletePreset: deletePresetById,
    makePrimary,
    movePreset,
    openPreset: (presetId: number) => {
      const preset = catalogIndex.presetsById.get(presetId);
      if (preset) openPreset(preset);
    },
  });
  presetRowActionsRef.current = {
    deletePreset: deletePresetById,
    makePrimary,
    movePreset,
    openPreset: (presetId) => {
      const preset = catalogIndex.presetsById.get(presetId);
      if (preset) openPreset(preset);
    },
  };
  const dispatchPresetDelete = useCallback((presetId: number) => void presetRowActionsRef.current.deletePreset(presetId), []);
  const dispatchPresetPrimary = useCallback((presetId: number) => void presetRowActionsRef.current.makePrimary(presetId), []);
  const dispatchPresetMove = useCallback((presetId: number, offset: -1 | 1) => presetRowActionsRef.current.movePreset(presetId, offset), []);
  const dispatchPresetOpen = useCallback((presetId: number) => presetRowActionsRef.current.openPreset(presetId), []);
  const registerSwipeable = useCallback((presetId: number, node: SwipeableMethods | null) => {
    if (node) swipeableNodesRef.current.set(presetId, node);
    else swipeableNodesRef.current.delete(presetId);
  }, []);
  const prepareSwipeable = useCallback((presetId: number) => {
    const next = swipeableNodesRef.current.get(presetId) ?? null;
    if (openSwipeableRef.current && openSwipeableRef.current !== next) openSwipeableRef.current.close();
    openSwipeableRef.current = next;
  }, []);
  const beginPresetDrag = useCallback((presetId: number) => {
    closeOpenSwipeable();
    setIsDragging(true);
    presetDragRefs.current.get(presetId)?.();
  }, [closeOpenSwipeable]);
  function hasPresetChanges(preset: PartyPresetResponse) {
    return draftName.trim() !== preset.name || draftFolderId !== preset.folderId
      || JSON.stringify(normalizeDraftParty(draftParty)) !== JSON.stringify(normalizeDraftParty(createPartyFromPreset(preset)));
  }

  async function loadPresetPatterns(preset: PartyPresetResponse) {
    if (!authenticated || !onLoadPresetPatterns || isSaving || mutationPendingRef.current
      || patternLoadPendingRef.current || hasPresetChanges(preset)) return;
    const generation = accountGenerationRef.current;
    patternLoadPendingRef.current = true;
    setLoadingPatterns(true);
    setPatternLoadResult(null);
    try {
      const message = await onLoadPresetPatterns(preset, characters);
      if (isCurrentAccountGeneration(generation)) setPatternLoadResult({ presetId: preset.id, message });
    } catch (error) {
      if (isCurrentAccountGeneration(generation)) {
        setPatternLoadResult({ presetId: preset.id, message: toUserFacingErrorMessage(error) });
      }
    } finally {
      if (mountedRef.current) setLoadingPatterns(false);
      patternLoadPendingRef.current = false;
    }
  }

  function renderPreset({ item: preset, drag, getIndex, isActive }: RenderItemParams<PartyPresetResponse>) {
    presetDragRefs.current.set(preset.id, drag);
    const index = getIndex() ?? visiblePresetsRef.current.findIndex(({ id }) => id === preset.id);
    const expanded = expandedPresetId === preset.id;
    const interactionDisabled = isSaving || isDragging || isActive;
    const patternLoadDisabled = isSaving || hasPresetChanges(preset)
      || !preset.members.some((member) => member.characterId != null && member.patternSlot != null);
    return (
      <PartyPresetManagedRow
        count={visiblePresets.length}
        disabled={interactionDisabled}
        editor={expanded ? renderEditor({
            activeSlotIndex,
            characters,
            draftName,
            draftParty,
            folderPath: getPartyPresetFolderPath(catalogIndex, draftFolderId),
            isSaving,
            onActiveSlotChange: setActiveSlotIndex,
            onDelete: () => dispatchPresetDelete(preset.id),
            onNameChange: setDraftName,
            onPartyChange: setDraftParty,
            folderTriggerRef: presetFolderTriggerRef,
            nameInputRef: presetEditorNameInputRef,
            onOpenFolderPicker: openPresetFolderPicker,
            onSave: savePreset,
            patternAction: onLoadPresetPatterns ? (
              <View style={styles.patternAction}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="패턴불러오기"
                  accessibilityState={{ disabled: patternLoadDisabled, busy: loadingPatterns }}
                  disabled={patternLoadDisabled}
                  onPress={() => loadPresetPatterns(preset)}
                  style={({ pressed }) => [styles.patternLoadButton,
                    patternLoadDisabled && styles.disabledButton,
                    pressed && styles.pressed]}
                >
                  {loadingPatterns ? <ActivityIndicator color={theme.colors.primary} size="small" /> : <Download color={theme.colors.primary} size={16} />}
                  <Text style={styles.patternLoadText}>{loadingPatterns ? '패턴 불러오는 중' : '패턴불러오기'}</Text>
                </Pressable>
                <Text style={styles.patternLoadHint}>{hasPresetChanges(preset)
                  ? '변경 내용을 저장한 뒤 패턴을 불러오세요.'
                  : '지정된 저장 패턴과 위치·호위를 적용합니다.'}</Text>
                {patternLoadResult?.presetId === preset.id ? <Text accessibilityLiveRegion="polite" style={styles.patternLoadHint}>{patternLoadResult.message}</Text> : null}
              </View>
            ) : null,
          }) : null}
        expanded={expanded}
        index={index}
        isPrimary={preset.isPrimary}
        name={preset.name}
        onBeginDrag={beginPresetDrag}
        onDelete={dispatchPresetDelete}
        onMakePrimary={dispatchPresetPrimary}
        onMove={dispatchPresetMove}
        onOpen={dispatchPresetOpen}
        onRegisterSwipeable={registerSwipeable}
        onSwipeableWillOpen={prepareSwipeable}
        presetId={preset.id}
        summary={formatPartyPresetSummary(preset)}
      />
    );
  }

  const listHeader = (
    <View style={styles.listHeader}>
      {presets.length === 0 && newDraft == null ? (
        <View style={styles.stateBox}>
          <Text style={styles.stateTitle}>프리셋 0개</Text>
          <Text style={styles.stateText}>자주 쓰는 파티와 패턴을 프리셋으로 저장하세요.</Text>
        </View>
      ) : null}
      {newDraft ? (
        <PresetCard
          expanded={expandedPresetId === 'new'}
          isPrimary={false}
          name={newDraft.name || '새 프리셋'}
          summary={formatDraftPartySummary(newDraft.party)}
          onMakePrimary={null}
          onPress={toggleNewPreset}
          renderHandle={null}
        >
          {expandedPresetId === 'new' ? renderEditor({
            activeSlotIndex,
            characters,
            draftName: newDraft.name,
            draftParty: newDraft.party,
            folderPath: getPartyPresetFolderPath(catalogIndex, newDraft.folderId),
            isSaving,
            onActiveSlotChange: setActiveSlotIndex,
            onDelete: discardNewPreset,
            onNameChange: (name) => setNewDraft((current) => current ? { ...current, name } : current),
            onPartyChange: (party) => setNewDraft((current) => current ? { ...current, party } : current),
            folderTriggerRef: presetFolderTriggerRef,
            nameInputRef: presetEditorNameInputRef,
            onOpenFolderPicker: openPresetFolderPicker,
            onSave: savePreset,
          }) : null}
        </PresetCard>
      ) : null}
      {folderPickerOpen ? (
        <PartyPresetFolderPicker
          index={catalogIndex}
          onCancel={closePresetFolderPicker}
          onConfirm={(folderId) => {
            if (expandedPresetId === 'new') {
              setNewDraft((current) => current ? { ...current, folderId } : current);
            } else {
              setDraftFolderId(folderId);
            }
            closePresetFolderPicker();
          }}
          selectedFolderId={expandedPresetId === 'new' ? newDraft?.folderId ?? null : draftFolderId}
        />
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <View style={styles.toolbar}>
        {folderEditMode ? (
          <Pressable
            accessibilityLabel="폴더 편집 종료"
            accessibilityRole="button"
            disabled={isSaving}
            onPress={() => setFolderEditMode(false)}
            style={styles.folderModeButton}
          >
            <ArrowLeft color={theme.colors.text} size={18} />
            <Text style={styles.folderModeText}>프리셋으로</Text>
          </Pressable>
        ) : null}
        <Text accessibilityRole="header" style={styles.toolbarTitle}>{folderEditMode ? '폴더 관리' : '프리셋'}</Text>
        {!folderEditMode ? <Pressable
          accessibilityLabel="프리셋 추가"
          accessibilityRole="button"
          disabled={!authenticated || isSaving}
          onPress={openNewPreset}
          style={({ pressed }) => [
            styles.addButton,
            (!authenticated || isSaving) && styles.disabledButton,
            pressed && authenticated && !isSaving && styles.pressed,
          ]}
        >
          <Plus color={theme.colors.primaryInk} size={16} strokeWidth={2.5} />
          <Text style={styles.addButtonText}>프리셋 추가</Text>
        </Pressable> : null}
      </View>

      {errorMessage ?? partyPresetCatalog.mutationError ?? partyPresetCatalog.error ? (
        <>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {errorMessage ?? partyPresetCatalog.mutationError ?? partyPresetCatalog.error}
          </Text>
          {partyPresetCatalog.error != null || partyPresetCatalog.mutationError != null ? (
            <Pressable
              accessibilityLabel="프리셋 다시 시도"
              accessibilityRole="button"
              disabled={partyPresetCatalog.loading || partyPresetCatalog.mutating}
              onPress={retryCatalog}
              style={({ pressed }) => [
                styles.retryButton,
                (partyPresetCatalog.loading || partyPresetCatalog.mutating) && styles.disabledButton,
                pressed && !partyPresetCatalog.loading && !partyPresetCatalog.mutating && styles.pressed,
              ]}
            >
              <Text style={styles.retryText}>다시 시도</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      {partyPresetCatalog.loading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={styles.stateText}>프리셋을 불러오는 중</Text>
        </View>
      ) : folderEditMode ? (
        <View style={styles.folderManager}>
          <PartyPresetFolderEditor
            disabled={isSaving}
            index={catalogIndex}
            onCreate={createFolder}
            onDelete={deleteFolder}
            onMove={moveFolder}
            onRename={renameFolder}
          />
        </View>
      ) : expandedPresetId == null && newDraft == null ? (
        <View style={styles.catalogBrowser}>
          <View style={styles.browserToolbar}>
            <TextInput
              accessibilityLabel="프리셋 이름 검색"
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setCatalogQuery}
              placeholder="프리셋 이름 검색"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.nameInput, styles.searchInput]}
              value={catalogQuery}
            />
            {authenticated ? <Pressable
              accessibilityLabel="폴더 편집 시작"
              accessibilityHint="폴더 추가, 이름 변경, 순서와 위치를 관리합니다"
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => setFolderEditMode(true)}
              style={({ pressed }) => [styles.folderModeButton, styles.folderManageButton,
                isSaving && styles.disabledButton, pressed && styles.pressed]}
            >
              <FolderCog color={theme.colors.textMuted} size={17} />
              <Text style={styles.folderModeText}>폴더 관리</Text>
            </Pressable> : null}
          </View>
          {catalogQuery.trim() ? (
            <PartyPresetSearchResults
              onSelectPreset={openPreset}
              results={searchResults}
              selectedPresetId={null}
            />
          ) : (
            <PartyPresetTree
              expandedFolderIds={expandedFolderIds}
              index={catalogIndex}
              onExpandedFolderIdsChange={setExpandedFolderIds}
              onSelectPreset={openPreset}
              selectedPresetId={null}
            />
          )}
        </View>
      ) : (
        <DraggableFlatList
          automaticallyAdjustKeyboardInsets
          ref={presetListRef}
          containerStyle={styles.list}
          contentContainerStyle={styles.listContent}
          contentInsetAdjustmentBehavior="automatic"
          data={visiblePresets}
          keyExtractor={({ id }) => id.toString()}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          onDragBegin={() => {
            closeOpenSwipeable();
            setIsDragging(true);
          }}
          onFocus={(event) => scrollFocusedInputIntoView(presetListRef.current, event.nativeEvent.target)}
          onDragEnd={({ data, from, to }) => {
            setIsDragging(false);
            if (from === to) return;
            return reorderPresets(data, visiblePresets);
          }}
          onScrollToIndexFailed={({ averageItemLength, index }) => {
            const generation = editorFocusGenerationRef.current;
            presetListRef.current?.scrollToOffset({ animated: true, offset: Math.max(0, averageItemLength * index) });
            if (presetScrollRetryTimerRef.current) clearTimeout(presetScrollRetryTimerRef.current);
            presetScrollRetryTimerRef.current = setTimeout(() => {
              presetScrollRetryTimerRef.current = null;
              if (!mountedRef.current || editorFocusGenerationRef.current !== generation) return;
              presetListRef.current?.scrollToIndex({ animated: true, index, viewPosition: 0.1 });
            }, 50);
          }}
          renderItem={renderPreset}
          style={styles.list}
        />
      )}
    </View>
  );
}
type PresetCardProps = {
  children: ReactNode;
  expanded: boolean;
  isPrimary: boolean;
  name: string;
  summary: string;
  onMakePrimary: (() => void) | null;
  onPress: () => void;
  renderHandle: (() => ReactNode) | null;
};

type PartyPresetManagedRowProps = {
  count: number;
  disabled: boolean;
  editor: ReactNode;
  expanded: boolean;
  index: number;
  isPrimary: boolean;
  name: string;
  presetId: number;
  summary: string;
  onBeginDrag: (presetId: number) => void;
  onDelete: (presetId: number) => void;
  onMakePrimary: (presetId: number) => void;
  onMove: (presetId: number, offset: -1 | 1) => void;
  onOpen: (presetId: number) => void;
  onRegisterSwipeable: (presetId: number, node: SwipeableMethods | null) => void;
  onSwipeableWillOpen: (presetId: number) => void;
};

const PartyPresetManagedRow = memo(function PartyPresetManagedRow({
  count,
  disabled,
  editor,
  expanded,
  index,
  isPrimary,
  name,
  presetId,
  summary,
  onBeginDrag,
  onDelete,
  onMakePrimary,
  onMove,
  onOpen,
  onRegisterSwipeable,
  onSwipeableWillOpen,
}: PartyPresetManagedRowProps) {
  const register = useCallback((node: SwipeableMethods | null) => onRegisterSwipeable(presetId, node), [onRegisterSwipeable, presetId]);
  const prepareSwipe = useCallback(() => onSwipeableWillOpen(presetId), [onSwipeableWillOpen, presetId]);
  const deletePreset = useCallback(() => onDelete(presetId), [onDelete, presetId]);
  const makePrimaryPreset = useCallback(() => onMakePrimary(presetId), [onMakePrimary, presetId]);
  const open = useCallback(() => onOpen(presetId), [onOpen, presetId]);
  const beginDrag = useCallback(() => onBeginDrag(presetId), [onBeginDrag, presetId]);
  const moveUp = useCallback(() => onMove(presetId, -1), [onMove, presetId]);
  const moveDown = useCallback(() => onMove(presetId, 1), [onMove, presetId]);
  const renderRightActions = useCallback(() => (
    <Pressable accessibilityLabel={`${name} 삭제`} accessibilityRole="button" disabled={disabled} onPress={deletePreset} style={({ pressed }) => [styles.swipeDeleteAction, pressed && styles.pressed]}>
      <Trash2 color={theme.colors.primaryInk} size={18} />
      <Text style={styles.swipeDeleteText}>삭제</Text>
    </Pressable>
  ), [deletePreset, disabled, name]);
  const renderHandle = useCallback(() => (
    <Pressable
      accessibilityActions={[
        ...(index > 0 ? [{ name: 'decrement' as const, label: '위로 이동' }] : []),
        ...(index < count - 1 ? [{ name: 'increment' as const, label: '아래로 이동' }] : []),
        { name: 'delete' as const, label: '삭제' },
      ]}
      accessibilityHint="길게 누르거나 접근성 동작으로 순서를 바꾸세요"
      accessibilityLabel={`${name} ${index + 1}번째 프리셋 순서 이동`}
      accessibilityRole="adjustable"
      accessibilityState={{ disabled }}
      accessibilityValue={{ min: 1, max: count, now: index + 1 }}
      delayLongPress={120}
      disabled={disabled}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === 'decrement') moveUp();
        if (actionName === 'increment') moveDown();
        if (actionName === 'delete') deletePreset();
      }}
      onLongPress={beginDrag}
      style={({ pressed }) => [styles.dragHandle, pressed && styles.pressed]}
    >
      <GripVertical color={theme.colors.textMuted} size={18} />
    </Pressable>
  ), [beginDrag, count, deletePreset, disabled, index, moveDown, moveUp, name]);
  return (
    <ReanimatedSwipeable
      ref={register}
      containerStyle={styles.swipeContainer}
      enabled={!disabled}
      friction={2}
      onSwipeableWillOpen={prepareSwipe}
      overshootRight={false}
      renderRightActions={renderRightActions}
      rightThreshold={40}
    >
      <PresetCard expanded={expanded} isPrimary={isPrimary} name={name} onMakePrimary={makePrimaryPreset} onPress={open} renderHandle={renderHandle} summary={summary}>
        {editor}
      </PresetCard>
    </ReanimatedSwipeable>
  );
});

const PresetCard = memo(function PresetCard({
  children,
  expanded,
  isPrimary,
  name,
  summary,
  onMakePrimary,
  onPress,
  renderHandle,
}: PresetCardProps) {
  return (
    <View style={[styles.card, expanded && styles.expandedCard]}>
      <View style={styles.cardHeader}>
        {renderHandle?.()}
        {onMakePrimary ? (
          <Pressable
            accessibilityLabel={`${name} ${isPrimary ? '대표 프리셋' : '대표로 지정'}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: isPrimary }}
            disabled={isPrimary}
            onPress={onMakePrimary}
            style={({ pressed }) => [styles.primaryStar, pressed && !isPrimary && styles.pressed]}
          >
            <Star
              color={isPrimary ? theme.colors.primary : theme.colors.textMuted}
              fill={isPrimary ? theme.colors.primary : 'transparent'}
              size={18}
            />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityLabel={`${name} 프리셋 ${expanded ? '접기' : '펼치기'}`}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={onPress}
          style={({ pressed }) => [styles.cardHeaderButton, pressed && styles.pressed]}
        >
          <Text style={styles.cardTitle} numberOfLines={1}>{name}</Text>
          <View style={styles.cardSide}>
            <Text style={styles.cardSummary}>{summary}</Text>
            {expanded ? (
              <ChevronUp color={theme.colors.textMuted} size={18} />
            ) : (
              <ChevronDown color={theme.colors.textMuted} size={18} />
            )}
          </View>
        </Pressable>
      </View>
      {expanded ? <View style={styles.cardBody}>{children}</View> : null}
    </View>
  );
});

function renderEditor({
  activeSlotIndex,
  characters,
  draftName,
  draftParty,
  folderTriggerRef,
  nameInputRef,
  folderPath,
  isSaving,
  onActiveSlotChange,
  onDelete,
  onNameChange,
  onPartyChange,
  onOpenFolderPicker,
  onSave,
  patternAction,
}: {
  activeSlotIndex: number;
  characters: HofCharacter[];
  draftName: string;
  draftParty: BattlePartyMember[];
  folderTriggerRef: Ref<ElementRef<typeof Pressable>>;
  nameInputRef: Ref<ElementRef<typeof TextInput>>;
  folderPath: string;
  isSaving: boolean;
  onActiveSlotChange: (slotIndex: number) => void;
  onDelete: () => void;
  onNameChange: (name: string) => void;
  onPartyChange: (party: BattlePartyMember[]) => void;
  onOpenFolderPicker: () => void;
  onSave: () => void;
  patternAction?: ReactNode;
}) {
  return (
    <View style={styles.editor}>
      <Text style={styles.inputLabel}>프리셋 이름</Text>
      <TextInput
        ref={nameInputRef}
        editable={!isSaving}
        accessibilityLabel="프리셋 이름 입력"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={onNameChange}
        placeholder="프리셋 이름"
        placeholderTextColor={theme.colors.textMuted}
        style={styles.nameInput}
        value={draftName}
      />
      <Text style={styles.inputLabel}>폴더 위치</Text>
      <Pressable
        ref={folderTriggerRef}
        accessibilityLabel="폴더 위치 선택"
        accessibilityRole="button"
        disabled={isSaving}
        onPress={onOpenFolderPicker}
        style={styles.folderLocationButton}
      >
        <Text style={styles.folderLocationText}>{folderPath}</Text>
        <ChevronDown color={theme.colors.textMuted} size={18} />
      </Pressable>
      <View pointerEvents={isSaving ? 'none' : 'auto'}>
        <BattlePartySelector
          activeSlotIndex={activeSlotIndex}
          characters={characters}
          onActiveSlotChange={onActiveSlotChange}
          onPartyChange={onPartyChange}
          party={draftParty}
        />
      </View>
      {patternAction}
      <FixedBottomAction>
        <View style={styles.editorActions}>
          <Pressable
            accessibilityRole="button"
            disabled={isSaving}
            onPress={onDelete}
            style={({ pressed }) => [
              styles.secondaryActionButton,
              isSaving && styles.disabledButton,
              pressed && !isSaving && styles.pressed,
            ]}
          >
            <Trash2 color={theme.colors.danger} size={16} strokeWidth={2.5} />
            <Text style={styles.secondaryActionText}>삭제</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={isSaving}
            onPress={onSave}
            style={({ pressed }) => [
              styles.primaryActionButton,
              isSaving && styles.disabledButton,
              pressed && !isSaving && styles.pressed,
            ]}
          >
            <Save color={theme.colors.primaryInk} size={16} strokeWidth={2.5} />
            <Text style={styles.primaryActionText}>{isSaving ? '저장 중' : '저장'}</Text>
          </Pressable>
        </View>
      </FixedBottomAction>
    </View>
  );
}

function normalizeDraftParty(party: BattlePartyMember[]): BattlePartyMember[] {
  const bySlot = new Map(
    party
      .filter((member) => Number.isInteger(member.slotIndex) && member.slotIndex >= 0 && member.slotIndex < BATTLE_PARTY_SIZE)
      .map((member) => [member.slotIndex, member]),
  );
  return emptyPartyMembers().map((emptyMember) => {
    const member = bySlot.get(emptyMember.slotIndex);
    if (member == null) return emptyMember;
    return {
      slotIndex: emptyMember.slotIndex,
      characterId: member.characterId,
      patternSlot: member.characterId == null ? null : member.patternSlot,
    };
  });
}

function formatDraftPartySummary(party: BattlePartyMember[]): string {
  const memberCount = normalizeDraftParty(party).filter((member) => member.characterId != null).length;
  return `${memberCount.toLocaleString('en-US')}명 설정`;
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: theme.spacing.sm },
  toolbar: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md },
  toolbarTitle: {
    minWidth: 0,
    flex: 1,
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  folderModeButton: {
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  folderModeText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  browserToolbar: { flexDirection: 'row', alignItems: 'stretch', gap: theme.spacing.lg },
  searchInput: { flex: 1, minWidth: 0 },
  folderManageButton: { borderWidth: 1, borderColor: theme.colors.borderDefault, backgroundColor: theme.colors.surfaceAlt, paddingHorizontal: theme.spacing.lg },
  addButton: {
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.md,
    minWidth: theme.control.touch,
  },
  addButtonText: {
    color: theme.colors.primaryInk,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  list: { flex: 1 },
  listContent: { paddingBottom: theme.spacing.xl },
  listHeader: { gap: theme.spacing.xs, paddingBottom: theme.spacing.xs },
  swipeContainer: { borderRadius: theme.radius.md, marginBottom: theme.layout.rowGap, overflow: 'hidden' },
  swipeDeleteAction: { alignItems: 'center', backgroundColor: theme.colors.danger, justifyContent: 'center', width: 72, minHeight: theme.control.touch, minWidth: theme.control.touch },
  swipeDeleteText: {
    color: theme.colors.primaryInk,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    marginTop: theme.spacing.hairline,
  },
  card: {
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.xs,
    paddingVertical: theme.spacing.xs,
  },
  expandedCard: { borderColor: theme.colors.borderDefault },
  cardHeader: { minHeight: 32, flexDirection: 'row', alignItems: 'center' },
  cardHeaderButton: { minWidth: theme.control.touch, flex: 1, minHeight: theme.control.touch, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  dragHandle: { alignItems: 'center', justifyContent: 'center', minHeight: theme.control.touch, width: theme.control.touch, minWidth: theme.control.touch },
  primaryStar: { alignItems: 'center', justifyContent: 'center', minHeight: theme.control.touch, width: theme.control.touch, minWidth: theme.control.touch },
  cardTitle: {
    minWidth: 0,
    flex: 1,
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  cardSide: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  cardSummary: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  cardBody: { marginTop: theme.spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.borderSubtle, paddingTop: theme.spacing.sm },
  editor: { gap: theme.spacing.sm },
  patternAction: { gap: theme.spacing.xs },
  patternLoadButton: {
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.md,
    minWidth: theme.control.touch,
  },
  patternLoadText: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  patternLoadHint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  inputLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  nameInput: {
    minHeight: theme.control.input,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.surfaceAlt,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    paddingHorizontal: theme.spacing.lg,
    minWidth: theme.control.touch,
  },
  folderLocationButton: {
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    paddingHorizontal: theme.spacing.lg,
    minWidth: theme.control.touch,
  },
  folderLocationText: {
    minWidth: 0,
    flex: 1,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  folderManager: { flex: 1, gap: theme.spacing.sm },
  catalogBrowser: { flex: 1, gap: theme.spacing.sm },
  editorActions: { flexDirection: 'row', gap: theme.spacing.sm },
  primaryActionButton: {
    minHeight: theme.control.primary,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    minWidth: theme.control.touch,
  },
  secondaryActionButton: {
    minHeight: theme.control.touch,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    minWidth: theme.control.touch,
  },
  primaryActionText: {
    color: theme.colors.primaryInk,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  secondaryActionText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  errorText: {
    color: theme.colors.danger,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.lineHeight.body,
  },
  retryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.control.touch,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    minWidth: theme.control.touch,
  },
  retryText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  stateBox: {
    minHeight: 70,
    justifyContent: 'center',
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.lg,
  },
  stateTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  disabledButton: { opacity: 0.48 },
  pressed: { opacity: 0.82 },
});
