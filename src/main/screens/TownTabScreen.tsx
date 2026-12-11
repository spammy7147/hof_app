import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type View as NativeView,
} from 'react-native';

import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { SearchInput, useDebouncedSearch } from '../components/SearchInput';
import type { PartyPresetCatalogResource } from '../domain/partyPresetCatalogModule';
import {
  DEFAULT_TOWN_CATEGORY_ID,
  TOWN_CATEGORIES,
  getTownMenuById,
  groupTownMenusByCategory,
  recordRecentTownMenuId,
  resolveRecentTownMenus,
  resolveFrequentTownMenus,
  searchTownMenus,
  type TownCategoryFilterId,
  type TownMenuId,
} from '../domain/townMenus';
import type { ManualBattleResource } from '../features/battle/useBattleResource';
import type { TownApi } from '../features/town/api/townApi';
import { TownCategoryChips } from '../features/town/components/TownCategoryChips';
import { TownDetailShell } from '../features/town/components/TownDetailShell';
import { TownMenuGrid } from '../features/town/components/TownMenuGrid';
import { TownReadPreview } from '../features/town/components/TownReadPreview';
import { executeWithCaptchaRetry } from '../features/town/hooks/useTownFeature';
import { AgencyPanel } from '../features/town/panels/AgencyPanel';
import { AuctionPanel } from '../features/town/panels/AuctionPanel';
import { CardPanel } from '../features/town/panels/CardPanel';
import { ColosseumPanel } from '../features/town/panels/ColosseumPanel';
import { CraftingPanel } from '../features/town/panels/CraftingPanel';
import { ExchangePanel } from '../features/town/panels/ExchangePanel';
import { FishingPanel } from '../features/town/panels/FishingPanel';
import { HomePanel } from '../features/town/panels/HomePanel';
import { PantheonPanel } from '../features/town/panels/PantheonPanel';
import { RaidPanel } from '../features/town/panels/RaidPanel';
import { RewardPanel } from '../features/town/panels/RewardPanel';
import { ShopPanel } from '../features/town/panels/ShopPanel';
import { TOWN_PANEL_REGISTRY } from '../features/town/townPanelRegistry';
import { focusAccessibilityTarget, getAccessibilityFocusTarget } from '../platform/accessibilityFocus';
import { theme } from '../styles/theme';
import type { FishingBattleTarget, HofCharacter, TownApiPath } from '../types/api';
import { TOWN_ICON_SOURCES } from './townAssets';

export type TownTabScreenProps = {
  onCaptureListScroll?: () => void;
  onRestoreListScroll?: () => void;
  townApi?: TownApi;
  funds?: number | null;
  resolveCaptcha?: () => Promise<void>;
  onOpenFishingBattle?: (target: FishingBattleTarget) => void;
  characters?: HofCharacter[];
  partyPresetCatalog?: PartyPresetCatalogResource;
  battle?: ManualBattleResource;
  controlledMenuId?: TownMenuId | null;
  controlledDetailOpen?: boolean;
  onDetailStateChange?: (menuId: TownMenuId | null, open: boolean) => void;
  renderContent?: (content: ReactElement, virtualized: boolean) => ReactElement;
};

const townApiIdentities = new WeakMap<object, number>();
let nextTownApiIdentity = 1;
const subscribeToNothing = () => () => undefined;

function getTownApiIdentity(api: TownApi | undefined): string {
  if (api == null) return 'missing';
  const existing = townApiIdentities.get(api);
  if (existing !== undefined) return String(existing);
  const identity = nextTownApiIdentity++;
  townApiIdentities.set(api, identity);
  return String(identity);
}

