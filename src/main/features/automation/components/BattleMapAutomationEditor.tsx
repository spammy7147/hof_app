import { CompactSwitch as Switch } from '../../../components/CompactSwitch';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ElementRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppAlert as Alert } from '../../../platform/AppAlert';
import { ChevronRight, Save } from 'lucide-react-native';
import { NestableScrollContainer } from 'react-native-draggable-flatlist';
import { ThemedTextInput } from '../../../components/FormField';
import { scrollFocusedInputIntoView } from '../../../components/keyboardAwareScroll';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';

import { useBattleMapGroupEditing } from './useMapGroupEditing';

import { usePickerFocusReturn } from '../../../platform/usePickerFocusReturn';

import {
  battleMapIdentity,
  buildBattleProgress,
  describeBattleBatch,
  filterBattleAutomationCategories,
  MAX_BATTLE_DAILY_TARGET,
  moveBattleMapSetting,
  parseBattleDailyTarget,
  parseBattleMinimumRemainingTime,
  removeBattleMapSetting,
  selectBattleMap,
  type BattleMapAutomationDraft,
} from '../../../domain/battleMapAutomation';
import { buildBattleMapCatalogRows, type BattleMapCatalogRow } from '../../../domain/battleMapCatalog';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import type { PartyPresetCatalogResource } from '../../../domain/partyPresetCatalogModule';
import { formatAutomationPresetSelection } from '../../../domain/partyPresets';
import { theme } from '../../../styles/theme';
import type {
  BattleCategoryResponse,
  BattleMapResponse,
  TypedAutomationEntryResponse,
  UpdateBattleMapAutomationRequest,
} from '../../../types/api';
import { BattleMapPresetPickerModal } from './BattleMapPresetPickerModal';
import { AutomationMapEditorTabs, type AutomationMapEditorTab } from './AutomationMapEditorTabs';
import {
  BattleMapCatalogCategoryRow,
  BattleMapCatalogGroupRow,
  BattleMapCatalogMapRow,
  BattleMapCatalogStateRow,
} from './BattleMapCatalogRows';
import { AutomationMapOrderList } from './AutomationMapOrderList';

type Props = {
  entry: TypedAutomationEntryResponse;
  battleCategories: BattleCategoryResponse[];
  areBattleCategoriesLoaded: boolean;
  isBattleCategoriesLoading: boolean;
  battleCategoriesError: string | null;
  mutationMessage: string | null;
  saving: boolean;
  onBack: () => void;
  onLoadBattleCategories: () => void;
  onLoadBattleMaps: (categoryId: string) => Promise<BattleMapResponse[]>;
  partyPresetCatalog: PartyPresetCatalogResource;
  onClearMutationMessage: () => void;
  onSave: (request: UpdateBattleMapAutomationRequest & { displayName?: string | null }, options?: { keepOpen?: boolean }) => Promise<boolean>;
  otherMapGroups?: readonly TypedAutomationEntryResponse[];
  onMoveMap?: (
    sourceEntryId: number,
    categoryId: string,
    mapCode: string,
    targetExecutionOrder: number,
  ) => Promise<boolean>;
  observedTimeMax?: number | null;
};

type ResourceState = { loading: boolean; error: string | null };
type EditorListItem =
  | { key: string; kind: 'HEADING'; title: string }
  | { key: string; kind: 'SELECTED_EMPTY' }
  | { key: string; kind: 'SELECTED_LIST' }
  | { key: string; kind: 'CATALOG_EMPTY' }
  | { key: string; kind: 'CATALOG_ROW'; row: BattleMapCatalogRow };

