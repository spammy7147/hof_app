import { AlertTriangle, Info } from "lucide-react-native";
import { CharacterSyncControl, type CharacterSyncControls } from "../features/characters/CharacterSyncScreen";
import {
  Activity,
  useCallback,
  useEffect,
  useState,
} from "react";
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { BattleResource } from "../features/battle/useBattleResource";
import type { CaptchaPassResource } from "../features/captcha/useCaptchaPassMaintenance";
import { BottomTabBar } from "../components/BottomTabBar";
import { FixedBottomActionHost } from "../components/FixedBottomAction";
import { CharacterDetail } from "../components/CharacterDetail";
import { CharacterList } from "../components/CharacterList";
import { PartyPresetList } from "../components/PartyPresetList";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import {
  SegmentedControl,
  type SegmentedControlOption,
} from "../components/SegmentedControl";
import {
  DEFAULT_MAIN_TAB_ID,
  MainRouteId,
  type MainTabId,
} from "../domain/mainTabs";
import type { PartyPresetCatalogResource } from "../domain/partyPresetCatalogModule";
import type { CharacterManagementHubResource } from "../domain/characterManagementHubModule";
import type { UnifiedAutomationController } from "../domain/unifiedAutomationController";
import { theme } from "../styles/theme";
import type {
  FishingBattleTarget,
  HofObservedStatusResponse,
  HofStatusResponse,
  PartyPresetResponse,
  HofCharacter,
} from "../types/api";
import { BattleTabScreen, type RecentManualBattle } from "./BattleTabScreen";
import { DataTabScreen } from "./DataTabScreen";
import { HomeTabScreen } from "./HomeTabScreen";
import { confirmPresetNavigation } from "../features/automation/confirmPresetNavigation";
import { SettingsTabScreen } from "./SettingsTabScreen";
import { TownTabScrollContainer } from "./TownTabScrollContainer";
import type { TownApi } from "../features/town/api/townApi";

type MainSession = {
  loggedIn: boolean;
};

type CharacterSubTabId = "characters" | "presets";
const PERSISTENT_TABS = ["battle", "characters", "town", "data"] as const;

const CHARACTER_SUB_TAB_OPTIONS: ReadonlyArray<SegmentedControlOption<CharacterSubTabId>> = [
  { value: "characters", label: "캐릭터창" },
  { value: "presets", label: "프리셋" },
];

type MainScreenProps = CharacterSyncControls & {
  session: MainSession | null;
  status: HofStatusResponse | null;
  manualActionPending: boolean;
  battle: BattleResource;
  characterHub: CharacterManagementHubResource;
  notice: string | null;
  onLoadPresetPatterns?: (preset: PartyPresetResponse, characters: HofCharacter[]) => Promise<string>;
  onOpenCaptcha: () => void;
  onStatusObserved?: (status: HofObservedStatusResponse) => void;
  automationController: UnifiedAutomationController;
  partyPresetCatalog: PartyPresetCatalogResource;
  onLogout: () => void;
  onOpenLogin: () => void;
  townApi?: TownApi;
  resolveCaptcha?: () => Promise<void>;
  passMaintenance?: CaptchaPassResource;
  pollingPaused?: boolean;
};

/**
 * 로그인 이후의 메인 화면이다.
 *
 * 상단 상태바, 현재 탭 화면, 하단 탭 바를 조립하고 각 탭에 필요한 callback을 전달한다.
 */
