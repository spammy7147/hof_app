import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LoginScreen } from "./screens/LoginScreen";
import { MainScreen } from "./screens/MainScreen";
import { AppProviders } from "./components/AppProviders";
import { CaptchaChallengeModal } from "./components/CaptchaChallengeModal";
import { PrimaryButton } from "./components/PrimaryButton";
import { BackendApiClient } from "./services/backendApi";
import { getAppBackendApiClient } from "./services/appRuntime";
import { useCharacterSync } from "./features/characters/useCharacterSync";
import { useCaptchaGate } from "./features/captcha/useCaptchaGate";
import { useBattleResource } from "./features/battle/useBattleResource";
import { useCaptchaPassMaintenance } from "./features/captcha/useCaptchaPassMaintenance";
import { useAndroidPushRegistration } from "./features/push/useAndroidPushRegistration";
import { RequiredUpdateGate } from "./features/update/RequiredUpdateGate";
import { mergeObservedHofStatus } from "./domain/hofStatus";
import { UnifiedAutomationController } from "./domain/unifiedAutomationController";
import { AutomationPresetEditor } from "./domain/automationPresetEditor";
import { toUserFacingErrorMessage } from "./domain/userFacingErrors";
import type {
  HofStatusResponse,
  HofObservedStatusResponse,
} from "./types/api";
import { theme } from "./styles/theme";
import { createTownApi } from "./features/town/api/townApi";
import { loadPartyPresetPatterns } from "./features/partyPresets/loadPartyPresetPatterns";
import { usePartyPresetCatalog } from "./features/partyPresets/usePartyPresetCatalog";
import { useCharacterManagementHub } from "./features/characters/useCharacterManagementHub";
import { useAppSessionLifecycle } from "./features/auth/useAppSessionLifecycle";
import {
  useAuthenticatedBootstrap,
  type BootstrapResource,
} from "./features/auth/useAuthenticatedBootstrap";
import { useAppVisibility } from "./hooks/useAppVisibility";

type AppSession = {
  loggedIn: boolean;
  generation: number;
};

/**
 * 앱 전체의 최상위 컴포넌트다.
 *
 * 로그인, Refresh Token 세션 복원, 상태바 데이터, 캐릭터 SSE 동기화,
 * 전투 중 캡차 모달 같은 전역 흐름을 여기에서 조립한다.
 */
export default function App() {
  const api = getAppBackendApiClient();
  return (
    <AppProviders style={styles.container}>
      <RequiredUpdateGate api={api}>
        <AppContent api={api} />
      </RequiredUpdateGate>
    </AppProviders>
  );
}

