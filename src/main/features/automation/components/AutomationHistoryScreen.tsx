import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { NestableScrollContainer } from 'react-native-draggable-flatlist';
import { AUTOMATION_TYPE_METADATA } from '../../../domain/typedAutomation';
import { AppAlert } from '../../../platform/AppAlert';
import { theme } from '../../../styles/theme';
import type {
  AutomationConvergenceActionKind,
  AutomationConvergenceStatus,
  AutomationHistoryEvent,
  AutomationHistoryCycle,
  AutomationHistoryPage,
  AutomationHistoryStep,
} from '../../../types/api';

type AutomationHistoryScreenProps = {
  onBack: () => void;
  load: (cursor?: number) => Promise<AutomationHistoryPage>;
  loadConvergence?: () => Promise<AutomationConvergenceStatus>;
  allowFreshDecision?: (attemptId: number) => Promise<AutomationConvergenceStatus>;
  allowLocalFreshDecision?: (actionId: number) => Promise<AutomationConvergenceStatus>;
};

export function AutomationHistoryScreen({
  onBack,
  load,
  loadConvergence,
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
      if (isCurrent()) setConvergence(result);
    } catch (reason) {
      if (isCurrent()) setConvergenceError(reason instanceof Error ? reason.message : '새 행동 판단을 허용하지 못했습니다.');
    } finally {
      if (isCurrent()) { releaseBusy.current = false; setReleasingKey(null); }
    }
  }, []);
  const confirmRelease = (id: number, kind: 'remote' | 'local') => {
    if (!mounted.current || releaseBusy.current) return;
    AppAlert.alert(kind === 'local' ? '후처리 보류 해제' : '자동화 보류 해제', '이 범위를 최신 상태에서 다시 판단합니다. 이전 행동을 다시 제출하지 않습니다.', [
      { text: '취소', style: 'cancel' },
      { text: '새 판단 허용', onPress: () => { void release(id, kind); } },
    ]);
  };
  const { cycles, nextCursor } = history;
  const loading = loadingPage != null;
  const latestEvent = cycles[0]?.events.at(-1);
  return <View style={styles.scroller}>
    <View style={styles.header}>
      <Pressable accessibilityLabel="통합 자동화로" accessibilityRole="button" onPress={onBack} style={styles.back}>
        <ArrowLeft color={theme.colors.text} size={20} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title}>자동화 기록</Text>
        <Text style={styles.subtitle}>실제 판단 순서와 실행·스킵 결과를 시간순으로 확인합니다.</Text>
      </View>
      <Pressable
        accessibilityLabel="자동화 기록 새로고침"
        accessibilityRole="button"
        accessibilityState={{ busy: loadingPage === 'first' || convergenceLoading }}
        disabled={releasingKey != null}
        onPress={refresh}
        style={styles.refreshButton}
      >
        <Text style={styles.refreshText}>새로고침</Text>
      </Pressable>
    </View>
    <NestableScrollContainer contentContainerStyle={styles.container} style={styles.scroller}>
    {loadConvergence ? <View accessibilityLabel="자동화 결과 확인 상태" style={styles.convergenceSection}>
      <View style={styles.convergenceHeader}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.convergenceEyebrow}>현재 결과 확인</Text>
          <Text style={styles.convergenceHeading}>중복 실행 방지 상태</Text>
        </View>
        {convergenceLoading ? <ActivityIndicator accessibilityLabel="결과 확인 상태 불러오는 중" color={theme.colors.accentGreen} /> : null}
      </View>
      {convergenceError ? <Text accessibilityRole="alert" style={styles.error}>{convergenceError}</Text> : null}
      {convergence?.battleGate ? <View style={styles.gateCard}>
        <Text style={styles.gateTitle}>전투 캡차 대기</Text>
        <Text style={styles.convergenceMessage}>{convergence.battleGate.reason}</Text>
        <Text style={styles.scope}>영향  {convergence.battleGate.impactScope}</Text>
        <Text style={styles.releaseCondition}>{convergence.battleGate.releaseCondition}</Text>
        <Text style={styles.nonBattleNotice}>다른 비전투 자동화는 계속 진행됩니다.</Text>
      </View> : null}
      {convergence?.items.map((item) => <View key={item.attemptId} style={styles.convergenceCard}>
        <Text style={styles.convergenceResult}>{convergenceResultLabel(item.result)}</Text>
        <Text style={styles.convergenceTitle}>{convergenceActionLabel(item.actionKind)}</Text>
        <Text style={styles.scope}>영향  {item.impactScope}</Text>
        {item.result === 'PENDING' ? <Text style={styles.observation}>관측 {item.successfulObservationCount}/5</Text> : null}
        <Text style={styles.convergenceMessage}>{item.reasonMessage}</Text>
        {item.reasonCode ? <Text style={styles.diagnostic}>이유 코드  {item.reasonCode}</Text> : null}
        {item.evidenceCaseId ? <Text style={styles.diagnostic}>증거  {item.evidenceCaseId}</Text> : null}
        <Text style={styles.releaseCondition}>{item.releaseCondition}</Text>
        {item.nextProbeAt ? <Text style={styles.next}>다음 확인 {new Date(item.nextProbeAt).toLocaleString('ko-KR')}</Text> : null}
        {item.canAllowFreshDecision && allowFreshDecision ? <Pressable
          accessibilityLabel={`${convergenceActionLabel(item.actionKind)} 새 행동 판단 허용`}
          accessibilityRole="button"
          disabled={releasingKey != null}
          onPress={() => confirmRelease(item.attemptId, 'remote')}
          style={styles.releaseButton}
        ><Text style={styles.releaseButtonText}>{releasingKey === `remote:${item.attemptId}` ? '처리 중' : '새 행동 판단 허용'}</Text></Pressable> : null}
      </View>)}
      {convergence?.localResults?.map((item) => <View key={`local:${item.actionId}`} style={styles.convergenceCard}>
        <Text style={styles.convergenceResult}>{item.status === 'RESULT_HELD' ? '후처리 보류' : '후처리 재시도'}</Text>
        <Text style={styles.convergenceTitle}>{actionLabel(item.actionKind)}</Text>
        {item.entryDisplayName ? <Text style={styles.scope}>{item.entryDisplayName}</Text> : null}
        {item.remoteResult === 'APPLIED' ? <Text style={styles.observation}>원격 적용 확인</Text> : null}
        <Text style={styles.scope}>영향  {item.impactScope}</Text>
        <Text style={styles.convergenceMessage}>{item.reasonMessage}</Text>
        <Text style={styles.diagnostic}>이유 코드  {item.reasonCode}</Text>
        {item.evidenceCaseId ? <Text style={styles.diagnostic}>증거  {item.evidenceCaseId}</Text> : null}
        <Text style={styles.releaseCondition}>{item.releaseCondition}</Text>
        {item.nextAttemptAt ? <Text style={styles.next}>다음 후처리 {new Date(item.nextAttemptAt).toLocaleString('ko-KR')}</Text> : null}
        {item.canAllowFreshDecision && allowLocalFreshDecision ? <Pressable
          accessibilityLabel={`${actionLabel(item.actionKind)} 후처리 보류 새 행동 판단 허용`}
          accessibilityRole="button"
          disabled={releasingKey != null}
          onPress={() => confirmRelease(item.actionId, 'local')}
          style={styles.releaseButton}
        ><Text style={styles.releaseButtonText}>{releasingKey === `local:${item.actionId}` ? '처리 중' : '새 행동 판단 허용'}</Text></Pressable> : null}
      </View>)}
      {!convergenceLoading && convergence && !convergence.battleGate && convergence.items.length === 0 && !convergence.localResults?.length ? <Text style={styles.convergenceEmpty}>현재 결과를 재확인 중인 행동이 없습니다.</Text> : null}
    </View> : null}
    {error ? <><Text accessibilityRole="alert" style={styles.error}>{error}</Text><Pressable accessibilityRole="button" onPress={() => { void fetchPage(); }}><Text style={styles.link}>다시 시도</Text></Pressable></> : null}
    {!loading && cycles.length === 0 && !error ? <Text style={styles.empty}>아직 자동화 기록이 없습니다.</Text> : null}
    <Text style={styles.statusMessage}>1번부터 확인해 가능한 항목을 실행하고, 불가능한 항목은 스킵합니다. 실행이 끝나거나 끝까지 실행할 항목이 없으면 1번부터 반복합니다.</Text>
    {latestEvent ? <View accessibilityLabel="최근 항목 판단" style={styles.statusSummary}>
      <Text style={styles.statusEyebrow}>{statusSummaryLabel(latestEvent.kind)}</Text>
      <Text style={styles.statusTitle}>{latestEvent.entryDisplayName ?? (latestEvent.type ? AUTOMATION_TYPE_METADATA[latestEvent.type].label : '시스템')}{latestEvent.actionKind ? ` · ${actionLabel(latestEvent.actionKind, latestEvent.type)}` : ''}</Text>
      {latestEvent.targetName || latestEvent.targetKey ? <Text style={styles.target}>대상  {latestEvent.targetName ?? latestEvent.targetKey}</Text> : null}
      <Text style={styles.statusMessage}>{displayMessage(latestEvent)}</Text>
      <Text style={styles.statusDiagnostic}>현재 판단  {diagnosticSummary(latestEvent)}</Text>
      <TypedWaitDiagnostic event={latestEvent} />
      {latestEvent.nextRunAt ? <Text style={styles.next}>{nextRunLabel(latestEvent)} {new Date(latestEvent.nextRunAt).toLocaleString('ko-KR')}</Text> : null}
    </View> : null}
    {cycles.map((cycle) => {
      const steps = historySteps(cycle);
      return <View key={cycle.id} style={styles.cycle}>
        <View style={styles.cycleHeader}><View><Text style={styles.time}>{new Date(cycle.startedAt).toLocaleString('ko-KR')}</Text><Text style={styles.cycleMeta}>판단 과정 {cycle.topLevelStepCount ?? steps.length}단계</Text></View><Text style={styles.result}>{resultLabel(cycle.result)}</Text></View>
        {steps.map((step) => <View key={`step-${step.sequence}-${step.event.id}`} style={styles.event}>
          <Text style={styles.sequence}>{step.sequence}</Text><View style={styles.eventCopy}>
            <HistoryEventContent event={step.event} />
            {step.executionEvents.length > 0 ? <View
              accessibilityLabel={`${step.event.entryDisplayName ?? (step.event.type ? AUTOMATION_TYPE_METADATA[step.event.type].label : '자동화')} 사이클 실행 단계`}
              style={styles.executionGroup}
            >
              <Text style={styles.executionHeading}>{step.event.type ? AUTOMATION_TYPE_METADATA[step.event.type].label : '자동화'} 사이클 · 실행</Text>
              {step.executionEvents.map((event) => <View key={event.id} style={styles.executionEvent}>
                <HistoryEventContent event={event} />
              </View>)}
            </View> : null}
          </View>
        </View>)}
      </View>;
    })}
    {loading ? <ActivityIndicator accessibilityLabel="자동화 기록 불러오는 중" color={theme.colors.accentGreen} /> : null}
    {nextCursor != null && !loading ? <Pressable accessibilityLabel="자동화 기록 더 보기" accessibilityRole="button" onPress={() => { void fetchPage(nextCursor); }} style={styles.more}><Text style={styles.moreText}>더 보기</Text></Pressable> : null}
  </NestableScrollContainer></View>;
}
function HistoryEventContent({ event }: { event: AutomationHistoryEvent }) {
  return <>
    <Text style={styles.eventTitle}>{event.entryDisplayName ?? (event.type ? AUTOMATION_TYPE_METADATA[event.type].label : '시스템')} · {event.reasonCode === 'ACTION_PREPARATION_FAILED' && event.kind === 'ACTION_FAILED' ? '준비 실패' : kindLabel(event.kind)}</Text>
    <Text style={styles.eventTime}>기록 시각  {new Date(event.occurredAt).toLocaleString('ko-KR')}</Text>
    {event.targetName || event.targetKey ? <View style={styles.factGroup}><Text style={styles.fact}><Text style={styles.factLabel}>대상  </Text>{event.targetName ?? event.targetKey}</Text></View> : null}
    {event.presetName || event.presetId || event.actionKind ? <View style={styles.details}>{event.actionKind ? <Text style={styles.detailChip}>동작 {actionLabel(event.actionKind, event.type)}</Text> : null}{event.presetName || event.presetId ? <Text style={styles.detailChip}>프리셋 {event.presetName ?? `저장된 프리셋 ${event.presetId}`}</Text> : null}</View> : null}
    <Text style={styles.message}><Text style={styles.criteria}>{messageLabel(event.kind)}  </Text>{displayMessage(event)}</Text>
    <Text style={styles.diagnostic}>판단 내용  {diagnosticSummary(event)}</Text>
    <TypedWaitDiagnostic event={event} />
    {event.nextRunAt ? <Text style={styles.next}>{nextRunLabel(event)} {new Date(event.nextRunAt).toLocaleString('ko-KR')}</Text> : null}
  </>;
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
  return <View accessible={isAlert || undefined} accessibilityRole={isAlert ? 'alert' : undefined} accessibilityLiveRegion={isAlert ? 'assertive' : undefined} style={styles.typedDiagnostic}>
    <Text style={styles.typedDiagnosticTitle}>구분  {diagnosticKindLabel(event.diagnosticKind)}</Text>
    {event.cooldownSource ? <Text style={styles.diagnostic}>출처  {cooldownSourceLabel(event.cooldownSource)}</Text> : null}
    {event.impactScope ? <Text style={styles.scope}>영향  {impactScopeLabel(event.impactScope)}</Text> : null}
    {event.releaseCondition ? <Text style={styles.releaseCondition}>해제  {event.releaseCondition}</Text> : null}
    {event.impactScope === 'RAID_ONLY' ? <Text style={styles.nonBattleNotice}>다른 자동화는 계속 진행됩니다.</Text> : null}
  </View>;
}
const RAID_ALERT_DIAGNOSTICS = new Set<NonNullable<AutomationHistoryEvent['diagnosticKind']>>([
  'RAID_COOLDOWN_OBSERVATION_HELD',
  'RAID_REWARD_OBSERVATION_HELD',
  'RAID_BATTLE_RESULT_UNKNOWN',
  'RAID_REWARD_RESULT_HELD',
]);
function diagnosticSummary(event: AutomationHistoryEvent) {
  return event.diagnosticKind ? diagnosticKindLabel(event.diagnosticKind) : reasonLabel(event.reasonCode);
}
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
function convergenceActionLabel(value: AutomationConvergenceActionKind) {
  return ({ QUEST_ACCEPT: '퀘스트 수락', QUEST_CLAIM: '퀘스트 보상', QUEST_BATTLE: '퀘스트 전투', HOME_ACCEPT: '자택 퀘스트 수락', HOME_CLAIM: '자택 퀘스트 완료', MAP_BATTLE: '전투 맵 실행', ADVENTURE_BATTLE: '모험 맵 전투', UNION_BATTLE: '유니온 전투', FISHING_START: '낚시 시작', FISHING_CATCH: '낚기', FISHING_OBSTRUCTION_BATTLE: '낚시 방해 전투', RAID_RESET: '레이드 리셋', RAID_REGISTER: '레이드 등록', RAID_START: '레이드 시작', RAID_REWARD: '레이드 보상', RAID_REFRESH: '레이드 상태 갱신', RAID_BATTLE: '레이드 전투', RAID_CYCLE_ABORT: '레이드 사이클 종료' } as const)[value];
}
function convergenceResultLabel(value: AutomationConvergenceStatus['items'][number]['result']) {
  return value === 'PENDING' ? '결과 확인 중' : value === 'HELD' ? '보류된 결과' : value === 'RESULT_UNOBSERVED' ? '결과 미관측' : '확인 완료';
}
const styles = StyleSheet.create({ scroller: { flex: 1 }, container: { gap: theme.spacing.md, padding: theme.spacing.lg, paddingBottom: theme.spacing.xl }, header: { paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, alignItems: 'center', backgroundColor: theme.colors.background, flexDirection: 'row', gap: theme.spacing.xs }, back: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44, minHeight: theme.control.touch, minWidth: theme.control.touch, }, title: { color: theme.colors.text, fontSize: theme.fontSize.title, fontWeight: '900' }, subtitle: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, marginTop: theme.spacing.hairline }, convergenceSection: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.xs, padding: theme.spacing.md }, convergenceHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, convergenceEyebrow: { color: theme.colors.accentBlue, fontSize: theme.fontSize.small, fontWeight: '900' }, convergenceHeading: { color: theme.colors.text, fontSize: theme.fontSize.body, fontWeight: '900', marginTop: theme.spacing.hairline }, refreshButton: { alignItems: 'center', borderColor: theme.colors.border, borderRadius: theme.radius.md, borderWidth: 1, justifyContent: 'center', paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.xs, minHeight: theme.control.touch, minWidth: theme.control.touch, }, refreshText: { color: theme.colors.text, fontSize: theme.fontSize.caption, fontWeight: '800' }, gateCard: { backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.danger, borderRadius: theme.radius.md, borderWidth: 1, padding: theme.spacing.sm }, gateTitle: { color: theme.colors.danger, fontSize: theme.fontSize.body, fontWeight: '900' }, convergenceCard: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, padding: theme.spacing.sm }, convergenceResult: { color: theme.colors.accentBlue, fontSize: theme.fontSize.small, fontWeight: '900' }, convergenceTitle: { color: theme.colors.text, fontSize: theme.fontSize.body, fontWeight: '900', marginTop: theme.spacing.hairline }, convergenceMessage: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, marginTop: theme.spacing.xs }, scope: { color: theme.colors.text, fontSize: theme.fontSize.caption, fontWeight: '700', marginTop: theme.spacing.xs }, observation: { color: theme.colors.accentBlue, fontSize: theme.fontSize.caption, fontWeight: '900', marginTop: theme.spacing.xs }, releaseCondition: { color: theme.colors.textMuted, fontSize: theme.fontSize.small, lineHeight: theme.lineHeight.caption, marginTop: theme.spacing.hairline }, nonBattleNotice: { color: theme.colors.accentGreen, fontSize: theme.fontSize.small, fontWeight: '800', marginTop: theme.spacing.xs }, releaseButton: { alignItems: 'center', borderColor: theme.colors.accentBlue, borderRadius: theme.radius.md, borderWidth: 1, marginTop: theme.spacing.xs, minHeight: theme.control.touch, justifyContent: 'center', minWidth: theme.control.touch, }, releaseButtonText: { color: theme.colors.accentBlue, fontSize: theme.fontSize.caption, fontWeight: '900' }, convergenceEmpty: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, paddingVertical: theme.spacing.xs, textAlign: 'center' }, statusSummary: { backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.accentBlue, borderRadius: theme.radius.md, borderWidth: 1, padding: theme.spacing.md }, statusEyebrow: { color: theme.colors.accentBlue, fontSize: theme.fontSize.caption, fontWeight: '900' }, statusTitle: { color: theme.colors.text, fontSize: theme.fontSize.body, fontWeight: '900', marginTop: theme.spacing.xs }, statusMessage: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, marginTop: theme.spacing.xs }, statusDiagnostic: { color: theme.colors.accentBlue, fontSize: theme.fontSize.small, lineHeight: theme.lineHeight.caption, marginTop: theme.spacing.xs }, typedDiagnostic: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.md, marginTop: theme.spacing.xs, padding: theme.spacing.xs }, typedDiagnosticTitle: { color: theme.colors.accentBlue, fontSize: theme.fontSize.caption, fontWeight: '900' }, cycle: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.xs, padding: theme.spacing.md }, cycleHeader: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between' }, time: { color: theme.colors.text, fontSize: theme.fontSize.caption, fontWeight: '800' }, cycleMeta: { color: theme.colors.textMuted, fontSize: theme.fontSize.small, marginTop: theme.spacing.hairline }, result: { color: theme.colors.accentGreen, fontSize: theme.fontSize.caption, fontWeight: '800' }, event: { alignItems: 'flex-start', borderTopColor: theme.colors.border, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: theme.spacing.xs, paddingTop: theme.spacing.xs }, sequence: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, width: 18 }, eventCopy: { flex: 1 }, eventTitle: { color: theme.colors.text, fontSize: theme.fontSize.caption, fontWeight: '800' }, eventTime: { color: theme.colors.textMuted, fontSize: theme.fontSize.small, marginTop: theme.spacing.hairline }, target: { color: theme.colors.accentGreen, fontSize: theme.fontSize.caption, fontWeight: '800', marginTop: theme.spacing.xs }, factGroup: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, gap: theme.spacing.hairline, marginTop: theme.spacing.xs, padding: theme.spacing.xs }, fact: { color: theme.colors.text, fontSize: theme.fontSize.caption }, factLabel: { fontSize: theme.fontSize.body, color: theme.colors.textMuted, fontWeight: '700' }, details: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs, marginTop: theme.spacing.xs }, detailChip: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, color: theme.colors.text, fontSize: theme.fontSize.caption, paddingHorizontal: theme.spacing.xs, paddingVertical: theme.spacing.hairline }, criteria: { fontSize: theme.fontSize.body, color: theme.colors.text, fontWeight: '700' }, message: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, marginTop: theme.spacing.xs }, diagnostic: { color: theme.colors.textMuted, fontSize: theme.fontSize.small, marginTop: theme.spacing.hairline }, executionGroup: { borderLeftColor: theme.colors.accentGreen, borderLeftWidth: 2, gap: theme.spacing.xs, marginTop: theme.spacing.sm, paddingLeft: theme.spacing.sm }, executionHeading: { color: theme.colors.accentGreen, fontSize: theme.fontSize.caption, fontWeight: '900' }, executionEvent: { borderTopColor: theme.colors.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: theme.spacing.xs }, next: { color: theme.colors.accentBlue, fontSize: theme.fontSize.caption, marginTop: theme.spacing.hairline }, empty: { fontSize: theme.fontSize.body, color: theme.colors.textMuted, padding: theme.spacing.xl, textAlign: 'center' }, error: { fontSize: theme.fontSize.body, color: theme.colors.danger }, link: { fontSize: theme.fontSize.body, color: theme.colors.accentGreen, fontWeight: '800' }, more: { alignItems: 'center', borderColor: theme.colors.border, borderRadius: theme.radius.md, borderWidth: 1, minHeight: 46, justifyContent: 'center', minWidth: theme.control.touch, }, moreText: { fontSize: theme.fontSize.body, color: theme.colors.text, fontWeight: '800' } });