function resolveRecoveryObservePath(
  defaultPath: TownApiPath | '/api/quests',
  actionPath?: TownApiPath,
  lastLoadedPath?: TownApiPath | '/api/quests' | null,
): TownApiPath | '/api/quests' {
  const pantheonMatch = actionPath?.match(/^(\/api\/town\/pantheon\/[^/?#]+)\/actions$/);
  if (pantheonMatch) return pantheonMatch[1] as TownApiPath;
  if (lastLoadedPath && lastLoadedPath !== '/api/town/pantheon?view=catalog') {
    if (lastLoadedPath.startsWith('/api/town/pantheon/')) return lastLoadedPath;
    if (lastLoadedPath.includes('categoryCandidateId=')) return lastLoadedPath;
  }
  return defaultPath;
}

function assertNever(value: never): never {
  throw new Error(`지원하지 않는 마을 panel입니다: ${JSON.stringify(value)}`);
}

/** 승인된 모든 마을 기능을 한 화면에서 검색하고 상세로 여는 단일 shell이다. */
export function TownTabScreen({ onCaptureListScroll, onRestoreListScroll, townApi: sessionTownApi, funds, resolveCaptcha, onOpenFishingBattle, characters, partyPresetCatalog, battle, controlledMenuId, controlledDetailOpen, onDetailStateChange, renderContent }: TownTabScreenProps) {
  const [categoryId, setCategoryId] = useState<TownCategoryFilterId>(DEFAULT_TOWN_CATEGORY_ID);
  const { query, filter, changeQuery } = useDebouncedSearch();
  const [recentMenuIds, setRecentMenuIds] = useState<TownMenuId[]>([]);
  const [visits, setVisits] = useState<Partial<Record<TownMenuId, number>>>({});
  const [listWidth, setListWidth] = useState(0);
  const [internalMenuId, setInternalMenuId] = useState<TownMenuId | null>(null);
  const [internalDetailOpen, setInternalDetailOpen] = useState(false);
  const menuId = controlledMenuId === undefined ? internalMenuId : controlledMenuId;
  const detailOpen = controlledDetailOpen === undefined ? internalDetailOpen : controlledDetailOpen;
  const menuTriggerRefs = useRef(new Map<TownMenuId, NativeView>());
  const recentTriggerRefs = useRef(new Map<TownMenuId, NativeView>());
  const listOriginRef = useRef<TownMenuId | null>(null);
  const lastOpenedSourceRef = useRef<'grid' | 'recent'>('grid');
  const pendingFocusRestore = useRef<TownMenuId | null>(null);

  const visibleMenus = useMemo(() => searchTownMenus(filter, categoryId), [categoryId, filter]);
  const groupedMenus = useMemo(() => groupTownMenusByCategory(visibleMenus), [visibleMenus]);
  const recentMenus = useMemo(() => resolveRecentTownMenus(recentMenuIds), [recentMenuIds]);
  const frequentMenus = resolveFrequentTownMenus(visits, recentMenuIds);
  const quickMenus = [...recentMenus, ...frequentMenus];
  const isAllUnfiltered = categoryId === 'all' && filter.trim().length === 0;
  const selectedCategoryLabel = useMemo(
    () => TOWN_CATEGORIES.find((category) => category.id === categoryId)?.label ?? null,
    [categoryId],
  );
  const selectedMenu = menuId == null ? null : getTownMenuById(menuId) ?? null;
  const townApiIdentity = getTownApiIdentity(sessionTownApi);
  const townApi = useMemo<TownApi | undefined>(() => {
    if (!sessionTownApi || menuId == null) return sessionTownApi;
    const defaultPath = TOWN_PANEL_REGISTRY[menuId].apiPath;
    return {
      ...sessionTownApi,
      load: (path) => {
        sessionTownApi.rememberFacilityPath(menuId, path);
        return sessionTownApi.load(path);
      },
      submit: (path, request) => sessionTownApi.runFacilityAction(
        menuId,
        () => sessionTownApi.submit(path, request),
        resolveRecoveryObservePath(defaultPath, path, sessionTownApi.getLastFacilityPath(menuId)),
      ),
      acceptQuest: (actionNo) => sessionTownApi.runFacilityAction(menuId, () => sessionTownApi.acceptQuest(actionNo), '/api/quests'),
      claimQuest: (actionNo) => sessionTownApi.runFacilityAction(menuId, () => sessionTownApi.claimQuest(actionNo), '/api/quests'),
    };
  }, [menuId, sessionTownApi]);
  const recovery = useSyncExternalStore(
    sessionTownApi?.subscribeRecovery ?? subscribeToNothing,
    () => (menuId == null ? null : sessionTownApi?.getUnconfirmedAction(menuId) ?? null),
  );

  const closeDetail = useCallback(() => {
    pendingFocusRestore.current = listOriginRef.current ?? menuId;
    if (onDetailStateChange) {
      onDetailStateChange(menuId, false);
    } else {
      setInternalDetailOpen(false);
    }
  }, [menuId, onDetailStateChange]);

  const changeDetail = useCallback((nextMenuId: TownMenuId | null, open: boolean) => {
    if (open && nextMenuId != null) {
      setRecentMenuIds((prev) => recordRecentTownMenuId(prev, nextMenuId));
      setVisits((prev) => ({ ...prev, [nextMenuId]: (prev[nextMenuId] ?? 0) + 1 }));
    }
    if (onDetailStateChange) onDetailStateChange(nextMenuId, open);
    else { setInternalMenuId(nextMenuId); setInternalDetailOpen(open); }
  }, [onDetailStateChange]);

  const handleOpenMenu = useCallback((nextMenuId: TownMenuId, source: 'grid' | 'recent') => {
    lastOpenedSourceRef.current = source;
    listOriginRef.current = nextMenuId;
    onCaptureListScroll?.();
    changeDetail(nextMenuId, true);
  }, [changeDetail, onCaptureListScroll]);

  const handleMenuTriggerRef = useCallback((nextMenuId: TownMenuId, node: NativeView | null) => {
    if (node == null) menuTriggerRefs.current.delete(nextMenuId);
    else menuTriggerRefs.current.set(nextMenuId, node);
  }, []);

  const handleListLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (Number.isFinite(nextWidth) && nextWidth > 0) {
      setListWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    }
  }, []);

  useEffect(() => {
    if (!detailOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeDetail();
      return true;
    });
    return () => subscription.remove();
  }, [closeDetail, detailOpen]);

  useEffect(() => {
    const restoreMenuId = pendingFocusRestore.current;
    if (detailOpen || restoreMenuId == null) return;
    pendingFocusRestore.current = null;
    onRestoreListScroll?.();
    const targetNode = lastOpenedSourceRef.current === 'recent'
      ? (recentTriggerRefs.current.get(restoreMenuId) ?? menuTriggerRefs.current.get(restoreMenuId) ?? null)
      : (menuTriggerRefs.current.get(restoreMenuId) ?? null);
    const triggerHandle = getAccessibilityFocusTarget(targetNode);
    if (triggerHandle != null) focusAccessibilityTarget(triggerHandle);
  }, [detailOpen, onRestoreListScroll]);

  if (detailOpen && selectedMenu != null) {
    const route = TOWN_PANEL_REGISTRY[selectedMenu.id];
    const panel = townApi == null ? (
      <View accessibilityRole="alert" style={styles.apiUnavailable}>
        <Text style={styles.detailTitle}>마을 API를 사용할 수 없습니다.</Text>
        <Text style={styles.hint}>로그인 상태와 서버 연결을 확인한 뒤 다시 시도해 주세요.</Text>
      </View>
    ) : route.panel === 'fishing' ? (
      <FishingPanel
        api={townApi}
        mode={route.mode}
        characters={characters}
        partyPresetCatalog={partyPresetCatalog}
        battle={battle}
        resolveCaptcha={resolveCaptcha}
      />
    ) : route.panel === 'shop' ? (
      <ShopPanel api={townApi} funds={funds} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'auction' ? (
      <AuctionPanel api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'card' ? (
      <CardPanel api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'reward' ? (
      <RewardPanel api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'crafting' ? (
      <CraftingPanel api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'agency' ? (
      <AgencyPanel key={selectedMenu.id} api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'home' ? (
      <HomePanel key={`${selectedMenu.id}-${route.mode}`} api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'exchange' ? (
      <ExchangePanel key={`${selectedMenu.id}-${route.mode}`} api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
    ) : route.panel === 'colosseum' ? (
      <ColosseumPanel
        key={`${selectedMenu.id}-${route.mode}`}
        api={townApi}
        mode={route.mode}
        characters={characters}
        partyPresetCatalog={partyPresetCatalog}
        resolveCaptcha={resolveCaptcha}
      />
    ) : route.panel === 'raid' ? (
      <RaidPanel key={selectedMenu.id} api={townApi} resolveCaptcha={resolveCaptcha} onOpenBattle={onOpenFishingBattle} />
    ) : route.panel === 'pantheon' ? (
      <PantheonPanel key={selectedMenu.id} api={townApi} resolveCaptcha={resolveCaptcha} />
    ) : (
      assertNever(route)
    );
    const panelKey = `${selectedMenu.id}:${townApiIdentity}`;
    const previewPath = route.panel === 'pantheon' ? '/api/town/pantheon?view=catalog' : route.apiPath;
    const isPurchaseShop = route.panel === 'shop' && ['general', 'sundries', 'dark'].includes(route.mode);
    const refreshRecovery = async () => {
      if (!townApi) return;
      const path = townApi.getRecoveryObservePath(selectedMenu.id)
        ?? resolveRecoveryObservePath(route.apiPath, undefined, townApi.getLastFacilityPath(selectedMenu.id));
      const observe = () => path === '/api/quests' ? townApi.loadQuests() : townApi.load(path);
      await townApi.confirmFacilityState(selectedMenu.id, () => executeWithCaptchaRetry(observe, resolveCaptcha));
    };
    const content = recovery && townApi != null ? (
      <View style={styles.recovery}>
        <Text accessibilityRole="alert" style={styles.recoveryTitle}>결과 미확인. 최신 상태를 확인한 뒤 새로 선택해 주세요.</Text>
        {recovery === 'error' ? <Text accessibilityRole="alert" style={styles.recoveryError}>최신 시설 상태를 확인하지 못했습니다.</Text> : null}
        <PrimaryButton
          label="시설 상태 다시 확인"
          variant="secondary"
          size="compact"
          loading={recovery === 'checking'}
          onPress={() => void refreshRecovery()}
        />
      </View>
    ) : townApi != null && !isPurchaseShop
      ? <TownReadPreview api={townApi} path={previewPath} virtualized={route.virtualized}>{panel}</TownReadPreview>
      : panel;
    return (
      <TownDetailShell
        key={panelKey}
        menu={selectedMenu}
        onBack={closeDetail}
        onSwitch={(id) => changeDetail(id, true)}
        recoveryRefresh={recovery ? { reload: refreshRecovery, locked: false, loading: recovery === 'checking' } : undefined}
      >
        {renderContent?.(content, route.virtualized) ?? content}
      </TownDetailShell>
    );
  }

  const list = (
    <View onLayout={handleListLayout} style={styles.container}>
      <ScreenHeader
        title="마을"
        subtitle="생활, 거래, 제작과 특수 시설을 한곳에서 이용하세요."
      />

      <SearchInput
        accessibilityLabel="마을 메뉴 검색"
        onChangeText={changeQuery}
        placeholder="메뉴명 검색"
        value={query}
      />

      <TownCategoryChips
        onSelectCategory={(nextCategoryId) => {
          setCategoryId(nextCategoryId);
          changeDetail(null, false);
        }}
        selectedCategoryId={categoryId}
      />

      {isAllUnfiltered && quickMenus.length > 0 ? (
        <View style={styles.recentSection}>
          <View style={styles.resultHeader}>
            <Text accessibilityRole="header" style={styles.resultTitle}>{frequentMenus.length ? '최근 방문 · 자주 쓰는 시설' : '최근 방문'}</Text>
            <Text style={styles.resultCount}>{quickMenus.length}개</Text>
          </View>
          <ScrollView horizontal accessibilityLabel="최근 방문과 자주 쓰는 시설" contentContainerStyle={styles.recentStrip}>
            {quickMenus.map((item) => {
              const selected = item.id === menuId;
              return (
                <Pressable
                  accessibilityLabel={(recentMenuIds.includes(item.id) ? '최근 방문 ' : '자주 쓰는 시설 ') + item.label + ' 열기'}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  key={item.id}
                  onPress={() => handleOpenMenu(item.id, 'recent')}
                  ref={(node) => {
                    if (node == null) recentTriggerRefs.current.delete(item.id);
                    else recentTriggerRefs.current.set(item.id, node);
                  }}
                  style={({ pressed }) => [
                    styles.recentChip,
                    selected && styles.recentChipSelected,
                    pressed && styles.recentChipPressed,
                  ]}
                >
                  <Image
                    accessible={false}
                    contentFit="contain"
                    source={TOWN_ICON_SOURCES[item.iconId]}
                    style={styles.recentIcon}
                  />
                  <Text style={[styles.recentLabel, selected && styles.recentLabelSelected]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.resultHeader}>
        <Text style={styles.resultTitle}>
          {isAllUnfiltered
            ? '전체 시설'
            : filter.trim().length > 0
              ? '검색 결과'
              : (selectedCategoryLabel ?? '선택한 시설')}
        </Text>
        <Text style={styles.resultCount}>{visibleMenus.length}개</Text>
      </View>

      {isAllUnfiltered ? (
        <View style={styles.categoryGroupStack}>
          {groupedMenus.map((group) => (
            <View key={group.category.id} style={styles.categorySection}>
              <View style={styles.categoryHeader}>
                <Text accessibilityRole="header" style={styles.categoryTitle}>
                  {group.category.label}
                </Text>
                <Text style={styles.resultCount}>{group.menus.length}개</Text>
              </View>
              <TownMenuGrid
                containerWidth={listWidth}
                menus={group.menus}
                onMenuTriggerRef={handleMenuTriggerRef}
                onSelectMenu={(nextMenuId) => handleOpenMenu(nextMenuId, 'grid')}
                selectedMenuId={menuId}
              />
            </View>
          ))}
        </View>
      ) : (
        <TownMenuGrid
          containerWidth={listWidth}
          menus={visibleMenus}
          onMenuTriggerRef={handleMenuTriggerRef}
          onSelectMenu={(nextMenuId) => handleOpenMenu(nextMenuId, 'grid')}
          selectedMenuId={menuId}
        />
      )}
    </View>
  );
  return renderContent?.(list, false) ?? list;
}


const styles = StyleSheet.create({
  recovery: {
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    padding: theme.layout.cardPadding,
    gap: theme.spacing.sm,
  },
  recoveryTitle: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  recoveryError: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  container: {
    gap: theme.layout.sectionGap,
  },
  apiUnavailable: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    padding: theme.layout.cardPadding,
    gap: theme.spacing.xs,
  },
  hint: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resultTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  resultCount: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  detailTitle: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  recentSection: {
    gap: theme.spacing.sm,
  },
  recentStrip: {
    gap: theme.control.touchGap,
  },
  recentChip: {
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
  },
  recentChipSelected: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  recentChipPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  recentIcon: {
    width: theme.icon.decoration,
    height: theme.icon.decoration,
  },
  recentLabel: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  recentLabelSelected: {
    color: theme.colors.primary,
  },
  categoryGroupStack: {
    gap: theme.layout.sectionGap,
  },
  categorySection: {
    gap: theme.spacing.sm,
  },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: theme.spacing.xs,
  },
  categoryTitle: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
});
