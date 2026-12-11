import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { NestableScrollContainer } from 'react-native-draggable-flatlist';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';
import { CardDivider, SectionCard } from '../../../components/SectionCard';
import { formatCompactTimestamp } from '../../../domain/compactTime';
import { groupConsecutiveIdleCycles } from '../../../domain/automationHistory';
import { AUTOMATION_TYPE_METADATA } from '../../../domain/typedAutomation';
import { AppAlert } from '../../../platform/AppAlert';
import { convergenceActionLabel } from '../../../domain/automationConvergence';
import { theme } from '../../../styles/theme';
import { useAutomationEditorBack } from '../useAutomationEditorBack';
import type {
  AutomationConvergenceStatus,
  AutomationHistoryEvent,
  AutomationHistoryCycle,
  AutomationHistoryPage,
  AutomationHistoryStep,
} from '../../../types/api';

type AutomationHistoryScreenProps = {
  onBack: () => void;
  onOpenCaptcha?: () => void;
  load: (cursor?: number) => Promise<AutomationHistoryPage>;
  loadConvergence?: () => Promise<AutomationConvergenceStatus>;
  entryName?: (entryId: number | null) => string | null;
  allowFreshDecision?: (attemptId: number) => Promise<AutomationConvergenceStatus>;
  allowLocalFreshDecision?: (actionId: number) => Promise<AutomationConvergenceStatus>;
};

