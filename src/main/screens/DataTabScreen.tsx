import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { AppModal } from '../components/AppModal';
import { BattleLogCopyButton } from '../components/BattleLogCopyButton';
import { FormField, ThemedTextInput } from '../components/FormField';
import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { SectionCard } from '../components/SectionCard';
import { SegmentedControl } from '../components/SegmentedControl';
import {
  formatBattleLogFunds,
  formatBattleLogMap,
  formatBattleLogParty,
  formatBattleLogTime,
  safeBattleLogUrl,
} from '../domain/battleLogs';
import { formatFunds } from '../domain/hofStatus';
import { formatBattleOutcome } from '../domain/battleResults';
import type { BattleResource } from '../features/battle/useBattleResource';
import { theme } from '../styles/theme';
import type {
  AdventureMapOutcomeStatsResponse,
  AdventureMapStatsPeriod,
  BattleLogHtmlResponse,
  BattleLogOutcome,
  BattleLogPageResponse,
  BattleLogQuery,
  BattleLogResponse,
  BattleStatsResponse,
} from '../types/api';
import { BattleLogDetailScreen } from './BattleLogDetailScreen';

type DataTabScreenProps = {
  active?: boolean;
  authenticated: boolean;
  battle: BattleResource;
  battleLogsOpen: boolean;
  onBattleLogsOpenChange: (open: boolean) => void;
  onFullScreenChange?: (open: boolean) => void;
};

type LogFilter = 'ALL' | BattleLogOutcome;
type LogPagination = { filter: LogFilter; nextCursor: string | null; pending: boolean };

const LOG_PAGE_SIZE = 40;
const ADVENTURE_PERIODS: ReadonlyArray<{ id: AdventureMapStatsPeriod; label: string; description: string }> = [
  { id: 'DAY', label: '일간', description: '오늘 00:00부터 현재까지' },
  { id: 'WEEK', label: '주간', description: '이번 주 월요일 00:00부터 현재까지' },
  { id: 'MONTH', label: '월간', description: '이번 달 1일 00:00부터 현재까지' },
];
const ADVENTURE_PERIOD_OPTIONS = ADVENTURE_PERIODS.map((option) => ({
  value: option.id,
  label: option.label,
}));
const LOG_FILTERS: ReadonlyArray<{ id: LogFilter; label: string }> = [
  { id: 'ALL', label: '전체' },
  { id: 'VICTORY', label: '승리' },
  { id: 'DEFEAT', label: '패배' },
  { id: 'DRAW', label: '무승부' },
];
const LOG_FILTER_OPTIONS = LOG_FILTERS.map((option) => ({
  value: option.id,
  label: option.label,
}));

