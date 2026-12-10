import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { BattleResource } from '../features/battle/useBattleResource';
import { PrimaryButton } from '../components/PrimaryButton';
import { BattleLogDetailScreen } from './BattleLogDetailScreen';
import {
  formatBattleLogFunds,
  formatBattleLogMap,
  formatBattleLogParty,
  formatBattleLogTime,
} from '../domain/battleLogs';
import { formatBattleOutcome } from '../domain/battleResults';
import { theme } from '../styles/theme';
import type {
  AdventureMapOutcomeStatsResponse,
  AdventureMapStatsPeriod,
  BattleLogOutcome,
  BattleLogHtmlResponse,
  BattleLogPageResponse,
  BattleLogQuery,
  BattleLogResponse,
  BattleStatsResponse,
} from '../types/api';

type DataTabScreenProps = {
  authenticated: boolean;
  battle: BattleResource;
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
const LOG_FILTERS: ReadonlyArray<{ id: LogFilter; label: string }> = [
  { id: 'ALL', label: '전체' },
  { id: 'VICTORY', label: '승리' },
  { id: 'DEFEAT', label: '패배' },
  { id: 'DRAW', label: '무승부' },
];

/** Funds 통계와 별도의 전체 전투 로그 화면을 제공하는 데이터 탭이다. */
export function DataTabScreen({
  authenticated,
  battle,
  onFullScreenChange,
}: DataTabScreenProps) {
  const { loadLogs: onLoadBattleLogs, loadStats: onLoadBattleStats } = battle;

  const [stats, setStats] = useState<BattleStatsResponse | null>(() => authenticated ? battle.peekStats?.() ?? null : null);
  const [isStatsLoading, setIsStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [logScreenOpen, setLogScreenOpen] = useState(false);
  const [adventureStatsOpen, setAdventureStatsOpen] = useState(false);

  const loadStats = useCallback(async () => {
    if (!authenticated) {
      setStatsError('로그인 계정이 없습니다.');
      return;
    }
    setIsStatsLoading(true);
    setStatsError(null);
    try {
      setStats(await onLoadBattleStats());
    } catch (error) {
      setStatsError(error instanceof Error ? error.message : '통계를 불러오지 못했습니다.');
    } finally {
      setIsStatsLoading(false);
    }
  }, [authenticated, onLoadBattleStats]);

  useEffect(() => { void loadStats(); }, [loadStats]);
  useEffect(() => {
    onFullScreenChange?.(logScreenOpen || adventureStatsOpen);
    return () => onFullScreenChange?.(false);
  }, [adventureStatsOpen, logScreenOpen, onFullScreenChange]);

  if (adventureStatsOpen) {
    return <AdventureMapStatsScreen authenticated={authenticated} onBack={() => setAdventureStatsOpen(false)} onLoad={onLoadBattleStats} peek={battle.peekStats} />;
  }

  if (logScreenOpen) {
    return (
      <BattleLogScreen
        authenticated={authenticated}
        onBack={() => setLogScreenOpen(false)}
        peek={battle.peekLogs}
        onLoadBattleLogs={onLoadBattleLogs}
        onLoadBattleLogHtml={battle.loadLogHtml}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      style={styles.list}
    >
      <View style={styles.header}>
        <Text style={styles.title}>데이터</Text>
        <PrimaryButton
          label="새로고침"
          variant="secondary"
          loading={isStatsLoading}
          onPress={loadStats}
          style={styles.compactButton}
        />
      </View>

      {(isStatsLoading || statsError) && stats ? <Text style={styles.description}>이전 통계 · 최신 확인 중...</Text> : null}
      {isStatsLoading && !stats ? <LoadingPanel label="통계 확인 중" /> : null}
      {statsError ? <StatePanel message={statsError} error /> : null}
      {stats ? <FundsStatsPanel stats={stats} /> : null}

      <View style={styles.logLaunchCard}>
        <View style={styles.logLaunchCopy}>
          <Text style={styles.sectionTitle}>맵 전투 통계</Text>
          <Text style={styles.description}>모험맵·전투맵 패배·무승부를 일간·주간·월간으로 확인합니다.</Text>
        </View>
        <PrimaryButton label="통계 보기" onPress={() => setAdventureStatsOpen(true)} />
      </View>

      <View style={styles.logLaunchCard}>
        <View style={styles.logLaunchCopy}>
          <Text style={styles.sectionTitle}>전투 로그</Text>
          <Text style={styles.description}>전체 기록을 결과별로 확인하고 상세 링크를 복사합니다.</Text>
        </View>
        <PrimaryButton label="로그 보기" onPress={() => setLogScreenOpen(true)} />
      </View>
    </ScrollView>
  );
}

/** 데이터 첫 화면에 같은 기간의 Funds와 총 전투 수를 표시한다. */
function FundsStatsPanel({ stats }: { stats: BattleStatsResponse }) {
  return (
    <View style={styles.statsStack}>
      <View style={styles.fundsGrid}>
        <StatCard label="일일 펀드" value={formatFunds(stats.dailyFunds)} battles={stats.dailyBattles} />
        <StatCard label="주간 펀드" hint="월요일~일요일" value={formatFunds(stats.weeklyFunds)} battles={stats.weeklyBattles} />
        <StatCard label="월간 펀드" value={formatFunds(stats.monthlyFunds)} battles={stats.monthlyBattles} />
      </View>

    </View>
  );
}

function StatCard({ label, value, hint, battles }: { label: string; value: string; hint?: string; battles: number }) {
  return (
    <View style={styles.statCard}>
      <View style={styles.statLabelRow}>
        <Text style={styles.statLabel}>{label}</Text>
        {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
      </View>
      <Text style={styles.statValue} numberOfLines={1}>{value}</Text>
      {battles !== undefined ? <Text style={styles.statLabel}>총 {battles.toLocaleString('en-US')}전</Text> : null}
    </View>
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

function AdventureMapStatsScreen({ authenticated, onBack, onLoad, peek }: {
  authenticated: boolean;
  onBack: () => void;
  onLoad: (period?: AdventureMapStatsPeriod, date?: string) => Promise<BattleStatsResponse>;
  peek?: (period?: AdventureMapStatsPeriod, date?: string) => BattleStatsResponse | null;
}) {
  const [period, setPeriod] = useState<AdventureMapStatsPeriod>('DAY');
  const [date, setDate] = useState(koreanToday);
  const [dateInput, setDateInput] = useState(date);
  const [dateError, setDateError] = useState<string | null>(null);
  const selectDate = (value: string) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime())
      || parsed.toISOString().slice(0, 10) !== value || value < '0001-01-01' || value > koreanToday()) {
      setDateError('오늘 또는 이전 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.');
      return;
    }
    setDateError(null); setDateInput(value);
    if (value === date) void load();
    else { setMaps(peek?.(period, value)?.adventureMapOutcomes ?? []); setDate(value); }
  };
  const [maps, setMaps] = useState<AdventureMapOutcomeStatsResponse[]>(() => authenticated ? peek?.(period, date)?.adventureMapOutcomes ?? [] : []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const load = useCallback(async () => {
    if (!authenticated) { setError('로그인 계정이 없습니다.'); return; }
    const requestId = ++requestIdRef.current;
    setLoading(true); setError(null); setMaps(peek?.(period, date)?.adventureMapOutcomes ?? []);
    try {
      const response = await onLoad(period, period === 'DAY' ? date : undefined);
      if (requestId === requestIdRef.current) setMaps(response.adventureMapOutcomes);
    } catch (reason) {
      if (requestId === requestIdRef.current) setError(reason instanceof Error ? reason.message : '맵 전투 통계를 불러오지 못했습니다.');
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [authenticated, onLoad, period, date]);
  useEffect(() => { void load(); return () => { requestIdRef.current += 1; }; }, [load]);
  const selectedPeriod = ADVENTURE_PERIODS.find((item) => item.id === period) ?? ADVENTURE_PERIODS[0];
  const header = (
    <View style={styles.adventureHeaderStack}>
      <View style={styles.header}>
        <PrimaryButton label="돌아가기" variant="secondary" onPress={onBack} style={styles.compactButton} />
        <Text style={styles.logScreenTitle}>맵 전투 통계</Text>
        <PrimaryButton label="새로고침" variant="secondary" loading={loading} onPress={load} style={styles.compactButton} />
      </View>
      <View accessibilityRole="tablist" style={styles.filterRow}>
        {ADVENTURE_PERIODS.map((option) => <Pressable
          accessibilityRole="tab" accessibilityState={{ selected: period === option.id }} key={option.id}
          onPress={() => { setMaps(peek?.(option.id, date)?.adventureMapOutcomes ?? []); setPeriod(option.id); }} style={[styles.filterButton, period === option.id && styles.filterButtonActive]}
        ><Text style={[styles.filterLabel, period === option.id && styles.filterLabelActive]}>{option.label}</Text></Pressable>)}
      </View>
      {period === 'DAY' ? <View style={styles.adventureHeaderStack}>
        <View style={styles.filterRow}>
          <PrimaryButton label="이전 날" variant="secondary" disabled={date === '0001-01-01'} onPress={() => selectDate(shiftDate(date, -1))} style={styles.compactButton} />
          <TextInput accessibilityLabel="조회 날짜" value={dateInput} onChangeText={setDateInput}
            placeholder="YYYY-MM-DD" placeholderTextColor={theme.colors.textMuted} maxLength={10}
            autoCorrect={false} onSubmitEditing={() => selectDate(dateInput)} style={styles.dateInput} />
          <PrimaryButton label="다음 날" variant="secondary" disabled={date >= koreanToday()} onPress={() => selectDate(shiftDate(date, 1))} style={styles.compactButton} />
        </View>
        <View style={styles.filterRow}>
          <PrimaryButton label="날짜 조회" onPress={() => selectDate(dateInput)} style={styles.compactButton} />
          <PrimaryButton label="오늘" variant="secondary" onPress={() => selectDate(koreanToday())} style={styles.compactButton} />
        </View>
        {dateError ? <StatePanel message={dateError} error /> : null}
      </View> : null}
      <Text style={styles.description}>{period === 'DAY' ? `${date} 00:00부터 ${date === koreanToday() ? '현재까지' : '다음 날 00:00 전까지'} (한국 시간)` : selectedPeriod.description} · 총 횟수는 승리를 포함한 저장된 전투 기준입니다. 패배·무승부가 있는 맵만 표시합니다.</Text>
      {error ? <StatePanel message={error} error /> : null}
      {(loading || error) && maps.length > 0 ? <Text style={styles.description}>이전 통계 · 최신 확인 중...</Text> : null}
      <View style={styles.mapTableHeader}><Text style={styles.mapName}>맵</Text><Text style={styles.mapMetricHeader}>총 횟수</Text><Text style={styles.mapMetricHeader}>패배</Text><Text style={styles.mapMetricHeader}>무승부</Text></View>
    </View>
  );
  return (
    <View style={styles.list}>
      <View style={styles.fixedHeader}>{header}</View>
      <FlatList
        contentContainerStyle={styles.logListContainer} data={maps}
        ListEmptyComponent={loading ? <LoadingPanel label="통계 확인 중" /> : !error ? <StatePanel message={`${selectedPeriod.label} 패배·무승부 기록이 없습니다.`} /> : null}
        keyExtractor={(map) => `${map.categoryId ?? 'adventure_map'}:${map.mapCode}`}
        renderItem={({ item }) => <View style={styles.mapRow}>
          <Text style={styles.mapName}>{item.mapName.trim() || item.mapCode}</Text>
          <Text style={[styles.mapCount, styles.mapTotal]}>{item.totalBattles?.toLocaleString('en-US') ?? '—'}회</Text>
          <Text style={[styles.mapCount, styles.defeatText]}>{item.defeats}회</Text>
          <Text style={styles.mapCount}>{item.draws}회</Text>
        </View>}
        style={styles.list}
      />
    </View>
  );
}

/** 전체/승리/패배/무승부 필터와 페이지 로딩을 갖춘 전투 로그 전체 화면이다. */
function BattleLogScreen({
  authenticated,
  onBack,
  onLoadBattleLogs,
  onLoadBattleLogHtml,
  peek,
}: {
  authenticated: boolean;
  onBack: () => void;
  onLoadBattleLogs: (query?: BattleLogQuery) => Promise<BattleLogPageResponse>;
  peek?: (query?: BattleLogQuery) => BattleLogPageResponse | null;
  onLoadBattleLogHtml?: (logId: number) => Promise<BattleLogHtmlResponse>;
}) {
  const [filter, setFilter] = useState<LogFilter>('ALL');
  const [detailLog, setDetailLog] = useState<BattleLogResponse | null>(null);
  const [detailNotice, setDetailNotice] = useState<string | undefined>();
  const [detailHtml, setDetailHtml] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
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

  const loadFirstPage = useCallback(async (selectedFilter: LogFilter) => {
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
  }, [authenticated, onLoadBattleLogs, peek]);

  useEffect(() => {
    void loadFirstPage('ALL');
    return () => { request.current = null; };
  }, [loadFirstPage]);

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

  const header = (
    <View style={styles.logScreenHeaderStack}>
      <View style={styles.header}>
        <PrimaryButton label="돌아가기" variant="secondary" onPress={onBack} style={styles.compactButton} />
        <Text style={styles.logScreenTitle}>전투 로그</Text>
        <PrimaryButton
          label="새로고침"
          variant="secondary"
          loading={isLoading}
          onPress={() => { void loadFirstPage(request.current?.filter ?? filter); }}
          style={styles.compactButton}
        />
      </View>
      <View accessibilityRole="tablist" style={styles.filterRow}>
        {LOG_FILTERS.map((option) => (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: filter === option.id }}
            key={option.id}
            onPress={() => { if (request.current?.filter !== option.id) void loadFirstPage(option.id); }}
            style={[styles.filterButton, filter === option.id && styles.filterButtonActive]}
          >
            <Text style={[styles.filterLabel, filter === option.id && styles.filterLabelActive]}>{option.label}</Text>
          </Pressable>
        ))}
      </View>
      {errorMessage ? <StatePanel message={errorMessage} error /> : null}
    </View>
  );

  const detailUrl = safeHttpUrl(detailLog?.rawLogUrl ?? null);
  if (detailLog) {
    return (
      <BattleLogDetailScreen
        title={formatBattleLogMap(detailLog)}
        url={detailUrl ?? ''}
        html={detailHtml ?? undefined}
        notice={detailNotice}
        archiveOnly={detailLog.outcome === 'DEFEAT'}
        onBack={() => { setDetailLog(null); setDetailHtml(null); setDetailNotice(undefined); }}
      />
    );
  }

  return (
    <View style={styles.list}>
      <View style={styles.fixedHeader}>{header}</View>
      {isLoading && logs.length > 0 ? <Text style={styles.description}>이전 로그 · 최신 확인 중...</Text> : null}
      {loadingDetail ? <ActivityIndicator color={theme.colors.accentGreen} /> : null}
      <FlatList
        ref={list}
        key={filter}
        contentContainerStyle={styles.logListContainer}
        data={logs}
        ItemSeparatorComponent={LogSeparator}
        keyExtractor={(log) => String(log.id)}
        ListEmptyComponent={!isLoading && !errorMessage ? <StatePanel message="저장된 전투 기록이 없습니다." /> : null}
        ListFooterComponent={nextCursor !== null ? (
          <View style={styles.logFooter}>
            {loadMoreError ? <StatePanel message={loadMoreError} error /> : null}
            <PrimaryButton label={loadMoreError ? '다시 시도' : '더 보기'} variant="secondary" loading={isLoadingMore} onPress={loadMore} />
          </View>
        ) : !isLoading && !errorMessage && logs.length > 0 ? (
          <Text style={styles.logEnd}>마지막 전투 기록입니다.</Text>
        ) : null}
        onEndReached={loadMoreError ? undefined : loadMore}
        onEndReachedThreshold={0.35}
        renderItem={({ item }) => <BattleLogCard log={item} onOpenDetail={() => {
          if (loadingDetail) return;
          if ((!item.hasArchivedHtml && (!item.detailArchiveStatus || item.detailArchiveStatus === 'NONE')) || !onLoadBattleLogHtml) {
            setDetailHtml(null);
            setDetailNotice(item.outcome === 'DEFEAT' ? '저장된 상세 로그가 없습니다.' : undefined);
            setDetailLog(item);
            return;
          }
          setLoadingDetail(true);
          void onLoadBattleLogHtml(item.id).then(({ html, archiveStatus, kind }) => {
            const status = archiveStatus ?? item.detailArchiveStatus ?? 'SUMMARY';
            setDetailNotice(status === 'PENDING' ? '상세 로그를 보관 중입니다. 잠시 후 다시 확인해 주세요.'
              : status === 'FAILED' ? '상세 로그를 보관하지 못했습니다. 원본 링크가 만료되었거나 수집에 실패했습니다.'
              : status === 'SUMMARY' || kind === 'RESPONSE' ? '전투 응답 요약입니다. 턴별 상세 로그 보관본은 없습니다.'
              : status === 'NONE' ? '저장된 상세 로그가 없습니다.' : undefined);
            setDetailHtml(html);
            setDetailLog(item);
          }).catch((error: unknown) => {
            setErrorMessage(error instanceof Error ? error.message : '보관된 HTML을 불러오지 못했습니다.');
          }).finally(() => setLoadingDetail(false));
        }} />}
        style={styles.list}
      />
    </View>
  );
}

function logPageQuery(filter: LogFilter, cursor?: string): BattleLogQuery {
  return { limit: LOG_PAGE_SIZE, cursor, outcome: filter === 'ALL' ? undefined : filter };
}

/** 전투 결과, 맵, 파티, Funds와 저장된 Show Detail URL을 표시한다. */
function BattleLogCard({ log, onOpenDetail }: { log: BattleLogResponse; onOpenDetail: () => void }) {
  const [copied, setCopied] = useState(false);
  const detailUrl = safeHttpUrl(log.rawLogUrl);
  const copyLink = useCallback(async () => {
    if (!log.rawLogUrl) return;
    await Clipboard.setStringAsync(log.rawLogUrl);
    setCopied(true);
  }, [log.rawLogUrl]);

  return (
    <View style={styles.logCard}>
      <View style={styles.logHeader}>
        <Text style={outcomeTextStyle(log.outcome)}>{formatBattleOutcome(log.outcome)}</Text>
        <Text style={styles.logTime}>{formatBattleLogTime(log.createdAt)}</Text>
      </View>
      <Text style={styles.logTitle} numberOfLines={2}>{formatBattleLogMap(log)}</Text>
      <Text style={styles.logMeta} numberOfLines={2}>{formatBattleLogParty(log)}</Text>
      <Text style={styles.logText}>{formatBattleLogFunds(log)}</Text>
      {log.quest ? <Text style={styles.questText} numberOfLines={2}>{log.quest}</Text> : null}
      {detailUrl || log.hasArchivedHtml || log.outcome === 'DEFEAT' ? (
        <View style={styles.linkPanel}>
          {log.detailArchiveStatus === 'PENDING' ? <Text style={styles.logMeta}>상세 로그 보관 중</Text> : null}
          {log.detailArchiveStatus === 'FAILED' ? <Text style={styles.logMeta}>상세 로그 보관 실패</Text> : null}
          {log.detailArchiveStatus === 'SUMMARY' || (!log.detailArchiveStatus && log.hasArchivedHtml) ? <Text style={styles.logMeta}>전투 응답 요약만 보관됨</Text> : null}
          <View style={styles.linkActions}>
            <PrimaryButton label={log.outcome === 'DEFEAT' || log.hasArchivedHtml ? '세부 로그 보기' : '상세 보기'} onPress={onOpenDetail} style={styles.linkButton} />
            {detailUrl ? <PrimaryButton
              label={copied ? '복사됨' : '링크 복사'}
              variant="secondary"
              onPress={() => { void copyLink(); }}
              style={styles.linkButton}
            /> : null}
          </View>
        </View>
      ) : (
        <Text style={styles.noLinkText}>Show Detail 링크 없음</Text>
      )}
    </View>
  );
}

function outcomeTextStyle(outcome: string) {
  if (outcome === 'DEFEAT') return [styles.logOutcome, styles.defeatText];
  if (outcome === 'DRAW') return [styles.logOutcome, styles.drawText];
  return styles.logOutcome;
}

function formatFunds(value: number): string {
  return `$ ${value.toLocaleString('en-US')}`;
}

/** WebView에는 네트워크 URL만 전달하고 다른 scheme은 복사 전용으로 남긴다. */
function safeHttpUrl(value: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
  return trimmed;
}

function LoadingPanel({ label }: { label: string }) {
  return (
    <View style={styles.statePanel}>
      <ActivityIndicator color={theme.colors.accentGreen} />
      <Text style={styles.stateText}>{label}</Text>
    </View>
  );
}

function StatePanel({ message, error = false }: { message: string; error?: boolean }) {
  return (
    <View style={styles.statePanel}>
      <Text style={error ? styles.errorText : styles.stateText}>{message}</Text>
    </View>
  );
}

function LogSeparator() {
  return <View style={styles.logSeparator} />;
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  // 관성 스크롤의 터치 처리가 돌아가기·새로고침·필터를 가로채지 않도록 목록 밖에 둔다.
  fixedHeader: { paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.lg },
  container: { gap: theme.spacing.lg, padding: theme.spacing.lg, paddingBottom: theme.spacing.xl },
  header: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  title: { color: theme.colors.text, fontSize: theme.fontSize.title, fontWeight: '900' },
  logScreenTitle: { flex: 1, color: theme.colors.text, fontSize: theme.fontSize.section, fontWeight: '900', textAlign: 'center' },
  compactButton: { minHeight: theme.control.touch, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, minWidth: theme.control.touch, },
  statePanel: {
    minHeight: theme.control.denseRow,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
  },
  stateText: { color: theme.colors.textMuted, fontSize: theme.fontSize.body, fontWeight: '800', textAlign: 'center' },
  errorText: { color: theme.colors.danger, fontSize: theme.fontSize.body, fontWeight: '800', textAlign: 'center' },
  dateInput: { flex: 1, minWidth: theme.control.touch, minHeight: theme.control.input, color: theme.colors.text, borderColor: theme.colors.border,
    borderWidth: 1, borderRadius: theme.radius.sm, textAlign: 'center', fontSize: theme.fontSize.body },
  statsStack: { gap: theme.spacing.lg },
  fundsGrid: { gap: theme.spacing.sm },
  statCard: {
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.lg,
  },
  statLabelRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: theme.spacing.sm },
  statLabel: { color: theme.colors.textMuted, fontSize: theme.fontSize.body, fontWeight: '800' },
  statHint: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '700' },
  statValue: { color: theme.colors.accentAmber, fontSize: theme.fontSize.title, fontWeight: '900' },
  outcomePanel: {
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.lg,
  },
  adventureHeaderStack: { backgroundColor: theme.colors.background, gap: theme.spacing.md, marginBottom: theme.spacing.sm },
  sectionTitle: { color: theme.colors.text, fontSize: theme.fontSize.section, fontWeight: '900' },
  description: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '700', lineHeight: theme.lineHeight.caption },
  mapSection: { gap: theme.spacing.sm, marginTop: theme.spacing.sm },
  mapSectionTitle: { color: theme.colors.accentBlue, fontSize: theme.fontSize.body, fontWeight: '900' },
  mapRow: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: theme.spacing.sm,
  },
  mapTotal: { color: theme.colors.textMuted, fontWeight: '700' },
  mapName: { flex: 1, color: theme.colors.text, fontSize: theme.fontSize.body, fontWeight: '800', lineHeight: theme.lineHeight.caption },
  mapCount: { width: 48, color: theme.colors.accentBlue, fontSize: theme.fontSize.body, fontWeight: '900', textAlign: 'right', fontVariant: ['tabular-nums'] },
  mapTableHeader: { flexDirection: 'row', gap: theme.spacing.sm, borderBottomWidth: 1, borderBottomColor: theme.colors.borderStrong, paddingBottom: theme.spacing.sm },
  mapMetricHeader: { width: 48, color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '900', textAlign: 'right' },
  emptyInline: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '700' },
  defeatText: { color: theme.colors.danger },
  drawText: { color: theme.colors.accentBlue },
  logLaunchCard: {
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.lg,
  },
  logLaunchCopy: { gap: theme.spacing.xs },
  logScreenHeaderStack: { backgroundColor: theme.colors.background, gap: theme.spacing.md, marginBottom: theme.spacing.lg },
  logListContainer: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xl },
  logFooter: { marginTop: theme.spacing.sm, gap: theme.spacing.sm },
  logEnd: { marginTop: theme.spacing.sm, color: theme.colors.textMuted, fontSize: theme.fontSize.caption, textAlign: 'center' },
  filterRow: { flexDirection: 'row', gap: theme.spacing.xs },
  filterButton: {
    minHeight: theme.control.touch,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    minWidth: theme.control.touch,
  },
  filterButtonActive: { borderColor: theme.colors.accentGreen, backgroundColor: theme.colors.surfaceAlt },
  filterLabel: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '800' },
  filterLabelActive: { color: theme.colors.accentGreen },
  logSeparator: { height: theme.spacing.sm },
  logCard: {
    gap: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
  },
  logHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.md },
  logOutcome: { color: theme.colors.accentAmber, fontSize: theme.fontSize.body, fontWeight: '900' },
  logTime: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '800' },
  logTitle: { color: theme.colors.text, fontSize: theme.fontSize.body, fontWeight: '900', lineHeight: theme.lineHeight.caption },
  logMeta: { color: theme.colors.accentGreen, fontSize: theme.fontSize.caption, fontWeight: '800', lineHeight: theme.lineHeight.caption },
  logText: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '700', lineHeight: theme.lineHeight.caption },
  questText: { color: theme.colors.accentBlue, fontSize: theme.fontSize.caption, fontWeight: '800', lineHeight: theme.lineHeight.caption },
  linkPanel: { gap: theme.spacing.sm, marginTop: theme.spacing.sm },
  linkActions: { flexDirection: 'row', gap: theme.spacing.sm },
  noLinkText: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: '700', marginTop: theme.spacing.xs },
  linkButton: { minHeight: theme.control.touch, flex: 1, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs, minWidth: theme.control.touch, },
});