export function AutomationHistoryScreen({
  onBack,
  onOpenCaptcha,
  load,
  loadConvergence,
  entryName,
  allowFreshDecision,
  allowLocalFreshDecision,
}: AutomationHistoryScreenProps) {
  const [history, setHistory] = useState<AutomationHistoryPage>({ cycles: [], nextCursor: null });
  const [loadingPage, setLoadingPage] = useState<'first' | 'more' | null>('first');
  const [error, setError] = useState<string | null>(null);
  const [convergence, setConvergence] = useState<AutomationConvergenceStatus | null>(null);
  const [convergenceLoading, setConvergenceLoading] = useState(false);
  const [convergenceError, setConvergenceError] = useState<string | null>(null);
  const [releasingKey, setReleasingKey] = useState<string | null>(null);
  const [expandedIdleGroups, setExpandedIdleGroups] = useState<Record<string, boolean>>({});
  useAutomationEditorBack(onBack, releasingKey != null);
  const loaders = useRef({ load, loadConvergence, allowFreshDecision, allowLocalFreshDecision });
  useLayoutEffect(() => { loaders.current = { load, loadConvergence, allowFreshDecision, allowLocalFreshDecision }; });
  const mounted = useRef(false);
  const pageRequest = useRef(0);
  const convergenceRequest = useRef(0);
  const pageBusy = useRef(false);
  const releaseBusy = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pageRequest.current += 1;
      convergenceRequest.current += 1;
      pageBusy.current = false;
      releaseBusy.current = false;
    };
  }, []);
  // 부모의 loader 콜백 교체는 이 화면이 누적한 페이지의 수명주기를 바꾸지 않는다.
  const fetchPage = useCallback(async (next?: number) => {
    if (!mounted.current || (next != null && pageBusy.current)) return;
    pageBusy.current = true;
    const request = ++pageRequest.current;
    const isCurrent = () => mounted.current && request === pageRequest.current;
    setLoadingPage(next == null ? 'first' : 'more');
    setError(null);
    try {
      const page = await loaders.current.load(next);
      if (!isCurrent()) return;
      setHistory((current) => next == null ? page : {
        cycles: [...current.cycles, ...page.cycles], nextCursor: page.nextCursor,
      });
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.message : '자동화 기록을 불러오지 못했습니다.');
    } finally {
      if (isCurrent()) { pageBusy.current = false; setLoadingPage(null); }
    }
  }, []);
  useEffect(() => { void fetchPage(); }, [fetchPage]);
  const refreshConvergence = useCallback(async () => {
    const loader = loaders.current.loadConvergence;
    if (!mounted.current || !loader || releaseBusy.current) return;
    const request = ++convergenceRequest.current;
    const isCurrent = () => mounted.current && request === convergenceRequest.current;
    setConvergenceLoading(true); setConvergenceError(null);
    try {
      const result = await loader();
      if (isCurrent()) setConvergence(result);
    } catch (reason) {
      if (isCurrent()) setConvergenceError(reason instanceof Error ? reason.message : '결과 확인 상태를 불러오지 못했습니다.');
    } finally {
      if (isCurrent()) setConvergenceLoading(false);
    }
  }, []);
  const hasConvergence = loadConvergence != null;
  useEffect(() => { void refreshConvergence(); }, [refreshConvergence, hasConvergence]);
  const refresh = () => {
    if (releaseBusy.current) return;
    void fetchPage();
    void refreshConvergence();
  };
  const release = useCallback(async (id: number, kind: 'remote' | 'local' = 'remote') => {
    const allow = kind === 'local' ? loaders.current.allowLocalFreshDecision : loaders.current.allowFreshDecision;
    if (!mounted.current || !allow || releaseBusy.current) return;
    releaseBusy.current = true;
    // 변경 요청보다 먼저 시작한 GET의 성공·오류 응답을 모두 폐기한다.
    const request = ++convergenceRequest.current;
    const isCurrent = () => mounted.current && request === convergenceRequest.current;
    setConvergenceLoading(false); setReleasingKey(`${kind}:${id}`); setConvergenceError(null);
    try {
      const result = await allow(id);
      if (isCurrent()) {
        setConvergence(result);
        void fetchPage();
      }
    } catch (reason) {
      if (isCurrent()) setConvergenceError(reason instanceof Error ? reason.message : '새 행동 판단을 허용하지 못했습니다.');
    } finally {
      if (isCurrent()) { releaseBusy.current = false; setReleasingKey(null); }
    }
  }, [fetchPage]);
  const confirmRelease = (id: number, kind: 'remote' | 'local', name: string, scope: string, criterion: string) => {
    if (!mounted.current || releaseBusy.current) return;
    AppAlert.alert('새 행동 판단 허용', [
      name,
      `대상 범위 · ${scope}`,
      `허용 전 확인 · ${criterion || 'HOF에서 이전 행동의 결과와 최신 상태를 확인하세요.'}`,
      '최신 상태에서 새 행동을 판단합니다. 이전 행동을 다시 제출하지 않습니다.',
    ].join('\n'), [
      { text: '취소', style: 'cancel' },
      { text: '새 판단 허용', onPress: () => { void release(id, kind); } },
    ]);
  };
  const { cycles, nextCursor } = history;
  const displayEntries = useMemo(() => groupConsecutiveIdleCycles(cycles), [cycles]);
  const loading = loadingPage != null;
  const latestEvent = cycles[0]?.events.at(-1);
  const toggleIdleGroup = useCallback((groupKey: string) => {
    setExpandedIdleGroups((current) => ({ ...current, [groupKey]: !current[groupKey] }));
  }, []);
  const showConvergenceSection = loadConvergence != null && (
    convergenceLoading
    || convergenceError != null
    || convergence?.battleGate != null
    || (convergence?.items.length ?? 0) > 0
    || (convergence?.localResults?.length ?? 0) > 0
  );

  return (
    <View style={styles.scroller}>
      <ScreenHeader
        backAccessibilityLabel="통합 자동화로"
        onBack={onBack}
        right={(
          <PrimaryButton
            accessibilityLabel="자동화 기록 새로고침"
            disabled={releasingKey != null}
            label="새로고침"
            onPress={refresh}
            size="compact"
            variant="secondary"
          />
        )}
        style={styles.header}
        subtitle="실제 판단 순서와 실행·스킵 결과를 시간순으로 확인합니다."
        title="판단 이력"
      />
      <NestableScrollContainer contentContainerStyle={styles.container} style={styles.scroller}>
        {showConvergenceSection ? (
          <SectionCard
            accessibilityLabel="자동화 결과 확인 상태"
            right={convergenceLoading
              ? <ActivityIndicator accessibilityLabel="결과 확인 상태 불러오는 중" color={theme.colors.primary} size="small" />
              : undefined}
            title="중복 실행 방지 상태"
          >
            {convergenceError ? <Text accessibilityRole="alert" style={styles.error}>{convergenceError}</Text> : null}
            {convergence?.battleGate ? (
              <>
                <View style={styles.gateBlock}>
                  <Text style={styles.gateTitle}>전투 관문 대기</Text>
                  <Text style={[styles.convergenceMessage, styles.gateDetail]}>{convergence.battleGate.reason}</Text>
                  <MetaRow label="영향" labelStyle={styles.gateDetail} value={convergence.battleGate.impactScope} valueStyle={styles.metaStrong} />
                  <Text style={[styles.releaseCondition, styles.gateDetail]}>{convergence.battleGate.releaseCondition}</Text>
                  {onOpenCaptcha ? (
                    <PrimaryButton
                      accessibilityLabel="캡차 인증 열기"
                      label="지금 인증하기"
                      onPress={onOpenCaptcha}
                      size="compact"
                      style={styles.releaseButton}
                      variant="primary"
                    />
                  ) : null}
                </View>
                <Text style={styles.nonBattleNotice}>다른 비전투 자동화는 계속 진행됩니다.</Text>
              </>
            ) : null}
            {convergence?.items.map((item) => (
              <View key={item.attemptId} style={styles.convergenceBlock}>
                <View style={styles.convergenceTopRow}>
                  <Text style={styles.convergenceTitle}>{convergenceActionLabel(item.actionKind)}</Text>
                  <Text style={styles.convergenceBadge}>{convergenceResultLabel(item.result)}</Text>
                </View>
                <MetaRow label="영향" value={item.impactScope} valueStyle={styles.metaStrong} />
                {item.result === 'PENDING' ? (
                  <MetaRow label="관측" value={`${item.successfulObservationCount}/5`} valueStyle={styles.observationValue} />
                ) : null}
                <Text style={styles.convergenceMessage}>{item.reasonMessage}</Text>
                <Text style={styles.releaseCondition}>{item.releaseCondition}</Text>
                {item.nextProbeAt ? (
                  <MetaRow label="다음 확인" value={formatCompactTimestamp(item.nextProbeAt)} valueStyle={styles.nextValue} />
                ) : null}
                <DiagnosticDisclosure
                  evidenceCaseId={item.evidenceCaseId}
                  reasonCode={item.reasonCode}
                  scopeKey={item.scopeKey}
                />
                {item.canAllowFreshDecision && allowFreshDecision ? (
                  <PrimaryButton
                    accessibilityLabel={`${convergenceActionLabel(item.actionKind)} 새 행동 판단 허용`}
                    disabled={releasingKey != null}
                    label={releasingKey === `remote:${item.attemptId}` ? '처리 중' : '새 행동 판단 허용'}
                    onPress={() => {
                      const action = convergenceActionLabel(item.actionKind);
                      const name = entryName?.(item.entryId);
                      const target = cycles.flatMap((cycle) => cycle.events).find((event) =>
                        event.entryId === item.entryId && event.targetKey === item.scopeKey && event.targetName)?.targetName;
                      const scope = [target, item.impactScope || item.scopeKey].filter(Boolean).join(' · ');
                      confirmRelease(item.attemptId, 'remote', name ? `${name} · ${action}` : action, scope,
                        '최신 HOF 화면에서 이전 행동의 반영 여부와 대상이 지금 실행 가능한지 확인하세요.');
                    }}
                    size="compact"
                    style={styles.releaseButton}
                    variant="secondary"
                  />
                ) : null}
              </View>
            ))}
            {convergence?.localResults?.map((item) => (
              <View key={`local:${item.actionId}`} style={styles.convergenceBlock}>
                <View style={styles.convergenceTopRow}>
                  <Text style={styles.convergenceTitle}>{actionLabel(item.actionKind)}</Text>
                  <Text style={styles.convergenceBadge}>{item.status === 'RESULT_HELD' ? '후처리 보류' : '후처리 재시도'}</Text>
                </View>
                {item.entryDisplayName ? <MetaRow label="항목" value={item.entryDisplayName} /> : null}
                {item.remoteResult === 'APPLIED' ? <Text style={styles.observation}>원격 적용 확인</Text> : null}
                <MetaRow label="영향" value={item.impactScope} valueStyle={styles.metaStrong} />
                <Text style={styles.convergenceMessage}>{item.reasonMessage}</Text>
                <Text style={styles.releaseCondition}>{item.releaseCondition}</Text>
                {item.nextAttemptAt ? (
                  <MetaRow label="다음 후처리" value={formatCompactTimestamp(item.nextAttemptAt)} valueStyle={styles.nextValue} />
                ) : null}
                <DiagnosticDisclosure
                  evidenceCaseId={item.evidenceCaseId}
                  reasonCode={item.reasonCode}
                />
                {item.canAllowFreshDecision && allowLocalFreshDecision ? (
                  <PrimaryButton
                    accessibilityLabel={`${actionLabel(item.actionKind)} 후처리 보류 새 행동 판단 허용`}
                    disabled={releasingKey != null}
                    label={releasingKey === `local:${item.actionId}` ? '처리 중' : '새 행동 판단 허용'}
                    onPress={() => {
                      const action = actionLabel(item.actionKind);
                      const name = item.entryDisplayName ?? entryName?.(item.entryId);
                      confirmRelease(item.actionId, 'local', name ? `${name} · ${action}` : action,
                        item.impactScope, '최신 HOF 화면에서 이미 반영된 결과를 확인하고 같은 행동을 다시 해도 안전한지 확인하세요.');
                    }}
                    size="compact"
                    style={styles.releaseButton}
                    variant="secondary"
                  />
                ) : null}
              </View>
            ))}
          </SectionCard>
        ) : null}

        {error ? (
          <View style={styles.errorBlock}>
            <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
            <PrimaryButton
              label="다시 시도"
              onPress={() => { void fetchPage(); }}
              size="compact"
              variant="secondary"
            />
          </View>
        ) : null}
        {!loading && cycles.length === 0 && !error ? <Text style={styles.empty}>아직 자동화 기록이 없습니다.</Text> : null}
        <Text style={styles.guideText}>1번부터 확인해 가능한 항목을 실행하고, 불가능한 항목은 스킵합니다. 실행이 끝나거나 끝까지 실행할 항목이 없으면 1번부터 반복합니다.</Text>

        {latestEvent ? (
          <SectionCard
            accessibilityLabel="최근 항목 판단"
            style={styles.statusSummary}
            title={statusSummaryLabel(latestEvent.kind)}
          >
            <Text style={styles.statusTitle}>
              {latestEvent.entryDisplayName ?? (latestEvent.type ? AUTOMATION_TYPE_METADATA[latestEvent.type].label : '시스템')}
              {latestEvent.actionKind ? ` · ${actionLabel(latestEvent.actionKind, latestEvent.type)}` : ''}
            </Text>
            {latestEvent.targetName || latestEvent.targetKey ? (
              <MetaRow label="대상" value={latestEvent.targetName ?? latestEvent.targetKey ?? ''} valueStyle={styles.targetValue} />
            ) : null}
            <Text style={styles.statusMessage}>{displayMessage(latestEvent) || reasonLabel(latestEvent.reasonCode)}</Text>
            <TypedWaitDiagnostic event={latestEvent} />
            {latestEvent.nextRunAt ? (
              <MetaRow label={nextRunLabel(latestEvent)} value={formatCompactTimestamp(latestEvent.nextRunAt)} valueStyle={styles.nextValue} />
            ) : null}
          </SectionCard>
        ) : null}

        {displayEntries.map((entry) => {
          if (entry.kind === 'IDLE_GROUP') {
            const expanded = expandedIdleGroups[entry.key] === true;
            const newestTime = formatCompactTimestamp(entry.cycles[0].startedAt);
            const oldestTime = formatCompactTimestamp(entry.cycles[entry.cycles.length - 1].startedAt);
            const rangeText = newestTime === oldestTime ? newestTime : `${oldestTime} ~ ${newestTime}`;
            return (
              <View key={entry.key} style={styles.idleGroup}>
                <Pressable
                  accessibilityLabel={`실행 없음 ${entry.cycles.length}회 연속, ${expanded ? '접기' : '펼치기'}`}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => toggleIdleGroup(entry.key)}
                  style={({ pressed }) => [styles.idleSummaryRow, pressed && styles.pressed]}
                >
                  {expanded
                    ? <ChevronDown color={theme.colors.textMuted} size={15} />
                    : <ChevronRight color={theme.colors.textMuted} size={15} />}
                  <Text numberOfLines={1} style={styles.idleSummaryTitle}>
                    실행 없음 {entry.cycles.length}회 연속
                  </Text>
                  <Text numberOfLines={1} style={styles.idleSummaryTime}>{rangeText}</Text>
                </Pressable>
                {expanded ? entry.cycles.map((cycle) => (
                  <HistoryCycleCard key={cycle.id} cycle={cycle} />
                )) : null}
              </View>
            );
          }
          return <HistoryCycleCard key={entry.key} cycle={entry.cycle} />;
        })}

        {loading ? <ActivityIndicator accessibilityLabel="자동화 기록 불러오는 중" color={theme.colors.primary} /> : null}
        {nextCursor != null && !loading ? (
          <PrimaryButton
            accessibilityLabel="자동화 기록 더 보기"
            label="더 보기"
            onPress={() => { void fetchPage(nextCursor); }}
            size="compact"
            variant="secondary"
          />
        ) : null}
      </NestableScrollContainer>
    </View>
  );
}

