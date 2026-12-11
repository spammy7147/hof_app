import { CharacterSyncControl, type CharacterSyncControls } from "../features/characters/CharacterSyncScreen";
import {
  useCallback,
  useState,
} from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { BattleResource } from "../features/battle/useBattleResource";
import type { CaptchaPassResource } from "../features/captcha/useCaptchaPassMaintenance";
import { BottomTabBar } from "../components/BottomTabBar";
import { FixedBottomActionHost } from "../components/FixedBottomAction";
import { CharacterDetail } from "../components/CharacterDetail";
import { CharacterList } from "../components/CharacterList";
import { PartyPresetList } from "../components/PartyPresetList";
import { PrimaryButton } from "../components/PrimaryButton";
import {
  DEFAULT_MAIN_TAB_ID,
  MainRouteId,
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
import { BattleTabScreen } from "./BattleTabScreen";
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
  const consumePendingBattleTarget = useCallback(
    () => setPendingBattleTarget(null),
    [],
  );
  const [characterSubTabId, setCharacterSubTabId] =
    useState<CharacterSubTabId>("characters");
  const [characterTabVisited, setCharacterTabVisited] = useState(false);
  const selectedCharacter = characterHub.selectedCharacter;
  const [automationEditorOpen, setAutomationEditorOpen] = useState(false);
  const [dataLogOpen, setDataLogOpen] = useState(false);
  const [townDetailOpen, setTownDetailOpen] = useState(false);
  const isCharacterDetailOpen =
    activeTabId === "characters" && selectedCharacter != null;
  const townDetailFullScreen = activeTabId === "town" && townDetailOpen;
  const showBottomTabs =
    activeTabId !== "settings" &&
    !automationEditorOpen &&
    !dataLogOpen &&
    !townDetailFullScreen &&
    !isCharacterDetailOpen;

  const tabArgs: RenderActiveTabArgs = {
    activeTabId,
    characterTabActive: activeTabId === "characters",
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
      setActiveTabId("battle");
    },
    onAutomationEditorModeChange: setAutomationEditorOpen,
    onDataLogModeChange: setDataLogOpen,
    onTownDetailOpenChange: setTownDetailOpen,
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.safeArea}>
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
              style={styles.passWarning}
            >
              <Text style={styles.passWarningText}>{passMaintenance.warning}</Text>
              {passMaintenance.manualAvailable ? <Text style={styles.passWarningAction}>직접 인증</Text> : null}
            </Pressable>
          ) : null}
          {activeTabId !== "characters" && renderActiveTab(tabArgs)}
          {characterTabVisited && <View style={activeTabId === "characters" ? styles.persistentTab : styles.hidden}
            accessibilityElementsHidden={activeTabId !== "characters"}
            importantForAccessibility={activeTabId === "characters" ? "auto" : "no-hide-descendants"}>
            <FixedBottomActionHost>
              {renderActiveTab({ ...tabArgs, activeTabId: "characters" })}
            </FixedBottomActionHost>
          </View>}
        </FixedBottomActionHost>
      </View>

      <View aria-live="polite">
        {manualActionPending ? (
          <View accessible role="progressbar" aria-label="요청 처리 중" style={styles.manualActionStatus}>
            <ActivityIndicator aria-hidden color={theme.colors.accentGreen} size="small" />
            <Text style={styles.manualActionText}>요청 처리 중</Text>
          </View>
        ) : null}
      </View>

      {showBottomTabs ? (
        <BottomTabBar activeTabId={activeTabId} onChangeTab={(tab) => {
          const navigate = () => {
            if (tab === "characters") setCharacterTabVisited(true);
            setActiveTabId(tab);
          };
          if (activeTabId === "home" && tab !== "home") confirmPresetNavigation(automationController.presetEditor, navigate);
          else navigate();
        }} />
      ) : null}
    </SafeAreaView>
  );
}

type RenderActiveTabArgs = CharacterSyncControls & {
  activeTabId: MainRouteId;
  characterTabActive: boolean;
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
  onTownDetailOpenChange: (open: boolean) => void;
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
  characterTabActive,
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
          townApi={townApi}
        />
      );
    case "battle":
      return (
        <BattleTabScreen
          battle={battle}
          authenticated={authenticated}
          characters={characters}
          partyPresetCatalog={partyPresetCatalog}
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
                <View style={styles.sectionHeader}>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.sectionTitle}>캐릭터</Text>
                  <View style={styles.sectionActions}>
                    <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.sectionMeta}>{characters.length}명</Text>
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
                </View>
                <View style={styles.characterSubTabs}>
                  <CharacterSubTabButton
                    active={characterSubTabId === "characters"}
                    label="캐릭터창"
                    onPress={() => setCharacterSubTabId("characters")}
                  />
                  <CharacterSubTabButton
                    active={characterSubTabId === "presets"}
                    label="프리셋"
                    onPress={() => setCharacterSubTabId("presets")}
                  />
                </View>
                {characterSubTabId === "characters" ? (
                  <CharacterList
                    characterHub={characterHub}
                    active={characterTabActive && !selectedCharacter}
                  />
                ) : (
                  <PartyPresetList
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
              <CharacterDetail characterHub={characterHub} active={characterTabActive} />
            </View>
          )}
        </>
      );
    case "town":
      return (
        <TownTabScrollContainer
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
          authenticated={authenticated}
          battle={battle}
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
 * 캐릭터 탭 내부의 캐릭터창/프리셋 하위 탭 버튼이다.
 */
function CharacterSubTabButton({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.characterSubTabButton,
        active && styles.activeCharacterSubTabButton,
        pressed && styles.characterSubTabButtonPressed,
      ]}
    >
      <Text
        style={[
          styles.characterSubTabText,
          active && styles.activeCharacterSubTabText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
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
      {shouldShowNotice ? <Text style={styles.notice}>{notice}</Text> : null}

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
  content: {
    flex: 1,
  },
  fullScreenContent: {
    backgroundColor: theme.colors.background,
  },
  manualActionStatus: {
    alignItems: "center",
    backgroundColor: theme.colors.header,
    borderTopColor: theme.colors.border,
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
  notice: {
    color: theme.colors.text,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.accentAmber,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
  },
  passWarning: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.accentAmber,
    borderRadius: theme.radius.sm,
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
  passWarningText: {
    color: theme.colors.text,
    flex: 1,
    fontSize: theme.fontSize.body,
    fontWeight: "700",
    lineHeight: theme.lineHeight.caption,
  },
  passWarningAction: {
    color: theme.colors.accentAmber,
    fontSize: theme.fontSize.body,
    fontWeight: "900",
  },
  authPanel: {
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
  },
  authText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
  },
  sectionHeader: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.md,
  },
  sectionActions: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: theme.spacing.sm,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    fontWeight: "900",
    lineHeight: theme.lineHeight.title,
  },
  sectionMeta: {
    color: theme.colors.accentGreen,
    fontSize: theme.fontSize.body,
    fontWeight: "900",
  },
  characterSubTabs: {
    flexDirection: "row",
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.header,
    padding: theme.spacing.xs,
  },
  characterSubTabButton: {
    minHeight: theme.control.touch,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.sm,
    minWidth: theme.control.touch,
  },
  activeCharacterSubTabButton: {
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceAlt,
  },
  characterSubTabButtonPressed: {
    opacity: 0.82,
  },
  characterSubTabText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    fontWeight: "900",
  },
  activeCharacterSubTabText: {
    color: theme.colors.accentAmber,
  },
  settingsPanel: {
    gap: theme.spacing.lg,
  },
});
