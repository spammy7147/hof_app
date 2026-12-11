import {
  ChevronDown,
  ChevronRight,
  Compass,
  Folder,
  FolderOpen,
  LucideIcon,
  Map,
  RefreshCw,
  Shield,
  ShipWheel,
  Swords,
  Trophy,
} from 'lucide-react-native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { SearchInput, useDebouncedSearch } from '../components/SearchInput';
import { orderBattleCategories } from '../domain/battleCategories';
import {
  buildBattleMapStateKey,
  filterDisplayBattleMaps,
  formatBattleMapMeta,
  getAutomationMapSkipReason,
  groupBattleMaps,
  mergeBattleMapAvailability,
  type BattleMapGroup,
} from '../domain/battleMaps';
import {
  type BattlePartyMember,
  toRunBattleRequest,
} from '../domain/battleParty';
import { getBattleResultRounds } from '../domain/battleResults';
import type { PartyPresetCatalogResource } from '../domain/partyPresetCatalogModule';
import { BattleRunPanel } from '../features/battle/components/BattleRunPanel';
import type { BattleResource } from '../features/battle/useBattleResource';
import { useVisibleRefresh } from '../hooks/useVisibleRefresh';
import { ManualResultUnconfirmedError } from '../services/backendApi';
import { theme } from '../styles/theme';
import type {
  BattleCategoryResponse,
  BattleMapResponse,
  BattleResultResponse,
  FishingBattleTarget,
  HofCharacter,
} from '../types/api';

export type RecentManualBattle = FishingBattleTarget & { name: string };

type BattleTabScreenProps = {
  active?: boolean;
  authenticated: boolean;
  battle: BattleResource;
  characters: HofCharacter[];
  partyPresetCatalog: PartyPresetCatalogResource;
  recentBattles: readonly RecentManualBattle[];
  onBattleCompleted: (battle: RecentManualBattle) => void;
  initialTarget?: FishingBattleTarget | null;
  onInitialTargetConsumed?: () => void;
};

type TargetNavigation = {
  target: FishingBattleTarget;
  status: 'checking' | 'missing' | 'failed';
};

const categoryIcons: Record<string, LucideIcon> = {
  battle_map: Swords,
  adventure_map: Map,
  union: Shield,
  scenario_ocean: ShipWheel,
  raid: Trophy,
};

type BattleTreeRow =
  | {
    type: 'category';
    key: string;
    category: BattleCategoryResponse;
    expanded: boolean;
    mapCount: number | null;
  }
  | {
    type: 'state';
    key: string;
    category: BattleCategoryResponse;
    state: 'loading' | 'error' | 'empty' | 'unconfirmed';
    errorMessage: string | null;
  }
  | {
    type: 'group';
    key: string;
    group: BattleMapGroup;
    expanded: boolean;
  }
  | {
    type: 'map';
    key: string;
    map: BattleMapResponse;
  };

/**
 * 전투 탭 화면이다.
 *
 * 카테고리 > 그룹 > 맵 트리를 보여주고, 선택한 맵에서 5인 파티/패턴을 골라 1회 또는 3회 전투를 실행한다.
 */