export function BattleMapAutomationEditor({
  entry,
  battleCategories,
  areBattleCategoriesLoaded,
  isBattleCategoriesLoading,
  battleCategoriesError,
  mutationMessage,
  saving,
  onBack,
  onLoadBattleCategories,
  onLoadBattleMaps,
  partyPresetCatalog,
  onClearMutationMessage,
  onSave,
  otherMapGroups = [],
  onMoveMap,
  observedTimeMax = null,
}: Props) {
  const [catalog, setCatalog] = useState<BattleMapResponse[]>([]);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<AutomationMapEditorTab>('SELECTED');
  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<string[]>([]);
  const [activePresetIdentity, setActivePresetIdentity] = useState<string | null>(null);
  const presetState = { loading: partyPresetCatalog.loading, error: partyPresetCatalog.error };
  const [mapStates, setMapStates] = useState<Record<string, ResourceState>>({});
  const [draftReady, setDraftReady] = useState(false);
  const queryRef = useRef(query);
  const mountedGenerationRef = useRef(0);
  const mapGenerationRef = useRef<Record<string, number>>({});
  const mapSequenceRef = useRef(0);
  const eligibleIdsRef = useRef(new Set<string>());
  const requestedCategoriesRef = useRef(false);
  const validPresetIds = useMemo(
    () => partyPresetCatalog.catalog.presets.map(({ id }) => id),
    [partyPresetCatalog.catalog.presets],
  );
  const presetsVerified = !presetState.loading && presetState.error == null;
  const { draft, groupName, busy, controlsDisabled, saveDisabled, invalid, nameInvalid,
    validationErrors, serverRefreshWarning, getDraft, updateDraft, updateEditableDraft, setGroupName,
    isDirty, isEditingDisabled, runMutation, save, saveAndRun, requestBack } = useBattleMapGroupEditing({
    entry, catalog, saving, loading: !draftReady, validPresetIds,
    presetsVerified,
    onSave, onBack, onClearMutationMessage,
  });
  const presetTriggerNodesRef = useRef(new Map<string, ElementRef<typeof Pressable>>());
  const { open: capturePresetFocus, close: restorePresetFocus } = usePickerFocusReturn<string>({
    getTarget: (identity) => presetTriggerNodesRef.current.get(identity) ?? null,
    canRestore: (identity) => !isEditingDisabled()
      && getDraft().maps.some((setting) => battleMapIdentity(setting) === identity),
  });
  const scrollRef = useRef<ElementRef<typeof NestableScrollContainer>>(null);

  const loadCategoryMaps = useCallback(async (category: BattleCategoryResponse) => {
    const generation = ++mapSequenceRef.current;
    const mountedGeneration = mountedGenerationRef.current;
    mapGenerationRef.current[category.id] = generation;
    setMapStates((current) => ({ ...current, [category.id]: { loading: true, error: null } }));
    try {
      const maps = await onLoadBattleMaps(category.id);
      if (mountedGeneration !== mountedGenerationRef.current
        || generation !== mapGenerationRef.current[category.id]
        || !eligibleIdsRef.current.has(category.id)) return;
      const resolved = maps.filter((map): map is BattleMapResponse & { mapCode: string } => map.resolved && map.mapCode != null);
      setCatalog((current) => [...current.filter(({ categoryId }) => categoryId !== category.id), ...resolved]);
      setMapStates((current) => ({ ...current, [category.id]: { loading: false, error: null } }));
    } catch (error: unknown) {
      if (mountedGeneration !== mountedGenerationRef.current
        || generation !== mapGenerationRef.current[category.id]
        || !eligibleIdsRef.current.has(category.id)) return;
      setMapStates((current) => ({
        ...current,
        [category.id]: { loading: false, error: toUserFacingErrorMessage(error) },
      }));
    }
  }, [onLoadBattleMaps]);

  useEffect(() => {
    return () => {
      mountedGenerationRef.current += 1;
      mapGenerationRef.current = {};
      presetTriggerNodesRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!areBattleCategoriesLoaded && battleCategories.length === 0 && !isBattleCategoriesLoading
      && !battleCategoriesError && !requestedCategoriesRef.current) {
      requestedCategoriesRef.current = true;
      onLoadBattleCategories();
    }
    if (areBattleCategoriesLoaded || battleCategories.length > 0 || isBattleCategoriesLoading || battleCategoriesError) {
      requestedCategoriesRef.current = false;
    }
  }, [areBattleCategoriesLoaded, battleCategories.length, battleCategoriesError, isBattleCategoriesLoading, onLoadBattleCategories]);

  const eligibleCategories = useMemo(
    () => filterBattleAutomationCategories(battleCategories).filter(({ enabled }) => enabled),
    [battleCategories],
  );
  const categoryKey = eligibleCategories.map(({ id }) => id).join('|');

  useEffect(() => {
    const eligibleIds = new Set(eligibleCategories.map(({ id }) => id));
    eligibleIdsRef.current = eligibleIds;
    setCatalog((current) => current.filter(({ categoryId }) => eligibleIds.has(categoryId)));
    setMapStates((current) => Object.fromEntries(Object.entries(current).filter(([id]) => eligibleIds.has(id))));
    for (const id of Object.keys(mapGenerationRef.current)) {
      if (!eligibleIds.has(id)) delete mapGenerationRef.current[id];
    }
    for (const category of eligibleCategories) {
      if (mapGenerationRef.current[category.id] == null) void loadCategoryMaps(category);
    }
  }, [categoryKey, eligibleCategories, loadCategoryMaps]);

  useEffect(() => {
    if (draftReady) return;
    const categoriesSettled = battleCategoriesError != null
      || areBattleCategoriesLoaded
      || battleCategories.length > 0;
    const requiredCategoryIds = new Set(entry.battleMaps.map(({ categoryId }) => categoryId));
    const mapsSettled = eligibleCategories.filter(({ id }) => requiredCategoryIds.has(id)).every(({ id }) => {
      const state = mapStates[id];
      return state != null && !state.loading;
    });
    if (categoriesSettled && (battleCategoriesError != null || mapsSettled)) setDraftReady(true);
  }, [areBattleCategoriesLoaded, battleCategories.length, battleCategoriesError, draftReady, eligibleCategories, mapStates, entry.battleMaps]);

  useEffect(() => {
    if (catalog.length === 0) return;
    const hydrate = (current: BattleMapAutomationDraft): BattleMapAutomationDraft => ({
      ...current,
      maps: current.maps.map((setting) => {
        const found = catalog.find((candidate) => candidate.mapCode != null
          && battleMapIdentity(candidate as { categoryId: string; mapCode: string }) === battleMapIdentity(setting));
        return found ? {
          ...setting,
          displayName: found.name || setting.displayName,
          groupName: found.groupName,
          recommendedLevel: found.recommendedLevel,
          resolved: true,
          supportsThreeBattles: found.supportsThreeBattles ?? null,
        } : setting;
      }),
    });
    updateDraft(hydrate);
  }, [catalog, updateDraft]);

  queryRef.current = query;
  const parsedMinimumRemainingTime = parseBattleMinimumRemainingTime(draft.minimumRemainingTime);
  const minimumTimeValidationError = validationErrors.find((error) => error.startsWith('최소 잔여 Time은')) ?? null;
  const generalValidationError = validationErrors.find((error) => error !== minimumTimeValidationError) ?? null;
  const timeCapacityWarning = typeof parsedMinimumRemainingTime === 'number'
    && observedTimeMax != null
    && parsedMinimumRemainingTime + 100 > observedTimeMax;
  const catalogResult = useMemo(() => buildBattleMapCatalogRows({
    categories: eligibleCategories,
    catalog,
    categoryStates: mapStates,
    expandedCategoryId,
    expandedGroupKeys,
    query,
  }), [catalog, eligibleCategories, expandedCategoryId, expandedGroupKeys, mapStates, query]);
  const categoryLoading = isBattleCategoriesLoading
    || (!areBattleCategoriesLoaded && battleCategories.length === 0 && !battleCategoriesError);
  const catalogSearchEmpty = query.trim().length > 0
    && catalogResult.matchCount === 0
    && !categoryLoading
    && battleCategoriesError == null
    && eligibleCategories.every(({ id }) => {
      const state = mapStates[id];
      return state != null && !state.loading && state.error == null;
    });
  const activePresetSetting = activePresetIdentity == null
    ? null
    : draft.maps.find((setting) => battleMapIdentity(setting) === activePresetIdentity) ?? null;
  const closePresetPicker = useCallback((restoreFocus: boolean) => {
    setActivePresetIdentity(null);
    restorePresetFocus(restoreFocus);
  }, [restorePresetFocus]);
  const openPresetPicker = useCallback((identity: string) => {
    if (isEditingDisabled()) return;
    capturePresetFocus(identity);
    setActivePresetIdentity(identity);
  }, [capturePresetFocus, isEditingDisabled]);
  const toggleCatalogCategory = useCallback((categoryId: string) => {
    if (queryRef.current.trim().length > 0) return;
    setExpandedCategoryId((current) => queryRef.current.trim().length > 0
      ? current
      : current === categoryId ? null : categoryId);
    setExpandedGroupKeys((current) => queryRef.current.trim().length > 0 ? current : []);
  }, []);
  const toggleCatalogGroup = useCallback((groupKey: string) => {
    if (queryRef.current.trim().length > 0) return;
    setExpandedGroupKeys((current) => {
      if (queryRef.current.trim().length > 0) return current;
      return current.includes(groupKey)
        ? current.filter((key) => key !== groupKey)
        : [...current, groupKey];
    });
  }, []);
  const selectedItems = useMemo<EditorListItem[]>(() => [
    { key: 'selected-heading', kind: 'HEADING', title: '선택한 맵 · 실행 순서' },
    ...(draft.maps.length === 0
      ? [{ key: 'selected-empty', kind: 'SELECTED_EMPTY' } as const]
      : [{ key: 'selected-list', kind: 'SELECTED_LIST' } as const]),
  ], [draft.maps.length]);
  const catalogItems = useMemo<EditorListItem[]>(() => [
    { key: 'catalog-heading', kind: 'HEADING', title: '맵 찾기' },
    ...catalogResult.rows.map((row) => ({
      key: `catalog:${row.key}`,
      kind: 'CATALOG_ROW' as const,
      row,
    })),
    ...(catalogSearchEmpty
      ? [{ key: 'catalog-empty', kind: 'CATALOG_EMPTY' } as const]
      : []),
  ], [catalogResult.rows, catalogSearchEmpty]);

  useEffect(() => {
    if (activePresetIdentity != null && (controlsDisabled || activePresetSetting == null)) {
      closePresetPicker(false);
    }
  }, [activePresetIdentity, activePresetSetting, closePresetPicker, controlsDisabled]);

  const deleteSelectedMap = useCallback((identity: string) => {
    updateEditableDraft((current) => {
      const index = current.maps.findIndex((map) => battleMapIdentity(map) === identity);
      return index < 0 ? current : removeBattleMapSetting(current, index);
    });
  }, [updateEditableDraft]);

  const moveSelectedMap = useCallback((identity: string, offset: -1 | 1) => {
    updateEditableDraft((current) => {
      const index = current.maps.findIndex((map) => battleMapIdentity(map) === identity);
      return index < 0 ? current : moveBattleMapSetting(current, index, index + offset);
    });
  }, [updateEditableDraft]);

  const reorderSelectedMaps = useCallback((orderedIds: string[]) => {
    updateEditableDraft((current) => reorderBattleDraft(current, orderedIds));
  }, [updateEditableDraft]);

  const renderSelectedMap = useCallback((setting: BattleMapAutomationDraft['maps'][number], { disabled }: { disabled: boolean }) => {
    const identity = battleMapIdentity(setting);
    const successes = draft.dailyProgress[identity]?.successfulRuns ?? 0;
    const dailyTarget = validBattleDailyTarget(setting.dailyTargetCount);
    const progress = dailyTarget == null ? null : buildBattleProgress({ target: dailyTarget, successes });
    const selectedPreset = setting.presetMode === 'EXPLICIT'
      ? partyPresetCatalog.catalog.presets.find(({ id }) => id === setting.partyPresetId)
      : null;
    const presetSummary = presetState.loading
      ? '프리셋 확인 중'
      : presetState.error
        ? '프리셋 확인 불가'
        : formatAutomationPresetSelection(setting, partyPresetCatalog.catalog.presets);
    const progressSummary = buildBattleProgressSummary(setting, successes, dailyTarget, progress?.remaining ?? null);
    return (
      <>
        <Text ellipsizeMode="tail" numberOfLines={1} style={styles.mapName}>{setting.displayName}</Text>
        <View accessibilityLabel={`${setting.displayName} 오늘 진행 요약`} style={styles.progressRow}>
          <Text ellipsizeMode="tail" numberOfLines={1} style={[styles.progressSummary, progress?.complete && styles.complete]}>{progressSummary}</Text>
          <TextInput
            accessibilityLabel={`${setting.displayName} 일일 목표`}
            editable={!disabled}

            keyboardType="number-pad"
            onChangeText={(value) => updateEditableDraft((current) => ({
              ...current,
              maps: current.maps.map((map) => battleMapIdentity(map) === identity
                ? { ...map, dailyTargetCount: value }
                : map),
            }))}
            style={styles.compactTargetInput}
            value={String(setting.dailyTargetCount)}
          />
        </View>
        {setting.presetMode === 'EXPLICIT' && presetsVerified && !selectedPreset ? <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.problem}>선택한 프리셋이 삭제되었습니다. 다른 프리셋을 선택해 주세요.</Text> : null}
        <Pressable
          ref={(node) => {
            if (node) presetTriggerNodesRef.current.set(identity, node);
            else presetTriggerNodesRef.current.delete(identity);
          }}
          accessibilityLabel={`${setting.displayName} 프리셋 선택 열기`}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          accessibilityValue={{ text: presetSummary }}
          disabled={disabled}
          onPress={() => openPresetPicker(identity)}
          style={[styles.choice, disabled && styles.disabled]}
        >
          <Text style={styles.choiceLabel}>프리셋</Text>
          <Text numberOfLines={1} style={styles.choiceText}>{presetSummary}</Text>
          <ChevronRight color={theme.colors.textMuted} size={16} />
        </Pressable>
      </>
    );
  }, [draft.dailyProgress, openPresetPicker, partyPresetCatalog.catalog.presets, presetsVerified, presetState.error, presetState.loading, updateEditableDraft]);

  const renderListItem = useCallback(({ item }: { item: EditorListItem }) => {
    if (item.kind === 'HEADING') return <Text style={styles.sectionTitle}>{item.title}</Text>;
    if (item.kind === 'SELECTED_EMPTY') {
      return <Text style={styles.muted}>맵 추가 탭에서 실행할 맵을 추가해 주세요.</Text>;
    }
    if (item.kind === 'CATALOG_EMPTY') return <Text style={styles.muted}>검색 가능한 맵이 없습니다.</Text>;
    if (item.kind === 'CATALOG_ROW') {
      const { row } = item;
      if (row.kind === 'CATEGORY') {
        const interactionDisabled = query.trim().length > 0;
        return <BattleMapCatalogCategoryRow category={row.category} expanded={row.expanded} interactionDisabled={interactionDisabled} mapCount={row.mapCount} onPress={() => { if (!interactionDisabled) toggleCatalogCategory(row.category.id); }} />;
      }
      if (row.kind === 'STATE') {
        return <BattleMapCatalogStateRow category={row.category} error={row.error} onRetry={() => { void loadCategoryMaps(row.category); }} state={row.state} />;
      }
      if (row.kind === 'GROUP') {
        const interactionDisabled = query.trim().length > 0;
        return <BattleMapCatalogGroupRow expanded={row.expanded} group={row.group} interactionDisabled={interactionDisabled} onPress={() => { if (!interactionDisabled) toggleCatalogGroup(row.group.key); }} />;
      }
      const { map } = row;
      const identity = map.mapCode == null ? null : battleMapIdentity({ categoryId: map.categoryId, mapCode: map.mapCode });
      const selected = identity != null && draft.maps.some((setting) => battleMapIdentity(setting) === identity);
      const owner = identity == null ? null : otherMapGroups.find((group) => group.battleMaps.some(
        (setting) => battleMapIdentity(setting) === identity,
      )) ?? null;
      return <BattleMapCatalogMapRow disabled={controlsDisabled} map={map} onPress={() => {
        if (isEditingDisabled()) return;
        if (!selected && owner && onMoveMap && map.mapCode != null) {
          const ownerLabel = owner.displayName?.trim() || '다른 전투 맵 묶음';
          if (isDirty()) {
            if (invalid) {
              Alert.alert(
                '먼저 변경 사항을 정리해 주세요',
                '저장하지 않은 변경 내용에 입력 오류가 있어 맵을 이동할 수 없습니다. 오류를 수정하고 저장한 뒤 다시 이동해 주세요.',
                [{ text: '확인', style: 'cancel' }],
              );
              return;
            }
            Alert.alert(
              `${map.name}을 이 묶음으로 이동할까요?`,
              `저장하지 않은 변경 사항이 있습니다. 현재 설정을 먼저 저장한 뒤 ${ownerLabel}에서 제거하고 이 묶음의 마지막에 추가합니다.`,
              [
                { text: '취소', style: 'cancel' },
                {
                  text: '저장 후 이동',
                  onPress: () => {
                    void saveAndRun(() => onMoveMap(owner.id, map.categoryId, map.mapCode!, getDraft().maps.length));
                  },
                },
              ],
            );
            return;
          }
          Alert.alert(
            `${map.name}을 이 묶음으로 이동할까요?`,
            `${ownerLabel}에서 제거하고 이 묶음의 마지막에 추가합니다.`,
            [
              { text: '취소', style: 'cancel' },
              {
                text: '여기로 이동',
                onPress: () => {
                  void runMutation(() => onMoveMap(owner.id, map.categoryId, map.mapCode!, getDraft().maps.length));
                },
              },
            ],
          );
          return;
        }
        updateDraft((current) => {
          if (isEditingDisabled()) return current;
          const currentlySelected = identity != null
            && current.maps.some((setting) => battleMapIdentity(setting) === identity);
          return selectBattleMap(current, map, !currentlySelected);
        });
      }} selected={selected} />;
    }

    return (
      <AutomationMapOrderList
        compact
        data={draft.maps}
        disabled={controlsDisabled}
        getId={battleMapIdentity}
        getLabel={battleMapLabel}
        onDelete={deleteSelectedMap}
        onMove={moveSelectedMap}
        onReorder={reorderSelectedMaps}
        renderContent={renderSelectedMap}
        nested
      />
    );
  }, [controlsDisabled, deleteSelectedMap, draft.maps, invalid, isDirty, loadCategoryMaps, getDraft, isEditingDisabled, moveSelectedMap, runMutation, saveAndRun, onMoveMap, otherMapGroups, query, renderSelectedMap, reorderSelectedMaps, toggleCatalogCategory, toggleCatalogGroup, updateDraft]);

  return (
    <View style={styles.screen}>
      <ScreenHeader
        backAccessibilityLabel="전투 맵 자동화 뒤로"
        onBack={requestBack}
        right={(
          <Switch
            accessibilityLabel="전투 맵 자동화 사용"
            disabled={controlsDisabled}
            onValueChange={(enabled) => updateEditableDraft((current) => ({ ...current, enabled }))}
            value={draft.enabled}
          />
        )}
        title="전투 맵 자동화"
      />

      <ThemedTextInput
        accessibilityLabel="전투 맵 묶음 이름"
        editable={!controlsDisabled}
        maxLength={100}
        onChangeText={setGroupName}
        placeholder="묶음 이름 (선택)"
        value={groupName}
      />

      <View style={styles.minimumTimeField}>
        <View style={styles.minimumTimeRow}>
          <Text numberOfLines={1} style={styles.fieldLabel}>최소 잔여 Time</Text>
          <ThemedTextInput
            accessibilityHint="비워 두거나 0을 입력하면 잔여 Time 제한 없이 실행합니다."
            accessibilityLabel="최소 잔여 Time"
            editable={!controlsDisabled}
            keyboardType="number-pad"
            onChangeText={(minimumRemainingTime) => updateEditableDraft((current) => ({
              ...current,
              minimumRemainingTime,
            }))}
            onEndEditing={() => {
              if (parseBattleMinimumRemainingTime(getDraft().minimumRemainingTime) !== null) return;
              updateEditableDraft((current) => ({ ...current, minimumRemainingTime: '' }));
            }}
            placeholder="제한 없음"
            style={styles.minimumTimeInput}
            value={draft.minimumRemainingTime}
          />
        </View>
        {minimumTimeValidationError ? <Text accessibilityLabel="최소 잔여 Time 입력 오류" accessibilityLiveRegion="assertive" accessibilityRole="alert" style={styles.problem}>{minimumTimeValidationError}</Text> : null}
        {timeCapacityWarning ? <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.problem}>현재 최대 Time으로는 이 값을 남기고 1회 전투를 실행할 수 없습니다.</Text> : null}
      </View>

      {mutationMessage ? <Text accessibilityLabel="전투 맵 자동화 작업 오류" accessibilityLiveRegion="assertive" accessibilityRole="alert" style={styles.problem}>{mutationMessage}</Text> : null}
      {serverRefreshWarning ? <Text accessibilityLabel="전투 맵 자동화 서버 갱신 알림" accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.problem}>새 서버 설정이 있지만 편집 중인 변경은 유지했습니다.</Text> : null}
      {categoryLoading ? <Text style={styles.muted}>맵 카테고리 불러오는 중</Text> : null}
      {battleCategoriesError ? <ResourceWarning label="맵 카테고리" retryLabel="맵 카테고리 다시 불러오기" onRetry={onLoadBattleCategories} /> : null}
      {presetState.error ? <ResourceWarning label="프리셋" retryLabel="프리셋 다시 불러오기" onRetry={partyPresetCatalog.retry} /> : presetState.loading ? <Text style={styles.muted}>프리셋 불러오는 중</Text> : null}

      <AutomationMapEditorTabs activeTab={activeTab} compact onChange={setActiveTab} selectedCount={draft.maps.length} />
      {activeTab === 'CATALOG' ? (
        <ThemedTextInput
          accessibilityLabel="전투 맵 검색"
          editable
          onChangeText={(value) => {
            queryRef.current = value;
            setQuery(value);
          }}
          placeholder="추가할 맵 이름, 그룹, 추천 레벨 검색"
          value={query}
        />
      ) : null}

      <NestableScrollContainer
        contentContainerStyle={styles.content}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onFocus={(event) => scrollFocusedInputIntoView(scrollRef.current, event.nativeEvent.target)}
        ref={scrollRef}
        style={styles.scroller}
      >
        {(activeTab === 'SELECTED' ? selectedItems : catalogItems)
          .map((item) => <Fragment key={item.key}>{renderListItem({ item })}</Fragment>)}
      </NestableScrollContainer>

      <BattleMapPresetPickerModal
        disabled={controlsDisabled}
        mapName={activePresetSetting?.displayName ?? ''}
        onClose={() => closePresetPicker(true)}
        onSelect={(presetId) => {
          if (isEditingDisabled() || activePresetIdentity == null) return;
          updateEditableDraft((current) => updatePreset(current, activePresetIdentity, presetId));
          closePresetPicker(true);
        }}
        catalog={partyPresetCatalog.catalog}
        selectedPresetId={activePresetSetting?.partyPresetId ?? null}
        selectedPresetMode={activePresetSetting?.presetMode ?? 'PRIMARY'}
        visible={activePresetSetting != null && !controlsDisabled}
      />

      {generalValidationError || nameInvalid ? <Text accessibilityLabel="전투 맵 자동화 입력 오류" accessibilityLiveRegion="assertive" accessibilityRole="alert" style={styles.problem}>{nameInvalid ? '묶음 이름은 100자 이하여야 합니다.' : generalValidationError}</Text> : null}
      <View style={styles.footer}>
        <PrimaryButton
          accessibilityLabel="전투 맵 자동화 저장"
          disabled={saveDisabled}
          icon={<Save color={theme.colors.primaryInk} size={17} />}
          label="저장"
          loading={busy}
          onPress={() => { void save(); }}
          style={styles.saveButton}
          variant="primary"
        />
      </View>
    </View>
  );
}


