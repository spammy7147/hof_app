import { Fragment, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  ChevronRight,
  Pause,
  Play,
} from 'lucide-react-native';

import { PrimaryButton } from '../../../components/PrimaryButton';
import { CardDivider, SectionCard } from '../../../components/SectionCard';
import { formatAdventureDailyRefresh } from '../../../domain/adventureMapAutomation';
import { formatCompactTimestamp } from '../../../domain/compactTime';
import type { MainTabId } from '../../../domain/mainTabs';
import { AUTOMATION_TYPE_METADATA, automationEntryDisplayName } from '../../../domain/typedAutomation';
import { theme } from '../../../styles/theme';
import type {
  TypedAutomationAggregateResponse,
  AutomationType,
  TypedAutomationCurrentActionResponse,
  TypedAutomationEntryResponse,
  UnifiedAutomationAction,
} from '../../../types/api';

type Props = {
  aggregate: TypedAutomationAggregateResponse;
  busy: boolean;
  onChangeState: (action: UnifiedAutomationAction) => void;
  onOpenSettings: () => void;
  onOpenModule: (entryId: number) => void;
  onOpenCaptcha: () => void;
  onOpenHistory?: () => void;
  onNavigateTab?: (tabId: MainTabId) => void;
  characterCount?: number;
  battleCategoryCount?: number;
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
  busy,
  onChangeState,
  onOpenSettings,
  onOpenModule,
  onOpenCaptcha,
  onOpenHistory,
  onNavigateTab,
  characterCount,
  battleCategoryCount,
  nowMs,
}: Props) {
  const [warningsExpanded, setWarningsExpanded] = useState(false);
  const { runtime } = aggregate;
  const current = runtime.currentAction;
  const running = runtime.lifecycle === 'RUNNING' || runtime.lifecycle === 'DRAINING';
  const paused = runtime.lifecycle === 'PAUSED';
  const waiting = running && current == null && runtime.nextAttemptAt != null && runtime.waitReason !== 'LOOP_INTERVAL';
  const nextRound = running && current == null && runtime.waitReason === 'LOOP_INTERVAL';
  const automaticRetry = running && runtime.nextAttemptAt != null
    && runtime.stopReason != null && runtime.stopReason !== 'MANUAL_STOP';
  const networkRetry = automaticRetry && (runtime.stopReason === 'NETWORK' || runtime.stopReason === 'FATAL' || runtime.stopReason === 'UNKNOWN');
  const waitingCaptcha = automaticRetry && runtime.stopReason === 'CAPTCHA';
  const waitingLogin = automaticRetry && runtime.stopReason === 'AUTHENTICATION';
  const waitingForHof = waiting && !automaticRetry && runtime.waitReason === 'HOF_CONNECTION';
  const waitingForWork = waiting && !waitingForHof;
  const hasWarningState = waitingCaptcha || waitingLogin || waitingForHof;
  const warnings = [...new Set(runtime.warnings)];
  const warningCount = warnings.length;
  const effectiveNow = nowMs ?? Date.now();
  const hasPreparationFailures = running && (runtime.preparationFailures?.length ?? 0) > 0;

  return (
    <View style={styles.stack}>
      <SectionCard
        style={[
          styles.hero,
          hasWarningState && styles.warningHero,
          networkRetry && styles.dangerHero,
        ]}
      >
        <View style={styles.heroHeader}>
          <View
            style={[
              styles.statusPill,
              !running && styles.idlePill,
              hasWarningState && styles.warningPill,
              networkRetry && styles.dangerPill,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                !running && styles.idleDot,
                hasWarningState && styles.warningDot,
                networkRetry && styles.dangerDot,
              ]}
            />
            <Text
              style={[
                styles.statusLabel,
                !running && styles.idleStatusLabel,
                hasWarningState && styles.warningStatusLabel,
                networkRetry && styles.dangerText,
              ]}
            >
              {statusLabel(aggregate)}
            </Text>
          </View>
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
        ) : waitingCaptcha ? (
          <>
            <Text style={styles.stopTitle}>캡차 인증이 필요합니다. 해결될 때까지 자동으로 다시 확인합니다.</Text>
            <PrimaryButton
              accessibilityLabel="캡차 인증 열기"
              label="지금 인증하기"
              onPress={onOpenCaptcha}
              size="compact"
              style={styles.captchaButton}
              variant="primary"
            />
          </>
        ) : waitingLogin ? (
          <Text style={styles.stopTitle}>HOF 로그인이 필요합니다. 저장된 로그인 정보로 {retryDelay(runtime.nextAttemptAt, nowMs)} 다시 시도합니다.</Text>
        ) : waitingForHof ? (
          <Text style={styles.stopTitle}>{hofRetryMessage(runtime.nextAttemptAt, nowMs)}</Text>
        ) : nextRound ? (
          <Text style={styles.stopTitle}>한 순환을 마쳤습니다. 1번부터 다시 확인합니다.</Text>
        ) : waitingForWork ? (
          <Text style={styles.stopTitle}>현재 진행할 작업이 없습니다. 실행 가능한 작업이 생기면 자동으로 계속합니다.</Text>
        ) : (
          <CurrentAction current={current} />
        )}

        {hasPreparationFailures && runtime.preparationFailures ? (
          <View style={styles.warningBlock}>
            {runtime.preparationFailures.map((failure, index) => {
              const entry = aggregate.entries.find((item) => item.id === failure.entryId);
              const label = failure.entryDisplayName ?? (entry ? AUTOMATION_TYPE_METADATA[entry.type].label : '자동화');
              return (
                <Fragment key={`${failure.entryId}:${failure.targetKey ?? ''}`}>
                  {index > 0 ? <CardDivider /> : null}
                  <View accessibilityRole="alert" style={styles.failureItem}>
                    <Text style={styles.warningText}>{label} · 준비 실패</Text>
                    {failure.targetName ? <Text style={styles.stopReason}>{failure.targetName}</Text> : null}
                    <Text style={styles.stopReason}>{failure.message}</Text>
                    <Text style={styles.metaText}>
                      {new Date(failure.retryAt).getTime() > effectiveNow
                        ? `재판단 예정 ${formatCompactTimestamp(failure.retryAt, effectiveNow)}`
                        : '예정 시각이 되어 최신 상태를 다시 확인합니다.'}
                    </Text>
                  </View>
                </Fragment>
              );
            })}
          </View>
        ) : null}

        <View style={styles.actionRow}>
          {runtime.lifecycle === 'STOPPED' ? (
            <PrimaryButton
              disabled={busy}
              icon={<Play color={theme.colors.primaryInk} size={15} />}
              label="실행"
              onPress={() => onChangeState('start')}
              size="compact"
              style={styles.actionButton}
              variant="primary"
            />
          ) : null}
          {runtime.lifecycle === 'RUNNING' ? (
            <PrimaryButton
              disabled={busy}
              icon={<Pause color={theme.colors.primaryInk} size={15} />}
              label="일시정지"
              onPress={() => onChangeState('pause')}
              size="compact"
              style={styles.actionButton}
              variant="primary"
            />
          ) : null}
          {runtime.lifecycle === 'DRAINING' ? (
            <PrimaryButton
              accessibilityLabel="일시정지 대기"
              disabled
              icon={<Pause color={theme.colors.primaryInk} size={15} />}
              label="대기 중"
              onPress={() => undefined}
              size="compact"
              style={styles.actionButton}
              variant="primary"
            />
          ) : null}
          {paused ? (
            <PrimaryButton
              disabled={busy}
              icon={<Play color={theme.colors.primaryInk} size={15} />}
              label="실행"
              onPress={() => onChangeState('resume')}
              size="compact"
              style={styles.actionButton}
              variant="primary"
            />
          ) : null}
          {running || paused ? (
            <PrimaryButton
              disabled={busy}
              label="정지"
              onPress={() => onChangeState('stop')}
              size="compact"
              style={styles.actionButton}
              variant="secondary"
            />
          ) : null}
          <PrimaryButton
            disabled={busy}
            label="설정"
            onPress={onOpenSettings}
            size="compact"
            style={styles.actionButton}
            variant="secondary"
          />
          <PrimaryButton
            disabled={busy}
            label="기록"
            onPress={onOpenHistory ?? (() => undefined)}
            size="compact"
            style={styles.actionButton}
            variant="secondary"
          />
        </View>

        {running || paused ? (
          <Text style={styles.controlHint}>
            {running && current != null
              ? '현재 행동 완료 후 우선순위를 다시 확인합니다 · 일시정지는 현 행동 후 멈춤'
              : '일시정지는 현재 행동을 마친 뒤 멈추고, 정지는 대기·실행 작업을 즉시 비웁니다.'}
          </Text>
        ) : null}
      </SectionCard>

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
                  {index > 0 ? <CardDivider /> : null}
                  <WarningRow
                    entries={aggregate.entries.filter((entry) => entry.warnings.includes(warning))}
                    allEntries={aggregate.entries}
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

      {onNavigateTab ? (
        <View accessibilityLabel="수동 조작 바로가기" style={styles.quickGrid}>
          <QuickHubTile
            title="수동 전투"
            subtitle={battleCategoryCount != null && battleCategoryCount > 0 ? `${battleCategoryCount}개 분류` : '맵 선택·실행'}
            accessibilityLabel="수동 전투 탭으로 이동"
            onPress={() => onNavigateTab('battle')}
          />
          <QuickHubTile
            title="캐릭터·프리셋"
            subtitle={characterCount != null && characterCount > 0 ? `활성 ${characterCount}명` : '스탯·장비·패턴'}
            accessibilityLabel="캐릭터 및 프리셋 탭으로 이동"
            onPress={() => onNavigateTab('characters')}
          />
          <QuickHubTile
            title="마을 시설"
            subtitle="상점·경매·낚시·제작"
            accessibilityLabel="마을 시설 탭으로 이동"
            onPress={() => onNavigateTab('town')}
          />
          <QuickHubTile
            title="전투 로그"
            subtitle="펀드 통계·상세 기록"
            accessibilityLabel="데이터 및 전투 로그 탭으로 이동"
            onPress={() => onNavigateTab('data')}
          />
        </View>
      ) : null}

      <SectionCard
        padded={false}
        right={aggregate.entries.length > 0 ? (
          <Text style={styles.entryCountMeta}>{aggregate.entries.length}개</Text>
        ) : undefined}
        title="자동화 우선순위"
      >
        {aggregate.entries.length === 0 ? (
          <Text style={styles.emptyText}>자동화 구성을 추가해 주세요.</Text>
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
                  {index > 0 ? <CardDivider /> : null}
                  <EntryRow
                    active={isCurrentEntry}
                    entry={entry}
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

function QuickHubTile({
  title,
  subtitle,
  accessibilityLabel,
  onPress,
}: {
  title: string;
  subtitle: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.quickTile, pressed && styles.quickTilePressed]}
    >
      <View style={styles.quickCopy}>
        <Text numberOfLines={2} style={styles.quickTitle}>{title}</Text>
        <Text numberOfLines={2} style={styles.quickSubtitle}>{subtitle}</Text>
      </View>
      <ChevronRight color={theme.colors.textMuted} size={15} strokeWidth={1.75} />
    </Pressable>
  );
}