export function BattleTabScreen({
  active = true,
  authenticated,
  battle,
  characters,
  partyPresetCatalog,
  recentBattles,
  onBattleCompleted,
  initialTarget,
  onInitialTargetConsumed,
}: BattleTabScreenProps) {
  const {
    categories, loaded, loading: isLoading, errorMessage,
    loadCategories: onLoadCategories, loadMaps: onLoadMaps, loadMapCatalog: onLoadMapCatalog, run: onRunBattle,
    categoriesToConfirm, confirmBattleAvailability,
  } = battle;

  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const [mapsByCategory, setMapsByCategory] = useState<Record<string, BattleMapResponse[]>>({});
  const { query, filter, changeQuery } = useDebouncedSearch();
  const mapQuery = filter.trim().toLowerCase();
  const searching = mapQuery.length > 0;
  const [catalogStatus, setCatalogStatus] = useState<Record<string, 'loaded' | 'error'>>({});
  const [loadingCategories, setLoadingCategories] = useState<Record<string, boolean>>({});
  const mapRequestIds = useRef<Record<string, number>>({});
  const [mapErrorsByCategory, setMapErrorsByCategory] = useState<Record<string, string>>({});
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<string[]>([]);
  const [expandedMapKey, setExpandedMapKey] = useState<string | null>(null);
  const [runningBattle, setRunningBattle] = useState<{ mapKey: string; count: 1 | 3 } | null>(null);
  const runPending = useRef(false);
  const mounted = useRef(false);
  const visibilityGeneration = useRef(0);
  const wasActive = useRef(active);
  const [runErrorsByMapKey, setRunErrorsByMapKey] = useState<Record<string, string>>({});
  const [resultsByMapKey, setResultsByMapKey] = useState<Record<string, BattleResultResponse>>({});
  const [targetNavigation, setTargetNavigation] = useState<TargetNavigation | null>(null);
  const [jumpMapKey, setJumpMapKey] = useState<string | null>(null);
  const listRef = useRef<FlatList<BattleTreeRow>>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    return () => { visibilityGeneration.current += 1; };
  }, [active]);

  useEffect(() => {
    if (!active || loaded || isLoading || errorMessage) return;
    onLoadCategories();
  }, [active, loaded, errorMessage, isLoading, onLoadCategories]);

  const orderedCategories = useMemo(() => orderBattleCategories(categories), [categories]);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    for (const category of categories) {
      void onLoadMapCatalog(category.id).then((maps) => {
        if (cancelled) return;
        setMapsByCategory((current) => ({
          ...current,
          [category.id]: mergeBattleMapAvailability(maps, current[category.id] ?? []),
        }));
        setCatalogStatus((current) => ({ ...current, [category.id]: 'loaded' }));
      }).catch(() => {
        if (!cancelled) setCatalogStatus((current) => ({ ...current, [category.id]: 'error' }));
      });
    }
    return () => { cancelled = true; };
  }, [authenticated, categories, onLoadMapCatalog]);

  /**
   * 저장된 목록을 유지한 채 카테고리를 열 때마다 최신 전투 가능 상태를 확인한다.
   */
  const loadMaps = useCallback(async (category: BattleCategoryResponse, forRecovery = false) => {
    if (!authenticated) {
      setMapErrorsByCategory((current) => ({
        ...current,
        [category.id]: '로그인 계정이 없습니다.',
      }));
      return null;
    }

    const requestId = (mapRequestIds.current[category.id] ?? 0) + 1;
    mapRequestIds.current[category.id] = requestId;
    const isCurrent = () => mounted.current && mapRequestIds.current[category.id] === requestId;
    const startingVisibility = visibilityGeneration.current;
    const canApply = () => isCurrent() && (!forRecovery || visibilityGeneration.current === startingVisibility);
    setLoadingCategories((current) => ({ ...current, [category.id]: true }));
    setMapErrorsByCategory((current) => {
      const next = { ...current };
      delete next[category.id];
      return next;
    });

    try {
      const loadedMaps = await (forRecovery
        ? confirmBattleAvailability(category.id, canApply)
        : onLoadMaps(category.id));
      if (!canApply()) return null;
      setMapsByCategory((current) => ({
        ...current,
        [category.id]: mergeBattleMapAvailability(current[category.id] ?? [], loadedMaps),
      }));
      return loadedMaps;
    } catch (error) {
      if (!canApply()) return null;
      setMapErrorsByCategory((current) => ({
        ...current,
        [category.id]: error instanceof Error ? error.message : '맵 목록을 불러오지 못했습니다.',
      }));
      return null;
    } finally {
      if (isCurrent()) {
        setLoadingCategories((current) => ({ ...current, [category.id]: false }));
      }
    }
  }, [authenticated, confirmBattleAvailability, onLoadMaps]);

  useEffect(() => {
    const returning = active && !wasActive.current;
    wasActive.current = active;
    if (!returning || !expandedCategoryId || runningBattle || initialTarget
      || targetNavigation?.status === 'checking' || categoriesToConfirm.has(expandedCategoryId)) return;
    const category = categories.find((item) => item.id === expandedCategoryId);
    if (category) void loadMaps(category);
  }, [active, categories, categoriesToConfirm, expandedCategoryId, initialTarget, loadMaps, runningBattle, targetNavigation]);

  useVisibleRefresh(() => {
    if (!active || !expandedCategoryId || categoriesToConfirm.has(expandedCategoryId) || mapErrorsByCategory[expandedCategoryId]
      || runningBattle || targetNavigation?.status === 'checking') return;
    const category = categories.find((item) => item.id === expandedCategoryId);
    if (category) void loadMaps(category);
  });

  useEffect(() => {
    if (!active || !initialTarget || !authenticated) return;
    changeQuery('');
    setTargetNavigation({ target: initialTarget, status: 'checking' });
    onInitialTargetConsumed?.();
  }, [active, authenticated, changeQuery, initialTarget, onInitialTargetConsumed]);

  useEffect(() => {
    if (!active || targetNavigation?.status !== 'checking' || isLoading || (!loaded && !errorMessage)) return;
    const { target } = targetNavigation;
    const category = categories.find((candidate) => candidate.id === target.categoryId);
    if (!category) {
      setTargetNavigation({ target, status: errorMessage ? 'failed' : 'missing' });
      return;
    }
    if (!category.enabled) {
      setTargetNavigation({ target, status: 'missing' });
      return;
    }

    let cancelled = false;
    setExpandedCategoryId(category.id);
    if (categoriesToConfirm.has(category.id)) {
      setTargetNavigation(null);
      return;
    }
    void loadMaps(category).then((maps) => {
      if (cancelled) return;
      if (!maps) {
        setTargetNavigation({ target, status: 'failed' });
        return;
      }
      const group = groupBattleMaps(maps).find((candidate) => candidate.maps.some((map) => map.mapCode === target.mapCode));
      const targetMap = group?.maps.find((map) => map.mapCode === target.mapCode);
      if (!group || !targetMap) {
        setTargetNavigation({ target, status: 'missing' });
        return;
      }
      const key = buildBattleMapStateKey(targetMap);
      setExpandedGroupKeys((current) => current.includes(group.key) ? current : [...current, group.key]);
      setExpandedMapKey(key);
      setJumpMapKey(key);
      setTargetNavigation(null);
    });
    return () => { cancelled = true; };
  }, [active, categories, categoriesToConfirm, errorMessage, isLoading, loaded, loadMaps, targetNavigation]);

  /**
   * 카테고리 카드를 열고 닫는다.
   *
   * 새 카테고리를 열 때는 이전 그룹/맵 확장 상태를 초기화한 뒤 해당 카테고리의 맵 목록을 준비한다.
   */
  const toggleCategory = useCallback((category: BattleCategoryResponse) => {
    setTargetNavigation(null);
    if (expandedCategoryId === category.id) {
      setExpandedCategoryId(null);
      setExpandedGroupKeys([]);
      return;
    }

    setExpandedCategoryId(category.id);
    setExpandedGroupKeys([]);
    setExpandedMapKey(null);
    if (!categoriesToConfirm.has(category.id)) void loadMaps(category);
  }, [categoriesToConfirm, expandedCategoryId, loadMaps]);

  /**
   * 카테고리 안의 맵 그룹을 열고 닫는다.
   *
   * 여러 그룹을 동시에 펼칠 수 있도록 열린 groupKey 목록을 배열로 관리한다.
   */
  const toggleGroup = useCallback((groupKey: string) => {
    setTargetNavigation(null);
    setExpandedGroupKeys((current) => (
      current.includes(groupKey)
        ? current.filter((key) => key !== groupKey)
        : [...current, groupKey]
    ));
  }, []);

  /**
   * 개별 맵을 열고 닫는다.
   *
   * 맵이 열리면 파티 선택기와 전투 실행 버튼이 함께 표시된다.
   */
  const toggleMap = useCallback((map: BattleMapResponse) => {
    if (categoriesToConfirm.has(map.categoryId) || loadingCategories[map.categoryId] || mapErrorsByCategory[map.categoryId] || !map.enabled || !map.resolved || map.mapCode == null) return;
    setTargetNavigation(null);
    const mapKey = buildBattleMapStateKey(map);
    const willExpand = expandedMapKey !== mapKey;
    setExpandedMapKey(willExpand ? mapKey : null);
  }, [categoriesToConfirm, expandedMapKey, loadingCategories, mapErrorsByCategory]);

  /**
   * 전투 성공 직후 키/도전/승리 제한을 먼저 화면에서 줄이고, 서버 재조회로 실제 HOF 상태를 다시 맞춘다.
   */
  const refreshMapsAfterBattle = useCallback((
    map: BattleMapResponse,
    battleCount: 1 | 3,
    result: BattleResultResponse,
  ) => {
    const victoryCount = getBattleResultRounds(result)
      .filter((round) => round.outcome === 'VICTORY')
      .length;

    setMapsByCategory((current) => ({
      ...current,
      [map.categoryId]: (current[map.categoryId] ?? []).map((currentMap) => {
        if (currentMap.mapCode !== map.mapCode) return currentMap;

        return {
          ...currentMap,
          availableCount: currentMap.availableCount == null
            ? null
            : Math.max(0, currentMap.availableCount - battleCount),
          attemptCount: currentMap.attemptCount == null
            ? null
            : Math.max(0, currentMap.attemptCount - battleCount),
          winCount: currentMap.winCount == null
            ? null
            : Math.max(0, currentMap.winCount - victoryCount),
          keyCount: currentMap.keyCount == null
            ? null
            : Math.max(0, currentMap.keyCount - battleCount),
        };
      }),
    }));

    const category = categories.find((candidate) => candidate.id === map.categoryId);
    if (category) void loadMaps(category);
  }, [categories, loadMaps]);

  /**
   * 현재 화면에서 선택한 파티/패턴을 백엔드 전투 요청 형식으로 변환해 전투를 실행한다.
   *
   * 실행 중인 맵, 맵별 오류, 맵별 최신 결과를 따로 저장해서 여러 맵을 오가도 마지막 결과를 유지한다.
   */
  const runBattle = useCallback(async (
    map: BattleMapResponse,
    party: BattlePartyMember[],
    battleCount: 1 | 3,
  ) => {
    const mapKey = buildBattleMapStateKey(map);
    if (runPending.current || categoriesToConfirm.has(map.categoryId) || loadingCategories[map.categoryId] || mapErrorsByCategory[map.categoryId] || !map.enabled) return;
    if (map.mapCode == null || !map.resolved) {
      setRunErrorsByMapKey((current) => ({
        ...current,
        [mapKey]: '맵 코드 확인 대기',
      }));
      return;
    }

    if (!authenticated) {
      setRunErrorsByMapKey((current) => ({
        ...current,
        [mapKey]: '로그인 계정이 없습니다.',
      }));
      return;
    }

    runPending.current = true;
    const target = { categoryId: map.categoryId, mapCode: map.mapCode, name: map.name };
    setRunningBattle({ mapKey, count: battleCount });
    setRunErrorsByMapKey((current) => {
      const next = { ...current };
      delete next[mapKey];
      return next;
    });

    try {
      const request = toRunBattleRequest({
        categoryId: map.categoryId,
        mapCode: map.mapCode,
        party,
        characters,
        battleCount,
      });
      const result = await onRunBattle({
        ...request,
      });
      if (!mounted.current) return;
      onBattleCompleted(target);
      setResultsByMapKey((current) => ({
        ...current,
        [mapKey]: result,
      }));
      refreshMapsAfterBattle(map, battleCount, result);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ManualResultUnconfirmedError) {
        setExpandedMapKey((current) => (current === mapKey ? null : current));
        setResultsByMapKey((current) => {
          const next = { ...current };
          delete next[mapKey];
          return next;
        });
        return;
      }
      setRunErrorsByMapKey((current) => ({
        ...current,
        [mapKey]: error instanceof Error ? error.message : '전투를 진행하지 못했습니다.',
      }));
    } finally {
      runPending.current = false;
      if (mounted.current) setRunningBattle(null);
    }
  }, [authenticated, categoriesToConfirm, characters, loadingCategories, mapErrorsByCategory, onBattleCompleted, onRunBattle, refreshMapsAfterBattle]);

  /**
   * FlatList가 바로 그릴 수 있도록 카테고리/상태/그룹/맵을 하나의 row 배열로 평탄화한다.
   *
   * 트리 UI처럼 보이지만 실제 렌더링은 긴 목록 하나로 처리하는 구조다.
   */
  const treeRows = useMemo<BattleTreeRow[]>(() => {
    const expandedGroupKeySet = new Set(expandedGroupKeys);
    const rows: BattleTreeRow[] = [];

    for (const category of orderedCategories) {
      const categoryMaps = mapsByCategory[category.id] ?? [];
      const maps = searching
        ? filterDisplayBattleMaps(categoryMaps).filter((map) =>
          map.name.toLowerCase().includes(mapQuery)
          || (map.groupName?.trim() || '기타').toLowerCase().includes(mapQuery))
        : categoryMaps;
      const catalogFailed = mapsByCategory[category.id] == null && catalogStatus[category.id] === 'error';
      if (searching && maps.length === 0 && !catalogFailed) continue;
      const categoryExpanded = searching || category.id === expandedCategoryId;

      rows.push({
        type: 'category',
        key: `category:${category.id}`,
        category,
        expanded: categoryExpanded,
        mapCount: searching ? maps.length : mapsByCategory[category.id]?.length ?? null,
      });

      if (!categoryExpanded) continue;

      const categoryError = mapErrorsByCategory[category.id] ?? null;
      if (categoriesToConfirm.has(category.id)) {
        rows.push({ type: 'state', key: `state:${category.id}:unconfirmed`, category, state: 'unconfirmed', errorMessage: categoryError });
        if (!searching) continue;
      } else if (loadingCategories[category.id]) {
        rows.push({
          type: 'state',
          key: `state:${category.id}:loading`,
          category,
          state: 'loading',
          errorMessage: null,
        });
      } else if (categoryError || (searching && catalogFailed)) {
        rows.push({
          type: 'state',
          key: `state:${category.id}:error`,
          category,
          state: 'error',
          errorMessage: categoryError ?? '맵 목록을 불러오지 못했습니다.',
        });
      }

      if (searching) {
        for (const map of maps) {
          rows.push({ type: 'map', key: 'map:' + buildBattleMapStateKey(map), map });
        }
        continue;
      }

      const groups = groupBattleMaps(maps);
      if (groups.length === 0) {
        if (loadingCategories[category.id] || categoryError) continue;
        rows.push({
          type: 'state',
          key: `state:${category.id}:empty`,
          category,
          state: 'empty',
          errorMessage: null,
        });
        continue;
      }

      for (const group of groups) {
        const groupExpanded = expandedGroupKeySet.has(group.key);
        rows.push({
          type: 'group',
          key: `group:${group.key}`,
          group,
          expanded: groupExpanded,
        });

        if (!groupExpanded) continue;

        for (const map of group.maps) {
          rows.push({
            type: 'map',
            key: `map:${buildBattleMapStateKey(map)}`,
            map,
          });
        }
      }
    }

    return rows;
  }, [
    catalogStatus,
    categoriesToConfirm,
    expandedCategoryId,
    expandedGroupKeys,
    loadingCategories,
    mapErrorsByCategory,
    mapQuery,
    mapsByCategory,
    orderedCategories,
    searching,
  ]);

  useEffect(() => {
    if (!active || jumpMapKey === null) return;
    const index = treeRows.findIndex((row) => row.key === `map:${jumpMapKey}`);
    if (index >= 0) listRef.current?.scrollToIndex({ index, animated: false });
    setJumpMapKey(null);
  }, [active, jumpMapKey, treeRows]);

  const ListHeaderComponent = (
    <View style={styles.headerStack}>
      {!searching && recentBattles.length > 0 ? (
        <View style={styles.recentBattles}>
          <Text accessibilityRole="header" style={styles.recentTitle}>최근 전투</Text>
          <View style={styles.shortcutActions}>
            {recentBattles.map((target) => (
              <PrimaryButton
                key={JSON.stringify([target.categoryId, target.mapCode])}
                label={target.name}
                accessibilityLabel={`최근 전투 ${target.name} 선택`}
                size="compact"
                variant="secondary"
                disabled={Boolean(runningBattle) || targetNavigation?.status === 'checking'}
                onPress={() => {
                  changeQuery('');
                  setTargetNavigation({ target, status: 'checking' });
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      {targetNavigation && targetNavigation.status !== 'checking' ? (
        <View style={[styles.statePanel, styles.warningStatePanel]}>
          <Text accessibilityRole="alert" style={[styles.stateText, styles.tintedStateText]}>
            {targetNavigation.status === 'missing'
              ? '최신 맵 목록에서 전투 대상을 찾을 수 없습니다.'
              : '전투 대상을 확인하지 못했습니다.'}
            {targetNavigation.target.name ? ` (${targetNavigation.target.name})` : ''}
          </Text>
          <View style={styles.shortcutActions}>
            <PrimaryButton
              label="다시 확인"
              size="compact"
              variant="secondary"
              onPress={() => {
                if (!categories.some((category) => category.id === targetNavigation.target.categoryId) || errorMessage) {
                  void onLoadCategories();
                }
                setTargetNavigation({ ...targetNavigation, status: 'checking' });
              }}
            />
            <PrimaryButton label="닫기" size="compact" variant="ghost" onPress={() => setTargetNavigation(null)} />
          </View>
        </View>
      ) : null}

      {isLoading && orderedCategories.length === 0 ? (
        <View style={styles.statePanel}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={styles.stateText}>전투 목록 확인 중</Text>
        </View>
      ) : null}

      {errorMessage != null && errorMessage.length > 0 && orderedCategories.length === 0 ? (
        <View style={[styles.statePanel, styles.errorStatePanel]}>
          <Text style={styles.errorText}>{errorMessage}</Text>
          <PrimaryButton label="다시 시도" variant="secondary" size="compact" onPress={onLoadCategories} />
        </View>
      ) : null}
    </View>
  );

  /**
   * treeRows의 row 타입에 맞는 화면 조각을 선택한다.
   *
   * 카테고리, 로딩/오류 상태, 맵 그룹, 개별 맵은 서로 필요한 props가 달라서 switch로 분기한다.
   */
  const renderItem = useCallback(({ item }: { item: BattleTreeRow }) => {
    switch (item.type) {
      case 'category':
        return (
          <BattleCategoryCard
            expanded={item.expanded}
            category={item.category}
            mapCount={item.mapCount}
            searchResult={searching}
            onPress={() => {
              if (searching) {
                if (!loadingCategories[item.category.id]) {
                  void loadMaps(item.category, categoriesToConfirm.has(item.category.id));
                }
              } else {
                toggleCategory(item.category);
              }
            }}
          />
        );
      case 'state':
        return (
          <View style={styles.treeBranch}>
            <BattleCategoryStatePanel
              category={item.category}
              errorMessage={item.errorMessage}
              state={item.state}
              recovering={loadingCategories[item.category.id] === true}
              onRetry={() => {
                const recover = item.state === 'unconfirmed';
                if (recover) { setExpandedGroupKeys([]); setExpandedMapKey(null); }
                void loadMaps(item.category, recover);
              }}
            />
          </View>
        );
      case 'group':
        return (
          <View style={styles.treeBranch}>
            <BattleMapGroupRow
              expanded={item.expanded}
              group={item.group}
              onPress={() => toggleGroup(item.group.key)}
            />
          </View>
        );
      case 'map': {
        const mapKey = buildBattleMapStateKey(item.map);
        return (
          <View style={styles.mapTreeBranch}>
            <BattleMapRow
              map={item.map}
              availabilityState={
                loadingCategories[item.map.categoryId] ? 'checking'
                  : categoriesToConfirm.has(item.map.categoryId) ? 'unconfirmed'
                    : mapErrorsByCategory[item.map.categoryId] ? 'error' : null
              }
              characters={characters}
              expanded={expandedMapKey === mapKey}
              isRunning={runningBattle !== null}
              runningBattleCount={runningBattle?.mapKey === mapKey ? runningBattle.count : undefined}
              result={resultsByMapKey[mapKey] ?? null}
              errorMessage={runErrorsByMapKey[mapKey] ?? null}
              partyPresetCatalog={partyPresetCatalog}
              onPress={() => toggleMap(item.map)}
              onRunBattle={(party, battleCount) => runBattle(item.map, party, battleCount)}
            />
          </View>
        );
      }
    }
  }, [
    categoriesToConfirm,
    characters,
    expandedMapKey,
    loadMaps,
    loadingCategories,
    mapErrorsByCategory,
    partyPresetCatalog,
    resultsByMapKey,
    runBattle,
    runErrorsByMapKey,
    runningBattle,
    searching,
    toggleCategory,
    toggleGroup,
    toggleMap,
  ]);

  const waitingForCatalog = orderedCategories.some(({ id }) => catalogStatus[id] == null);
  return (
    <View style={styles.list}>
      <View style={styles.searchHeader}>
        <ScreenHeader
          title="전투"
          right={<Text style={styles.meta}>{orderedCategories.length}개 분류</Text>}
        />
        <SearchInput
          accessibilityLabel="전투 맵 검색"
          onChangeText={changeQuery}
          placeholder="맵·그룹 이름 검색"
          value={query}
        />
      </View>
      <FlatList
        ref={listRef}
        contentContainerStyle={styles.container}
        contentInsetAdjustmentBehavior="automatic"
        data={treeRows}
        ItemSeparatorComponent={TreeRowSeparator}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={ListHeaderComponent}
        ListEmptyComponent={searching && loaded ? (
          <View style={styles.statePanel}>
            {waitingForCatalog ? <ActivityIndicator color={theme.colors.primary} /> : null}
            <Text style={styles.stateText}>
              {waitingForCatalog ? '맵 목록 확인 중' : '검색 결과가 없습니다.'}
            </Text>
          </View>
        ) : null}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
        }}
        renderItem={renderItem}
        style={styles.list}
      />
    </View>
  );
}

type BattleCategoryCardProps = {
  category: BattleCategoryResponse;
  expanded: boolean;
  mapCount: number | null;
  searchResult: boolean;
  onPress: () => void;
};

/**
 * 전투/모험 같은 최상위 전투 카테고리 카드다.
 *
 * 비활성 카테고리는 누를 수 없게 하고, 이미 로드된 맵 개수가 있으면 우측 배지에 표시한다.
 */
function BattleCategoryCard({ expanded, category, mapCount, searchResult, onPress }: BattleCategoryCardProps) {
  const Icon = categoryIcons[category.id] ?? Compass;
  const ActionIcon = searchResult ? RefreshCw : expanded ? ChevronDown : ChevronRight;

  return (
    <Pressable
      accessibilityLabel={searchResult ? category.label + ' 전투 가능 상태 확인' : undefined}
      accessibilityRole="button"
      accessibilityState={{ expanded: searchResult ? undefined : expanded, disabled: !category.enabled }}
      disabled={!category.enabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        expanded && styles.activeCard,
        pressed && styles.pressedCard,
      ]}
    >
      <View style={[styles.iconBox, expanded && styles.activeIconBox]}>
        <Icon
          color={expanded ? theme.colors.primary : category.enabled ? theme.colors.textSecondary : theme.colors.textMuted}
          size={20}
          strokeWidth={expanded ? 2 : 1.75}
        />
      </View>
      <View style={styles.cardText}>
        <Text style={[styles.cardTitle, expanded && styles.activeCardTitle]} numberOfLines={1}>
          {category.label}
        </Text>
        <Text style={styles.cardDescription} numberOfLines={1}>
          {category.description}
        </Text>
      </View>
      <View style={[styles.badge, expanded && styles.activeBadge]}>
        <Text style={[styles.badgeText, expanded && styles.activeBadgeText, !category.enabled && styles.disabledBadgeText]}>
          {category.enabled ? (mapCount == null ? '열기' : `${mapCount}개`) : '비활성'}
        </Text>
      </View>
      <ActionIcon color={expanded ? theme.colors.primary : theme.colors.textMuted} size={16} strokeWidth={1.75} />
    </Pressable>
  );
}

type BattleCategoryStatePanelProps = {
  category: BattleCategoryResponse;
  errorMessage: string | null;
  onRetry: () => void;
  recovering: boolean;
  state: 'loading' | 'error' | 'empty' | 'unconfirmed';
};

/**
 * 카테고리 내부 맵 목록의 로딩, 오류, 빈 상태를 한 곳에서 표시한다.
 *
 * 오류 상태에서는 다시 시도 버튼을 노출해서 같은 카테고리만 재조회할 수 있게 한다.
 */
function BattleCategoryStatePanel({
  category,
  errorMessage,
  onRetry,
  recovering,
  state,
}: BattleCategoryStatePanelProps) {
  if (state === 'unconfirmed') {
    return (
      <View style={[styles.treeStatePanel, styles.warningStatePanel]}>
        <Text accessibilityRole="alert" style={styles.warningText}>결과 미확인. 전투 가능 상태를 확인한 뒤 새로 선택해 주세요.</Text>
        <Text style={[styles.stateText, styles.tintedStateText]}>데이터 탭에서 전투 로그를 확인할 수 있습니다.</Text>
        {errorMessage ? <Text accessibilityRole="alert" style={[styles.errorText, styles.tintedStateText]}>{errorMessage}</Text> : null}
        <PrimaryButton label="전투 가능 상태 다시 확인" variant="secondary" size="compact" loading={recovering} onPress={onRetry} />
      </View>
    );
  }

  if (state === 'loading') {
    return (
      <View style={styles.treeStatePanel}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text style={styles.stateText}>전투 가능 상태 확인 중</Text>
      </View>
    );
  }

  if (state === 'error') {
    return (
      <View style={[styles.treeStatePanel, styles.errorStatePanel]}>
        <Text style={styles.errorText}>{errorMessage ?? '맵 목록을 불러오지 못했습니다.'}</Text>
        <PrimaryButton label="다시 시도" variant="secondary" size="compact" onPress={onRetry} />
      </View>
    );
  }

  return (
    <View style={styles.treeStatePanel}>
      <Text style={styles.stateText}>{category.label} 맵 없음</Text>
    </View>
  );
}

type BattleMapGroupRowProps = {
  group: BattleMapGroup;
  expanded: boolean;
  onPress: () => void;
};

/**
 * 같은 지역/레벨대에 속한 맵들을 묶어 보여주는 그룹 row다.
 *
 * 그룹을 눌러 실제 전투 맵 목록을 펼치거나 접는다.
 */
function BattleMapGroupRow({ expanded, group, onPress }: BattleMapGroupRowProps) {
  const FolderIcon = expanded ? FolderOpen : Folder;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const groupMeta = [
    group.recommendedLevel ? `Lv ${group.recommendedLevel}` : null,
    `${group.maps.length}개`,
  ].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.groupRow,
        expanded && styles.activeGroupRow,
        pressed && styles.pressedCard,
      ]}
    >
      <View style={[styles.groupIconBox, expanded && styles.activeIconBox]}>
        <FolderIcon color={expanded ? theme.colors.primary : theme.colors.textSecondary} size={16} strokeWidth={1.75} />
      </View>
      <View style={styles.groupText}>
        <Text style={[styles.groupName, expanded && styles.activeCardTitle]} numberOfLines={1}>
          {group.name}
        </Text>
        <Text style={styles.groupMetaText} numberOfLines={1}>
          {groupMeta}
        </Text>
      </View>
      <Chevron color={expanded ? theme.colors.primary : theme.colors.textMuted} size={15} strokeWidth={1.75} />
    </Pressable>
  );
}