export function MainScreen({
  session,
  status,
  manualActionPending,
  battle,
  characterHub,
  characterSyncLabel,
  characterSyncJob,
  characterSyncError,
  characterRosterResult,
  characterRosterError,
  onCheckCharacterSync,
  onSyncCharacterRoster,
  onStartCharacterFullSync,
  onStartCharacterDeepSync,
  onStopCharacterSync,
  onResumeCharacterSync,
  notice,
  onLoadPresetPatterns,
  onOpenCaptcha,
  onStatusObserved,
  automationController,
  partyPresetCatalog,
  onLogout,
  onOpenLogin,
  townApi,
  resolveCaptcha,
  passMaintenance,
  pollingPaused = false,
}: MainScreenProps) {
  const [activeTabId, setActiveTabId] =
    useState<MainRouteId>(DEFAULT_MAIN_TAB_ID);
  const [pendingBattleTarget, setPendingBattleTarget] =
    useState<FishingBattleTarget | null>(null);
  const [recentBattles, setRecentBattles] = useState<RecentManualBattle[]>([]);
  const recordBattle = useCallback((battle: RecentManualBattle) => {
    setRecentBattles((current) => [
      battle,
      ...current.filter((recent) => recent.categoryId !== battle.categoryId || recent.mapCode !== battle.mapCode),
    ].slice(0, 3));
  }, []);
  const consumePendingBattleTarget = useCallback(
    () => setPendingBattleTarget(null),
    [],
  );
  const [characterSubTabId, setCharacterSubTabId] =
    useState<CharacterSubTabId>("characters");
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<MainTabId>>(() => new Set());
  const selectedCharacter = characterHub.selectedCharacter;
  const [automationEditorOpen, setAutomationEditorOpen] = useState(false);
  const [dataLogOpen, setDataLogOpen] = useState(false);
  const [dataBattleLogsOpen, setDataBattleLogsOpen] = useState(false);
  const [homeBattleLogsOpen, setHomeBattleLogsOpen] = useState(false);
  const [townDetailOpen, setTownDetailOpen] = useState(false);
  const isCharacterDetailOpen =
    activeTabId === "characters" && selectedCharacter != null;
  const townDetailFullScreen = activeTabId === "town" && townDetailOpen;
  const showBottomTabs =
    activeTabId !== "settings" &&
    !automationEditorOpen &&
    !(activeTabId === "data" && (dataLogOpen || homeBattleLogsOpen)) &&
    !townDetailFullScreen &&
    !isCharacterDetailOpen;

  const activateTab = useCallback((tab: MainTabId) => {
    setVisitedTabs((current) => current.has(tab) ? current : new Set([...current, tab]));
    setActiveTabId(tab);
  }, []);

  const changeBattleLogsOpen = useCallback((open: boolean) => {
    if (!open && homeBattleLogsOpen) {
      setHomeBattleLogsOpen(false);
      activateTab("home");
      return;
    }
    setDataBattleLogsOpen(open);
  }, [activateTab, homeBattleLogsOpen]);

  const navigateToTab = useCallback((tab: MainTabId) => {
    const navigate = () => activateTab(tab);
    if (activeTabId === "home" && tab !== "home") {
      confirmPresetNavigation(automationController.presetEditor, navigate);
    } else {
      navigate();
    }
  }, [activateTab, activeTabId, automationController.presetEditor]);

  useEffect(() => {
    if (activeTabId !== "settings") return undefined;
    const subscription = BackHandler?.addEventListener("hardwareBackPress", () => {
      setActiveTabId("home");
      return true;
    });
    return () => subscription?.remove();
  }, [activeTabId]);

  const tabArgs: RenderActiveTabArgs = {
    activeTabId,
    tabIsActive: true,
    status,
    authenticated: session?.loggedIn === true,
    battle,
    characterSyncLabel,
    characterSyncJob,
    characterSyncError,
    characterRosterResult,
    characterRosterError,
    onCheckCharacterSync,
    onSyncCharacterRoster,
    onStartCharacterFullSync,
    onStartCharacterDeepSync,
    onStopCharacterSync,
    onResumeCharacterSync,
    onLoadPresetPatterns,
    onOpenCaptcha,
    onOpenAppSettings: () => setActiveTabId("settings"),
    onCloseAppSettings: () => setActiveTabId("home"),
    onStatusObserved,
    automationController,
    partyPresetCatalog,
    characterHub,
    onLogout,
    characterSubTabId,
    setCharacterSubTabId,
    townApi,
    resolveCaptcha,
    pendingBattleTarget,
    consumePendingBattleTarget,
    passMaintenance,
    pollingPaused,
    onOpenFishingBattle: (target) => {
      setPendingBattleTarget(target);
      activateTab("battle");
    },
    onAutomationEditorModeChange: setAutomationEditorOpen,
    onDataLogModeChange: setDataLogOpen,
    battleLogsOpen: homeBattleLogsOpen || dataBattleLogsOpen,
    onBattleLogsOpenChange: changeBattleLogsOpen,
    onOpenBattleLogs: () => confirmPresetNavigation(automationController.presetEditor, () => {
      setHomeBattleLogsOpen(true);
      activateTab("data");
    }),
    recentBattles,
    onBattleCompleted: recordBattle,
    onOpenManualBattle: () => confirmPresetNavigation(automationController.presetEditor, () => {
      setPendingBattleTarget(recentBattles[0] ?? null);
      activateTab("battle");
    }),
    onTownDetailOpenChange: setTownDetailOpen,
  };

  const insets = useSafeAreaInsets();
  const topChromeMatchesHeader =
    (activeTabId === "home" && !automationEditorOpen) ||
    activeTabId === "settings" ||
    isCharacterDetailOpen;

  return (
    <View style={[styles.safeArea, !showBottomTabs && { paddingBottom: insets.bottom }]}>
      <View
        style={[
          styles.topInset,
          { height: insets.top },
          topChromeMatchesHeader && styles.topInsetHeader,
        ]}
      />
      <View
        accessibilityLabel={
          townDetailFullScreen
            ? "마을 상세 전체 화면"
            : isCharacterDetailOpen
              ? "캐릭터 상세 전체 화면"
              : undefined
        }
        style={[
          styles.content,
          (townDetailFullScreen || isCharacterDetailOpen) &&
            styles.fullScreenContent,
        ]}
      >
        <FixedBottomActionHost>
          {renderSystemMessage(session, notice, onOpenLogin)}
          {passMaintenance?.warning ? (
            <Pressable
              accessibilityRole={passMaintenance.manualAvailable ? "button" : "alert"}
              disabled={!passMaintenance.manualAvailable}
              onPress={passMaintenance.manualAvailable ? onOpenCaptcha : undefined}
              style={({ pressed }) => [
                styles.passWarning,
                pressed && passMaintenance.manualAvailable && styles.passWarningPressed,
              ]}
            >
              <AlertTriangle color={theme.colors.warning} size={16} strokeWidth={2} />
              <Text style={styles.passWarningText}>{passMaintenance.warning}</Text>
              {passMaintenance.manualAvailable ? <Text style={styles.passWarningAction}>직접 인증</Text> : null}
            </Pressable>
          ) : null}
          {(activeTabId === "home" || activeTabId === "settings") && renderActiveTab(tabArgs)}
          {PERSISTENT_TABS.filter((tab) => visitedTabs.has(tab)).map((tab) => {
            const active = activeTabId === tab;
            const screen = renderActiveTab({ ...tabArgs, activeTabId: tab, tabIsActive: active });
            return (
              <View
                key={tab}
                style={active ? styles.persistentTab : styles.hidden}
                accessibilityElementsHidden={!active}
                importantForAccessibility={active ? "auto" : "no-hide-descendants"}
              >
                <FixedBottomActionHost>
                  {tab === "town" ? (
                    // 마을 상세 화면의 뒤로가기와 구독은 마을 탭에서만 동작한다.
                    <Activity mode={active ? "visible" : "hidden"}>{screen}</Activity>
                  ) : screen}
                </FixedBottomActionHost>
              </View>
            );
          })}
        </FixedBottomActionHost>
      </View>

      <View aria-live="polite">
        {manualActionPending ? (
          <View accessible role="progressbar" aria-label="요청 처리 중" style={styles.manualActionStatus}>
            <ActivityIndicator aria-hidden color={theme.colors.primary} size="small" />
            <Text style={styles.manualActionText}>요청 처리 중</Text>
          </View>
        ) : null}
      </View>

      {showBottomTabs ? (
        <BottomTabBar activeTabId={activeTabId} onChangeTab={navigateToTab} />
      ) : null}
    </View>
  );
}