function WarningRow({
  allEntries,
  entries,
  onOpenModule,
  onOpenSettings,
  warning,
}: {
  allEntries: TypedAutomationEntryResponse[];
  entries: TypedAutomationEntryResponse[];
  onOpenModule: (entryId: number) => void;
  onOpenSettings: () => void;
  warning: string;
}) {
  const sourceLabels = [...new Set(entries.map((entry) => automationEntryDisplayName(entry, allEntries)))];
  const sourceLabel = sourceLabels.length > 0 ? sourceLabels.join(', ') : '자동화 실행';
  const openWarningSettings = () => {
    if (entries.length === 1) {
      onOpenModule(entries[0].id);
      return;
    }
    onOpenSettings();
  };

  return (
    <Pressable
      accessibilityHint="관련 설정 화면을 엽니다"
      accessibilityLabel={`${sourceLabel} 설정 경고: ${warning}`}
      accessibilityRole="button"
      onPress={openWarningSettings}
      style={({ pressed }) => [styles.warningRow, pressed && styles.pressed]}
    >
      <View style={styles.warningCopy}>
        <Text style={styles.warningSource}>{sourceLabel}</Text>
        <Text style={styles.warningMessage}>{warning}</Text>
        <Text style={styles.warningAction}>{entries.length === 1 ? '해당 설정 열기' : '자동화 설정 확인'}</Text>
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
  index,
  label,
  onPress,
}: {
  active: boolean;
  entry: TypedAutomationEntryResponse;
  index: number;
  label: string;
  onPress: () => void;
}) {
  const hasWarning = entry.enabled && !entry.ready;
  const pillLabel = active
    ? '진행 중'
    : !entry.enabled
      ? '꺼짐'
      : hasWarning
        ? '경고'
        : '대기';

  return (
    <Pressable
      accessibilityLabel={`${label} 설정 열기`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.summaryRow, pressed && styles.summaryRowPressed]}
    >
      <Text style={styles.entryIndex}>{index + 1}.</Text>
      <View style={styles.summaryCopy}>
        <Text numberOfLines={1} style={styles.summaryTitle}>{label}</Text>
        <Text numberOfLines={2} style={entry.ready ? styles.summaryDetail : styles.warningDetail}>
          {entrySummary(entry)}
        </Text>
      </View>
      <View
        style={[
          styles.rowPill,
          active && styles.rowPillActive,
          hasWarning && styles.rowPillWarning,
          !entry.enabled && styles.rowPillOff,
        ]}
      >
        <Text
          style={[
            styles.rowPillText,
            active && styles.rowPillTextActive,
            hasWarning && styles.rowPillTextWarning,
            !entry.enabled && styles.rowPillTextOff,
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
  hero: { gap: theme.spacing.md },
  warningHero: { borderColor: theme.colors.warningBorder },
  dangerHero: { borderColor: theme.colors.danger },
  heroHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  statusPill: {
    alignItems: 'center',
    flexDirection: 'row',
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
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  idleStatusLabel: { color: theme.colors.textSecondary },
  warningStatusLabel: { color: theme.colors.warning },
  dangerText: { color: theme.colors.danger },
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
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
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
  warningList: {
    borderTopColor: theme.colors.warningBorder,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  warningBlock: {
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
  },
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
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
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
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm, width: '100%' },
  actionButton: { flexGrow: 1, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.md },
  controlHint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  quickTile: {
    flexGrow: 1,
    flexBasis: '47%',
    minWidth: 136,
    minHeight: theme.control.primary,
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.md,
  },
  quickTilePressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  quickCopy: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing.xs,
  },
  quickTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  quickSubtitle: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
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
  emptyText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    paddingHorizontal: theme.layout.cardPadding,
    paddingBottom: theme.layout.cardPadding,
  },
  summaryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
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
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
    flexShrink: 0,
  },
  rowPillActive: { backgroundColor: theme.colors.successSoft },
  rowPillWarning: { backgroundColor: theme.colors.warningSoft },
  rowPillOff: { backgroundColor: theme.colors.surfaceAlt },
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
