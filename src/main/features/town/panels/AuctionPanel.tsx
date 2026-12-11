import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SearchInput, useDebouncedSearch } from '../../../components/SearchInput';
import { formatBattleLogTime } from '../../../domain/battleLogs';
import { theme } from '../../../styles/theme';
import type {
  AuctionBidRequest, AuctionClaimRequest, AuctionExhibitOpenRequest, AuctionExhibitRequest,
  AuctionExhibitResponse, AuctionListingResponse, AuctionMarketItem, AuctionMarketResponse,
  AuctionResponse, TownActionResultResponse, TownRowResponse,
} from '../../../types/api';
import type { TownApi } from '../api/townApi';
import { TownActionResult } from '../components/TownActionResult';
import { TownItemList } from '../components/TownItemList';
import { useTownConfirmation } from '../hooks/useTownFacility';
import { useTownFeature } from '../hooks/useTownFeature';

type Props = { api: TownApi; mode: 'auction' | 'market'; resolveCaptcha?: () => Promise<void> };
type TradeRequest =
  | { kind: 'BID'; body: AuctionBidRequest }
  | { kind: 'OPEN_EXHIBIT'; body: AuctionExhibitOpenRequest }
  | { kind: 'EXHIBIT'; body: AuctionExhibitRequest }
  | { kind: 'CLAIM_ITEM' | 'CLAIM_FUNDS'; body: AuctionClaimRequest };

export function AuctionPanel({ api, mode, resolveCaptcha }: Props) {
  return mode === 'market' ? <AuctionMarketPanel api={api} resolveCaptcha={resolveCaptcha} /> : <AuctionTradePanel api={api} resolveCaptcha={resolveCaptcha} />;
}

function AuctionTradePanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const search = useDebouncedSearch();
  const confirm = useTownConfirmation();
  const [selected, setSelected] = useState<string[]>([]); const [bidPrice, setBidPrice] = useState('');
  const [response, setResponse] = useState<AuctionResponse | null>(null);
  const [exhibit, setExhibit] = useState<AuctionExhibitResponse | null>(null); const [exhibitSelected, setExhibitSelected] = useState<string[]>([]);
  const [amount, setAmount] = useState('1'); const [startPrice, setStartPrice] = useState(''); const [duration, setDuration] = useState(''); const [comment, setComment] = useState('');
  const resetExhibitDraft = useCallback(() => { setExhibitSelected([]); setAmount('1'); setStartPrice(''); setDuration(''); setComment(''); }, []);
  useEffect(() => {
    setDuration((current) => exhibit?.durations.some((option) => option.value === current)
      ? current
      : exhibit?.durations[0]?.value ?? '');
  }, [exhibit]);
  const liveRef = useRef(0);
  useEffect(() => { liveRef.current += 1; return () => { liveRef.current += 1; }; }, [api]);
  const load = useCallback(() => api.load<AuctionResponse>('/api/town/auction'), [api]);
  const submitAction = useCallback(async (request: TradeRequest) => {
    const generation = liveRef.current;
    const path = request.kind === 'BID' ? '/api/town/auction/bid' : request.kind === 'OPEN_EXHIBIT' ? '/api/town/auction/exhibit/open'
      : request.kind === 'EXHIBIT' ? '/api/town/auction/exhibit' : request.kind === 'CLAIM_ITEM' ? '/api/town/auction/claim-item' : '/api/town/auction/claim-funds';
    const next = await api.submit<TradeRequest['body'], AuctionResponse | AuctionExhibitResponse>(path, request.body);
    if (generation === liveRef.current) {
      if (request.kind === 'OPEN_EXHIBIT' || request.kind === 'EXHIBIT') {
        const nextExhibit = next as AuctionExhibitResponse;
        if (request.kind === 'OPEN_EXHIBIT' || next.result?.status === 'SUCCESS') resetExhibitDraft();
        setExhibit(nextExhibit);
      } else { setResponse(next as AuctionResponse);
        if (next.result?.status === 'SUCCESS') { setSelected([]); setBidPrice(''); } }
    }
    return next.result ?? info('옥션 결과를 갱신했습니다.');
  }, [api, resetExhibitDraft]);
  const town = useTownFeature<AuctionResponse, TradeRequest>({ load, submitAction, resolveCaptcha, featureKey: 'auction', onReloaded: () => setResponse(null) });
  const data = response ?? town.data;
  const busy = town.status === 'submitting' || town.status === 'awaiting-captcha';
  const query = search.filter.trim().toLowerCase();
  const listings = useMemo(() => data?.listings.filter(({ name, type }) =>
    [name, type].join(' ').toLowerCase().includes(query)) ?? [], [data, query]);
  const chosen = listings.find((item) => key(item) === selected[0]) ?? null;
  const exhibitItem = exhibit?.items.find((item) => key(item) === exhibitSelected[0]) ?? null;
  const rows = useMemo<TownRowResponse[]>(() => listings.map(bidListingRow), [listings]);
  const exhibitRows = useMemo<TownRowResponse[]>(() => exhibit?.items.map(exhibitInventoryRow) ?? [], [exhibit]);
  if (!data) return <LoadState loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const bid = chosen?.listingId && chosen.actionId && validWhole(bidPrice, 1) ? { kind: 'BID', body: { actionId: chosen.actionId, listingId: chosen.listingId, bidPrice: Number(bidPrice) } } as const : null;
  const durationAllowed = exhibit?.durations.some((option) => option.value === duration) === true;
  const exhibitRequest = exhibitItem?.candidateId && exhibit?.actionId && validWhole(amount, 1, Math.min(100_000, exhibitItem.quantity))
    && validWhole(startPrice, 1) && durationAllowed && comment.length <= 300
    ? { kind: 'EXHIBIT', body: { entryActionId: exhibit.entryActionId, actionId: exhibit.actionId, candidateId: exhibitItem.candidateId, amount: Number(amount), exhibitTime: duration, startPrice: Number(startPrice), comment } } as const : null;
  const fixedAction = !exhibit && chosen
    ? <ActionButton label="입찰" disabled={!town.canSubmit || busy || !bid} onPress={() => {
      if (bid) confirm?.({
        label: '입찰',
        detail: chosen.name + '에 $' + bid.body.bidPrice.toLocaleString() + '로 입찰합니다.',
        execute: () => void town.submit(bid).catch(() => undefined),
      });
    }} />
    : exhibit && exhibitItem
      ? <ActionButton label="출품" disabled={!town.canSubmit || busy || !exhibitRequest} onPress={() => {
        if (exhibitRequest) confirm?.({
          label: '출품',
          detail: exhibitItem.name + ' ×' + exhibitRequest.body.amount + ' · 개시가 $' + exhibitRequest.body.startPrice.toLocaleString(),
          execute: () => void town.submit(exhibitRequest).catch(() => undefined),
        });
      }} />
      : null;
  return <View style={styles.container}>
        {exhibit ? <ActionButton label="옥션 목록으로" disabled={busy} onPress={() => { setExhibit(null); resetExhibitDraft(); town.resetOutcome(); }} /> : null}
    <TownItemList rows={exhibit ? exhibitRows : rows} selectionMode="single" selectedIds={exhibit ? exhibitSelected : selected}
      selectionDisabled={busy}
      onSelectionChange={(ids) => { if (!busy) (exhibit ? setExhibitSelected : setSelected)(ids); }}
      header={<View style={styles.section}>
        {!exhibit ? <SearchInput accessibilityLabel="옥션 검색어" value={search.query} onChangeText={(value) => { if (!busy) { search.changeQuery(value); setSelected([]); } }} placeholder="품목명·유형 검색" /> : null}
        {!exhibit && data.capabilities.exhibitEntryActionId ? <ActionButton label="출품 준비" disabled={!town.canSubmit || busy} onPress={() => { resetExhibitDraft(); town.resetOutcome(); void town.submit({ kind: 'OPEN_EXHIBIT', body: { actionId: data.capabilities.exhibitEntryActionId! } }).then(() => town.resetOutcome()).catch(() => undefined); }} /> : null}
        {!exhibit && (data.capabilities.claimItemActionId || data.capabilities.claimFundsActionId) ? <View style={styles.claimActions}>
          {data.capabilities.claimItemActionId ? <ActionButton grouped label="낙찰 아이템 수령" disabled={!town.canSubmit || busy} onPress={() => void town.submit({ kind: 'CLAIM_ITEM', body: { actionId: data.capabilities.claimItemActionId! } }).catch(() => undefined)} /> : null}
          {data.capabilities.claimFundsActionId ? <ActionButton grouped label="Funds 수령" disabled={!town.canSubmit || busy} onPress={() => void town.submit({ kind: 'CLAIM_FUNDS', body: { actionId: data.capabilities.claimFundsActionId! } }).catch(() => undefined)} /> : null}
        </View> : null}
      </View>}
      renderSelectedFooter={() => <View style={styles.section}>
        {!exhibit && chosen ? <Field label="입찰가" value={bidPrice} setValue={setBidPrice} disabled={busy} numeric /> : null}
        {exhibit && exhibitItem ? <>
          <Field label="출품 수량" value={amount} setValue={setAmount} disabled={busy} numeric /><Field label="개시가" value={startPrice} setValue={setStartPrice} disabled={busy} numeric />
          <Text style={styles.fieldLabel}>출품 기간</Text>
          <View style={styles.durationOptions}>{exhibit.durations.map((option) => <Pressable key={option.value} accessibilityLabel={`출품 기간 ${option.label}`} accessibilityRole="radio" accessibilityState={{ checked: duration === option.value, disabled: busy }} disabled={busy} onPress={() => setDuration(option.value)} style={[styles.durationOption, duration === option.value && styles.durationSelected]}><Text style={styles.durationText}>{option.label}</Text></Pressable>)}</View>
          <TextInput accessibilityLabel="출품 설명" editable={!busy} maxLength={300} value={comment} onChangeText={setComment} placeholder="코멘트(선택, 최대 300자)" placeholderTextColor={theme.colors.textMuted} style={styles.input} />
        </> : null}
        {fixedAction}
      </View>}
      emptyMessage={query ? '검색 결과가 없습니다.' : '표시할 품목이 없습니다.'}
    />
    {town.result ? <TownActionResult result={town.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
    {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
  </View>;
}

function AuctionMarketPanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const search = useDebouncedSearch();
  const [selected, setSelected] = useState<string[]>([]);
  const searchQuery = search.filter.trim();
  const load = useCallback(() => api.load<AuctionMarketResponse>(`/api/town/auction-market${searchQuery ? `?query=${encodeURIComponent(searchQuery)}` : ''}`), [api, searchQuery]);
  const town = useTownFeature<AuctionMarketResponse>({ load, resolveCaptcha, autoLoad: false, featureKey: 'auction-market' });
  const reload = town.reload;
  useEffect(() => {
    setSelected([]);
    void reload().catch(() => undefined);
  }, [reload, searchQuery]);
  const rows = town.data?.items.map(marketRow) ?? [];
  if (!town.data) return <LoadState loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const selectedItem = town.data.items.find((item) => item.itemKey === selected[0]) ?? null;
  return <View style={styles.container}><TownItemList rows={rows} selectionMode="single" selectedIds={selected} onSelectionChange={setSelected} emptyMessage={town.status === 'loading' ? null : '낙찰 시세가 0건입니다.'}
    header={<View style={styles.section}>
      <SearchInput accessibilityLabel="낙찰 시세 검색어" value={search.query} onChangeText={search.changeQuery} placeholder="품목명 검색" />
      {town.status === 'loading' ? <Text accessibilityLiveRegion="polite" style={styles.muted}>시세를 확인하는 중...</Text> : null}
      {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
      <Text style={styles.muted}>최초 관측일 기준 최근 30일의 저장된 낙찰 기록 전체를 집계합니다.</Text>
      <Text style={styles.muted}>관측일은 실제 거래일과 다를 수 있습니다.</Text>
    </View>}
    renderSelectedFooter={() => selectedItem ? <PriceChart item={selectedItem} /> : null} />
  </View>;
}

function PriceChart({ item }: { item: AuctionMarketItem }) {
  const points = item.points.slice(-24); const max = Math.max(1, ...points.map((point) => point.unitPrice));
  return <View accessibilityLabel={`${item.name} 가격 차트 ${points.length}개 관측`} style={styles.chart}>
    <Text style={styles.chartTitle}>{item.name} 단가 추이</Text>
    <Text style={styles.muted}>그래프는 최근 {points.length}건 · 날짜는 최초 관측일</Text>
    {points.length ? <Text style={styles.axisLabel}>최고 단가 ${max.toLocaleString()} · 최근 단가 ${points[points.length - 1].unitPrice.toLocaleString()}</Text> : null}
    <View style={styles.bars}>{points.map((point, index) => <View accessibilityLabel={`최초 관측 ${formatBattleLogTime(point.observedAt)} 단가 ${point.unitPrice} 총액 ${point.totalPrice} 수량 ${point.quantity}`} accessible key={`${point.observedAt}-${index}`} style={[styles.bar, { height: Math.max(3, Math.round(48 * point.unitPrice / max)) }]} />)}</View>
    {points.length ? <View style={styles.axis}><Text style={styles.axisLabel}>{formatBattleLogTime(points[0].observedAt)}</Text><Text style={styles.axisLabel}>{formatBattleLogTime(points[points.length - 1].observedAt)}</Text></View> : <Text style={styles.muted}>표시할 관측값이 없습니다.</Text>}
  </View>;
}

function bidListingRow(item: AuctionListingResponse): TownRowResponse {
  const detail = `총액 $${item.totalPrice.toLocaleString()} · 단가 $${item.unitPrice.toLocaleString()} · 로트 수량 ${item.quantity.toLocaleString()}개`;
  return { id: key(item), label: item.type ? item.name + ' (' + item.type + ')' : item.name, accessibilityLabel: `${item.name} 입찰 로트 선택. ${detail}`, selectable: Boolean(item.listingId && item.actionId), imageUrl: null, detail, price: null, quantity: null };
}
function exhibitInventoryRow(item: AuctionListingResponse): TownRowResponse {
  return { id: key(item), label: item.name, accessibilityLabel: `${item.name} 출품 재고 선택. 보유 ${item.quantity.toLocaleString()}개`, selectable: true, imageUrl: null, detail: null, price: null, quantity: item.quantity };
}
function marketRow(item: AuctionMarketItem): TownRowResponse {
  const latestTotal = item.points.at(-1)?.totalPrice;
  const detail = `최근 총액 ${latestTotal == null ? '-' : `$${latestTotal.toLocaleString()}`} · 최근 단가 $${item.latestUnitPrice.toLocaleString()} · 평균 $${item.averageUnitPrice.toLocaleString()} · 최저 $${item.minimumUnitPrice.toLocaleString()} · 최고 $${item.maximumUnitPrice.toLocaleString()} · 총 거래량 ${item.volume.toLocaleString()}개 · ${item.tradeCount.toLocaleString()}건`;
  return { id: item.itemKey, label: item.type ? item.name + ' (' + item.type + ')' : item.name, accessibilityLabel: `${item.name} 시세 이력 열기. ${detail}`, selectable: true, imageUrl: null, price: null, quantity: null, detail };
}
function key(item: AuctionListingResponse) { return item.rowKey; }
function validWhole(value: string, min: number, max = Number.MAX_SAFE_INTEGER) { return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max; }
function Field({ label, value, setValue, disabled, numeric }: { label: string; value: string; setValue: (value: string) => void; disabled: boolean; numeric?: boolean }) { return <TextInput accessibilityLabel={label} editable={!disabled} keyboardType={numeric ? 'number-pad' : 'default'} value={value} onChangeText={setValue} placeholder={label} placeholderTextColor={theme.colors.textMuted} style={styles.input} />; }
function ActionButton({ label, disabled, onPress, grouped = false }: { label: string; disabled: boolean; onPress: () => void; grouped?: boolean }) { return <Pressable accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, grouped && styles.groupedButton, disabled && styles.disabled]}><Text numberOfLines={grouped ? 1 : undefined} style={[styles.buttonText, grouped && styles.groupedButtonText]}>{label}</Text></Pressable>; }
function LoadState({ loading, error, retry }: { loading: boolean; error: string | null; retry: () => Promise<unknown> }) { return <View style={styles.container}><Text accessibilityRole={error ? 'alert' : undefined} style={error ? styles.error : styles.muted}>{loading ? '옥션을 불러오는 중...' : error ?? '표시할 항목이 없습니다.'}</Text>{!loading ? <ActionButton label="다시 시도" disabled={false} onPress={() => void retry().catch(() => undefined)} /> : null}</View>; }
function info(message: string): TownActionResultResponse { return { status: 'INFORMATIONAL', messages: [message], items: [], refreshRequired: true }; }