type RenderActiveTabArgs = CharacterSyncControls & {
  activeTabId: MainRouteId;
  tabIsActive: boolean;
  status: HofStatusResponse | null;
  authenticated: boolean;
  battle: BattleResource;
  onLoadPresetPatterns?: (preset: PartyPresetResponse, characters: HofCharacter[]) => Promise<string>;
  onOpenCaptcha: () => void;
  onOpenAppSettings: () => void;
  onCloseAppSettings: () => void;
  onStatusObserved?: (status: HofObservedStatusResponse) => void;
  automationController: UnifiedAutomationController;
  partyPresetCatalog: PartyPresetCatalogResource;
  characterHub: CharacterManagementHubResource;
  onLogout: () => void;
  characterSubTabId: CharacterSubTabId;
  setCharacterSubTabId: (tabId: CharacterSubTabId) => void;
  onAutomationEditorModeChange: (active: boolean) => void;
  onDataLogModeChange: (active: boolean) => void;
  battleLogsOpen: boolean;
  onBattleLogsOpenChange: (open: boolean) => void;
  onOpenBattleLogs: () => void;
  onTownDetailOpenChange: (open: boolean) => void;
  recentBattles: readonly RecentManualBattle[];
  onBattleCompleted: (battle: RecentManualBattle) => void;
  onOpenManualBattle: () => void;
  townApi?: TownApi;
  resolveCaptcha?: () => Promise<void>;
  onOpenFishingBattle: (target: FishingBattleTarget) => void;
  pendingBattleTarget: FishingBattleTarget | null;
  consumePendingBattleTarget: () => void;
  passMaintenance?: CaptchaPassResource;
  pollingPaused: boolean;
};

