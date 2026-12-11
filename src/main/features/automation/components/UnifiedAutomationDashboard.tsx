import { Fragment, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  AlertTriangle,
  ChevronRight,
  Play,
  Power,
  PowerOff,
} from 'lucide-react-native';

import { PrimaryButton } from '../../../components/PrimaryButton';
import { CardDivider, SectionCard } from '../../../components/SectionCard';
import { formatAdventureDailyRefresh } from '../../../domain/adventureMapAutomation';
import { formatCompactTimestamp } from '../../../domain/compactTime';
import { convergenceActionLabel } from '../../../domain/automationConvergence';
import { AUTOMATION_TYPE_METADATA, automationEntryDisplayName } from '../../../domain/typedAutomation';
import { theme } from '../../../styles/theme';
import { AppAlert } from '../../../platform/AppAlert';
import type {
  AutomationConvergenceStatus,
  TypedAutomationAggregateResponse,
  AutomationType,
  TypedAutomationCurrentActionResponse,
  TypedAutomationEntryResponse,
  UnifiedAutomationAction,
} from '../../../types/api';

type Props = {
  aggregate: TypedAutomationAggregateResponse;
  appliedPresetName: string | null;
  actionSaving: UnifiedAutomationAction | null;
  convergence: AutomationConvergenceStatus | null;
  convergenceUnavailable: boolean;
  hasPresetEditor: boolean;
  onChangeState: (action: UnifiedAutomationAction) => void;
  onOpenSettings: () => void;
  onOpenModule: (entryId: number) => void;
  onOpenCaptcha: () => void;
  onOpenHistory: () => void;
  onOpenBattleLogs: () => void;
  onOpenLoginSettings: () => void;
  onOpenManualBattle: () => void;
  recentManualBattleName?: string;
  nowMs?: number;
};

export function hofRetryMessage(nextAttemptAt: string | null, nowMs = Date.now()): string {
  const retryAtMs = nextAttemptAt == null ? Number.NaN : Date.parse(nextAttemptAt);
  const remainingMs = retryAtMs - nowMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 'HOF 서버 연결이 원활하지 않습니다. 곧 자동으로 다시 시도합니다.';
  }
  const remainingSeconds = Math.ceil(remainingMs / 1_000);
  const delay = remainingSeconds < 60
    ? `${remainingSeconds}초`
    : `${Math.ceil(remainingSeconds / 60)}분`;
  return `HOF 서버 연결이 원활하지 않습니다. ${delay} 후 자동으로 다시 시도합니다.`;
}

function retryDelay(nextAttemptAt: string | null, nowMs = Date.now()): string {
  const retryAtMs = nextAttemptAt == null ? Number.NaN : Date.parse(nextAttemptAt);
  const remainingMs = retryAtMs - nowMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '곧';
  const remainingSeconds = Math.ceil(remainingMs / 1_000);
  return remainingSeconds < 60 ? `${remainingSeconds}초 후` : `${Math.ceil(remainingSeconds / 60)}분 후`;
}

