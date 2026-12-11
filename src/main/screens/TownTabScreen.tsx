import { Search, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type View as NativeView,
} from 'react-native';

import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import type { PartyPresetCatalogResource } from '../domain/partyPresetCatalogModule';
import {
  DEFAULT_TOWN_CATEGORY_ID,
  getTownMenuById,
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
import type { FishingBattleTarget, HofCharacter } from '../types/api';

export type TownTabScreenProps = {
  onCaptureListScroll?: () => void;
  onRestoreListScroll?: () => void;
  townApi?: TownApi;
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

function assertNever(value: never): never {
  throw new Error(`지원하지 않는 마을 panel입니다: ${JSON.stringify(value)}`);
}

/** 승인된 모든 마을 기능을 한 화면에서 검색하고 상세로 여는 단일 shell이다. */
export function TownTabScreen({ onCaptureListScroll, onRestoreListScroll, townApi: sessionTownApi, resolveCaptcha, onOpenFishingBattle, characters, partyPresetCatalog, battle, controlledMenuId, controlledDetailOpen, onDetailStateChange, renderContent }: TownTabScreenProps) {
  const [categoryId, setCategoryId] = useState<TownCategoryFilterId>(DEFAULT_TOWN_CATEGORY_ID);
  const [query, setQuery] = useState('');
  const [internalMenuId, setInternalMenuId] = useState<TownMenuId | null>(null);
  const [internalDetailOpen, setInternalDetailOpen] = useState(false);
  const menuId = controlledMenuId === undefined ? internalMenuId : controlledMenuId;
  const detailOpen = controlledDetailOpen === undefined ? internalDetailOpen : controlledDetailOpen;
  const menuTriggerRefs = useRef(new Map<TownMenuId, NativeView>());
  const pendingFocusRestore = useRef<TownMenuId | null>(null);

  const visibleMenus = useMemo(() => searchTownMenus(query, categoryId), [categoryId, query]);
  const selectedMenu = menuId == null ? null : getTownMenuById(menuId) ?? null;
  const townApiIdentity = getTownApiIdentity(sessionTownApi);
  const townApi = useMemo<TownApi | undefined>(() => {
    if (!sessionTownApi || menuId == null) return sessionTownApi;
    return {
      ...sessionTownApi,
      submit: (path, request) => sessionTownApi.runFacilityAction(menuId, () => sessionTownApi.submit(path, request)),
      acceptQuest: (actionNo) => sessionTownApi.runFacilityAction(menuId, () => sessionTownApi.acceptQuest(actionNo)),
      claimQuest: (actionNo) => sessionTownApi.runFacilityAction(menuId, () => sessionTownApi.claimQuest(actionNo)),
    };
  }, [menuId, sessionTownApi]);
  const recovery = useSyncExternalStore(
    sessionTownApi?.subscribeRecovery ?? subscribeToNothing,
    () => (menuId == null ? null : sessionTownApi?.getUnconfirmedAction(menuId) ?? null),
  );

  const closeDetail = useCallback(() => {
    pendingFocusRestore.current = menuId;
    if (onDetailStateChange) {
      onDetailStateChange(menuId, false);
    } else {
      setInternalDetailOpen(false);
    }
  }, [menuId, onDetailStateChange]);

  const changeDetail = useCallback((nextMenuId: TownMenuId | null, open: boolean) => {
    if (onDetailStateChange) onDetailStateChange(nextMenuId, open);
    else { setInternalMenuId(nextMenuId); setInternalDetailOpen(open); }
  }, [onDetailStateChange]);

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
    const triggerHandle = getAccessibilityFocusTarget(menuTriggerRefs.current.get(restoreMenuId) ?? null);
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
        onNavigateMode={(nextMode) => changeDetail(nextMode === 'fishing' ? 'fishing' : 'fishingExchange', true)}
        resolveCaptcha={resolveCaptcha}
      />
    ) : route.panel === 'shop' ? (
      <ShopPanel api={townApi} mode={route.mode} resolveCaptcha={resolveCaptcha} />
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
    const content = recovery && townApi != null ? (
      <View style={styles.recovery}>
        <Text accessibilityRole="alert" style={styles.recoveryTitle}>결과 미확인. 최신 상태를 확인한 뒤 새로 선택해 주세요.</Text>
        {recovery === 'error' ? <Text accessibilityRole="alert" style={styles.recoveryError}>최신 시설 상태를 확인하지 못했습니다.</Text> : null}
        <PrimaryButton
          label="시설 상태 다시 확인"
          variant="secondary"
          size="compact"
          loading={recovery === 'checking'}
          onPress={() => {
            const observe = () => (previewPath === '/api/quests' ? townApi.loadQuests() : townApi.load(previewPath));
            void townApi.confirmFacilityState(selectedMenu.id, () => executeWithCaptchaRetry(observe, isPurchaseShop ? undefined : resolveCaptcha));
          }}
        />
      </View>
    ) : townApi != null && !isPurchaseShop
      ? <TownReadPreview api={townApi} path={previewPath} virtualized={route.virtualized}>{panel}</TownReadPreview>
      : panel;
    return (
      <TownDetailShell key={panelKey} menu={selectedMenu} onBack={closeDetail}>
        {renderContent?.(content, route.virtualized) ?? content}
      </TownDetailShell>
    );
  }

  const list = (
    <View style={styles.container}>
      <ScreenHeader
        title="마을"
        subtitle="생활, 거래, 제작과 특수 시설을 한곳에서 이용하세요."
      />

      <View style={styles.searchField}>
        <Search color={theme.colors.textMuted} size={16} strokeWidth={1.75} />
        <TextInput
          accessibilityLabel="마을 메뉴 검색"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setQuery}
          placeholder="메뉴명 검색"
          placeholderTextColor={theme.colors.textMuted}
          returnKeyType="search"
          style={styles.searchInput}
          value={query}
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityLabel="검색어 지우기"
            accessibilityRole="button"
            onPress={() => setQuery('')}
            style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
          >
            <X color={theme.colors.textMuted} size={16} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>

      <TownCategoryChips
        onSelectCategory={(nextCategoryId) => {
          setCategoryId(nextCategoryId);
          changeDetail(null, false);
        }}
        selectedCategoryId={categoryId}
      />

      <View style={styles.resultHeader}>
        <Text style={styles.resultTitle}>{categoryId === 'all' ? '전체 시설' : '선택한 시설'}</Text>
        <Text style={styles.resultCount}>{visibleMenus.length}개</Text>
      </View>

      <TownMenuGrid
        menus={visibleMenus}
        onSelectMenu={(nextMenuId) => {
          onCaptureListScroll?.();
          changeDetail(nextMenuId, true);
        }}
        onMenuTriggerRef={(nextMenuId, node) => {
          if (node == null) menuTriggerRefs.current.delete(nextMenuId);
          else menuTriggerRefs.current.set(nextMenuId, node);
        }}
        selectedMenuId={menuId}
      />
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
    color: theme.colors.danger,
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
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  searchField: {
    minHeight: theme.control.input,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    paddingHorizontal: theme.spacing.lg,
  },
  searchInput: {
    flex: 1,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    paddingVertical: theme.spacing.sm,
    minHeight: theme.control.input,
    minWidth: theme.control.touch,
  },
  clearButton: {
    width: theme.control.touch,
    height: theme.control.touch,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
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
  pressed: {
    opacity: 0.75,
  },
  detailTitle: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
});