/**
 * 현재 선택된 하단 탭에 맞는 실제 화면 컴포넌트를 선택한다.
 *
 * MainScreen이 가진 공통 상태와 API callback을 각 탭이 필요한 형태로 나누어 전달하는 라우터 역할을 한다.
 */
function renderActiveTab({
  activeTabId,
  tabIsActive,
  status,
  authenticated,
  battle,
  characterSyncLabel,
  characterSyncJob,
  characterSyncError,
  characterRosterResult,
  characterRosterError,
  onCheckCharacterSync,
  onSyncCharacterRoster,
  onStartCharacterFullSync,
  onStartCharacterDeepSync,
  onStopCharacterSync,
  onResumeCharacterSync,
  onLoadPresetPatterns,
  onOpenCaptcha,
  onOpenAppSettings,
  onCloseAppSettings,
  onStatusObserved,
  automationController,
  partyPresetCatalog,
  characterHub,
  onLogout,
  characterSubTabId,
  setCharacterSubTabId,
  onAutomationEditorModeChange,
  onTownDetailOpenChange,
  townApi,
  resolveCaptcha,
  onOpenFishingBattle,
  pendingBattleTarget,
  consumePendingBattleTarget,
  onDataLogModeChange,
  battleLogsOpen,
  onBattleLogsOpenChange,
  onOpenBattleLogs,
  recentBattles,
  onBattleCompleted,
  onOpenManualBattle,
  passMaintenance,
  pollingPaused,
}: RenderActiveTabArgs) {
  const selectedCharacter = characterHub.selectedCharacter;
  const characters = characterHub.characters;
  switch (activeTabId) {
    case "home":
      return (
        <HomeTabScreen
          authenticated={authenticated}
          pollingPaused={pollingPaused}
          status={status}
          battle={battle}
          partyPresetCatalog={partyPresetCatalog}
          automationController={automationController}
          onOpenCaptcha={onOpenCaptcha}
          onOpenAppSettings={onOpenAppSettings}
          onStatusObserved={onStatusObserved}
          onDetailModeChange={onAutomationEditorModeChange}
          onOpenBattleLogs={onOpenBattleLogs}
          onOpenManualBattle={onOpenManualBattle}
          recentManualBattleName={recentBattles[0]?.name}
          passMaintenance={passMaintenance}
          townApi={townApi}
        />
      );
    case "battle":
      return (
        <BattleTabScreen
          active={tabIsActive}
          battle={battle}
          authenticated={authenticated}
          characters={characters}
          partyPresetCatalog={partyPresetCatalog}
          recentBattles={recentBattles}
          onBattleCompleted={onBattleCompleted}
          initialTarget={pendingBattleTarget}
          onInitialTargetConsumed={consumePendingBattleTarget}
        />
      );
    case "characters":
      return (
        <>
          <View
            style={selectedCharacter ? styles.hidden : styles.persistentTab}
            accessibilityElementsHidden={selectedCharacter != null}
            importantForAccessibility={selectedCharacter ? "no-hide-descendants" : "auto"}
          >
            <FixedBottomActionHost>
              <View style={styles.tabPanel}>
                <ScreenHeader
                  title="캐릭터"
                  right={(
                    <View style={styles.sectionActions}>
                      <Text numberOfLines={1} style={styles.sectionMeta}>{characters.length}명</Text>
                      <CharacterSyncControl
                        characterHub={characterHub}
                        characterSyncLabel={characterSyncLabel}
                        characterSyncJob={characterSyncJob}
                        characterSyncError={characterSyncError}
                        characterRosterResult={characterRosterResult}
                        characterRosterError={characterRosterError}
                        onCheckCharacterSync={onCheckCharacterSync}
                        onSyncCharacterRoster={onSyncCharacterRoster}
                        onStartCharacterFullSync={onStartCharacterFullSync}
                        onStartCharacterDeepSync={onStartCharacterDeepSync}
                        onStopCharacterSync={onStopCharacterSync}
                        onResumeCharacterSync={onResumeCharacterSync}
                      />
                    </View>
                  )}
                />
                <SegmentedControl
                  itemRole="button"
                  onChange={setCharacterSubTabId}
                  options={CHARACTER_SUB_TAB_OPTIONS}
                  value={characterSubTabId}
                />
                {characterSubTabId === "characters" ? (
                  <CharacterList
                    authenticated={authenticated}
                    characterHub={characterHub}
                    active={tabIsActive && !selectedCharacter}
                    onSyncRoster={onSyncCharacterRoster}
                    syncStatus={characterSyncLabel ?? characterRosterError ?? characterRosterResult}
                    syncBusy={Boolean(characterSyncLabel)
                      || characterSyncJob?.status === "running"
                      || characterSyncJob?.status === "pending"
                      || characterSyncJob?.status === "stopped"
                      || characterHub.deepSync.status === "running"
                      || characterHub.deepSync.recoveryBusy}
                  />
                ) : (
                  <PartyPresetList
                    active={tabIsActive && !selectedCharacter}
                    authenticated={authenticated}
                    characters={characters}
                    partyPresetCatalog={partyPresetCatalog}
                    onLoadPresetPatterns={onLoadPresetPatterns}
                  />
                )}
              </View>
            </FixedBottomActionHost>
          </View>
          {selectedCharacter && (
            <View style={[styles.tabPanel, styles.detailPanel]}>
              <CharacterDetail characterHub={characterHub} active={tabIsActive} />
            </View>
          )}
        </>
      );
    case "town":
      return (
        <TownTabScrollContainer
          funds={status?.funds}
          battle={battle}
          townApi={townApi}
          resolveCaptcha={resolveCaptcha}
          onOpenFishingBattle={onOpenFishingBattle}
          characters={characters}
          partyPresetCatalog={partyPresetCatalog}
          onDetailOpenChange={onTownDetailOpenChange}
        />
      );
    case "data":
      return (
        <DataTabScreen
          active={tabIsActive}
          authenticated={authenticated}
          battle={battle}
          battleLogsOpen={battleLogsOpen}
          onBattleLogsOpenChange={onBattleLogsOpenChange}
          onFullScreenChange={onDataLogModeChange}
        />
      );
    case "settings":
      return (
        <SettingsTabScreen
            authenticated={authenticated}
            onBack={onCloseAppSettings}
            onLogout={onLogout}
            onOpenCaptcha={onOpenCaptcha}
            passMaintenance={passMaintenance}
        />
      );
  }
}