const styles = StyleSheet.create({
  container: { flex: 1, gap: theme.spacing.md },
  section: { gap: theme.spacing.md, paddingVertical: theme.spacing.md },
  muted: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.textMuted, fontWeight: theme.fontWeight.regular },
  error: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.danger, fontWeight: theme.fontWeight.medium },
  input: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, paddingHorizontal: theme.spacing.lg, minWidth: theme.control.touch },
  button: { alignItems: 'center', backgroundColor: theme.colors.primaryFill, borderRadius: theme.radius.md, justifyContent: 'center', minHeight: theme.control.primary, padding: theme.spacing.md, minWidth: theme.control.touch },
  groupedButton: { flex: 1, minWidth: 0, paddingHorizontal: theme.spacing.sm },
  buttonText: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.primaryInk, fontWeight: theme.fontWeight.semibold },
  groupedButtonText: { fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption },
  disabled: { opacity: 0.48 },
  claimActions: { flexDirection: 'row', gap: theme.spacing.sm, width: '100%' },
  fieldLabel: { fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, color: theme.colors.textMuted, fontWeight: theme.fontWeight.medium },
  durationOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  durationOption: { backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, minHeight: theme.control.touch, paddingHorizontal: theme.spacing.lg, justifyContent: 'center', minWidth: theme.control.touch },
  durationSelected: { borderColor: theme.colors.primaryBorder, backgroundColor: theme.colors.primarySoft },
  durationText: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.text, fontWeight: theme.fontWeight.medium },
  chart: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, gap: theme.spacing.sm, padding: theme.layout.cardPadding },
  chartTitle: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.text, fontWeight: theme.fontWeight.semibold },
  axis: { flexDirection: 'row', justifyContent: 'space-between', gap: theme.control.touchGap },
  axisLabel: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontVariant: ['tabular-nums'] },
  bars: { alignItems: 'flex-end', flexDirection: 'row', gap: theme.spacing.hairline, height: 52 },
  bar: { backgroundColor: theme.colors.info, flex: 1, minWidth: 3 },
});