function AppContent({ api }: { api: BackendApiClient }) {
  const sessionLifecycle = useAppSessionLifecycle(api);
  const state = sessionLifecycle.state;
  const activeGeneration = state.kind === "AUTHENTICATED"
    ? state.generation
    : state.kind === "RECOVERY_WAITING"
      ? state.generation
      : null;

  let content: ReactNode;
  if (activeGeneration != null) {
    content = (
      <AuthenticatedApp
        api={api}
        generation={activeGeneration}
        key={activeGeneration}
        onAccountSwitch={sessionLifecycle.endForAccountSwitch}
        onLogout={sessionLifecycle.logout}
        sessionRecovering={state.kind === "RECOVERY_WAITING"}
      />
    );
  } else if (state.kind === "UNAUTHENTICATED" || state.kind === "AUTHENTICATING") {
    content = (
      <LoginScreen
        errorMessage={state.kind === "UNAUTHENTICATED" && state.errorMessage
          ? toUserFacingErrorMessage(state.errorMessage)
          : null}
        isSubmitting={state.kind === "AUTHENTICATING"}
        onSubmit={sessionLifecycle.login}
      />
    );
  } else {
    content = (
      <View style={styles.bootContainer}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text style={styles.bootText}>
          {state.kind === "ENDING" ? "로그인 정리 중" : "로그인 상태 확인 중"}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {content}
      {state.kind === "RECOVERY_WAITING" ? (
        <SessionRecoveryOverlay
          errorMessage={toUserFacingErrorMessage(state.errorMessage)}
          isLogoutCompletion={state.generation == null && state.pendingLogout === true}
          onRetry={sessionLifecycle.retryRecovery}
          retryDelaySeconds={state.retryDelaySeconds}
        />
      ) : null}
      {activeGeneration == null ? <StatusBar style="light" /> : null}
    </View>
  );
}

function SessionRecoveryOverlay({
  errorMessage,
  isLogoutCompletion = false,
  retryDelaySeconds,
  onRetry,
}: {
  errorMessage: string;
  isLogoutCompletion?: boolean;
  retryDelaySeconds: number;
  onRetry: () => Promise<void>;
}) {
  const title = isLogoutCompletion ? "로그아웃 마무리 중" : "로그인 상태 복구 중";
  const retryCopy = isLogoutCompletion
    ? `${retryDelaySeconds}초 뒤 로그아웃을 다시 마무리합니다.`
    : `${retryDelaySeconds}초 뒤 다시 확인합니다.`;
  return (
    <View
      accessibilityLabel={title}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={styles.sessionRecoveryOverlay}
    >
      <View style={styles.sessionRecoveryCard}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text style={styles.sessionRecoveryTitle}>{title}</Text>
        <Text style={styles.sessionRecoveryMessage}>
          {errorMessage}{"\n"}
          {retryCopy}
        </Text>
        <PrimaryButton
          label="지금 다시 시도"
          onPress={() => { void onRetry(); }}
          size="compact"
          style={styles.sessionRecoveryButton}
        />
      </View>
    </View>
  );
}

type AuthenticatedAppProps = {
  api: BackendApiClient;
  generation: number;
  sessionRecovering: boolean;
  onLogout: () => Promise<void>;
  onAccountSwitch: () => Promise<void>;
};

function AuthenticatedApp({
  api,
  generation,
  sessionRecovering,
  onLogout,
  onAccountSwitch,
}: AuthenticatedAppProps) {
  const appVisible = useAppVisibility();
  const backgroundPollingPaused = !appVisible || sessionRecovering;
  const activeGeneration = useRef(false);
  useLayoutEffect(() => {
    activeGeneration.current = true;
    return () => { activeGeneration.current = false; };
  }, []);
  const assertActiveGeneration = useCallback(() => {
    if (!activeGeneration.current) throw new Error("로그인 계정이 변경되었습니다.");
  }, []);
  const townApi = useMemo(() => createTownApi(api), [api]);
  useLayoutEffect(() => { townApi.activate(); return () => townApi.dispose(); }, [townApi]);
  const automationController = useMemo(
    () => {
      const controller = new UnifiedAutomationController({
        fetch: () => api.fetchUnifiedAutomation(),
        create: (request) => api.createAutomationEntry(request),
        delete: (entryId, settingsRevision) => api.deleteAutomationEntry(entryId, settingsRevision),
        reorder: (entryIds) => api.reorderAutomationEntries(entryIds),
        moveMap: (targetEntryId, request) => api.moveMapBetweenGroups(targetEntryId, request),
        updateQuest: (request) => api.updateQuestAutomation(request),
        updateColosseum: (request) => api.updateColosseumAutomation(request),
        updateHomeQuest: (request) => api.updateHomeQuestAutomation(request),
        updateBattle: (request) => api.updateBattleMapAutomation(request),
        updateAdventure: (request) => api.updateAdventureMapAutomation(request),
        updateBattleGroup: (entryId, request) => api.updateBattleMapGroup(entryId, request),
        updateAdventureGroup: (entryId, request) => api.updateAdventureMapGroup(entryId, request),
        updateFishing: (request) => api.updateFishingAutomation(request),
        updateUnion: (request) => api.updateUnionAutomation(request),
        updateRaid: (request) => api.updateRaidAutomation(request),
        fetchHistory: (cursor) => api.fetchAutomationHistory(cursor),
        fetchConvergence: () => api.fetchAutomationConvergence(),
        allowFreshDecision: (attemptId) => api.allowFreshAutomationDecision(attemptId),
        allowLocalFreshDecision: (actionId) => api.allowFreshLocalAutomationDecision(actionId),
        fetchQuests: () => api.fetchQuests(),
        changeState: (action) => api.changeUnifiedAutomationState(action),
      });

      controller.presetEditor = new AutomationPresetEditor({
        fetchCurrent: () => api.fetchUnifiedAutomation(), list: () => api.fetchAutomationPresets(),
        get: (id) => api.fetchAutomationPreset(id), getApplied: () => api.fetchAppliedAutomationPreset(),
        save: (request, id) => api.saveAutomationPreset(request, id), remove: (id) => api.deleteAutomationPreset(id),
        apply: (id, revision) => api.applyAutomationPreset(id, revision), fetchQuests: () => api.fetchQuests(),
        onApplied: () => controller.load(),
      });
      return controller;
    },
    [api],
  );
  const session = useMemo<AppSession | null>(
    () => ({ loggedIn: true, generation }),
    [generation],
  );
  const partyPresetCatalog = usePartyPresetCatalog(
    api,
    session?.loggedIn === true ? session : null,
  );
  const [status, setStatus] = useState<HofStatusResponse | null>(null);
  const latestStatusObservation = useRef<HofObservedStatusResponse | null>(null);
  const [manualActionPending, setManualActionPending] = useState(false);
  const describeError = useCallback(
    (error: unknown): string => toUserFacingErrorMessage(error),
    [],
  );
  const passMaintenance = useCaptchaPassMaintenance({
    api,
    authenticated: session?.loggedIn === true,
    paused: backgroundPollingPaused,
    describeError,
  });

  useEffect(
    () => api.subscribeManualActionState(setManualActionPending),
    [api],
  );

  const beginCharacterPatternEdit = useCallback(
    () => automationController.changeState("pause"),
    [automationController],
  );
  const reloadRelatedPartyPresets = useCallback(
    () => partyPresetCatalog.actions.refresh(),
    [partyPresetCatalog.actions],
  );
  const {
    resource: characterHub,
    observations: characterObservations,
  } = useCharacterManagementHub(
    api,
    session?.loggedIn === true ? session : null,
    {
      reloadRelatedPresets: reloadRelatedPartyPresets,
      beginPatternEdit: beginCharacterPatternEdit,
    },
  );
  const {
    characterSyncLabel,
    characterSyncJob,
    characterSyncError,
    characterRosterResult,
    characterRosterError,
    checkCharacterSync,
    syncCharacterRoster,
    startCharacterFullSync,
    startCharacterDeepSync,
    stopCharacterSync,
    resumeCharacterSync,
    loadSavedCharacters,
    onHomeStatusReady,
    resetCharacterSync,
  } = useCharacterSync({
    api,
    describeError,
    observations: characterObservations,
  });
  const {
    visible: captchaModalVisible,
    blockingSource: captchaModalBlockingSource,
    captcha: currentCaptcha,
    message: captchaMessage,
    errorMessage: captchaErrorMessage,
    isLoading: isCaptchaLoading,
    isSubmitting: isCaptchaSubmitting,
    isAutoSolving: isCaptchaAutoSolving,
    open: openCaptchaModal,
    close: closeCaptchaModal,
    submitAnswer: submitGlobalCaptchaAnswer,
    retryAutomatic: retryGlobalCaptchaAutomatically,
    waitForResolution: waitForCaptchaResolution,
    reset: resetCaptchaGate,
  } = useCaptchaGate({
    authenticated: session?.loggedIn === true,
    api,
    describeError,
  });
  const waitForBattleCaptcha = useCallback(() => waitForCaptchaResolution("battle"), [waitForCaptchaResolution]);
  const waitForTownCaptcha = useCallback(() => waitForCaptchaResolution("town"), [waitForCaptchaResolution]);
  const battle = useBattleResource({
    api, describeError, assertActiveGeneration, waitForCaptchaResolution: waitForBattleCaptcha,
  });
  useEffect(() => townApi.subscribeMutations(battle.invalidateDisplays), [townApi, battle.invalidateDisplays]);
  const captchaImageSource = currentCaptcha?.imageUrl
    ? api.getAuthenticatedImageSource(currentCaptcha.imageUrl)
    : null;

  /** 설정 화면에서 pending 캡차를 직접 확인할 때 blocking 없이 모달을 연다. */
  const handleOpenCaptchaModal = useCallback(() => {
    void openCaptchaModal();
  }, [openCaptchaModal]);
  const pushRegistrationMessage = useAndroidPushRegistration({
    api,
    authenticated: session?.loggedIn === true,
    onOpenCaptcha: handleOpenCaptchaModal,
  });
  /**
   * HOF 홈 상태를 다시 읽어 상단 상태바의 Time/Funds/Work/Auction을 갱신한다.
   */
  const refreshStatus = useCallback(async () => {
    const nextStatus = await api.fetchStatus();
    if (activeGeneration.current) {
      setStatus(mergeObservedHofStatus(nextStatus, latestStatusObservation.current));
    }
    return nextStatus;
  }, [api]);

  const handleStatusObserved = useCallback(
    (observed: HofObservedStatusResponse) => {
      if (!activeGeneration.current) return;
      const observedAt = Date.parse(observed.observedAt);
      const previous = latestStatusObservation.current;
      if (Number.isNaN(observedAt) || (previous && observedAt <= Date.parse(previous.observedAt))) return;
      // 전체 상태가 아직 없어도 이 로그인 세대의 최신 관측 하나는 보존한다.
      latestStatusObservation.current = observed;
      setStatus((current) => mergeObservedHofStatus(current, observed));
    },
    [],
  );

  useEffect(
    () => api.subscribeHofStatus?.(handleStatusObserved),
    [api, handleStatusObserved],
  );

  const bootstrap = useAuthenticatedBootstrap({
    generation,
    loadStatus: refreshStatus,
    loadCharacters: loadSavedCharacters,
    onHomeStatusReady: async (nextStatus) => {
      if (activeGeneration.current) await onHomeStatusReady(nextStatus);
    },
    describeError,
  });

  const resetAuthenticatedResources = useCallback((reason: string) => {
    activeGeneration.current = false;
    automationController.reset();
    resetCaptchaGate(new Error(reason));
    resetCharacterSync();
  }, [automationController, resetCaptchaGate, resetCharacterSync]);

  /** 로컬 로그인 세대 resource를 먼저 닫고 server token family 폐기를 마무리한다. */
  const handleLogout = useCallback(async () => {
    resetAuthenticatedResources("로그아웃되었습니다.");
    await onLogout();
  }, [onLogout, resetAuthenticatedResources]);

  /** 계정 전환은 이전 로그인 세대를 끝낸 뒤 비인증 로그인 화면으로 이동한다. */
  const handleAccountSwitch = useCallback(async () => {
    resetAuthenticatedResources("계정 전환을 시작했습니다.");
    await onAccountSwitch();
  }, [onAccountSwitch, resetAuthenticatedResources]);

  const content = (
    <MainScreen
        session={session}
        status={status}
        manualActionPending={manualActionPending}
        battle={battle}
        characterHub={characterHub}
        characterSyncLabel={characterSyncLabel}
        characterSyncJob={characterSyncJob}
        characterSyncError={characterSyncError}
        characterRosterResult={characterRosterResult}
        characterRosterError={characterRosterError}
        onCheckCharacterSync={checkCharacterSync}
        onSyncCharacterRoster={syncCharacterRoster}
        onStartCharacterFullSync={startCharacterFullSync}
        onStartCharacterDeepSync={startCharacterDeepSync}
        onStopCharacterSync={stopCharacterSync}
        onResumeCharacterSync={resumeCharacterSync}
        notice={pushRegistrationMessage}
        onLoadPresetPatterns={(preset, characters) => loadPartyPresetPatterns(api, preset, characters)}
        onOpenCaptcha={handleOpenCaptchaModal}
        onStatusObserved={handleStatusObserved}
        automationController={automationController}
        partyPresetCatalog={partyPresetCatalog}
        onLogout={handleLogout}
        onOpenLogin={handleAccountSwitch}
        townApi={townApi}
        resolveCaptcha={waitForTownCaptcha}
        passMaintenance={passMaintenance}
        pollingPaused={backgroundPollingPaused}
    />
  );

  return (
    <View style={styles.container}>
      {content}
      {bootstrap.status.kind === "error" || bootstrap.characters.kind === "error" ? (
        <AuthenticatedBootstrapRecovery
          characters={bootstrap.characters}
          onRetryCharacters={bootstrap.retryCharacters}
          onRetryStatus={bootstrap.retryStatus}
          status={bootstrap.status}
        />
      ) : null}
      <CaptchaChallengeModal
        visible={captchaModalVisible}
        captcha={currentCaptcha}
        imageSource={captchaImageSource}
        isLoading={isCaptchaLoading}
        isSubmitting={isCaptchaSubmitting}
        isAutoSolving={isCaptchaAutoSolving}
        message={captchaMessage}
        errorMessage={captchaErrorMessage}
        blockingSource={captchaModalBlockingSource}
        onRefresh={() => {
          void openCaptchaModal();
        }}
        onAutoRetry={() => {
          void retryGlobalCaptchaAutomatically();
        }}
        onSubmit={submitGlobalCaptchaAnswer}
        onRequestClose={closeCaptchaModal}
      />
      <StatusBar style="light" />
    </View>
  );
}

function AuthenticatedBootstrapRecovery({
  status,
  characters,
  onRetryStatus,
  onRetryCharacters,
}: {
  status: BootstrapResource<{ characterSyncRequired: boolean }>;
  characters: BootstrapResource<true>;
  onRetryStatus: () => Promise<void>;
  onRetryCharacters: () => Promise<void>;
}) {
  const { top } = useSafeAreaInsets();
  return (
    <View accessibilityRole="alert" style={[styles.bootstrapRecovery, { top: top + theme.spacing.md }]}>
      <Text style={styles.bootstrapRecoveryTitle}>일부 정보를 준비하지 못했습니다.</Text>
      {status.kind === "error" ? (
        <View style={styles.bootstrapRecoveryRow}>
          <Text style={styles.bootstrapRecoveryMessage}>상태 · {status.errorMessage}</Text>
          <PrimaryButton label="다시 시도" accessibilityLabel="상태 다시 시도"
            onPress={() => { void onRetryStatus(); }} size="compact" variant="secondary" />
        </View>
      ) : null}
      {characters.kind === "error" ? (
        <View style={styles.bootstrapRecoveryRow}>
          <Text style={styles.bootstrapRecoveryMessage}>캐릭터 · {characters.errorMessage}</Text>
          <PrimaryButton label="다시 시도" accessibilityLabel="캐릭터 다시 시도"
            onPress={() => { void onRetryCharacters(); }} size="compact" variant="secondary" />
        </View>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  bootContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.sm,
  },
  bootText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  bootstrapRecovery: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    gap: theme.spacing.xs,
    left: theme.spacing.md,
    padding: theme.spacing.md,
    position: "absolute",
    right: theme.spacing.md,
    zIndex: 10,
  },
  bootstrapRecoveryTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  bootstrapRecoveryRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: theme.spacing.sm,
    justifyContent: "space-between",
  },
  bootstrapRecoveryMessage: {
    color: theme.colors.textMuted,
    flex: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  sessionRecoveryOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    backgroundColor: theme.colors.overlay,
    justifyContent: "center",
    padding: theme.spacing.xl,
  },
  sessionRecoveryCard: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    gap: theme.spacing.sm,
    maxWidth: 420,
    padding: theme.spacing.xl,
    width: "100%",
  },
  sessionRecoveryTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  sessionRecoveryMessage: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  sessionRecoveryButton: {
    marginTop: theme.spacing.sm,
  },
});