type BattleMapRowProps = {
  map: BattleMapResponse;
  availabilityState: 'checking' | 'error' | 'unconfirmed' | null;
  characters: HofCharacter[];
  expanded: boolean;
  isRunning: boolean;
  runningBattleCount?: 1 | 3;
  result: BattleResultResponse | null;
  errorMessage: string | null;
  partyPresetCatalog: PartyPresetCatalogResource;
  onPress: () => void;
  onRunBattle: (party: BattlePartyMember[], battleCount: 1 | 3) => void;
};

/**
 * 전투 가능한 개별 맵 row다.
 *
 * 펼쳐진 상태에서는 BattleRunPanel을 렌더링해서 파티 설정과 1회/3회 전투 실행을 연결한다.
 */
function BattleMapRow({
  map,
  availabilityState,
  characters,
  expanded,
  isRunning,
  runningBattleCount,
  result,
  errorMessage,
  partyPresetCatalog,
  onPress,
  onRunBattle,
}: BattleMapRowProps) {
  const unresolved = map.mapCode == null || !map.resolved;
  const mapUnavailable = availabilityState != null || !map.enabled || unresolved;
  const unavailableReason = availabilityState === 'checking' ? '전투 가능 상태 확인 중'
    : availabilityState === 'error' ? '전투 가능 상태 확인 실패'
      : availabilityState === 'unconfirmed' ? '전투 가능 상태 확인 필요'
      : !map.enabled && !unresolved ? '현재 전투 불가'
        : getAutomationMapSkipReason(map);
  const mapMeta = [formatBattleMapMeta(map), unavailableReason].filter(Boolean).join(' · ');

  return (
    <View style={styles.mapItem}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded, disabled: mapUnavailable }}
        disabled={mapUnavailable}
        onPress={onPress}
        style={({ pressed }) => [
          styles.mapRow,
          expanded && styles.activeMapRow,
          mapUnavailable && styles.disabledCard,
          pressed && styles.pressedCard,
        ]}
      >
        <View style={styles.mapRowText}>
          <Text style={[styles.mapName, expanded && styles.activeCardTitle]} numberOfLines={2}>
            {map.name}
          </Text>
          {mapMeta.length > 0 ? (
            <Text style={styles.mapMeta} numberOfLines={1}>
              {mapMeta}
            </Text>
          ) : null}
        </View>
        {expanded ? (
          <ChevronDown color={theme.colors.primary} size={15} strokeWidth={1.75} />
        ) : (
          <ChevronRight color={theme.colors.textMuted} size={15} strokeWidth={1.75} />
        )}
      </Pressable>
      {expanded ? (
        <BattleRunPanel
          characters={characters}
          partyPresetCatalog={partyPresetCatalog}
          errorMessage={errorMessage}
          isRunning={isRunning}
          runningBattleCount={runningBattleCount}
          unavailable={mapUnavailable}
          result={result}
          onRunBattle={onRunBattle}
        />
      ) : null}
    </View>
  );
}