/** 자동화 실행 제어·경고 배너·수동 조작 허브 바로가기·우선순위 목록을 한 화면에 통합해 표시한다. */
export function UnifiedAutomationDashboard({
  aggregate,
  appliedPresetName,
  actionSaving,
  convergence,
  convergenceUnavailable,
  hasPresetEditor,
  onChangeState,
  onOpenSettings,
  onOpenModule,
  onOpenCaptcha,
  onOpenHistory,
  onOpenBattleLogs,
  onOpenLoginSettings,
  onOpenManualBattle,
  recentManualBattleName,
  nowMs,
}: Props) {
  const [warningsExpanded, setWarningsExpanded] = useState(false);
  const [preparationExpanded, setPreparationExpanded] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const { runtime } = aggregate;
  const current = runtime.currentAction;
  const running = runtime.lifecycle === 'RUNNING' || runtime.lifecycle === 'DRAINING';
  const paused = runtime.lifecycle === 'PAUSED';
  const stopped = runtime.lifecycle === 'STOPPED';
  const waiting = running && current == null && runtime.nextAttemptAt != null && runtime.waitReason !== 'LOOP_INTERVAL';
  const nextRound = running && current == null && runtime.waitReason === 'LOOP_INTERVAL';
  const automaticRetry = running && runtime.nextAttemptAt != null
    && runtime.stopReason != null && runtime.stopReason !== 'MANUAL_STOP';
  const stoppedCaptcha = stopped && runtime.stopReason === 'CAPTCHA';
  const stoppedLogin = stopped && runtime.stopReason === 'AUTHENTICATION';
  const stoppedError = stopped
    && (runtime.stopReason === 'NETWORK' || runtime.stopReason === 'FATAL' || runtime.stopReason === 'UNKNOWN');
  const networkRetry = automaticRetry && (runtime.stopReason === 'NETWORK' || runtime.stopReason === 'FATAL' || runtime.stopReason === 'UNKNOWN');
  const waitingCaptcha = (automaticRetry && runtime.stopReason === 'CAPTCHA') || stoppedCaptcha;
  const waitingLogin = (automaticRetry && runtime.stopReason === 'AUTHENTICATION') || stoppedLogin;
  const waitingForHof = waiting && !automaticRetry && runtime.waitReason === 'HOF_CONNECTION';
  const waitingForWork = waiting && !waitingForHof;
  const gate = convergence?.battleGate ?? null;
  const hasDangerState = networkRetry || stoppedError;
  const hasWarningState = !hasDangerState && (waitingCaptcha || waitingLogin || waitingForHof || gate != null);
  const hasWarningPill = hasWarningState || paused || runtime.lifecycle === 'DRAINING';
  const warnings = [...new Set(runtime.warnings)];
  const warningCount = warnings.length;
  const effectiveNow = nowMs ?? Date.now();
  const failures = running ? runtime.preparationFailures ?? [] : [];
  const nextPreparation = failures.reduce((earliest, failure) => {
    const retryAt = Date.parse(failure.retryAt);
    return Number.isFinite(retryAt) ? Math.min(earliest, retryAt) : earliest;
  }, Infinity);
  const preparationLabel = [
    `준비 실패 ${failures.length}개`,
    Number.isFinite(nextPreparation) ? `다음 판단 ${formatCompactTimestamp(nextPreparation, effectiveNow)}` : null,
  ].filter(Boolean).join(' · ');
  const primaryAction = actionSaving && actionSaving !== 'stop' ? actionSaving : stopped ? 'start' : paused ? 'resume' : 'pause';
  const canStop = running || paused || actionSaving === 'stop';
  const draining = runtime.lifecycle === 'DRAINING' && actionSaving !== 'pause';
  const busy = actionSaving != null;
  const buttonColumns = canStop && width < 340 * Math.max(1, fontScale) ? 2 : canStop ? 4 : 3;
  const actionCell = { flexBasis: `${100 / buttonColumns}%` as const };
  const showCaptchaAction = waitingCaptcha || gate != null;
  const remote = convergence?.items ?? [];
  const local = convergence?.localResults ?? [];
  const convergenceCount = Number(gate != null) + remote.length + local.length;
  const heldEntries = new Set([
    ...remote.filter((item) => item.result === 'HELD' || item.result === 'RESULT_UNOBSERVED').map((item) => item.entryId),
    ...local.filter((item) => item.status === 'RESULT_HELD').map((item) => item.entryId),
  ]);

  function confirmStop() {
    AppAlert.alert('자동화를 정지할까요?', '현재 행동의 자동화 진행을 중단하고 대기 작업을 비웁니다. 이미 HOF에 제출된 행동은 적용됐을 수 있습니다.', [
      { text: '취소', style: 'cancel', isPreferred: true },
      { text: '정지', style: 'destructive', onPress: () => onChangeState('stop') },
    ], { cancelable: true });
  }

  return (
    <View style={styles.stack}>
      <SectionCard
        style={[
          styles.hero,
          hasWarningState && styles.warningHero,
          hasDangerState && styles.dangerHero,
        ]}
      >
        <View style={styles.heroHeader}>
          <View
            style={[
              styles.statusPill,
              !running && styles.idlePill,
              hasWarningPill && styles.warningPill,
              hasDangerState && styles.dangerPill,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                !running && styles.idleDot,
                hasWarningPill && styles.warningDot,
                hasDangerState && styles.dangerDot,
              ]}
            />
            <Text
              style={[
                styles.statusLabel,
                !running && styles.idleStatusLabel,
                hasWarningPill && styles.warningStatusLabel,
                hasDangerState && styles.dangerText,
              ]}
            >
              {statusLabel(aggregate)}
            </Text>
          </View>
          {appliedPresetName ? <Text style={styles.presetMeta}>프리셋 · {appliedPresetName}</Text> : null}
          <Text numberOfLines={1} style={styles.refreshMeta}>
            모험맵 {formatAdventureDailyRefresh(runtime.dailyRefresh).replace(/^오늘 /, '')}
          </Text>
        </View>

        {networkRetry ? (
          <>
            <Text style={styles.stopTitle}>
              {runtime.stopReason === 'NETWORK'
                ? `네트워크 오류가 발생했습니다. ${retryDelay(runtime.nextAttemptAt, nowMs)} 자동으로 다시 시도합니다.`
                : `자동화 오류가 발생했습니다. ${retryDelay(runtime.nextAttemptAt, nowMs)} 자동으로 다시 시도합니다.`}
            </Text>
            {runtime.lastError ? <Text style={styles.stopReason}>{runtime.lastError}</Text> : null}
            {current ? <CurrentAction current={current} /> : null}
          </>
        ) : stoppedError ? (
          <>
            <Text style={styles.stopTitle}>
              {runtime.stopReason === 'NETWORK'
                ? '네트워크 오류로 자동화가 중지되었습니다.'
                : '자동화 오류로 중지되었습니다.'}
            </Text>
            {runtime.lastError ? <Text style={styles.dangerTextBox}>{runtime.lastError}</Text> : null}
          </>
        ) : stoppedCaptcha ? (
          <>
            <Text style={styles.stopTitle}>캡차 인증이 필요해 자동화가 중지되었습니다. 인증 후 다시 시작해 주세요.</Text>
            {runtime.lastError ? <Text style={styles.stopReason}>{runtime.lastError}</Text> : null}
          </>
        ) : waitingCaptcha ? (
          <Text style={styles.stopTitle}>캡차 인증이 필요합니다. 해결될 때까지 자동으로 다시 확인합니다.</Text>
        ) : stoppedLogin ? (
          <>
            <Text style={styles.stopTitle}>HOF 로그인이 필요해 자동화가 중지되었습니다. 로그인 설정을 확인한 뒤 다시 시작해 주세요.</Text>
            {runtime.lastError ? <Text style={styles.stopReason}>{runtime.lastError}</Text> : null}
          </>
        ) : waitingLogin ? (
          <Text style={styles.stopTitle}>HOF 로그인이 필요합니다. 저장된 로그인 정보로 {retryDelay(runtime.nextAttemptAt, nowMs)} 다시 시도합니다.</Text>
        ) : waitingForHof ? (
          <Text style={styles.stopTitle}>{hofRetryMessage(runtime.nextAttemptAt, nowMs)}</Text>
        ) : nextRound ? (
          <Text style={styles.stopTitle}>한 순환을 마쳤습니다. 1번부터 다시 확인합니다.</Text>
        ) : waitingForWork ? (
          <Text style={styles.stopTitle}>현재 진행할 작업이 없습니다. 실행 가능한 작업이 생기면 자동으로 계속합니다.</Text>
        ) : paused ? (
          <>
            <Text style={styles.stopTitle}>일시정지 상태입니다. 재개하면 최신 상태에서 다시 판단합니다.</Text>
            {current ? <CurrentAction current={current} /> : null}
          </>
        ) : stopped ? (
          <>
            <Text style={styles.stopTitle}>자동화가 정지되어 있습니다.</Text>
            {runtime.lastError && runtime.stopReason !== 'MANUAL_STOP' ? (
              <Text style={styles.dangerTextBox}>{runtime.lastError}</Text>
            ) : null}
          </>
        ) : (
          <CurrentAction current={current} />
        )}

        {gate != null && !waitingCaptcha ? (
          <Text style={styles.warningDetail}>
            전투 관문 대기로 전투 자동화가 보류 중입니다. {[gate.reason, gate.releaseCondition].filter(Boolean).join(' · ')}
          </Text>
        ) : null}

        {showCaptchaAction ? (
          <PrimaryButton
            accessibilityLabel="캡차 인증 열기"
            label="지금 인증하기"
            onPress={onOpenCaptcha}
            size="compact"
            style={styles.captchaButton}
            variant="primary"
          />
        ) : null}
        {waitingLogin ? (
          <PrimaryButton
            label="로그인 설정 열기"
            onPress={onOpenLoginSettings}
            size="compact"
            variant={showCaptchaAction ? 'secondary' : 'primary'}
          />
        ) : null}

        <View style={styles.actionRow}>
          <View style={[styles.actionCell, actionCell]}>
            <PrimaryButton
              accessibilityLabel={draining ? '일시정지 대기' : undefined}
              disabled={busy || draining}
              loading={actionSaving === primaryAction}
              label={primaryAction === 'start' ? '시작' : primaryAction === 'resume' ? '재개' : draining ? '대기 중' : '일시정지'}
              onPress={() => onChangeState(primaryAction)}
              size="compact"
              style={styles.actionButton}
              variant={showCaptchaAction || waitingLogin ? 'secondary' : 'primary'}
            />
          </View>
          {canStop ? (
            <View style={[styles.actionCell, actionCell]}>
              <PrimaryButton
                disabled={busy}
                loading={actionSaving === 'stop'}
                label="정지"
                onPress={confirmStop}
                size="compact"
                style={styles.actionButton}
                variant="danger"
              />
            </View>
          ) : null}
          <View style={[styles.actionCell, actionCell]}>
            <PrimaryButton
              label={hasPresetEditor ? '프리셋' : '설정'}
              onPress={onOpenSettings}
              size="compact"
              style={styles.actionButton}
              variant="secondary"
            />
          </View>
          <View style={[styles.actionCell, actionCell]}>
            <PrimaryButton
              label="판단 이력"
              accessibilityLabel="판단 이력 열기"
              onPress={onOpenHistory}
              size="compact"
              style={styles.actionButton}
              variant="secondary"
            />
          </View>
        </View>

        {failures.length > 0 ? (
          <View style={styles.warningBlock}>
            <Pressable
              accessibilityLabel={preparationLabel}
              accessibilityRole="button"
              accessibilityState={{ expanded: preparationExpanded }}
              onPress={() => setPreparationExpanded((expanded) => !expanded)}
              style={({ pressed }) => [styles.warningToggle, pressed && styles.pressed]}
            >
              <Text style={[styles.warningText, styles.preparationLabel]}>{preparationLabel}</Text>
              <ChevronRight color={theme.colors.warning} size={15}
                style={preparationExpanded ? styles.warningChevronExpanded : undefined} />
            </Pressable>
            {preparationExpanded ? failures.map((failure, index) => {
              const entry = aggregate.entries.find((item) => item.id === failure.entryId);
              const label = failure.entryDisplayName ?? (entry ? automationEntryDisplayName(entry, aggregate.entries) : '자동화');
              return (
                <Fragment key={`${failure.entryId}:${failure.targetKey ?? ''}`}>
                  {index > 0 ? <CardDivider /> : null}
                  <View accessibilityRole="alert" style={styles.failureItem}>
                    <Text style={styles.warningText}>{label} · 준비 실패</Text>
                    {failure.targetName ? <Text style={styles.stopReason}>{failure.targetName}</Text> : null}
                    <Text style={styles.stopReason}>{failure.message}</Text>
                    <Text style={styles.preparationTime}>
                      {new Date(failure.retryAt).getTime() > effectiveNow
                        ? `재판단 예정 ${formatCompactTimestamp(failure.retryAt, effectiveNow)}`
                        : '예정 시각이 되어 최신 상태를 다시 확인합니다.'}
                    </Text>
                  </View>
                </Fragment>
              );
            }) : null}
          </View>
        ) : null}

        {running || paused ? (
          <Text style={styles.controlHint}>
            {running && current != null
              ? '현재 행동 완료 후 판단 순서를 다시 확인합니다 · 일시정지는 현 행동 후 멈춤'
              : '일시정지는 현재 행동을 마친 뒤 멈추고, 정지는 대기·실행 작업을 즉시 비웁니다.'}
          </Text>
        ) : null}
      </SectionCard>

      {convergenceCount > 0 ? (
        <ConvergenceBanner aggregate={aggregate} convergence={convergence}
          onOpenHistory={onOpenHistory} nowMs={effectiveNow} />
      ) : null}
      {convergenceUnavailable ? (
        <Text accessibilityRole="alert" style={styles.metaText}>보류·전투 관문 상태를 확인하지 못했어요.</Text>
      ) : null}

      {warningCount > 0 ? (
        <View style={styles.warningCard}>
          <Pressable
            accessibilityHint="경고 원인과 관련 자동화 설정을 확인합니다"
            accessibilityLabel={`설정 경고 ${warningCount}개, ${warningsExpanded ? '접기' : '자세히 보기'}`}
            accessibilityRole="button"
            accessibilityState={{ expanded: warningsExpanded }}
            onPress={() => setWarningsExpanded((expanded) => !expanded)}
            style={({ pressed }) => [styles.warningToggle, pressed && styles.pressed]}
          >
            <AlertTriangle color={theme.colors.warning} size={16} strokeWidth={2} />
            <Text style={styles.warningText}>설정 경고 {warningCount}개</Text>
            <Text style={styles.warningToggleHint}>{warningsExpanded ? '접기' : '자세히 보기'}</Text>
            <ChevronRight
              color={theme.colors.warning}
              size={15}
              style={warningsExpanded ? styles.warningChevronExpanded : undefined}
            />
          </Pressable>
          {warningsExpanded ? (
            <View style={styles.warningList}>
              {warnings.map((warning, index) => (
                <Fragment key={warning}>
                  {index > 0 ? <CardDivider style={styles.controlDivider} /> : null}
                  <WarningRow
                    entries={resolveWarningTargetEntries(warning, aggregate.entries)}
                    allEntries={aggregate.entries}
                    onOpenCaptcha={onOpenCaptcha}
                    onOpenModule={onOpenModule}
                    onOpenSettings={onOpenSettings}
                    warning={warning}
                  />
                </Fragment>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.shortcuts}>
        <PrimaryButton label="전투 로그" onPress={onOpenBattleLogs} size="compact" style={styles.shortcut} variant="secondary" />
        <PrimaryButton
          label={convergenceCount ? `판단 이력 · ${convergenceCount}` : '판단 이력'}
          accessibilityLabel={convergenceCount ? `판단 이력, 확인할 상태 ${convergenceCount}건` : '판단 이력'}
          onPress={onOpenHistory} size="compact" style={styles.shortcut} variant="secondary"
        />
        <PrimaryButton
          accessibilityLabel={recentManualBattleName ? `최근 수동 전투 ${recentManualBattleName} 열기` : '수동 전투'}
          label="수동 전투"
          onPress={onOpenManualBattle}
          size="compact"
          style={styles.shortcut}
          variant="secondary"
        />
      </View>

      <SectionCard
        padded={false}
        right={aggregate.entries.length > 0 ? (
          <Text style={styles.entryCountMeta}>{aggregate.entries.length}개</Text>
        ) : undefined}
        title="판단 순서"
      >
        {aggregate.entries.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.metaText}>판단할 자동화 항목이 없어요.</Text>
            <PrimaryButton label="자동화 설정 열기" onPress={onOpenSettings} size="compact" variant="secondary" />
          </View>
        ) : (
          <View style={styles.entryList}>
            {aggregate.entries.map((entry, index) => {
              const label = automationEntryDisplayName(entry, aggregate.entries);
              const sameTypeCount = aggregate.entries.filter((candidate) => candidate.type === entry.type).length;
              const isCurrentEntry = running && current != null && current.source === entry.type && (
                current.entryDisplayName != null
                  ? current.entryDisplayName === label || current.entryDisplayName === entry.displayName
                  : sameTypeCount === 1
              );
              return (
                <Fragment key={entry.id}>
                  {index > 0 ? <CardDivider style={styles.controlDivider} /> : null}
                  <EntryRow
                    active={isCurrentEntry}
                    entry={entry}
                    held={heldEntries.has(entry.id)}
                    index={index}
                    label={label}
                    onPress={() => onOpenModule(entry.id)}
                  />
                </Fragment>
              );
            })}
          </View>
        )}
      </SectionCard>
    </View>
  );
}

function ConvergenceBanner({
  aggregate, convergence, onOpenHistory, nowMs,
}: {
  aggregate: TypedAutomationAggregateResponse;
  convergence: AutomationConvergenceStatus | null;
  onOpenHistory: () => void;
  nowMs: number;
}) {
  if (!convergence) return null;
  const { battleGate, items, localResults = [] } = convergence;
  const entryName = (id: number | null) => {
    const entry = aggregate.entries.find((item) => item.id === id);
    return entry ? automationEntryDisplayName(entry, aggregate.entries) : null;
  };
  const held = items.filter((item) => item.result === 'HELD' || item.result === 'RESULT_UNOBSERVED');
  const checking = items.filter((item) => !held.includes(item));
  const groups = [
    { title: '자동화 항목 보류', records: [
      ...held.map((item) => ({
        name: entryName(item.entryId) ?? convergenceActionLabel(item.actionKind),
        scope: item.impactScope, next: item.nextProbeAt, condition: item.releaseCondition,
      })),
      ...localResults.filter((item) => item.status === 'RESULT_HELD').map((item) => ({
        name: item.entryDisplayName ?? entryName(item.entryId) ?? '자동화 후처리',
        scope: item.impactScope, next: item.nextAttemptAt, condition: item.releaseCondition,
      })),
    ] },
    { title: '결과 확인 대기', records: [
      ...checking.map((item) => ({
        name: entryName(item.entryId) ?? convergenceActionLabel(item.actionKind),
        scope: item.impactScope, next: item.nextProbeAt, condition: item.releaseCondition,
      })),
      ...localResults.filter((item) => item.status === 'RESULT_PENDING').map((item) => ({
        name: item.entryDisplayName ?? entryName(item.entryId) ?? '자동화 후처리',
        scope: item.impactScope, next: item.nextAttemptAt, condition: item.releaseCondition,
      })),
    ] },
  ];
  return (
    <Pressable accessibilityRole="button" accessibilityHint="판단 이력에서 자세히 확인합니다"
      onPress={onOpenHistory} style={({ pressed }) => [styles.warningCard, styles.convergenceBanner, pressed && styles.pressed]}>
      <View style={styles.convergenceCopy}>
        {battleGate ? (
          <Text style={styles.warningText}>
            전투 관문 대기 · <Text style={styles.convergenceDetail}>
              {[battleGate.impactScope, battleGate.reason, battleGate.releaseCondition].filter(Boolean).join(' · ')}
            </Text>
          </Text>
        ) : null}
        {groups.map(({ title, records }) => {
          const first = records[0];
          if (!first) return null;
          return <Text key={title} style={styles.warningText}>
            {title}{records.length > 1 ? ` ${records.length}건` : ''} · <Text style={styles.convergenceDetail}>
              {[first.name, first.scope, first.next ? `다음 확인 ${formatCompactTimestamp(first.next, nowMs)}` : first.condition]
                .filter(Boolean).join(' · ')}
            </Text>
          </Text>;
        })}
      </View>
      <ChevronRight color={theme.colors.warning} size={15} />
    </Pressable>
  );
}

export function isCaptchaWarning(warning: string): boolean {
  return /(캡차|통행증|captcha)/i.test(warning);
}

const SINGLETON_WARNING_KEYWORDS: ReadonlyArray<readonly [AutomationType, RegExp]> = [
  ['HOME_QUEST', /자택/],
  ['QUEST', /퀘스트/],
  ['RAID', /레이드/],
  ['UNION', /유니온/],
  ['FISHING', /낚시/],
  ['COLOSSEUM', /콜로세움/],
];

export function resolveWarningTargetEntries(
  warning: string,
  allEntries: readonly TypedAutomationEntryResponse[],
): TypedAutomationEntryResponse[] {
  const exact = allEntries.filter((entry) => entry.warnings.includes(warning));
  if (exact.length > 0) return exact;
  const byName = allEntries.filter((entry) => {
    const displayName = entry.displayName?.trim();
    return displayName != null && displayName.length > 0 && warning.includes(displayName);
  });
  if (byName.length === 1) return byName;
  for (const [type, pattern] of SINGLETON_WARNING_KEYWORDS) {
    if (!pattern.test(warning)) continue;
    const matched = allEntries.filter((entry) => entry.type === type);
    if (matched.length === 1) return matched;
  }
  return [];
}

function WarningRow({
  allEntries,
  entries,
  onOpenCaptcha,
  onOpenModule,
  onOpenSettings,
  warning,
}: {
  allEntries: TypedAutomationEntryResponse[];
  entries: TypedAutomationEntryResponse[];
  onOpenCaptcha: () => void;
  onOpenModule: (entryId: number) => void;
  onOpenSettings: () => void;
  warning: string;
}) {
  const captchaWarning = isCaptchaWarning(warning);
  const sourceLabels = [...new Set(entries.map((entry) => automationEntryDisplayName(entry, allEntries)))];
  const sourceLabel = sourceLabels.length > 0 ? sourceLabels.join(', ') : captchaWarning ? '캡차 인증' : '자동화 실행';
  const actionLabel = captchaWarning ? '지금 인증하기' : entries.length === 1 ? '해당 설정 열기' : '자동화 설정 확인';
  const accessibilityHint = captchaWarning
    ? '캡차 인증 창을 엽니다'
    : entries.length === 1
      ? '관련 자동화 항목 설정 화면을 엽니다'
      : '관련 설정 화면을 엽니다';
  const openWarningTarget = () => {
    if (captchaWarning) {
      onOpenCaptcha();
      return;
    }
    if (entries.length === 1) {
      onOpenModule(entries[0].id);
      return;
    }
    onOpenSettings();
  };

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={`${sourceLabel} 설정 경고: ${warning}`}
      accessibilityRole="button"
      onPress={openWarningTarget}
      style={({ pressed }) => [styles.warningRow, pressed && styles.pressed]}
    >
      <View style={styles.warningCopy}>
        <Text style={styles.warningSource}>{sourceLabel}</Text>
        <Text style={styles.warningMessage}>{warning}</Text>
        <Text style={styles.warningAction}>{actionLabel}</Text>
      </View>
      <ChevronRight color={theme.colors.warning} size={16} />
    </Pressable>
  );
}

function CurrentAction({ current }: { current: TypedAutomationCurrentActionResponse | null }) {
  const nextWorkFallback = '다음 실행 작업을 확인하고 있어요';
  if (current == null) {
    return <Text style={styles.actionLabel}>{nextWorkFallback}</Text>;
  }

  const hasNamedContext = current.questName != null || current.missionLabel != null || current.mapName != null;
  const actionLabel = current.source === 'UNION'
    ? automationTypeLabel(current.source)
    : current.kind.includes('BATTLE') && !hasNamedContext
      ? '전투 진행 중'
      : current.actionLabel.trim() || nextWorkFallback;

  return (
    <View style={styles.currentAction}>
      {current.entryDisplayName ? <Text style={styles.currentGroup}>{current.entryDisplayName}</Text> : null}
      <Text style={styles.actionLabel}>{actionLabel}</Text>
      {current.questName ? <Text style={styles.currentTitle}>{current.questName}</Text> : null}
      {current.missionLabel ? (
        <Text style={styles.actionMeta}>
          {current.missionLabel}
          {current.missionCurrent != null && current.missionRequired != null
            ? ` · ${current.missionCurrent}/${current.missionRequired}`
            : ''}
        </Text>
      ) : null}
      {current.mapName ? <Text style={styles.actionMeta}>{current.mapName}</Text> : null}
      {current.battleCount != null ? <Text style={styles.battleDetail}>{current.battleCount}회 전투 진행 중</Text> : null}
    </View>
  );
}

function automationTypeLabel(type: AutomationType): string {
  if (type === 'BATTLE_MAP') return '전투맵';
  if (type === 'ADVENTURE_MAP') return '모험맵';
  return AUTOMATION_TYPE_METADATA[type].label;
}

function EntryRow({
  active,
  entry,
  held,
  index,
  label,
  onPress,
}: {
  active: boolean;
  entry: TypedAutomationEntryResponse;
  held: boolean;
  index: number;
  label: string;
  onPress: () => void;
}) {
  const hasWarning = entry.enabled && !entry.ready;
  const pillLabel = held ? '보류' : active
    ? '진행 중'
    : !entry.enabled
      ? '꺼짐'
      : hasWarning
        ? '경고'
        : '대기';
  const summary = entrySummary(entry);

  return (
    <Pressable
      accessibilityLabel={`${index + 1}번 ${label}, ${pillLabel}, ${summary}`}
      accessibilityHint="항목 설정을 엽니다"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.summaryRow, pressed && styles.summaryRowPressed]}
    >
      <Text style={styles.entryIndex}>{index + 1}.</Text>
      <View style={styles.summaryCopy}>
        <Text numberOfLines={1} style={styles.summaryTitle}>{label}</Text>
        <Text numberOfLines={2} style={entry.ready ? styles.summaryDetail : styles.warningDetail}>
          {summary}
        </Text>
      </View>
      <View
        style={[
          styles.rowPill,
          active && styles.rowPillActive,
          (held || hasWarning) && styles.rowPillWarning,
        ]}
      >
        {held || hasWarning ? (
          <AlertTriangle color={theme.colors.warning} size={11} strokeWidth={2.2} />
        ) : active ? (
          <Play color={theme.colors.success} size={10} strokeWidth={2.2} />
        ) : entry.enabled ? (
          <Power color={theme.colors.textSecondary} size={10} strokeWidth={2.2} />
        ) : (
          <PowerOff color={theme.colors.textMuted} size={10} strokeWidth={2.2} />
        )}
        <Text
          style={[
            styles.rowPillText,
            active && styles.rowPillTextActive,
            (held || hasWarning) && styles.rowPillTextWarning,
            !held && !entry.enabled && styles.rowPillTextOff,
          ]}
        >
          {pillLabel}
        </Text>
      </View>
      <ChevronRight color={theme.colors.textMuted} size={15} />
    </Pressable>
  );
}

function statusLabel(aggregate: TypedAutomationAggregateResponse): string {
  const { runtime } = aggregate;
  const running = runtime.lifecycle === 'RUNNING' || runtime.lifecycle === 'DRAINING';
  const automaticRetry = running && runtime.nextAttemptAt != null
    && runtime.stopReason != null && runtime.stopReason !== 'MANUAL_STOP';
  const waiting = (runtime.lifecycle === 'RUNNING' || runtime.lifecycle === 'DRAINING')
    && runtime.currentAction == null
    && runtime.nextAttemptAt != null;
  if (automaticRetry && runtime.stopReason === 'AUTHENTICATION') return '로그인 재시도 대기';
  if (automaticRetry && runtime.stopReason === 'CAPTCHA') return '캡차 재확인 대기';
  if (automaticRetry) return '오류 재시도 대기';
  if (running && runtime.waitReason === 'LOOP_INTERVAL') return '순환 중';
  if (waiting && runtime.waitReason === 'HOF_CONNECTION') return 'HOF 서버 연결 대기 중';
  if (waiting) return '자동화 대기 중';
  if (runtime.lifecycle === 'RUNNING') return '실행 중';
  if (runtime.lifecycle === 'DRAINING') return '현재 행동 완료 후 일시정지';
  if (runtime.lifecycle === 'PAUSED') return '일시정지';
  if (runtime.stopReason === 'NETWORK' || runtime.stopReason === 'FATAL') return '완전 중지';
  if (runtime.stopReason === 'CAPTCHA') return '캡차 대기';
  if (runtime.stopReason === 'AUTHENTICATION') return '로그인 대기';
  if (runtime.stopReason != null) return '중지됨';
  return '시작 전';
}

function entrySummary(entry: TypedAutomationEntryResponse): string {
  if (entry.type === 'BATTLE_MAP') {
    const minimum = entry.minimumRemainingTime;
    const state = !entry.enabled
      ? '사용 안 함'
      : entry.warnings.length > 0
        ? entry.warnings[0] ?? '설정 확인 필요'
        : `전투맵 ${entry.battleMaps.length}개`;
    const disabledWarning = !entry.enabled ? entry.warnings[0] : null;
    return `${state} · ${minimum == null
      ? 'Time 제한 없음'
      : `전투 후 최소 ${minimum.toLocaleString('ko-KR')} Time 유지`}${disabledWarning == null
      ? ''
      : ` · ${disabledWarning}`}`;
  }
  if (!entry.enabled) return '사용 안 함';
  if (entry.warnings.length > 0) return entry.warnings[0] ?? '설정 확인 필요';
  if (entry.type === 'QUEST') return `퀘스트 ${entry.quests.filter(({ enabled }) => enabled).length}개`;
  if (entry.type === 'COLOSSEUM') return '저장된 5인 팀 · 쿨다운마다 랭킹 도전';
  if (entry.type === 'HOME_QUEST') return `자택 퀘스트 ${entry.homeQuests?.filter(({ enabled }) => enabled).length ?? 0}개`;
  if (entry.type === 'ADVENTURE_MAP') return `모험맵 ${entry.adventureMaps.length}개`;
  if (entry.type === 'RAID') return `레이드 ${entry.raidTargets?.length ?? 0}개 · 완료 후 다음 대상으로 순환`;
  if (entry.type === 'UNION') return `유니온 ${entry.unionMaps?.length ?? 0}개 · 공유 쿨다운마다 순환`;
  return `일일 낚시 · 전투 맵 ${entry.fishingMaps?.length ?? 0}개 · 미설정 맵은 대표 프리셋`;
}

const styles = StyleSheet.create({
  stack: { gap: theme.layout.sectionGap },
  hero: { gap: theme.spacing.lg },
  warningHero: { borderColor: theme.colors.warningBorder },
  dangerHero: { borderColor: theme.colors.danger },
  heroHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  statusPill: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.successSoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
  },
  idlePill: { backgroundColor: theme.colors.surfaceAlt },
  warningPill: { backgroundColor: theme.colors.warningSoft },
  dangerPill: { backgroundColor: theme.colors.dangerSoft },
  statusDot: { backgroundColor: theme.colors.success, borderRadius: theme.radius.pill, height: 7, width: 7 },
  idleDot: { backgroundColor: theme.colors.textMuted },
  dangerDot: { backgroundColor: theme.colors.danger, height: 7, width: 7 },
  warningDot: { backgroundColor: theme.colors.warning },
  statusLabel: {
    color: theme.colors.success,
    flexShrink: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  idleStatusLabel: { color: theme.colors.textSecondary },
  warningStatusLabel: { color: theme.colors.warning },
  dangerText: { color: theme.colors.danger },
  dangerTextBox: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
  },
  presetMeta: {
    color: theme.colors.textSecondary,
    flexShrink: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  refreshMeta: {
    color: theme.colors.textMuted,
    flexShrink: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  warningText: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  currentAction: { gap: theme.spacing.xs },
  currentGroup: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  actionLabel: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.bold,
  },
  currentTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.title,
    fontWeight: theme.fontWeight.semibold,
  },
  actionMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  battleDetail: {
    color: theme.colors.info,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  stopTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  stopReason: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  metaText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  preparationTime: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  warningCard: {
    backgroundColor: theme.colors.warningSoft,
    borderColor: theme.colors.warningBorder,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  warningToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.sm,
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
  },
  warningToggleHint: {
    color: theme.colors.warning,
    flex: 1,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'right',
  },
  warningChevronExpanded: { transform: [{ rotate: '90deg' }] },
  convergenceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
    padding: theme.layout.cardPadding,
  },
  convergenceCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  convergenceDetail: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  warningList: {
    borderTopColor: theme.colors.warningBorder,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: theme.control.touchGap,
  },
  warningBlock: {
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
  },
  preparationLabel: { flex: 1 },
  failureItem: {
    gap: theme.spacing.xs,
    padding: theme.layout.cardPadding,
  },
  warningRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.md,
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
  },
  warningCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  warningSource: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  warningMessage: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  warningAction: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  captchaButton: { marginTop: theme.spacing.xs },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', width: '100%' },
  actionCell: { padding: theme.control.touchGap / 2 },
  actionButton: { paddingHorizontal: theme.spacing.sm },
  controlHint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  shortcuts: { flexDirection: 'row', gap: theme.control.touchGap },
  shortcut: { flex: 1, paddingHorizontal: theme.spacing.sm },
  pressed: { opacity: 0.78 },
  entryCountMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  entryList: {
    paddingHorizontal: theme.layout.cardPadding,
    paddingBottom: theme.spacing.sm,
  },
  controlDivider: { marginVertical: theme.control.touchGap / 2 },
  emptyState: { padding: theme.layout.cardPadding, gap: theme.spacing.sm },
  summaryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
  },
  summaryRowPressed: { opacity: 0.78 },
  entryIndex: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
    minWidth: 18,
  },
  summaryCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  summaryTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  summaryDetail: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  warningDetail: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  rowPill: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
    flexShrink: 0,
  },
  rowPillActive: { backgroundColor: theme.colors.successSoft },
  rowPillWarning: { backgroundColor: theme.colors.warningSoft },
  rowPillText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.semibold,
  },
  rowPillTextActive: { color: theme.colors.success },
  rowPillTextWarning: { color: theme.colors.warning },
  rowPillTextOff: { color: theme.colors.textMuted },
});