function ResourceWarning({ label, retryLabel, onRetry }: { label: string; retryLabel: string; onRetry: () => void | Promise<unknown> }) {
  return (
    <View style={styles.warningRow}>
      <Text style={styles.problem}>{label}을 불러오지 못했어요.</Text>
      <PrimaryButton
        accessibilityLabel={retryLabel}
        label="다시 시도"
        onPress={() => { void onRetry(); }}
        size="compact"
        variant="secondary"
      />
    </View>
  );
}

function updatePreset(draft: BattleMapAutomationDraft, identity: string, presetId: number | null): BattleMapAutomationDraft {
  return {
    ...draft,
    maps: draft.maps.map((map) => battleMapIdentity(map) !== identity ? map : presetId == null
      ? { ...map, presetMode: 'PRIMARY', partyPresetId: null }
      : { ...map, presetMode: 'EXPLICIT', partyPresetId: presetId }),
  };
}

function validBattleDailyTarget(value: string | number): number | null {
  const parsed = parseBattleDailyTarget(value);
  return parsed != null && parsed > 0 && parsed <= MAX_BATTLE_DAILY_TARGET ? parsed : null;
}

function buildBattleProgressSummary(
  setting: BattleMapAutomationDraft['maps'][number],
  successes: number,
  dailyTarget: number | null,
  remaining: number | null,
): string {
  const availability = setting.resolved ? '' : '현재 맵 목록에 없음 · ';
  if (dailyTarget == null || remaining == null) {
    return `${availability}오늘 ${successes}회 성공 · 목표 확인 필요 · 목표 확인 후 실행`;
  }
  return `${availability}오늘 ${successes}/${dailyTarget} · ${remaining}회 남음 · ${describeBattleBatch({ supportsThreeBattles: setting.supportsThreeBattles, remaining })}`;
}