/**
 * FlatList row 사이의 간격을 담당하는 작은 separator 컴포넌트다.
 */
function TreeRowSeparator() {
  return <View style={styles.treeRowSeparator} />;
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  container: {
    paddingTop: theme.layout.screenPadding,
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.xxl,
  },
  searchHeader: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.layout.screenPadding,
    gap: theme.spacing.sm,
  },
  headerStack: {
    gap: theme.layout.sectionGap,
    marginBottom: theme.layout.sectionGap,
  },
  recentBattles: {
    gap: theme.spacing.sm,
  },
  recentTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  shortcutActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  treeRowSeparator: {
    height: theme.layout.rowGap,
  },
  meta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  statePanel: {
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  errorStatePanel: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.borderSubtle,
  },
  warningStatePanel: {
    backgroundColor: theme.colors.warningSoft,
    borderColor: theme.colors.borderSubtle,
  },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    textAlign: 'center',
  },
  tintedStateText: {
    color: theme.colors.text,
  },
  warningText: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    textAlign: 'center',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'center',
  },
  treeBranch: {
    paddingLeft: theme.spacing.xl,
    gap: theme.spacing.sm,
  },
  treeStatePanel: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  mapTreeBranch: {
    paddingLeft: theme.spacing.xxl,
    gap: theme.spacing.xs,
  },
  mapItem: {
    gap: theme.spacing.sm,
  },
  mapMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  card: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  activeCard: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.surface,
  },
  disabledCard: {
    opacity: 0.52,
  },
  pressedCard: {
    backgroundColor: theme.colors.surfacePressed,
  },
  iconBox: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceAlt,
  },
  activeIconBox: {
    backgroundColor: theme.colors.primarySoft,
  },
  cardText: {
    minWidth: 0,
    flex: 1,
    gap: theme.spacing.xs,
  },
  cardTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  activeCardTitle: {
    color: theme.colors.primary,
  },
  cardDescription: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  badge: {
    minWidth: 48,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surfaceAlt,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeBadge: {
    backgroundColor: theme.colors.primarySoft,
  },
  badgeText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  activeBadgeText: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  disabledBadgeText: {
    color: theme.colors.textMuted,
  },
  groupRow: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.sm,
  },
  activeGroupRow: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  groupIconBox: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceAlt,
  },
  groupText: {
    minWidth: 0,
    flex: 1,
    gap: theme.spacing.xs,
  },
  groupName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  groupMetaText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  mapRow: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.sm,
  },
  activeMapRow: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  mapRowText: {
    minWidth: 0,
    flex: 1,
    gap: theme.spacing.xs,
  },
  mapName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
});
