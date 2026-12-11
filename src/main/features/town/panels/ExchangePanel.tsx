import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SearchInput, useDebouncedSearch } from '../../../components/SearchInput';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { theme } from '../../../styles/theme';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import type {
  AnnAction, AnnActionRequest, ExchangeMode, ExchangeResponse, ExchangeTradeRequest,
  LegacyGradeExchangeRequest, TownActionResultResponse, TownRowResponse,
} from '../../../types/api';
import type { TownApi } from '../api/townApi';
import { TownActionResult } from '../components/TownActionResult';
import { TownCategoryDropdown } from '../components/TownCategoryDropdown';
import { TownItemList } from '../components/TownItemList';
import { useTownConfirmation } from '../hooks/useTownFacility';
import { useTownFeature } from '../hooks/useTownFeature';

type Props = { api: TownApi; mode: ExchangeMode; resolveCaptcha?: () => Promise<void> };
type Mutation =
  | { kind: 'trade'; request: ExchangeTradeRequest }
  | { kind: 'grade'; request: LegacyGradeExchangeRequest }
  | { kind: 'ann'; request: AnnActionRequest };
type Loaded = { key: string; value: ExchangeResponse };

const apiKeys = new WeakMap<object, number>();
let nextApiKey = 1;

export function ExchangePanel({ api, mode, resolveCaptcha }: Props) {
  const apiKey = identifyApi(api);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const searchField = useDebouncedSearch();
  const confirm = useTownConfirmation();
  const [quantityText, setQuantityText] = useState('1');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [response, setResponse] = useState<Loaded | null>(null);
  const [actionResult, setActionResult] = useState<{ key: string; value: TownActionResultResponse } | null>(null);
  const [suppressedResultKey, setSuppressedResultKey] = useState<string | null>(null);
  const staged = useRef<Loaded | null>(null);
  const path = categoryId == null
    ? `/api/town/exchanges/${mode}` as const
    : `/api/town/exchanges/${mode}?categoryCandidateId=${encodeURIComponent(categoryId)}` as const;
  const featureKey = `exchange-${apiKey}-${mode}-${categoryId ?? 'default'}`;
  const activeFeatureKey = useRef(featureKey);
  activeFeatureKey.current = featureKey;
  const load = useCallback(async (): Promise<Loaded> => ({ key: featureKey, value: await api.load<ExchangeResponse>(path) }), [api, featureKey, path]);
  const submitAction = useCallback(async (mutation: Mutation) => {
    const next = mutation.kind === 'trade'
      ? await api.submit<ExchangeTradeRequest, ExchangeResponse>(`/api/town/exchanges/${mode}/trade`, mutation.request)
      : mutation.kind === 'grade'
        ? await api.submit<LegacyGradeExchangeRequest, ExchangeResponse>('/api/town/exchanges/legacy/grade', mutation.request)
        : await api.submit<AnnActionRequest, ExchangeResponse>('/api/town/exchanges/ann/action', mutation.request);
    if (activeFeatureKey.current === featureKey) staged.current = { key: featureKey, value: next };
    return next.result ?? informational('시설 정보를 갱신했습니다.');
  }, [api, featureKey, mode]);
  const town = useTownFeature<Loaded, Mutation>({ load, submitAction, resolveCaptcha, featureKey, onReloaded: () => { setResponse(null); setActionResult(null); setSuppressedResultKey(featureKey); }, describeError: toUserFacingErrorMessage });
  const loaded = town.data?.key === featureKey ? town.data.value : null;
  const scope = `${apiKey}-${mode}`;
  const last = useRef<{ scope: string; value: ExchangeResponse } | null>(null);
  if (loaded) last.current = { scope, value: loaded };
  const data = response?.key === featureKey ? response.value : loaded ?? (last.current?.scope === scope ? last.current.value : null);

  useEffect(() => {
    staged.current = null; setCategoryId(null); setSelectedIds([]); setQuantityText('1');
    searchField.changeQuery('');
    setHistoryOpen(false); setResponse(null); setActionResult(null); setSuppressedResultKey(null);
  }, [apiKey, mode]);
  useEffect(() => {
    staged.current = null; setSelectedIds([]); setResponse(null); setActionResult(null); setSuppressedResultKey(null);
  }, [categoryId]);
  useEffect(() => {
    if (!data) return;
    const live = new Set([
      ...data.rows.filter((row) => row.selectable).map((row) => `trade:${row.id}`),
      ...data.annActions.flatMap((action) => action.rows.filter((row) => row.selectable).map((row) => `ann:${action.type}:${row.id}`)),
    ]);
    setSelectedIds((ids) => ids.filter((id) => live.has(id)));
  }, [data]);

  if (!data) return <LoadState loading={town.status === 'loading'} error={town.error} reload={town.reload} />;
  const interactionBusy = town.status === 'loading' || town.status === 'submitting' || town.status === 'awaiting-captcha';
  const search = searchField.filter.trim().toLowerCase();
  const rows: TownRowResponse[] = [
    ...data.rows.map((row) => toTownRow(`trade:${row.id}`, row, '교환 품목', interactionBusy)),
    ...data.annActions.flatMap((action) => action.rows.map((row) => toTownRow(`ann:${action.type}:${row.id}`, row, action.label, interactionBusy))),
    ...(historyOpen ? data.history.map((line, index): TownRowResponse => ({ id: `history:${index}`, label: line, accessibilityLabel: line, selectable: false, detail: null, imageUrl: null, price: null, quantity: null })) : []),
  ].filter((row) => row.id.startsWith('history:') || `${row.label} ${row.detail ?? ''}`.toLowerCase().includes(search));
  const quantity = Number(quantityText);
  const selectedTradeId = selectedIds.find((id) => id.startsWith('trade:'))?.slice('trade:'.length);
  const selectedTrade = data.rows.find((row) => row.id === selectedTradeId);
  const selectedAnn = (action: AnnAction) => {
    const prefix = `ann:${action}:`;
    const id = selectedIds.find((value) => value.startsWith(prefix))?.slice(prefix.length);
    return data.annActions.find((group) => group.type === action)?.rows.find((row) => row.id === id);
  };
  const quantityValid = validQuantity(quantityText, selectedTrade);
  const displayedResult = suppressedResultKey === featureKey
    ? actionResult?.key === featureKey ? actionResult.value : null
    : data.result ?? (actionResult?.key === featureKey ? actionResult.value : null);

  const finish = (result: TownActionResultResponse, submissionKey: string) => {
    if (activeFeatureKey.current !== submissionKey) return;
    if (staged.current?.key === submissionKey) setResponse(staged.current);
    setActionResult({ key: submissionKey, value: result }); setSuppressedResultKey(null); staged.current = null;
  };
  const submit = (mutation: Mutation) => {
    const submissionKey = featureKey;
    staged.current = null; setActionResult(null); setSuppressedResultKey(submissionKey);
    void town.submit(mutation).then((result) => finish(result, submissionKey)).catch(() => undefined);
  };
  const quantityControl = selectedTrade ? <QuantityInput value={quantityText} onChange={setQuantityText} valid={quantityValid} min={selectedTrade.minQuantity} max={selectedTrade.maxQuantity} disabled={interactionBusy} /> : null;
  const commonActions = <View style={styles.section}>
    {data.gradeActions.length ? <View style={styles.section}><Text style={styles.sectionTitle}>등급 즉시 교환</Text>{data.warning ? <Text accessibilityRole="alert" style={styles.warning}>{data.warning}</Text> : null}{data.gradeActions.map((action) => <ActionButton key={action.id} label={action.label} disabled={!town.canSubmit || interactionBusy} onPress={() => confirm?.({ label: '즉시 교환', detail: action.label + ' · 해당 등급의 유물 1개를 소비합니다.', execute: () => submit({ kind: 'grade', request: { gradeActionId: action.id } }) })} />)}</View> : null}
  </View>;
  const annControls = (rowId?: string) => data.annActions.flatMap((action) => {
      const selected = selectedAnn(action.type);
      const requiresTarget = action.rows.some((row) => row.selectable);
      const valid = !requiresTarget || Boolean(selected && validQuantity(quantityText, selected));
      if (requiresTarget && (!selected || rowId !== 'ann:' + action.type + ':' + selected.id)) return [];
      if (!requiresTarget && rowId) return [];
      return <View key={action.type} style={styles.section}>
        {selected ? <QuantityInput value={quantityText} onChange={setQuantityText} valid={valid} min={selected.minQuantity} max={selected.maxQuantity} disabled={interactionBusy} /> : null}
        <ActionButton label={action.label} disabled={!town.canSubmit || interactionBusy || !valid} onPress={() => submit({ kind: 'ann', request: { action: action.type, candidateId: selected?.id ?? null, quantity: selected ? quantity : 1 } })} />
      </View>;
  });
  const feedback = <View style={styles.section}>
    {data.history.length ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: historyOpen }} accessibilityLabel={`교환 기록 ${historyOpen ? '접기' : '펼치기'}`} onPress={() => setHistoryOpen((value) => !value)}><Text style={styles.history}>기록 {data.history.length.toLocaleString()}건 {historyOpen ? '접기' : '펼치기'}</Text></Pressable> : null}
    {displayedResult ? <TownActionResult result={displayedResult} onRefresh={interactionBusy ? undefined : () => {
      const refreshKey = featureKey;
      setResponse(null); setActionResult(null); setSuppressedResultKey(refreshKey);
      void town.reload().then(() => { if (activeFeatureKey.current === refreshKey) setSuppressedResultKey(null); }).catch(() => undefined);
    }} /> : null}
    {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
  </View>;

  return <View style={styles.container}>
    <TownItemList rows={rows} selectionMode="grouped-single" selectedIds={selectedIds}
      renderSelectedFooter={(row) => mode === 'ann' ? annControls(row.id) : null}
      fixedAction={selectedTrade ? <View style={styles.section}>{quantityControl}<ActionButton label={mode === 'legacy' ? '선택 품목 교환' : '교환'} disabled={!town.canSubmit || !selectedTrade || !quantityValid || interactionBusy} onPress={() => { if (selectedTrade) submit({ kind: 'trade', request: { candidateId: selectedTrade.id, categoryCandidateId: data.currentCategoryId, quantity } }); }} /></View> : null}
      selectionDisabled={interactionBusy}
      showSelectionAvailability
      selectionGroup={(row) => row.id.startsWith('ann:') ? row.id.split(':').slice(0, 2).join(':') : row.id.startsWith('trade:') ? 'trade' : 'display'}
      displayOnlyRow={(row) => row.id.startsWith('history:')}
      onSelectionChange={setSelectedIds}
      header={<View style={styles.section}><Categories data={data} disabled={interactionBusy} onSelect={setCategoryId} /><SearchInput accessibilityLabel="교환 품목 검색" value={searchField.query} onChangeText={(value) => { searchField.changeQuery(value); setSelectedIds([]); }} placeholder="품목명·재료·설명 검색" />{commonActions}{annControls()}{town.status === 'loading' ? <Text accessibilityLiveRegion="polite" style={styles.hint}>선택한 교환 정보를 불러오는 중...</Text> : null}{data.ownedCurrencies.length ? <View accessibilityLabel="보유 교환 재화" style={styles.currencyBox}>{data.ownedCurrencies.map((item) => <Text key={item.label} style={styles.hint}>{item.label}: {item.quantity == null ? '수량 확인 불가' : item.quantity.toLocaleString()}</Text>)}</View> : null}</View>}
      emptyMessage={search ? '검색 결과가 없습니다.' : '현재 표시할 교환 품목이 없습니다.'} />
    {feedback}
  </View>;
}