/** Funds 통계와 별도의 전체 전투 로그 화면을 제공하는 데이터 탭이다. */
export function DataTabScreen({
  active = true,
  authenticated,
  battle,
  battleLogsOpen,
  onBattleLogsOpenChange,
  onFullScreenChange,
}: DataTabScreenProps) {
  const { loadLogs: onLoadBattleLogs, loadStats: onLoadBattleStats } = battle;

  const [stats, setStats] = useState<BattleStatsResponse | null>(() => (authenticated ? battle.peekStats?.() ?? null : null));
  const [isStatsLoading, setIsStatsLoading] = useState(false);
  const statsPending = useRef(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [adventureStatsOpen, setAdventureStatsOpen] = useState(false);
  const closeLogs = useCallback(() => onBattleLogsOpenChange(false), [onBattleLogsOpenChange]);
  const closeAdventureStats = useCallback(() => setAdventureStatsOpen(false), []);

  const loadStats = useCallback(async () => {
    if (!authenticated) {
      setStatsError('로그인 계정이 없습니다.');
      return;
    }
    if (statsPending.current) return;
    statsPending.current = true;
    setIsStatsLoading(true);
    setStatsError(null);
    try {
      setStats(await onLoadBattleStats());
    } catch (error) {
      setStatsError(error instanceof Error ? error.message : '통계를 불러오지 못했습니다.');
    } finally {
      statsPending.current = false;
      setIsStatsLoading(false);
    }
  }, [authenticated, onLoadBattleStats]);

  const lastAutoStatsLoad = useRef<typeof loadStats | null>(null);
  useEffect(() => {
    if (!active) {
      lastAutoStatsLoad.current = null;
      return;
    }
    if (battleLogsOpen || lastAutoStatsLoad.current === loadStats) return;
    lastAutoStatsLoad.current = loadStats;
    void loadStats();
  }, [active, battleLogsOpen, loadStats]);
  useEffect(() => {
    if (!active || battleLogsOpen || !adventureStatsOpen) return;
    onFullScreenChange?.(true);
    return () => onFullScreenChange?.(false);
  }, [active, adventureStatsOpen, battleLogsOpen, onFullScreenChange]);

  if (battleLogsOpen) {
    return (
      <BattleLogScreen
        active={active}
        authenticated={authenticated}
        onBack={closeLogs}
        onFullScreenChange={onFullScreenChange}
        peek={battle.peekLogs}
        onLoadBattleLogs={onLoadBattleLogs}
        onLoadBattleLogHtml={battle.loadLogHtml}
      />
    );
  }

  if (adventureStatsOpen) {
    return (
      <AdventureMapStatsScreen
        active={active}
        authenticated={authenticated}
        onBack={closeAdventureStats}
        onLoad={onLoadBattleStats}
        peek={battle.peekStats}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      style={styles.list}
    >
      <ScreenHeader
        title="데이터"
        right={(
          <PrimaryButton
            label="새로고침"
            variant="secondary"
            size="compact"
            loading={isStatsLoading}
            onPress={loadStats}
          />
        )}
      />

      {stats && isStatsLoading ? <Text style={styles.description}>이전 통계 · 최신 확인 중...</Text> : null}
      {stats && statsError ? <Text style={styles.description}>이전 통계 · 갱신 실패</Text> : null}
      {isStatsLoading && !stats ? <LoadingPanel label="통계 확인 중" /> : null}
      {statsError ? <StatePanel message={statsError} error /> : null}
      {stats ? <FundsStatsPanel stats={stats} /> : null}

      <SectionCard style={styles.logLaunchCard}>
        <View style={styles.logLaunchCopy}>
          <Text style={styles.sectionTitle}>맵 전투 통계</Text>
          <Text style={styles.description}>모험맵·전투맵 패배·무승부를 일간·주간·월간으로 확인합니다.</Text>
        </View>
        <PrimaryButton label="통계 보기" variant="secondary" onPress={() => setAdventureStatsOpen(true)} />
      </SectionCard>

      <SectionCard style={styles.logLaunchCard}>
        <View style={styles.logLaunchCopy}>
          <Text style={styles.sectionTitle}>전투 로그</Text>
          <Text style={styles.description}>전체 기록을 결과별로 확인하고 상세 링크를 복사합니다.</Text>
        </View>
        <PrimaryButton label="로그 보기" onPress={() => onBattleLogsOpenChange(true)} />
      </SectionCard>
    </ScrollView>
  );
}

/** 데이터 첫 화면에 같은 기간의 Funds와 총 전투 수를 3열 컴팩트 스트립으로 표시한다. */
function FundsStatsPanel({ stats }: { stats: BattleStatsResponse }) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale <= 320;
  return (
    <View style={[styles.fundsGrid, stacked && styles.fundsStack]}>
      <StatCard label="일일 펀드" value={formatFunds(stats.dailyFunds)} battles={stats.dailyBattles} />
      <StatCard label="주간 펀드" hint="월~일" value={formatFunds(stats.weeklyFunds)} battles={stats.weeklyBattles} />
      <StatCard label="월간 펀드" value={formatFunds(stats.monthlyFunds)} battles={stats.monthlyBattles} />
    </View>
  );
}

function StatCard({ label, value, hint, battles }: { label: string; value: string; hint?: string; battles: number }) {
  return (
    <SectionCard style={styles.statCard}>
      <View style={styles.statLabelRow}>
        <Text style={styles.statLabel}>{label}</Text>
        {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
      </View>
      <Text style={styles.statValue}>{value}</Text>
      {battles !== undefined ? (
        <Text style={styles.statBattles}>총 {battles.toLocaleString('en-US')}전</Text>
      ) : null}
    </SectionCard>
  );
}

function koreanToday(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function AdventureMapStatsScreen({
  active,
  authenticated,
  onBack,
  onLoad,
  peek,
}: {
  active: boolean;
  authenticated: boolean;
  onBack: () => void;
  onLoad: (period?: AdventureMapStatsPeriod, date?: string) => Promise<BattleStatsResponse>;
  peek?: (period?: AdventureMapStatsPeriod, date?: string) => BattleStatsResponse | null;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale <= 320;
  const [period, setPeriod] = useState<AdventureMapStatsPeriod>('DAY');
  const [date, setDate] = useState(koreanToday);
  const [dateEditorOpen, setDateEditorOpen] = useState(false);
  const [dateInput, setDateInput] = useState(date);
  const [dateError, setDateError] = useState<string | null>(null);
  const [maps, setMaps] = useState<AdventureMapOutcomeStatsResponse[]>(() =>
    authenticated ? peek?.(period, date)?.adventureMapOutcomes ?? [] : [],
  );
  const [loading, setLoading] = useState(authenticated);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    if (!authenticated) {
      setLoading(false);
      setError('로그인 계정이 없습니다.');
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setMaps(peek?.(period, date)?.adventureMapOutcomes ?? []);
    try {
      const response = await onLoad(period, period === 'DAY' ? date : undefined);
      if (requestId === requestIdRef.current) setMaps(response.adventureMapOutcomes);
    } catch (reason) {
      if (requestId === requestIdRef.current) {
        setError(reason instanceof Error ? reason.message : '맵 전투 통계를 불러오지 못했습니다.');
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [authenticated, onLoad, peek, period, date]);

  useEffect(() => {
    if (active) void load();
    return () => {
      requestIdRef.current += 1;
    };
  }, [active, load]);

  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler?.addEventListener('hardwareBackPress', () => {
      if (dateEditorOpen) {
        setDateEditorOpen(false);
        return true;
      }
      onBack();
      return true;
    });
    return () => subscription?.remove();
  }, [active, dateEditorOpen, onBack]);

  const selectDate = (value: string): boolean => {
    const trimmed = value.trim();
    const parsed = new Date(`${trimmed}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      || !Number.isFinite(parsed.getTime())
      || parsed.toISOString().slice(0, 10) !== trimmed
      || trimmed < '0001-01-01'
      || trimmed > koreanToday()
    ) {
      setDateError('오늘 또는 이전 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.');
      return false;
    }
    setDateError(null);
    setDateInput(trimmed);
    if (trimmed === date) {
      void load();
    } else {
      setMaps(peek?.(period, trimmed)?.adventureMapOutcomes ?? []);
      setDate(trimmed);
    }
    return true;
  };

  const today = koreanToday();
  const isToday = date === today;
  const canGoPrevious = date > '0001-01-01';
  const canGoNext = date < today;
  const selectedPeriod = ADVENTURE_PERIODS.find((item) => item.id === period) ?? ADVENTURE_PERIODS[0];

  const openDateEditor = () => {
    setDateInput(date);
    setDateError(null);
    setDateEditorOpen(true);
  };

  const submitDateInput = () => {
    if (selectDate(dateInput)) setDateEditorOpen(false);
  };

  const header = (
    <View style={styles.adventureHeaderStack}>
      <ScreenHeader
        title="맵 전투 통계"
        onBack={onBack}
        backAccessibilityLabel="돌아가기"
        right={(
          <PrimaryButton
            label="새로고침"
            variant="secondary"
            size="compact"
            loading={loading}
            onPress={load}
          />
        )}
      />

      <SegmentedControl
        containerRole="tablist"
        itemRole="tab"
        options={ADVENTURE_PERIOD_OPTIONS}
        value={period}
        onChange={(nextPeriod) => {
          setMaps(peek?.(nextPeriod, date)?.adventureMapOutcomes ?? []);
          setPeriod(nextPeriod);
        }}
      />

      {period === 'DAY' ? (
        <View style={styles.dateSwitcher}>
          <Pressable
            accessibilityLabel="이전 날"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canGoPrevious }}
            disabled={!canGoPrevious}
            onPress={() => { selectDate(shiftDate(date, -1)); }}
            style={({ pressed }) => [
              styles.dateNavButton,
              !canGoPrevious && styles.disabledControl,
              pressed && canGoPrevious && styles.pressedControl,
            ]}
          >
            <ChevronLeft
              color={canGoPrevious ? theme.colors.text : theme.colors.textDisabled}
              size={18}
              strokeWidth={2}
            />
          </Pressable>

          <Pressable
            accessibilityLabel={`조회 날짜 ${date}${isToday ? ' 오늘' : ''} 변경`}
            accessibilityRole="button"
            onPress={openDateEditor}
            style={({ pressed }) => [styles.datePill, pressed && styles.pressedControl]}
          >
            <Calendar color={theme.colors.textMuted} size={14} strokeWidth={1.75} />
            <Text style={styles.datePillText}>{date}</Text>
            {isToday ? (
              <View style={styles.todayBadge}>
                <Text style={styles.todayBadgeText}>오늘</Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            accessibilityLabel="다음 날"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canGoNext }}
            disabled={!canGoNext}
            onPress={() => { selectDate(shiftDate(date, 1)); }}
            style={({ pressed }) => [
              styles.dateNavButton,
              !canGoNext && styles.disabledControl,
              pressed && canGoNext && styles.pressedControl,
            ]}
          >
            <ChevronRight
              color={canGoNext ? theme.colors.text : theme.colors.textDisabled}
              size={18}
              strokeWidth={2}
            />
          </Pressable>
        </View>
      ) : null}

      <Text style={styles.description}>
        {period === 'DAY'
          ? `${date} 00:00부터 ${isToday ? '현재까지' : '다음 날 00:00 전까지'} (한국 시간)`
          : selectedPeriod.description}
        {' · 총 횟수는 승리를 포함한 저장된 전투 기준입니다. 패배·무승부가 있는 맵만 표시합니다.'}
      </Text>
      {error ? <StatePanel message={error} error /> : null}
      {maps.length > 0 && loading ? <Text style={styles.description}>이전 통계 · 최신 확인 중...</Text> : null}
      {maps.length > 0 && error ? <Text style={styles.description}>이전 통계 · 갱신 실패</Text> : null}
      {maps.length > 0 && !stacked ? (
        <View style={styles.mapTableHeader}>
          <Text style={styles.mapNameHeader}>맵</Text>
          <View style={styles.mapMetrics}>
            <Text style={[styles.mapMetricHeader, styles.metricColumn]}>총 횟수</Text>
            <Text style={[styles.mapMetricHeader, styles.metricColumn]}>패배</Text>
            <Text style={[styles.mapMetricHeader, styles.metricColumn]}>무승부</Text>
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.list}>
      <View style={styles.fixedHeader}>{header}</View>
      <FlatList
        contentContainerStyle={styles.logListContainer}
        data={maps}
        ListEmptyComponent={
          loading
            ? <LoadingPanel label="통계 확인 중" />
            : !error
              ? <StatePanel message={`${selectedPeriod.label} 패배·무승부 기록이 없습니다.`} />
              : null
        }
        keyExtractor={(map) => `${map.categoryId ?? 'adventure_map'}:${map.mapCode}`}
        renderItem={({ item }) => (
          <View style={[styles.mapRow, stacked && styles.mapRowStacked]}>
            <Text style={[styles.mapName, stacked && styles.mapNameStacked]}>{item.mapName.trim() || item.mapCode}</Text>
            <View style={[styles.mapMetrics, stacked && styles.mapMetricsStacked]}>
              <MapMetric label="총 횟수" count={item.totalBattles} stacked={stacked} tone="mapTotal" />
              <MapMetric label="패배" count={item.defeats} stacked={stacked} tone="defeatText" />
              <MapMetric label="무승부" count={item.draws} stacked={stacked} tone="drawText" />
            </View>
          </View>
        )}
        style={styles.list}
      />

      <AppModal
        visible={active && dateEditorOpen}
        onClose={() => setDateEditorOpen(false)}
        title="날짜 선택"
        footer={(
          <>
            <PrimaryButton
              label="닫기"
              variant="ghost"
              size="compact"
              onPress={() => setDateEditorOpen(false)}
            />
            <PrimaryButton
              label="조회"
              size="compact"
              onPress={submitDateInput}
            />
          </>
        )}
      >
        <View style={styles.quickDates}>
          {['오늘', '어제', '2일 전'].map((label, offset) => (
            <PrimaryButton
              key={label}
              label={label}
              variant="secondary"
              size="compact"
              onPress={() => {
                if (selectDate(shiftDate(koreanToday(), -offset))) setDateEditorOpen(false);
              }}
            />
          ))}
        </View>
        <FormField
          label="조회 날짜"
          hint="오늘 또는 이전 날짜를 YYYY-MM-DD 형식으로 입력하세요."
          error={dateError}
        >
          <ThemedTextInput
            accessibilityLabel="조회 날짜"
            autoCorrect={false}
            error={dateError != null}
            maxLength={10}
            onChangeText={(next) => {
              setDateInput(next);
              if (dateError) setDateError(null);
            }}
            onSubmitEditing={submitDateInput}
            placeholder="YYYY-MM-DD"
            value={dateInput}
          />
        </FormField>
      </AppModal>
    </View>
  );
}

/** 전체/승리/패배/무승부 필터와 페이지 로딩을 갖춘 전투 로그 전체 화면이다. */
function BattleLogScreen({
  active,
  authenticated,
  onBack,
  onFullScreenChange,
  onLoadBattleLogs,
  onLoadBattleLogHtml,
  peek,
}: {
  active: boolean;
  authenticated: boolean;
  onBack: () => void;
  onFullScreenChange?: (open: boolean) => void;
  onLoadBattleLogs: (query?: BattleLogQuery) => Promise<BattleLogPageResponse>;
  peek?: (query?: BattleLogQuery) => BattleLogPageResponse | null;
  onLoadBattleLogHtml?: (logId: number) => Promise<BattleLogHtmlResponse>;
}) {
  const [filter, setFilter] = useState<LogFilter>('ALL');
  const [detailLog, setDetailLog] = useState<BattleLogResponse | null>(null);
  const [detailNotice, setDetailNotice] = useState<string | undefined>();
  const [detailHtml, setDetailHtml] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingLogId, setLoadingLogId] = useState<number | null>(null);
  const detailRequestIdRef = useRef(0);
  const [page, setPage] = useState<BattleLogPageResponse>(() => ({
    logs: authenticated ? peek?.({ limit: LOG_PAGE_SIZE })?.logs ?? [] : [],
    nextCursor: null,
  }));
  const { logs, nextCursor } = page;
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const request = useRef<LogPagination | null>(null);
  const list = useRef<FlatList<BattleLogResponse>>(null);

  useEffect(() => {
    onFullScreenChange?.(active && detailLog != null);
    return () => onFullScreenChange?.(false);
  }, [active, detailLog, onFullScreenChange]);

  const invalidateDetail = useCallback(() => {
    detailRequestIdRef.current += 1;
    setLoadingLogId(null);
  }, []);

  useLayoutEffect(() => {
    if (!active) invalidateDetail();
    return () => { detailRequestIdRef.current += 1; };
  }, [active, invalidateDetail]);

  const closeDetail = useCallback(() => {
    invalidateDetail();
    setDetailLog(null);
    setDetailHtml(null);
    setDetailNotice(undefined);
  }, [invalidateDetail]);

  const closeLogs = () => {
    invalidateDetail();
    onBack();
  };

  const loadFirstPage = useCallback(async (selectedFilter: LogFilter) => {
    invalidateDetail();
    setDetailError(null);
    const current: LogPagination = { filter: selectedFilter, nextCursor: null, pending: true };
    request.current = current;
    setFilter(selectedFilter);
    setIsLoadingMore(false);
    setLoadMoreError(null);
    list.current?.scrollToOffset({ offset: 0, animated: false });
    if (!authenticated) {
      setPage({ logs: [], nextCursor: null });
      setIsLoading(false);
      setErrorMessage('로그인 계정이 없습니다.');
      return;
    }
    const query = logPageQuery(selectedFilter);
    setIsLoading(true);
    setPage({ logs: peek?.(query)?.logs ?? [], nextCursor: null });
    setErrorMessage(null);
    try {
      const loaded = await onLoadBattleLogs(query);
      if (request.current !== current) return;
      current.nextCursor = loaded.nextCursor;
      setPage(loaded);
    } catch (error) {
      if (request.current === current) {
        setErrorMessage(error instanceof Error ? error.message : '전투 로그를 불러오지 못했습니다.');
      }
    } finally {
      if (request.current === current) {
        current.pending = false;
        setIsLoading(false);
      }
    }
  }, [authenticated, invalidateDetail, onLoadBattleLogs, peek]);

  useEffect(() => {
    void loadFirstPage('ALL');
    return () => {
      request.current = null;
    };
  }, [loadFirstPage]);

  useEffect(() => {
    if (!active || detailLog) return;
    const subscription = BackHandler?.addEventListener('hardwareBackPress', () => {
      invalidateDetail();
      onBack();
      return true;
    });
    return () => subscription?.remove();
  }, [active, detailLog, invalidateDetail, onBack]);

  const loadMore = useCallback(async () => {
    const current = request.current;
    if (!current || current.pending || current.nextCursor === null) return;
    current.pending = true;
    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      const loaded = await onLoadBattleLogs(logPageQuery(current.filter, current.nextCursor));
      if (request.current !== current) return;
      current.nextCursor = loaded.nextCursor;
      setPage((previous) => ({ logs: [...previous.logs, ...loaded.logs], nextCursor: loaded.nextCursor }));
    } catch (error) {
      if (request.current === current) {
        setLoadMoreError(error instanceof Error ? error.message : '추가 로그를 불러오지 못했습니다.');
      }
    } finally {
      if (request.current === current) {
        current.pending = false;
        setIsLoadingMore(false);
      }
    }
  }, [onLoadBattleLogs]);

  const openDetail = useCallback(async (log: BattleLogResponse) => {
    setDetailError(null);
    const detailRequestId = ++detailRequestIdRef.current;
    const isCurrent = () => detailRequestIdRef.current === detailRequestId;
    if ((!log.hasArchivedHtml && (!log.detailArchiveStatus || log.detailArchiveStatus === 'NONE')) || !onLoadBattleLogHtml) {
      setLoadingLogId(null);
      setDetailHtml(null);
      setDetailNotice(log.outcome === 'DEFEAT' ? '저장된 상세 로그가 없습니다.' : undefined);
      setDetailLog(log);
      return;
    }

    setLoadingLogId(log.id);
    try {
      const { html, archiveStatus, kind } = await onLoadBattleLogHtml(log.id);
      if (!isCurrent()) return;
      const status = archiveStatus ?? log.detailArchiveStatus ?? 'SUMMARY';
      setDetailNotice(
        status === 'PENDING'
          ? '상세 로그를 보관 중입니다. 잠시 후 다시 확인해 주세요.'
          : status === 'FAILED'
            ? '상세 로그를 보관하지 못했습니다. 원본 링크가 만료되었거나 수집에 실패했습니다.'
            : status === 'SUMMARY' || kind === 'RESPONSE'
              ? '전투 응답 요약입니다. 턴별 상세 로그 보관본은 없습니다.'
              : status === 'NONE'
                ? '저장된 상세 로그가 없습니다.'
                : undefined,
      );
      setDetailHtml(html);
      setDetailLog(log);
    } catch (error) {
      if (isCurrent()) setDetailError(error instanceof Error ? error.message : '보관된 HTML을 불러오지 못했습니다.');
    } finally {
      if (isCurrent()) setLoadingLogId(null);
    }
  }, [onLoadBattleLogHtml]);

  const renderLogItem = useCallback(({ item }: { item: BattleLogResponse }) => (
    <BattleLogCard log={item} loading={loadingLogId === item.id} onOpenDetail={openDetail} />
  ), [loadingLogId, openDetail]);

  const header = (
    <View style={styles.logScreenHeaderStack}>
      <ScreenHeader
        title="전투 로그"
        onBack={closeLogs}
        backAccessibilityLabel="돌아가기"
        right={(
          <PrimaryButton
            label="새로고침"
            variant="secondary"
            size="compact"
            loading={isLoading}
            onPress={() => { void loadFirstPage(request.current?.filter ?? filter); }}
          />
        )}
      />
      <SegmentedControl
        containerRole="tablist"
        itemRole="tab"
        options={LOG_FILTER_OPTIONS}
        value={filter}
        onChange={(nextFilter) => {
          if (request.current?.filter !== nextFilter) void loadFirstPage(nextFilter);
        }}
      />
      {errorMessage ? <StatePanel message={errorMessage} error /> : null}
      {detailError ? <StatePanel message={detailError} error /> : null}
    </View>
  );

  const detailUrl = safeBattleLogUrl(detailLog?.rawLogUrl);
  if (detailLog) {
    return (
      <BattleLogDetailScreen
        active={active}
        title={formatBattleLogMap(detailLog)}
        url={detailUrl ?? ''}
        html={detailHtml ?? undefined}
        notice={detailNotice}
        archiveOnly={detailLog.outcome === 'DEFEAT'}
        onBack={closeDetail}
      />
    );
  }

  return (
    <View style={styles.list}>
      <View style={styles.fixedHeader}>{header}</View>
      {isLoading && logs.length > 0 ? (
        <Text style={[styles.description, styles.inlineNotice]}>이전 로그 · 최신 확인 중...</Text>
      ) : null}
      <FlatList
        ref={list}
        key={filter}
        contentContainerStyle={styles.logListContainer}
        data={logs}
        ItemSeparatorComponent={LogSeparator}
        keyExtractor={(log) => String(log.id)}
        ListEmptyComponent={
          isLoading ? <LoadingPanel label="전투 로그 확인 중" /> : !errorMessage ? (
            filter === 'ALL' ? <StatePanel message="저장된 전투 기록이 없습니다." /> : (
              <View style={styles.filteredEmpty}>
                <StatePanel message={`${formatBattleOutcome(filter)} 전투 기록이 없습니다.`} />
                <PrimaryButton
                  label="전체 기록 보기"
                  size="compact"
                  variant="secondary"
                  onPress={() => { void loadFirstPage('ALL'); }}
                />
              </View>
            )
          ) : null
        }
        ListFooterComponent={nextCursor !== null ? (
          <View style={styles.logFooter}>
            {loadMoreError ? <StatePanel message={loadMoreError} error /> : null}
            <PrimaryButton
              label={loadMoreError ? '다시 시도' : '더 보기'}
              variant="secondary"
              loading={isLoadingMore}
              onPress={loadMore}
            />
          </View>
        ) : !isLoading && !errorMessage && logs.length > 0 ? (
          <Text style={styles.logEnd}>마지막 전투 기록입니다.</Text>
        ) : null}
        onEndReached={loadMoreError ? undefined : loadMore}
        onEndReachedThreshold={0.35}
        renderItem={renderLogItem}
        style={styles.list}
      />
    </View>
  );
}

function MapMetric({ label, count, stacked, tone }: {
  label: string;
  count: number | null | undefined;
  stacked: boolean;
  tone: 'mapTotal' | 'defeatText' | 'drawText';
}) {
  const value = count == null ? '—' : count.toLocaleString('en-US') + '회';
  if (!stacked) {
    return <Text accessibilityLabel={label + ' ' + value} style={[styles.mapCount, styles.metricColumn, styles[tone]]}>{value}</Text>;
  }
  return (
    <View style={styles.mapMetricRow}>
      <Text style={styles.mapMetricHeader}>{label}</Text>
      <Text style={[styles.mapCount, styles[tone]]}>{value}</Text>
    </View>
  );
}

function logPageQuery(filter: LogFilter, cursor?: string): BattleLogQuery {
  return { limit: LOG_PAGE_SIZE, cursor, outcome: filter === 'ALL' ? undefined : filter };
}

/** 전투 결과, 맵, 파티, Funds를 간결한 카드로 표시하고 카드 탭으로 상세를, 우측 아이콘으로 링크를 복사한다. */
const BattleLogCard = memo(function BattleLogCard({ log, loading, onOpenDetail }: {
  log: BattleLogResponse;
  loading: boolean;
  onOpenDetail: (log: BattleLogResponse) => Promise<void>;
}) {
  const detailUrl = safeBattleLogUrl(log.rawLogUrl);
  const canOpenDetail = Boolean(detailUrl || log.hasArchivedHtml || log.outcome === 'DEFEAT');
  const mapLabel = formatBattleLogMap(log);
  const outcomeLabel = formatBattleOutcome(log.outcome);
  const archiveHint = log.detailArchiveStatus === 'PENDING'
    ? '상세 로그 보관 중'
    : log.detailArchiveStatus === 'FAILED'
      ? '상세 로그 보관 실패'
      : log.detailArchiveStatus === 'SUMMARY' || (!log.detailArchiveStatus && log.hasArchivedHtml)
        ? '전투 응답 요약 보관'
        : null;

  const cardBody = (
    <>
      <View style={styles.logHeader}>
        <View style={[styles.outcomeBadge, outcomeBadgeStyle(log.outcome)]}>
          <Text style={[styles.outcomeBadgeText, outcomeTextStyle(log.outcome)]}>{outcomeLabel}</Text>
        </View>
        <Text style={styles.logTime}>{formatBattleLogTime(log.createdAt)}</Text>
      </View>
      <Text style={styles.logTitle} numberOfLines={2}>{mapLabel}</Text>
      <Text style={styles.logParty} numberOfLines={2}>{formatBattleLogParty(log)}</Text>
      <View style={styles.logMetaRow}>
        <Text style={styles.logFunds}>{formatBattleLogFunds(log)}</Text>
        {archiveHint ? <Text style={styles.archiveHint}>{archiveHint}</Text> : null}
        {!canOpenDetail ? <Text style={styles.archiveHint}>Show Detail 링크 없음</Text> : null}
      </View>
      {log.quest ? <Text style={styles.questText} numberOfLines={2}>{log.quest}</Text> : null}
    </>
  );

  return (
    <View style={styles.logCard}>
      {canOpenDetail ? (
        <Pressable
          accessibilityLabel={`${mapLabel} ${outcomeLabel} 상세 보기`}
          accessibilityRole="button"
          accessibilityState={{ busy: loading, disabled: loading }}
          disabled={loading}
          onPress={() => { void onOpenDetail(log); }}
          style={({ pressed }) => [styles.logCardBody, pressed && styles.logCardBodyPressed]}
        >
          {cardBody}
          {loading ? <ActivityIndicator color={theme.colors.primary} /> : null}
        </Pressable>
      ) : (
        <View style={styles.logCardBody}>{cardBody}</View>
      )}
      {detailUrl ? <BattleLogCopyButton iconOnly url={detailUrl} /> : null}
    </View>
  );
});

function outcomeBadgeStyle(outcome: string) {
  if (outcome === 'DEFEAT') return styles.defeatBadge;
  if (outcome === 'DRAW') return styles.drawBadge;
  return styles.victoryBadge;
}

function outcomeTextStyle(outcome: string) {
  if (outcome === 'DEFEAT') return styles.defeatText;
  if (outcome === 'DRAW') return styles.drawText;
  return styles.victoryText;
}

function LoadingPanel({ label }: { label: string }) {
  return (
    <View style={styles.statePanel}>
      <ActivityIndicator color={theme.colors.primary} />
      <Text style={styles.stateText}>{label}</Text>
    </View>
  );
}

function StatePanel({ message, error = false }: { message: string; error?: boolean }) {
  return (
    <View style={[styles.statePanel, error && styles.errorPanel]}>
      <Text style={error ? styles.errorText : styles.stateText}>{message}</Text>
    </View>
  );
}

function LogSeparator() {
  return <View style={styles.logSeparator} />;
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  quickDates: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  filteredEmpty: { alignItems: 'center', gap: theme.spacing.sm },
  // 관성 스크롤의 터치 처리가 돌아가기·새로고침·필터를 가로채지 않도록 목록 밖에 둔다.
  fixedHeader: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.layout.screenPadding,
  },
  container: {
    gap: theme.layout.sectionGap,
    paddingTop: theme.layout.screenPadding,
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.xxl,
  },
  inlineNotice: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.sm,
  },
  statePanel: {
    minHeight: theme.control.denseRow,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  errorPanel: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.borderSubtle,
  },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'center',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'center',
  },
  fundsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  fundsStack: { flexDirection: 'column', flexWrap: 'nowrap' },
  statCard: {
    flex: 1,
    minWidth: 92,
    gap: theme.spacing.xs,
    padding: theme.layout.cardPadding,
  },
  statLabelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: theme.spacing.xs,
  },
  statLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    flexShrink: 1,
    minWidth: 0,
  },
  statHint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.regular,
  },
  statValue: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.bold,
    fontVariant: ['tabular-nums'],
  },
  statBattles: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  adventureHeaderStack: {
    backgroundColor: theme.colors.background,
    gap: theme.spacing.lg,
    marginBottom: theme.spacing.sm,
  },
  dateSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.header,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    padding: theme.spacing.xs,
  },
  dateNavButton: {
    minWidth: theme.control.touch,
    minHeight: theme.control.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceAlt,
  },
  datePill: {
    flexWrap: 'wrap',
    flex: 1,
    minWidth: 0,
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderRadius: theme.radius.sm,
    paddingHorizontal: theme.spacing.md,
  },
  datePillText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  todayBadge: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  todayBadgeText: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  disabledControl: {
    opacity: 0.45,
  },
  pressedControl: {
    backgroundColor: theme.colors.surfacePressed,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  description: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  mapRow: {
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.borderSubtle,
    paddingVertical: theme.spacing.sm,
  },
  mapTotal: {
    color: theme.colors.textMuted,
    fontWeight: theme.fontWeight.regular,
  },
  mapNameHeader: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  mapName: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  mapCount: {
    minWidth: 0,
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  mapTableHeader: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.borderDefault,
    paddingBottom: theme.spacing.sm,
  },
  mapRowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  mapNameStacked: { flex: 0 },
  mapMetrics: { flexBasis: '62%', minWidth: 0, flexDirection: 'row', gap: theme.spacing.sm },
  mapMetricsStacked: { flexBasis: 'auto', flexDirection: 'column' },
  metricColumn: { flex: 1, minWidth: 0 },
  mapMetricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
    flexWrap: 'wrap',
  },
  mapMetricHeader: {
    flexShrink: 1,
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'right',
  },
  victoryBadge: {
    backgroundColor: theme.colors.successSoft,
  },
  defeatBadge: {
    backgroundColor: theme.colors.dangerSoft,
  },
  drawBadge: {
    backgroundColor: theme.colors.infoSoft,
  },
  victoryText: {
    color: theme.colors.success,
  },
  defeatText: {
    color: theme.colors.danger,
  },
  drawText: {
    color: theme.colors.info,
  },
  logLaunchCard: {
    gap: theme.spacing.lg,
  },
  logLaunchCopy: {
    gap: theme.spacing.xs,
  },
  logScreenHeaderStack: {
    backgroundColor: theme.colors.background,
    gap: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  logListContainer: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.xxl,
  },
  logFooter: {
    marginTop: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  logEnd: {
    marginTop: theme.spacing.sm,
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    textAlign: 'center',
  },
  logSeparator: {
    height: theme.layout.rowGap,
  },
  logCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  logCardBody: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing.xs,
    borderRadius: theme.radius.sm,
  },
  logCardBodyPressed: {
    opacity: 0.78,
  },
  logHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  outcomeBadge: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  outcomeBadgeText: {
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.semibold,
  },
  logTime: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  logTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  logParty: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  logMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  logFunds: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  archiveHint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  questText: {
    color: theme.colors.info,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
});