function battleMapLabel(setting: BattleMapAutomationDraft['maps'][number]): string {
  return setting.displayName;
}

function reorderBattleDraft(draft: BattleMapAutomationDraft, orderedIds: string[]): BattleMapAutomationDraft {
  if (orderedIds.length !== draft.maps.length || new Set(orderedIds).size !== orderedIds.length) return draft;
  const byId = new Map(draft.maps.map((setting) => [battleMapIdentity(setting), setting]));
  const maps = orderedIds.map((identity, executionOrder) => {
    const setting = byId.get(identity);
    return setting == null ? null : { ...setting, executionOrder };
  });
  return maps.some((setting) => setting == null) ? draft : { ...draft, maps: maps as BattleMapAutomationDraft['maps'] };
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: theme.spacing.sm, paddingHorizontal: theme.layout.screenPadding, paddingVertical: theme.spacing.sm },
  scroller: { flex: 1 },
  content: { gap: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  mapName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  progressRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.xs },
  progressSummary: {
    color: theme.colors.textMuted,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  compactTargetInput: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    color: theme.colors.text,
    minHeight: theme.control.input,
    paddingHorizontal: 0,
    textAlign: 'center',
    textAlignVertical: 'center',
    width: theme.control.touch,
    minWidth: theme.control.touch,
  },
  complete: {
    color: theme.colors.success,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  choice: {
    alignItems: 'center',
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  choiceLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  choiceText: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  minimumTimeField: { gap: theme.spacing.xs },
  minimumTimeRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  minimumTimeInput: { flexBasis: 136, flexGrow: 1, minWidth: 120, fontVariant: ['tabular-nums'] },
  fieldLabel: {
    color: theme.colors.textSecondary,
    flexShrink: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  warningRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm, justifyContent: 'space-between' },
  muted: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  problem: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  footer: { flexDirection: 'row', gap: theme.spacing.sm },
  saveButton: { flex: 1 },
  disabled: { opacity: 0.45 },
});
