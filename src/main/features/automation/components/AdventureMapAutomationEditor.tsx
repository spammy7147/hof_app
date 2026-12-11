import { CompactSwitch as Switch } from '../../../components/CompactSwitch';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ElementRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppAlert as Alert } from '../../../platform/AppAlert';
import { ChevronRight, Save } from 'lucide-react-native';
import { NestableScrollContainer } from 'react-native-draggable-flatlist';
import { ThemedTextInput } from '../../../components/FormField';
import { scrollFocusedInputIntoView } from '../../../components/keyboardAwareScroll';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';

import { useAdventureMapGroupEditing } from './useMapGroupEditing';

import { usePickerFocusReturn } from '../../../platform/usePickerFocusReturn';

import {
  adventureMapIdentity,
  describeAdventureMapConstraints,
  describeAdventureMapState,
  filterAdventureAutomationCategories,
  filterAdventureMapCatalog,
  formatAdventureDailyRefresh,
  formatAutomationPresetSelection,
  moveAdventureMapSetting,
  removeAdventureMapSetting,
  selectAdventureMap,
  type AdventureMapAutomationDraft,
} from '../../../domain/adventureMapAutomation';
import {
  buildAdventureMapCatalogRows,
  type AdventureMapCatalogRow,
} from '../../../domain/adventureMapCatalog';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import type { PartyPresetCatalogResource } from '../../../domain/partyPresetCatalogModule';
import { theme } from '../../../styles/theme';
import type {
  AdventureDailyRefreshResponse,
  BattleCategoryResponse,
  BattleMapResponse,
  TypedAutomationEntryResponse,
  UpdateAdventureMapAutomationRequest,
} from '../../../types/api';
import { BattleMapPresetPickerModal } from './BattleMapPresetPickerModal';
import { AutomationMapEditorTabs, type AutomationMapEditorTab } from './AutomationMapEditorTabs';
import { AutomationMapOrderList } from './AutomationMapOrderList';
import {
  AdventureMapCatalogGroupRow,
  AdventureMapCatalogMapRow,
} from './AdventureMapCatalogRows';

type Props = {
  entry: TypedAutomationEntryResponse;
  dailyRefresh: AdventureDailyRefreshResponse;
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
  onSave: (request: UpdateAdventureMapAutomationRequest & { displayName?: string | null }, options?: { keepOpen?: boolean }) => Promise<boolean>;
  otherMapGroups?: readonly TypedAutomationEntryResponse[];
  onMoveMap?: (
    sourceEntryId: number,
    categoryId: string,
    mapCode: string,
    targetExecutionOrder: number,
  ) => Promise<boolean>;
};

type ResourceState = { loading: boolean; error: string | null };
type PresetSession = { generation: number; identity: string };
type ListItem =
  | { key: string; kind: 'HEADING'; title: string }
  | { key: string; kind: 'EMPTY' }
  | { key: string; kind: 'SELECTED_LIST' }
  | { key: string; kind: 'NO_RESULTS' }
  | AdventureMapCatalogRow;