/**
 * 로그인 상태 경고와 전역 안내 메시지를 화면 상단에 표시한다.
 *
 * 메시지가 없고 로그인도 정상이라면 null을 반환해서 빈 영역을 만들지 않는다.
 */
function renderSystemMessage(
  session: MainSession | null,
  notice: string | null,
  onOpenLogin: () => void,
) {
  const shouldShowNotice = notice != null && notice.length > 0;
  const shouldShowAuthPanel = !session?.loggedIn;
  if (!shouldShowNotice && !shouldShowAuthPanel) return null;

  return (
    <View style={styles.systemMessages}>
      {shouldShowNotice ? (
        <View style={styles.noticeBanner}>
          <Info color={theme.colors.warning} size={16} strokeWidth={2} />
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {shouldShowAuthPanel ? (
        <View style={styles.authPanel}>
          <Text style={styles.authText}>
            저장 로그인 확인이 실패하면 로그인 화면에서 다시 시도하세요.
          </Text>
          <PrimaryButton
            label="로그인 화면"
            variant="secondary"
            onPress={onOpenLogin}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  persistentTab: { flex: 1 },
  hidden: { display: "none" },
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  topInset: {
    backgroundColor: theme.colors.background,
  },
  topInsetHeader: {
    backgroundColor: theme.colors.header,
  },
  content: {
    flex: 1,
  },
  fullScreenContent: {
    backgroundColor: theme.colors.background,
  },
  manualActionStatus: {
    alignItems: "center",
    backgroundColor: theme.colors.header,
    borderTopColor: theme.colors.borderSubtle,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: theme.spacing.md,
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.xs,
  },
  manualActionText: {
    color: theme.colors.text,
    flexShrink: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  tabPanel: {
    flex: 1,
    gap: theme.layout.sectionGap,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.sm,
  },
  detailPanel: {
    gap: 0,
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  systemMessages: {
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.warningSoft,
    borderColor: theme.colors.warningBorder,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    padding: theme.spacing.md,
  },
  noticeText: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  passWarning: {
    alignItems: "center",
    backgroundColor: theme.colors.warningSoft,
    borderColor: theme.colors.warningBorder,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    flexDirection: "row",
    gap: theme.spacing.sm,
    justifyContent: "space-between",
    marginHorizontal: theme.spacing.lg,
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  passWarningPressed: {
    opacity: 0.85,
  },
  passWarningText: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.semibold,
    lineHeight: theme.lineHeight.body,
  },
  passWarningAction: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  authPanel: {
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
  },
  authText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  sectionActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: theme.spacing.sm,
  },
  sectionMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
  },
});