function toTownRow(id: string, row: ExchangeResponse['rows'][number], group: string, interactionBusy: boolean): TownRowResponse { return { id, label: row.label, accessibilityLabel: `${row.label}${row.selectable && !interactionBusy ? ' 선택' : ' 선택 불가'}`, selectable: row.selectable, detail: [group, row.detail].filter(Boolean).join(' · '), imageUrl: null, price: row.cost, quantity: row.owned }; }
function Categories({ data, disabled, onSelect }: { data: ExchangeResponse; disabled: boolean; onSelect: (id: string) => void }) {
  return data.categories.length ? <TownCategoryDropdown triggerLabel="교환 종류 선택" data={data} disabled={disabled} onSelect={onSelect} /> : null;
}
function QuantityInput({ value, onChange, valid, min, max, disabled }: { value: string; onChange: (value: string) => void; valid: boolean; min: number; max: number | null; disabled: boolean }) { return <View style={styles.section}><Text style={styles.sectionTitle}>수량</Text><TextInput accessibilityLabel="교환 수량" accessibilityState={{ disabled }} editable={!disabled} keyboardType="number-pad" value={value} onChangeText={onChange} style={[styles.input, !valid && styles.invalid, disabled && styles.disabled]} />{!valid ? <Text accessibilityRole="alert" style={styles.error}>{min}~{effectiveMax(max).toLocaleString()} 사이의 정수를 입력하세요.</Text> : null}</View>; }
function ActionButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) { return <PrimaryButton label={label} accessibilityLabel={label} disabled={disabled} onPress={onPress} />; }
function LoadState({ loading, error, reload }: { loading: boolean; error: string | null; reload: () => Promise<unknown> }) { return <View style={styles.container}><Text accessibilityRole={error ? 'alert' : undefined} style={error ? styles.error : styles.hint}>{loading ? '교환 시설 정보를 불러오는 중...' : error ?? '교환 시설 정보가 없습니다.'}</Text>{!loading ? <ActionButton label="다시 시도" disabled={false} onPress={() => void reload().catch(() => undefined)} /> : null}</View>; }
function informational(message: string): TownActionResultResponse { return { status: 'INFORMATIONAL', messages: [message], items: [], refreshRequired: true }; }
function validQuantity(value: string, row: ExchangeResponse['rows'][number] | undefined) { const quantity = Number(value); return Boolean(row && /^\d+$/.test(value) && Number.isSafeInteger(quantity) && quantity >= row.minQuantity && quantity <= effectiveMax(row.maxQuantity)); }
function effectiveMax(max: number | null) { return Math.min(max ?? 2_147_483_647, 2_147_483_647); }
function identifyApi(api: TownApi) { const key = api as object; const known = apiKeys.get(key); if (known != null) return known; const next = nextApiKey++; apiKeys.set(key, next); return next; }

const styles = StyleSheet.create({
  container: { flex: 1, gap: theme.spacing.md },
  section: { gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  sectionTitle: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.text, fontWeight: theme.fontWeight.semibold },
  hint: { fontSize: theme.fontSize.body, color: theme.colors.textMuted, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.regular },
  warning: { fontSize: theme.fontSize.body, color: theme.colors.warning, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.medium },
  error: { fontSize: theme.fontSize.body, color: theme.colors.danger, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.medium },
  currencyBox: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, gap: theme.spacing.xs, padding: theme.layout.cardPadding },
  input: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  invalid: { borderColor: theme.colors.danger },
  disabled: { opacity: 0.48 },
  history: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.info, fontWeight: theme.fontWeight.medium, paddingVertical: theme.spacing.sm },
});