export function AdventureMapAutomationEditor({
  entry,
  dailyRefresh,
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
}: Props) {
  const [catalog, setCatalog] = useState<BattleMapResponse[]>([]);
  const [mapState, setMapState] = useState<ResourceState>({ loading: true, error: null });
  const presetState = { loading: partyPresetCatalog.loading, error: partyPresetCatalog.error };
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<AutomationMapEditorTab>('SELECTED');
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<string[]>([]);
  const [activePresetSession, setActivePresetSession] = useState<PresetSession | null>(null);
  const requestedCategoriesRef = useRef(false);
  const mountedRef = useRef(true);
  const mountedGenerationRef = useRef(0);
  const mapGenerationRef = useRef(0);
  const queryRef = useRef(query);
  const presetSessionGenerationRef = useRef(0);
  const presetSessionRef = useRef<PresetSession | null>(null);
  const validPresetIds = useMemo(
    () => partyPresetCatalog.catalog.presets.map(({ id }) => id),
    [partyPresetCatalog.catalog.presets],
  );
  const { draft, groupName, busy, controlsDisabled, saveDisabled, invalid, nameInvalid,
    validationErrors: errors, getDraft, updateDraft, updateEditableDraft, setGroupName,
    isDirty, isEditingDisabled, runMutation, save, saveAndRun, requestBack } = useAdventureMapGroupEditing({
    entry, catalog, saving, loading: mapState.loading, validPresetIds,
    presetsVerified: !presetState.loading && presetState.error == null,
    onSave, onBack, onClearMutationMessage,
  });
  const presetTriggerNodesRef = useRef(new Map<string, ElementRef<typeof Pressable>>());
  const { open: capturePresetFocus, close: restorePresetFocus } = usePickerFocusReturn<string>({
    getTarget: (identity) => presetTriggerNodesRef.current.get(identity) ?? null,
    canRestore: (identity) => !isEditingDisabled()
      && getDraft().maps.some((setting) => adventureMapIdentity(setting) === identity),
  });
  const scrollRef = useRef<ElementRef<typeof NestableScrollContainer>>(null);

  useEffect(() => () => {
    mountedRef.current = false;
    presetSessionRef.current = null;
    presetSessionGenerationRef.current += 1;
    presetTriggerNodesRef.current.clear();

    mountedGenerationRef.current += 1;
    mapGenerationRef.current += 1;
  }, []);

  useEffect(() => {
    if (!areBattleCategoriesLoaded && battleCategories.length === 0 && !isBattleCategoriesLoading
      && !battleCategoriesError && !requestedCategoriesRef.current) {
      requestedCategoriesRef.current = true;
      onLoadBattleCategories();
    }
  }, [
    areBattleCategoriesLoaded,
    battleCategories.length,
    battleCategoriesError,
    isBattleCategoriesLoading,
    onLoadBattleCategories,
  ]);

  const adventureCategory = useMemo(
    () => filterAdventureAutomationCategories(battleCategories)[0] ?? null,
    [battleCategories],
  );

  const loadMaps = useCallback(async () => {
    const generation = ++mapGenerationRef.current;
    const mountedGeneration = mountedGenerationRef.current;
    if (!adventureCategory && (!areBattleCategoriesLoaded || isBattleCategoriesLoading)) {
      setMapState({ loading: true, error: null });
      return;
    }
    if (!adventureCategory) {
      setMapState({ loading: false, error: battleCategoriesError ?? '모험맵 카테고리를 찾을 수 없습니다.' });
      return;
    }
    setMapState({ loading: true, error: null });
    try {
      const next = await onLoadBattleMaps(adventureCategory.id);
      if (!mountedRef.current
        || mountedGeneration !== mountedGenerationRef.current
        || generation !== mapGenerationRef.current) return;
      const resolved = filterAdventureMapCatalog(next, '');
      setCatalog(resolved);
      updateDraft((current) => ({
        ...current,
        maps: current.maps.map((setting) => {
          const observed = resolved.find((map) => map.mapCode != null
            && adventureMapIdentity({ categoryId: map.categoryId, mapCode: map.mapCode }) === adventureMapIdentity(setting)) ?? null;
          return observed
            ? {
              ...setting,
              displayName: observed.name || setting.displayName,
              groupName: observed.groupName,
              recommendedLevel: observed.recommendedLevel,
              resolved: true,
              observed,
            }
            : {
              ...setting,
              resolved: false,
              observed: null,
            };
        }),
      }));
      setMapState({ loading: false, error: null });
    } catch (error: unknown) {
      if (mountedRef.current
        && mountedGeneration === mountedGenerationRef.current
        && generation === mapGenerationRef.current) {
        setMapState({ loading: false, error: toUserFacingErrorMessage(error) });
      }
    }
  }, [
    adventureCategory,
    areBattleCategoriesLoaded,
    battleCategoriesError,
    isBattleCategoriesLoading,
    onLoadBattleMaps,
    updateDraft,
  ]);

  useEffect(() => {
    void loadMaps();
  }, [loadMaps]);

  queryRef.current = query;
  const activePresetIdentity = activePresetSession?.identity ?? null;
  const activePresetSetting = activePresetIdentity == null
    ? null
    : draft.maps.find((setting) => adventureMapIdentity(setting) === activePresetIdentity) ?? null;
  const searching = query.trim().length > 0;
  const catalogRows = useMemo(() => buildAdventureMapCatalogRows({
    catalog,
    expandedGroupKeys,
    query,
  }), [catalog, expandedGroupKeys, query]);
  const selectedItems = useMemo<ListItem[]>(() => [
    { key: 'selected-title', kind: 'HEADING', title: '선택한 모험맵 · 실행 순서' },
    ...(draft.maps.length === 0
      ? [{ key: 'empty', kind: 'EMPTY' } as const]
      : [{ key: 'selected-list', kind: 'SELECTED_LIST' } as const]),
  ], [draft.maps.length]);
  const catalogItems = useMemo<ListItem[]>(() => [
    { key: 'catalog-title', kind: 'HEADING', title: '모험맵 찾기' },
    ...catalogRows.rows,
    ...(searching && !mapState.loading && mapState.error == null && battleCategoriesError == null && catalogRows.matchCount === 0
      ? [{ key: 'catalog-no-results', kind: 'NO_RESULTS' } as const]
      : []),
  ], [battleCategoriesError, catalogRows.matchCount, catalogRows.rows, mapState.error, mapState.loading, searching]);

  const closePresetPicker = useCallback((session: PresetSession | null, restoreFocus = true) => {
    if (!isSamePresetSession(presetSessionRef.current, session)) return;
    presetSessionRef.current = null;
    setActivePresetSession((current) => isSamePresetSession(current, session) ? null : current);
    restorePresetFocus(restoreFocus);
  }, [restorePresetFocus]);

  useEffect(() => {
    if (activePresetSession != null && (activePresetSetting == null || controlsDisabled)) {
      closePresetPicker(activePresetSession, !controlsDisabled);
    }
  }, [activePresetSession, activePresetSetting, closePresetPicker, controlsDisabled]);

  const openPresetPicker = useCallback((identity: string) => {
    if (isEditingDisabled() || presetSessionRef.current != null) return;
    const session = { generation: ++presetSessionGenerationRef.current, identity };
    capturePresetFocus(identity);
    presetSessionRef.current = session;
    setActivePresetSession(session);
  }, [capturePresetFocus, isEditingDisabled]);

  const toggleCatalogGroup = useCallback((groupKey: string) => {
    if (queryRef.current.trim().length > 0) return;
    setExpandedGroupKeys((current) => {
      if (queryRef.current.trim().length > 0) return current;
      return current.includes(groupKey)
        ? current.filter((key) => key !== groupKey)
        : [...current, groupKey];
    });
  }, []);

  const deleteSelectedMap = useCallback((identity: string) => {
    updateEditableDraft((current) => {
      const index = current.maps.findIndex((map) => adventureMapIdentity(map) === identity);
      return index < 0 ? current : removeAdventureMapSetting(current, index);
    });
  }, [updateEditableDraft]);

  const moveSelectedMap = useCallback((identity: string, offset: -1 | 1) => {
    updateEditableDraft((current) => {
      const index = current.maps.findIndex((map) => adventureMapIdentity(map) === identity);
      return index < 0 ? current : moveAdventureMapSetting(current, index, index + offset);
    });
  }, [updateEditableDraft]);

  const reorderSelectedMaps = useCallback((orderedIds: string[]) => {
    updateEditableDraft((current) => reorderAdventureDraft(current, orderedIds));
  }, [updateEditableDraft]);

  const renderSelectedMap = useCallback((setting: AdventureMapAutomationDraft['maps'][number], { disabled }: { disabled: boolean }) => {
    const identity = adventureMapIdentity(setting);
    const presetLabel = formatAutomationPresetSelection(setting, partyPresetCatalog.catalog.presets);
    return (
      <>
        <Text ellipsizeMode="tail" numberOfLines={1} style={styles.mapName}>{setting.displayName}</Text>
        <Text ellipsizeMode="tail" numberOfLines={1} style={styles.compactSummary}>{buildAdventureCardSummary(setting)}</Text>
        <Pressable
          ref={(node) => {
            if (node) presetTriggerNodesRef.current.set(identity, node);
            else presetTriggerNodesRef.current.delete(identity);
          }}
          accessibilityLabel={`${setting.displayName} 프리셋 선택 열기`}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          accessibilityValue={{ text: presetLabel }}
          disabled={disabled}
          onPress={() => openPresetPicker(identity)}
          style={[styles.choice, disabled && styles.disabled]}
        >
          <Text style={styles.choiceLabel}>프리셋</Text>
          <Text numberOfLines={1} style={styles.choiceText}>{presetLabel}</Text>
          <ChevronRight color={theme.colors.textMuted} size={16} />
        </Pressable>
      </>
    );
  }, [openPresetPicker, partyPresetCatalog.catalog.presets]);

  const renderItem = useCallback(({ item }: { item: ListItem }) => {
    if (item.kind === 'HEADING') return <Text style={styles.sectionTitle}>{item.title}</Text>;
    if (item.kind === 'EMPTY') return <Text style={styles.muted}>맵 추가 탭에서 실행할 맵을 추가해 주세요.</Text>;
    if (item.kind === 'NO_RESULTS') return <Text style={styles.muted}>검색 가능한 모험맵이 없습니다.</Text>;
    if (item.kind === 'GROUP') {
      return (
        <AdventureMapCatalogGroupRow
          expanded={item.expanded}
          group={item.group}
          interactionDisabled={searching}
          onPress={() => toggleCatalogGroup(item.group.key)}
        />
      );
    }
    if (item.kind === 'MAP') {
      const identity = adventureMapIdentity(item.map);
      const selected = draft.maps.some((setting) => adventureMapIdentity(setting) === identity);
      const owner = otherMapGroups.find((group) => group.adventureMaps.some(
        (setting) => adventureMapIdentity(setting) === identity,
      )) ?? null;
      return (
        <AdventureMapCatalogMapRow
          disabled={controlsDisabled}
          map={item.map}
          onPress={() => {
            if (isEditingDisabled()) return;
            if (!selected && owner && onMoveMap) {
              const ownerLabel = owner.displayName?.trim() || '다른 모험맵 묶음';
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
                  `${item.map.name}을 이 묶음으로 이동할까요?`,
                  `저장하지 않은 변경 사항이 있습니다. 현재 설정을 먼저 저장한 뒤 ${ownerLabel}에서 제거하고 이 묶음의 마지막에 추가합니다.`,
                  [
                    { text: '취소', style: 'cancel' },
                    {
                      text: '저장 후 이동',
                      onPress: () => {
                        void saveAndRun(() => onMoveMap(owner.id, item.map.categoryId, item.map.mapCode, getDraft().maps.length));
                      },
                    },
                  ],
                );
                return;
              }
              Alert.alert(
                `${item.map.name}을 이 묶음으로 이동할까요?`,
                `${ownerLabel}에서 제거하고 이 묶음의 마지막에 추가합니다.`,
                [
                  { text: '취소', style: 'cancel' },
                  {
                    text: '여기로 이동',
                    onPress: () => {
                      void runMutation(() => onMoveMap(owner.id, item.map.categoryId, item.map.mapCode, getDraft().maps.length));
                    },
                  },
                ],
              );
              return;
            }
            updateEditableDraft((current) => {
            const currentlySelected = current.maps.some(
              (setting) => adventureMapIdentity(setting) === adventureMapIdentity(item.map),
            );
            return selectAdventureMap(current, item.map, !currentlySelected);
            });
          }}
          selected={selected}
        />
      );
    }
    return (
      <AutomationMapOrderList
        compact
        data={draft.maps}
        disabled={controlsDisabled}
        getId={adventureMapIdentity}
        getLabel={adventureMapLabel}
        onDelete={deleteSelectedMap}
        onMove={moveSelectedMap}
        onReorder={reorderSelectedMaps}
        renderContent={renderSelectedMap}
        nested
      />
    );
  }, [controlsDisabled, deleteSelectedMap, draft.maps, getDraft, invalid, isDirty, isEditingDisabled, moveSelectedMap, runMutation, saveAndRun, onMoveMap, otherMapGroups, renderSelectedMap, reorderSelectedMaps, searching, toggleCatalogGroup, updateEditableDraft]);

  return (
    <View style={styles.screen}>
      <ScreenHeader
        backAccessibilityLabel="모험맵 자동화 뒤로"
        onBack={requestBack}
        right={(
          <Switch
            accessibilityLabel="모험맵 자동화 사용"
            disabled={controlsDisabled}
            onValueChange={(enabled) => updateEditableDraft((current) => ({ ...current, enabled }))}
            value={draft.enabled}
          />
        )}
        title="모험맵 자동화"
      />
      <ThemedTextInput
        accessibilityLabel="모험맵 묶음 이름"
        editable={!controlsDisabled}
        maxLength={100}
        onChangeText={setGroupName}
        placeholder="묶음 이름 (선택)"
        value={groupName}
      />
      <View style={styles.refreshBand}>
        <Text
          accessibilityLabel={`한국 날짜 00시 초기화. ${formatCompactAdventureDailyRefresh(dailyRefresh)}`}
          ellipsizeMode="tail"
          numberOfLines={1}
          style={styles.refreshText}
        >{formatCompactAdventureDailyRefresh(dailyRefresh)}</Text>
      </View>
      {mutationMessage ? <Text accessibilityRole="alert" style={styles.problem}>{mutationMessage}</Text> : null}
      {battleCategoriesError ? <ResourceWarning label="맵 카테고리" onRetry={onLoadBattleCategories} /> : null}
      {mapState.error ? <ResourceWarning label="모험맵" onRetry={loadMaps} /> : null}
      {presetState.error ? <ResourceWarning label="프리셋" onRetry={partyPresetCatalog.retry} /> : presetState.loading ? <Text style={styles.muted}>프리셋 불러오는 중</Text> : null}
      <AutomationMapEditorTabs activeTab={activeTab} compact onChange={setActiveTab} selectedCount={draft.maps.length} />
      {activeTab === 'CATALOG' ? (
        <ThemedTextInput
          accessibilityLabel="모험맵 검색"
          editable={!controlsDisabled}
          onChangeText={(nextQuery) => { queryRef.current = nextQuery; setQuery(nextQuery); }}
          placeholder="추가할 모험맵 이름, 그룹, 추천 레벨 검색"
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
          .map((item) => <Fragment key={item.key}>{renderItem({ item })}</Fragment>)}
      </NestableScrollContainer>
      <BattleMapPresetPickerModal
        disabled={controlsDisabled}
        mapName={activePresetSetting?.displayName ?? ''}
        onClose={() => closePresetPicker(activePresetSession)}
        onSelect={(presetId) => {
          const session = activePresetSession;
          if (isEditingDisabled() || session == null
            || !isSamePresetSession(presetSessionRef.current, session)) return;
          updateEditableDraft((current) => ({
            ...current,
            maps: current.maps.map((map) => adventureMapIdentity(map) !== session.identity ? map : presetId == null
              ? { ...map, presetMode: 'PRIMARY', partyPresetId: null }
              : { ...map, presetMode: 'EXPLICIT', partyPresetId: presetId }),
          }));
          closePresetPicker(session);
        }}
        catalog={partyPresetCatalog.catalog}
        selectedPresetId={activePresetSetting?.partyPresetId ?? null}
        selectedPresetMode={activePresetSetting?.presetMode ?? 'PRIMARY'}
        visible={activePresetSetting != null && !controlsDisabled}
      />
      {errors.length > 0 || nameInvalid ? <Text accessibilityRole="alert" style={styles.problem}>{nameInvalid ? '묶음 이름은 100자 이하여야 합니다.' : errors[0]}</Text> : null}
      <View style={styles.footer}>
        <PrimaryButton
          accessibilityLabel="모험맵 자동화 저장"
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


function ResourceWarning({ label, onRetry }: { label: string; onRetry: () => void | Promise<unknown> }) {
  return <View style={styles.warning}><Text style={styles.problem}>{label}을 불러오지 못했어요.</Text><Pressable onPress={() => { void onRetry(); }} style={styles.choice}><Text style={styles.choiceText}>다시 시도</Text></Pressable></View>;
}
function formatCompactAdventureDailyRefresh(refresh: AdventureDailyRefreshResponse): string {
  if (refresh.status !== 'COMPLETE') return '초기화 · 대기';
  if (refresh.refreshedAt == null) return '초기화 완료 · 시간 확인 불가';
  if (Number.isNaN(new Date(refresh.refreshedAt).getTime())) return '초기화 완료 · 시간 확인 불가';
  return formatAdventureDailyRefresh(refresh).replace(/^오늘 /, '');
}
function isSamePresetSession(left: PresetSession | null, right: PresetSession | null): boolean {
  return left != null && right != null
    && left.generation === right.generation
    && left.identity === right.identity;
}
function adventureMapLabel(setting: AdventureMapAutomationDraft['maps'][number]): string {
  return setting.displayName;
}
function reorderAdventureDraft(
  draft: AdventureMapAutomationDraft,
  orderedIds: readonly string[],
): AdventureMapAutomationDraft {
  if (orderedIds.length !== draft.maps.length || new Set(orderedIds).size !== orderedIds.length) return draft;
  const byIdentity = new Map(draft.maps.map((map) => [adventureMapIdentity(map), map]));
  const maps = orderedIds.map((identity) => byIdentity.get(identity));
  if (maps.some((map) => map == null)) return draft;
  return { ...draft, maps: maps.map((map, executionOrder) => ({ ...map!, executionOrder })) };
}
function buildAdventureCardSummary(setting: AdventureMapAutomationDraft['maps'][number]): string {
  const state = setting.observed == null
    ? { kind: 'UNAVAILABLE' as const, label: '현재 상태 확인 불가' }
    : describeAdventureMapState(setting.observed);
  const stateLabel = state.kind === 'UNLIMITED' ? '반복 실행' : state.label;
  const constraintLabels = describeAdventureMapConstraints(setting.observed)
    .filter(({ key, label }) => key !== 'STATE' && key !== 'UNLIMITED' && label !== state.label)
    .map(({ label }) => label);
  const constraintSummary = setting.observed == null
    ? null
    : constraintLabels.length > 0 ? constraintLabels.join(' · ') : '추가 조건 없음';
  return [setting.groupName?.trim() || null, stateLabel, constraintSummary].filter(Boolean).join(' · ');
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: theme.spacing.sm, paddingHorizontal: theme.layout.screenPadding, paddingVertical: theme.spacing.sm },
  scroller: { flex: 1 },
  refreshBand: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  refreshText: {
    color: theme.colors.success,
    fontSize: theme.fontSize.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
    lineHeight: theme.lineHeight.caption,
  },
  content: { gap: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    marginTop: theme.spacing.xs,
  },
  mapName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  compactSummary: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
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
  choice: {
    alignItems: 'center',
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.sm,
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
  warning: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm, justifyContent: 'space-between' },
  footer: { flexDirection: 'row', gap: theme.spacing.sm },
  saveButton: { flex: 1 },
  disabled: { opacity: 0.45 },
});