function MetaRow({
  label,
  labelStyle,
  value,
  valueStyle,
}: {
  label: string;
  labelStyle?: StyleProp<TextStyle>;
  value: string;
  valueStyle?: StyleProp<TextStyle>;
}) {
  return (
    <View style={styles.metaRow}>
      <Text style={[styles.metaLabel, labelStyle]}>{label}</Text>
      <Text style={[styles.metaValue, valueStyle]}>{value}</Text>
    </View>
  );
}

function HistoryCycleCard({ cycle }: { cycle: AutomationHistoryCycle }) {
  const steps = historySteps(cycle);
  const cycleTimestamp = formatCompactTimestamp(cycle.startedAt);
  return (
    <SectionCard style={styles.cycle}>
      <View style={styles.cycleHeader}>
        <View style={styles.cycleHeaderCopy}>
          <Text style={styles.time}>{cycleTimestamp}</Text>
          <Text style={styles.cycleMeta}>판단 과정 {cycle.topLevelStepCount ?? steps.length}단계</Text>
        </View>
        <Text style={[styles.resultBadge, cycle.result === 'FATAL' && styles.resultBadgeDanger]}>
          {resultLabel(cycle.result)}
        </Text>
      </View>
      {steps.map((step) => (
        <Fragment key={`step-${step.sequence}-${step.event.id}`}>
          <CardDivider />
          <View style={styles.event}>
            <Text style={styles.sequence}>{step.sequence}</Text>
            <View style={styles.eventCopy}>
              <HistoryEventContent cycleTimestamp={cycleTimestamp} event={step.event} />
              {step.executionEvents.length > 0 ? (
                <View
                  accessibilityLabel={`${step.event.entryDisplayName ?? (step.event.type ? AUTOMATION_TYPE_METADATA[step.event.type].label : '자동화')} 사이클 실행 단계`}
                  style={styles.executionGroup}
                >
                  <Text style={styles.executionHeading}>
                    {step.event.type ? AUTOMATION_TYPE_METADATA[step.event.type].label : '자동화'} 사이클 · 실행
                  </Text>
                  {step.executionEvents.map((event, index) => (
                    <Fragment key={event.id}>
                      {index > 0 ? <CardDivider /> : null}
                      <View style={styles.executionEvent}>
                        <HistoryEventContent cycleTimestamp={cycleTimestamp} event={event} />
                      </View>
                    </Fragment>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        </Fragment>
      ))}
    </SectionCard>
  );
}

function DiagnosticDisclosure({
  reasonCode,
  evidenceCaseId,
  scopeKey,
}: {
  reasonCode?: string | null;
  evidenceCaseId?: string | null;
  scopeKey?: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!reasonCode && !evidenceCaseId && !scopeKey) return null;

  return (
    <View style={styles.disclosureWrapper}>
      <Pressable
        accessibilityLabel={expanded ? '진단 정보 접기' : '진단 정보 보기'}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.disclosureToggle, pressed && styles.pressed]}
      >
        {expanded
          ? <ChevronDown color={theme.colors.textMuted} size={14} />
          : <ChevronRight color={theme.colors.textMuted} size={14} />}
        <Text style={styles.disclosureToggleText}>{expanded ? '진단 정보 접기' : '진단 정보 보기'}</Text>
      </Pressable>
      {expanded ? (
        <View style={styles.disclosureBody}>
          {reasonCode ? <MetaRow label="이유 코드" value={reasonCode} valueStyle={styles.diagnosticCode} /> : null}
          {evidenceCaseId ? <MetaRow label="증거" value={evidenceCaseId} valueStyle={styles.diagnosticCode} /> : null}
          {scopeKey ? <MetaRow label="범위 키" value={scopeKey} valueStyle={styles.diagnosticCode} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function HistoryEventContent({
  cycleTimestamp,
  event,
}: {
  cycleTimestamp: string;
  event: AutomationHistoryEvent;
}) {
  const eventTimestamp = formatCompactTimestamp(event.occurredAt);
  const showEventTime = eventTimestamp !== cycleTimestamp;
  const message = displayMessage(event) || reasonLabel(event.reasonCode);
  const rawScopeKey = event.targetName && event.targetKey && event.targetKey !== event.targetName
    ? event.targetKey
    : null;
  return (
    <View style={styles.eventContent}>
      <View style={styles.eventTopRow}>
        <Text style={styles.eventTitle}>
          {event.entryDisplayName ?? (event.type ? AUTOMATION_TYPE_METADATA[event.type].label : '시스템')} · {event.reasonCode === 'ACTION_PREPARATION_FAILED' && event.kind === 'ACTION_FAILED' ? '준비 실패' : kindLabel(event.kind)}
        </Text>
        {showEventTime ? <Text style={styles.eventTime}>{eventTimestamp}</Text> : null}
      </View>
      {event.targetName || event.targetKey ? (
        <MetaRow label="대상" value={event.targetName ?? event.targetKey ?? ''} valueStyle={styles.metaStrong} />
      ) : null}
      {event.presetName || event.presetId || event.actionKind ? (
        <View style={styles.details}>
          {event.actionKind ? <Text style={styles.detailChip}>동작 {actionLabel(event.actionKind, event.type)}</Text> : null}
          {event.presetName || event.presetId ? <Text style={styles.detailChip}>프리셋 {event.presetName ?? `저장된 프리셋 ${event.presetId}`}</Text> : null}
        </View>
      ) : null}
      <MetaRow label={messageLabel(event.kind)} value={message} />
      <TypedWaitDiagnostic event={event} />
      {event.nextRunAt ? (
        <MetaRow label={nextRunLabel(event)} value={formatCompactTimestamp(event.nextRunAt)} valueStyle={styles.nextValue} />
      ) : null}
      <DiagnosticDisclosure reasonCode={event.reasonCode} scopeKey={rawScopeKey} />
    </View>
  );
}

function historySteps(cycle: AutomationHistoryCycle): AutomationHistoryStep[] {
  if (cycle.steps) return cycle.steps;
  const selectedIndex = cycle.events.findIndex((event) => event.kind === 'SELECTED'
    && (cycle.selectedEntryId == null || event.entryId === cycle.selectedEntryId));
  if (selectedIndex < 0) {
    return cycle.events.map((event, index) => ({ sequence: index + 1, event, executionEvents: [] }));
  }
  const decisionEvents = cycle.events.slice(0, selectedIndex + 1);
  const selected = decisionEvents[selectedIndex];
  const executionEvents = cycle.events.slice(selectedIndex + 1);
  const children = executionEvents.filter((event) => event.entryId === selected.entryId
    || (event.entryId == null && event.type === selected.type));
  const standalone = executionEvents.filter((event) => !children.includes(event));
  return [
    ...decisionEvents.map((event, index) => ({
      sequence: index + 1,
      event,
      executionEvents: index === selectedIndex ? children : [],
    })),
    ...standalone.map((event, index) => ({
      sequence: decisionEvents.length + index + 1,
      event,
      executionEvents: [],
    })),
  ];
}
function resultLabel(value: AutomationHistoryCycle['result']) { return ({ ACTION_SELECTED: '행동 선택', WAITING: '대기', IDLE: '실행 없음', FATAL: '중지' } as const)[value]; }
function kindLabel(value: AutomationHistoryCycle['events'][number]['kind']) { return ({ EVALUATED: '판단', SELECTED: '선택', WAITING: '대기', SKIPPED: '스킵', CONFIGURATION_WARNING: '설정 경고', ACTION_STARTED: '실행 시작', ACTION_SUCCEEDED: '성공', ACTION_FAILED: '실패', CYCLE_COMPLETED: '사이클 완료', CYCLE_ABORTED: '사이클 중단' } as const)[value]; }
function messageLabel(value: AutomationHistoryCycle['events'][number]['kind']) { return ['EVALUATED', 'SELECTED', 'WAITING', 'SKIPPED', 'CONFIGURATION_WARNING'].includes(value) ? '판단 기준' : '처리 결과'; }
function statusSummaryLabel(kind: AutomationHistoryCycle['events'][number]['kind']) { return kind === 'ACTION_FAILED' ? '최근 막힘 사유' : kind === 'WAITING' ? '최근 항목 대기 사유' : kind === 'SKIPPED' ? '최근 항목 스킵 사유' : '최근 자동화 단계'; }
function nextRunLabel(event: AutomationHistoryEvent) { return event.entryId == null ? '다음 확인' : '해당 항목 재확인'; }
function TypedWaitDiagnostic({ event }: { event: AutomationHistoryEvent }) {
  if (!event.diagnosticKind) return null;
  const isAlert = RAID_ALERT_DIAGNOSTICS.has(event.diagnosticKind);
  return (
    <View
      accessible={isAlert || undefined}
      accessibilityRole={isAlert ? 'alert' : undefined}
      accessibilityLiveRegion={isAlert ? 'assertive' : undefined}
      style={styles.typedDiagnostic}
    >
      <MetaRow label="구분" value={diagnosticKindLabel(event.diagnosticKind)} valueStyle={styles.typedDiagnosticTitle} />
      {event.cooldownSource ? <MetaRow label="출처" value={cooldownSourceLabel(event.cooldownSource)} /> : null}
      {event.impactScope ? <MetaRow label="영향" value={impactScopeLabel(event.impactScope)} valueStyle={styles.metaStrong} /> : null}
      {event.releaseCondition ? <MetaRow label="해제" value={event.releaseCondition} /> : null}
      {event.impactScope === 'RAID_ONLY' ? <Text style={styles.nonBattleNotice}>다른 자동화는 계속 진행됩니다.</Text> : null}
    </View>
  );
}
const RAID_ALERT_DIAGNOSTICS = new Set<NonNullable<AutomationHistoryEvent['diagnosticKind']>>([
  'RAID_COOLDOWN_OBSERVATION_HELD',
  'RAID_REWARD_OBSERVATION_HELD',
  'RAID_BATTLE_RESULT_UNKNOWN',
  'RAID_REWARD_RESULT_HELD',
]);
function diagnosticKindLabel(value: NonNullable<AutomationHistoryEvent['diagnosticKind']>) {
  return ({
    RAID_HOF_COOLDOWN: 'HOF 관측 쿨타임',
    RAID_SINGLE_TARGET_TIMER: '단일 대상 추정 타이머',
    RAID_LOCAL_SAFETY_GATE: '로컬 안전 게이트',
    RAID_DEPLOYMENT_SAFETY_GATE: '배포 전환 안전 게이트',
    RAID_COOLDOWN_OBSERVATION_AMBIGUOUS: '쿨타임 관측 모호',
    RAID_COOLDOWN_OBSERVATION_HELD: '쿨타임 관측 수동 확인 필요',
    RAID_EXPLICIT_COOLDOWN_WAIT: '명시적 쿨타임 대기',
    RAID_REWARD_CONFIRMATION_WAIT: '보상 확인 대기',
    RAID_REWARD_RESULT_RECHECK: '보상 결과 재확인',
    RAID_REWARD_OBSERVATION_HELD: '보상 상태 관측 수동 확인 필요',
    RAID_BATTLE_RESULT_UNKNOWN: '레이드 전투 결과 미확정',
    RAID_REWARD_RESULT_HELD: '레이드 보상 수동 확인 필요',
  } as const)[value];
}
function cooldownSourceLabel(value: NonNullable<AutomationHistoryEvent['cooldownSource']>) {
  return ({
    HOF_DIRECT: 'HOF 직접 관측',
    HOF_SINGLE_TARGET_INFERENCE: 'HOF 단일 대상 타이머',
    LOCAL_FALLBACK: '로컬 안전 시간',
    DEPLOYMENT_FALLBACK: '배포 전환 안전 시간',
  } as const)[value];
}
function impactScopeLabel(value: NonNullable<AutomationHistoryEvent['impactScope']>) {
  return ({ RAID_ONLY: '레이드 전투만' } as const)[value];
}
function actionLabel(value: string, type?: AutomationHistoryCycle['events'][number]['type']) {
  if (value === 'START') return type === 'FISHING' ? '낚시 시작' : type === 'RAID' ? '전투 시작' : '시작';
  return ({ COLOSSEUM: '콜로세움 도전', COLOSSEUM_CHALLENGE: '콜로세움 도전', BATTLE: '전투', BATTLE_MAP: '전투 맵 실행', ADVENTURE_MAP: '모험 맵 실행', QUEST_BATTLE: '퀘스트 전투', FISHING_TOWN: '낚시 진행', RAID_TOWN: '레이드 진행', HOME_QUEST: '자택 퀘스트 진행', CATCH: '낚기', REGISTER: '파티 등록', REWARD: '보상 수령', REFRESH: '상태 갱신', RESET: '레이드 리셋', WAIT: '대기', QUEST_ACCEPT: '퀘스트 수락', QUEST_CLAIM: '퀘스트 보상', HOME_ACCEPT: '자택 퀘스트 수락', HOME_CLAIM: '자택 퀘스트 완료', CYCLE_ABORT: '사이클 중단', RAID_CYCLE_ABORT: '레이드 사이클 중단' } as Record<string, string>)[value] ?? '자동화 작업';
}
function displayMessage(event: AutomationHistoryCycle['events'][number]) {
  const action = event.actionKind ? actionLabel(event.actionKind, event.type) : '자동화 작업';
  const exact = event.message.trim();
  if (exact === '자동화 행동을 시작했습니다.') return `${action}을 시작했습니다.`;
  if (exact === '자동화 행동을 완료했습니다.') return `${action}을 완료했습니다.`;
  if (exact === 'HOF 로그인 세션이 만료되었습니다.') return 'HOF 로그인 유효 시간이 끝나 저장된 로그인 정보로 다시 연결을 시도합니다.';
  if (event.type === 'FISHING' && exact.includes('다음 동작이 START입니다')) {
    return exact.replace('낚시 화면의 다음 동작이 START입니다.', '낚시 화면에서 ‘낚시 시작’ 버튼을 확인했습니다.');
  }
  if (event.type === 'FISHING' && exact.includes('다음 동작이 CATCH입니다')) {
    return exact.replace('낚시 화면의 다음 동작이 CATCH입니다.', '낚시 화면에서 ‘낚기’ 버튼을 확인했습니다.');
  }
  return exact
    .replaceAll('FISHING_TOWN', '낚시 진행')
    .replaceAll('RAID_TOWN', '레이드 진행')
    .replaceAll('QUEST_CLAIM', '퀘스트 보상 수령')
    .replaceAll('QUEST_ACCEPT', '퀘스트 수락')
    .replaceAll('QUEST_BATTLE', '퀘스트 전투')
    .replaceAll('BATTLE_MAP', '전투 맵 실행')
    .replaceAll('ADVENTURE_MAP', '모험 맵 실행');
}
function reasonLabel(value: string) {
  if (value === 'RUNNABLE') return '현재 조건을 통과해 이 작업을 선택함';
  if (value === 'ACTION_STARTED') return '선택한 요청을 HOF에 실행 중';
  if (value === 'TYPED_ACTION_COMPLETED') return '요청 처리와 후속 상태 저장을 완료함';
  if (value === 'TYPED_SHARED_COOLDOWN_SKIPPED') return '공유 쿨다운을 확인해 다음 판단으로 넘김';
  if (value.includes('AMBIGUOUS')) return '요청 결과가 불확실해 중복 실행 없이 상태를 재확인함';
  if (value.includes('DEFERRED')) return 'HOF 서버 응답 지연으로 현재 단계를 보존하고 재시도함';
  if (value.includes('COOLDOWN')) return '쿨다운으로 지금은 실행할 수 없음';
  if (value.includes('DAILY_LIMIT')) return '오늘 실행 가능한 횟수를 모두 사용함';
  if (value.includes('PRESET') || value.includes('PARTY') || value.includes('TARGET_MISSING')) return '필수 자동화 설정을 확인해야 함';
  if (value === 'NO_RUNNABLE_ACTION') return '현재 실행 조건을 만족하는 작업이 없음';
  if (value === 'ACTION_PREPARATION_FAILED') return '준비 단계에서 전송하지 않고 해당 대상을 잠시 보류함';
  if (value === 'ACTION_FAILED') return '실행 중 오류가 발생해 자동 재시도 대상으로 전환됨';
  return '해당 시점의 자동화 판단 결과';
}
function convergenceResultLabel(value: AutomationConvergenceStatus['items'][number]['result']) {
  return value === 'PENDING' ? '결과 확인 중' : value === 'HELD' ? '보류된 결과' : value === 'RESULT_UNOBSERVED' ? '결과 미관측' : '확인 완료';
}

const styles = StyleSheet.create({
  scroller: { flex: 1 },
  header: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.sm,
  },
  container: {
    gap: theme.layout.sectionGap,
    paddingTop: theme.layout.screenPadding,
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.xl,
  },
  guideText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  gateBlock: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.sm,
    gap: theme.spacing.xs,
    padding: theme.layout.cardPadding,
  },
  gateTitle: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  gateDetail: {
    color: theme.colors.text,
  },
  convergenceBlock: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.sm,
    gap: theme.spacing.xs,
    padding: theme.layout.cardPadding,
  },
  convergenceTopRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  convergenceBadge: {
    backgroundColor: theme.colors.infoSoft,
    borderRadius: theme.radius.pill,
    color: theme.colors.info,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
    overflow: 'hidden',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  convergenceTitle: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  convergenceMessage: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  observation: {
    color: theme.colors.info,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  observationValue: {
    color: theme.colors.info,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  releaseCondition: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  nonBattleNotice: {
    color: theme.colors.success,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  releaseButton: { marginTop: theme.spacing.xs },
  statusSummary: {
    borderColor: theme.colors.primaryBorder,
  },
  statusTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  statusMessage: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  targetValue: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  typedDiagnostic: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.sm,
    gap: theme.spacing.xs,
    padding: theme.spacing.md,
  },
  typedDiagnosticTitle: {
    color: theme.colors.info,
    fontWeight: theme.fontWeight.semibold,
  },
  idleGroup: { gap: theme.spacing.sm },
  idleSummaryRow: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.sm,
    minHeight: theme.control.touchTarget,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.sm,
  },
  idleSummaryTitle: {
    color: theme.colors.textSecondary,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  idleSummaryTime: {
    color: theme.colors.textMuted,
    flexShrink: 0,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  cycle: { gap: theme.spacing.sm },
  cycleHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  cycleHeaderCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  time: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  cycleMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  resultBadge: {
    backgroundColor: theme.colors.successSoft,
    borderRadius: theme.radius.pill,
    color: theme.colors.success,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
    overflow: 'hidden',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  resultBadgeDanger: {
    backgroundColor: theme.colors.dangerSoft,
    color: theme.colors.danger,
  },
  event: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  sequence: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
    width: 18,
  },
  eventCopy: { flex: 1, minWidth: 0, gap: theme.spacing.sm },
  eventContent: { gap: theme.spacing.xs },
  eventTopRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  eventTitle: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  eventTime: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  metaRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  metaLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    width: 64,
    flexShrink: 0,
  },
  metaValue: {
    color: theme.colors.textSecondary,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  metaStrong: {
    color: theme.colors.text,
    fontWeight: theme.fontWeight.medium,
  },
  nextValue: {
    color: theme.colors.info,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.xs,
  },
  detailChip: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.pill,
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    overflow: 'hidden',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  disclosureWrapper: { gap: theme.spacing.xs },
  disclosureToggle: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: theme.spacing.xs,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  disclosureToggleText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  disclosureBody: {
    backgroundColor: theme.colors.header,
    borderRadius: theme.radius.sm,
    gap: theme.spacing.xs,
    padding: theme.spacing.md,
  },
  diagnosticCode: {
    color: theme.colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  executionGroup: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.sm,
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
  },
  executionHeading: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  executionEvent: { gap: theme.spacing.xs },
  empty: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    color: theme.colors.textMuted,
    padding: theme.spacing.xl,
    textAlign: 'center',
  },
  errorBlock: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    gap: theme.spacing.sm,
    padding: theme.layout.cardPadding,
  },
  error: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.danger,
  },
  pressed: { opacity: 0.78 },
});
