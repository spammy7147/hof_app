import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { formatBattleLogTime } from '../../../domain/battleLogs';
import { SearchInput, useDebouncedSearch } from '../../../components/SearchInput';
import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { useRovingWebFocus } from '../../../platform/webAccessibility';
import { theme } from '../../../styles/theme';
import { useVisibleRefresh } from '../../../hooks/useVisibleRefresh';
import type {
  CombineRequest,
  CombineOptionResponse,
  CombineResponse,
  PurchaseRequest,
  SellRequest,
  SellResponse,
  ShopMode,
  ShopItemResponse,
  ShopResponse,
  TownActionResultResponse,
} from '../../../types/api';
import type { TownApi } from '../api/townApi';
import { TownActionResult } from '../components/TownActionResult';
import { TownItemList } from '../components/TownItemList';
import { useTownConfirmation } from '../hooks/useTownFacility';
import { executeWithCaptchaRetry, useTownFeature } from '../hooks/useTownFeature';

type ShopPanelMode = ShopMode | 'sell' | 'combine';
type Props = { api: TownApi; mode: ShopPanelMode; funds?: number | null; resolveCaptcha?: () => Promise<void> };

export function ShopPanel({ api, mode, funds, resolveCaptcha }: Props) {
  if (mode === 'sell') return <SellPanel api={api} resolveCaptcha={resolveCaptcha} />;
  if (mode === 'combine') return <CombinePanel api={api} resolveCaptcha={resolveCaptcha} />;
  return <PurchasePanel api={api} funds={funds} mode={mode} resolveCaptcha={resolveCaptcha} />;
}

function PurchasePanel({ api, mode, funds, resolveCaptcha }: Props & { mode: ShopMode }) {
  const [type, setType] = useState<string | null>(null);
  const search = useDebouncedSearch();
  const [cart, setCart] = useState<Record<string, number>>({});
  const [invalidQuantities, setInvalidQuantities] = useState<Record<string, boolean>>({});
  const path = `/api/town/shops/${mode}` as const;
  const actionPending = useRef(false);
  const load = useCallback(() => api.load<ShopResponse>(path), [api, path]);
  const submitAction = async (request: PurchaseRequest): Promise<ShopResponse> => {
    actionPending.current = true;
    try {
      const next = await api.submit<PurchaseRequest, ShopResponse>(`${path}/purchase`, request);
      if (!next.stale && Array.isArray(next.items)) return { ...next, lastVerifiedAt: new Date().toISOString() };
      // 직접 행동 결과와 목록 재확인 실패를 분리한다. POST는 재전송하지 않는다.
      try {
        return { ...await executeWithCaptchaRetry(() => api.load<ShopResponse>(path), resolveCaptcha), result: next.result };
      } catch {
        return { ...(town.data ?? next), stale: true, result: next.result ?? info('구매 후 목록을 다시 확인해 주세요.') };
      }
    } finally { actionPending.current = false; }
  };
  const town = useTownFeature<ShopResponse, PurchaseRequest>({
    load, submitAction, resolveCaptcha, featureKey: `shop-${mode}`,
    initialData: () => api.peekShop?.(path) ?? null,
    projectAction: (raw) => {
      const next = raw as ShopResponse;
      api.rememberShop?.(path, next);
      if (next.result?.status === 'SUCCESS') { setCart({}); setInvalidQuantities({}); }
      return { data: next, result: next.result ?? info('구매 결과를 갱신했습니다.') };
    },
  });
  useEffect(() => api.subscribeMutations?.(() => {
    if (!actionPending.current) void town.reload().catch(() => undefined);
  }), [api, town.reload]);
  const data = town.data;
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.items.filter((item) => item.selectable).map((item) => item.id));
    setCart((current) => Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id))));
  }, [data]);
  useVisibleRefresh(() => { if (town.status === 'ready') void town.reload().catch(() => undefined); });
  const presented = useMemo(() => data?.items.map(presentShopItem) ?? [], [data]);
  const { options, rows } = filterShopItems(presented, search.filter, type);
  const selected = Object.keys(cart);
  const total = data?.items.reduce((sum, item) => sum + (item.price ?? 0) * (cart[item.id] ?? 0), 0) ?? 0;
  if (!data) return <LoadState awaitingCaptcha={town.status === 'awaiting-captcha'} loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const quantityInvalid = selected.some((id) => {
    const item = data.items.find((entry) => entry.id === id);
    return !item || !item.selectable || invalidQuantities[id] || !isValidQuantity(cart[id], maxForPrice(item?.price ?? 0));
  });
  const totalInvalid = !Number.isSafeInteger(total);
  const balance = funds == null ? null : funds - total;
  const insufficientFunds = balance != null && balance < 0;
  return <View style={styles.container}>
    <View style={styles.listArea}>
      <TownItemList rows={rows} selectedIds={selected} selectionMode="multiple" onSelectionChange={(ids) => { setCart(Object.fromEntries(ids.map((id) => [id, cart[id] ?? 1]))); setInvalidQuantities((current) => Object.fromEntries(ids.map((id) => [id, current[id] ?? false]))); }}
        stickyHeader
        header={<View style={styles.searchHeader}>
          {data.stale ? <Text style={styles.warning}>상점 검증이 지연되어 마지막 확인 목록을 표시합니다.</Text> : null}
          {town.status === 'awaiting-captcha' ? <Text style={styles.warning}>HOF 인증을 기다리는 중...</Text> : null}
          {town.status === 'loading' ? <Text style={styles.warning}>최신 목록 확인 중...</Text> : null}
          {data.lastVerifiedAt ? <Text style={[styles.muted, styles.numeric]}>마지막 확인 {formatBattleLogTime(data.lastVerifiedAt)} (한국 시각)</Text> : null}
          <ShopSearch search={search} options={options} type={type} onType={setType} />
        </View>}
        renderSelectedFooter={(row) => { const item = data.items.find((entry) => entry.id === row.id); return item ? <QuantityInput inputAccessibilityLabel={`${item.label} 구매 수량`} label="수량" value={cart[item.id]} max={maxForPrice(item.price ?? 0)} shortcutMax={funds == null || !item.price ? undefined : Math.floor((funds - total + (cart[item.id] ?? 0) * item.price) / item.price)} onChange={(quantity) => setCart((current) => ({ ...current, [item.id]: quantity }))} onValidityChange={(valid) => setInvalidQuantities((current) => ({ ...current, [item.id]: !valid }))} /> : null; }}
      />
    </View>
    <View style={styles.purchaseActionBar}>
      {town.result ? <TownActionResult result={town.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
      {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
      {selected.length ? <PrimaryButton label="선택 비우기" size="compact" variant="secondary" onPress={() => { setCart({}); setInvalidQuantities({}); }} /> : null}
      {town.status === 'error' || (data.stale && town.status === 'ready') ? <ActionButton label="다시 확인" disabled={false} onPress={() => void town.reload().catch(() => undefined)} /> : null}
      <Text style={styles.total}>예상 총액 ${total.toLocaleString()}</Text>
      {balance != null ? <Text style={[styles.muted, styles.numeric]}>보유 Funds {funds?.toLocaleString()} · 예상 잔액 {balance.toLocaleString()}</Text> : null}
      {insufficientFunds ? <Text accessibilityRole="alert" style={styles.error}>Funds가 {Math.abs(balance).toLocaleString()} 부족합니다.</Text> : null}
      {quantityInvalid ? <Text style={styles.error}>선택한 품목의 수량을 확인하세요.</Text> : null}
      {totalInvalid ? <Text style={styles.error}>총액이 안전하게 계산할 수 있는 범위를 넘었습니다.</Text> : null}
      <ActionButton disabled={selected.length === 0 || quantityInvalid || totalInvalid || insufficientFunds || (town.status !== 'ready' || data.stale)} label="장바구니 구매" onPress={() => void town.submit({ items: selected.map((id) => ({ itemId: id, quantity: cart[id] })) }).catch(() => undefined)} />
    </View>
  </View>;
}

function SellPanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const confirm = useTownConfirmation();
  const search = useDebouncedSearch();
  const [type, setType] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [invalidQuantities, setInvalidQuantities] = useState<Record<string, boolean>>({});
  const [response, setResponse] = useState<SellResponse | null>(null);
  const load = useCallback(() => api.load<SellResponse>('/api/town/sell'), [api]);
  const submitAction = useCallback(async (request: SellRequest) => {
    const next = await api.submit<SellRequest, SellResponse>('/api/town/sell', request);
    setResponse(next);
    return next.result ?? info('판매 결과를 갱신했습니다.');
  }, [api]);
  const town = useTownFeature({ load, submitAction, resolveCaptcha, featureKey: 'sell', onReloaded: () => setResponse(null) });
  const data = response ?? town.data;
  const presented = useMemo(() => data?.items.map(presentSellItem) ?? [], [data]);
  const { options, rows } = filterShopItems(presented, search.filter, type);
  useEffect(() => {
    if (!data) return;
    const available = new Set(data.items.filter((item) => item.selectable && item.quantity !== 0).map((item) => item.id));
    setSelected((ids) => ids.filter((id) => available.has(id)));
  }, [data]);
  if (!data) return <LoadState awaitingCaptcha={town.status === 'awaiting-captcha'} loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const total = data.items.reduce((sum, item) => sum + (selected.includes(item.id) ? (item.price ?? 0) * (quantities[item.id] ?? 1) : 0), 0);
  const zero = data.items.filter((item) => selected.includes(item.id) && item.price === 0);
  const quantityInvalid = selected.some((id) => {
    const item = data.items.find((entry) => entry.id === id);
    return !item?.selectable || invalidQuantities[id] || !isValidQuantity(quantities[id] ?? 1, Math.min(item.quantity ?? MAX_QUANTITY, MAX_QUANTITY));
  });
  const totalInvalid = !Number.isSafeInteger(total);
  return <View style={styles.container}>
    <View style={styles.listArea}>
      <TownItemList rows={rows} selectionMode="multiple" selectedIds={selected} onSelectionChange={(ids) => { setSelected(ids); setQuantities((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, current[id] ?? 1])) })); setInvalidQuantities((current) => Object.fromEntries(ids.map((id) => [id, current[id] ?? false]))); }}
        header={<ShopSearch search={search} options={options} type={type} onType={setType} />}
        renderSelectedFooter={(row) => { const item = data.items.find((entry) => entry.id === row.id); return item ? <QuantityInput inputAccessibilityLabel={`${item.label} 판매 수량`} label="수량" value={quantities[item.id] ?? 1} max={Math.min(item.quantity ?? MAX_QUANTITY, MAX_QUANTITY)} onChange={(quantity) => setQuantities((current) => ({ ...current, [item.id]: quantity }))} onValidityChange={(valid) => setInvalidQuantities((current) => ({ ...current, [item.id]: !valid }))} /> : null; }}
      />
    </View>
    <View style={styles.sellActionBar}>
      {town.result ? <TownActionResult result={town.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
      {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
      {selected.length ? <PrimaryButton label="선택 비우기" size="compact" variant="secondary" onPress={() => { setSelected([]); setQuantities({}); setInvalidQuantities({}); }} /> : null}
      {zero.length ? <Text style={styles.warning}>$0 판매 품목 {zero.length}개가 포함되어 있습니다.</Text> : null}
      <Text style={styles.total}>예상 판매액 ${total.toLocaleString()}</Text>
      {quantityInvalid ? <Text style={styles.error}>선택한 품목의 수량을 확인하세요.</Text> : null}
      {totalInvalid ? <Text style={styles.error}>총액이 안전하게 계산할 수 있는 범위를 넘었습니다.</Text> : null}
      <ActionButton disabled={!selected.length || quantityInvalid || totalInvalid || !town.canSubmit} label="선택 품목 판매" onPress={() => confirm?.({
        label: '판매',
        detail: '선택한 품목 ' + selected.length + '종을 판매합니다. 예상 판매액 $' + total.toLocaleString(),
        execute: () => void town.submit({ items: selected.map((id) => ({ candidateId: id, quantity: quantities[id] ?? 1 })) }).catch(() => undefined),
      })} />
    </View>
  </View>;
}

function CombinePanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const [selections, setSelections] = useState<Record<CombineSlotId, string | null>>(EMPTY_COMBINE_SELECTIONS);
  const [activeSlotId, setActiveSlotId] = useState<CombineSlotId | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [quantityValid, setQuantityValid] = useState(true);
  const [response, setResponse] = useState<CombineResponse | null>(null);
  const load = useCallback(() => api.load<CombineResponse>('/api/town/combine'), [api]);
  const submitAction = useCallback(async (request: CombineRequest) => { const next = await api.submit<CombineRequest, CombineResponse>('/api/town/combine', request); setResponse(next); return next.result ?? info('조합 결과를 갱신했습니다.'); }, [api]);
  const town = useTownFeature({ load, submitAction, resolveCaptcha, featureKey: 'combine', onReloaded: () => setResponse(null) });
  const data = response ?? town.data;
  if (!data) return <LoadState awaitingCaptcha={town.status === 'awaiting-captcha'} loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const groups: CombineSlot[] = [
    { id: 'primary', label: '주재료', items: data.primary },
    { id: 'secondary-large', label: '부재료(대)', items: data.secondarySlots[0] ?? [] },
    { id: 'secondary-medium', label: '부재료(중)', items: data.secondarySlots[1] ?? [] },
    { id: 'secondary-small', label: '부재료(소)', items: data.secondarySlots[2] ?? [] },
  ];
  const selectedOptions = groups.map((group) => group.items.find((item) => item.id === selections[group.id]) ?? null);
  const ready = selectedOptions.every((item) => item != null);
  const maxQuantity = selectedOptions.reduce((limit, item) => item?.quantity == null ? limit : Math.min(limit, item.quantity), MAX_QUANTITY);
  const quantityWithinLimit = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= maxQuantity;
  const activeSlot = groups.find((group) => group.id === activeSlotId) ?? null;
  return <View style={styles.container}>
    <Text style={styles.muted}>주재료와 부재료(대·중·소)를 각각 선택하세요.</Text>
    <View style={styles.combineFields}>
      {groups.map((group) => <CombineSelectField key={group.id} group={group} selectedId={selections[group.id]} onPress={() => setActiveSlotId(group.id)} />)}
    </View>
    <View style={styles.section}>
      <QuantityInput label="조합 결과 수량" value={quantity} max={maxQuantity} onChange={setQuantity} onValidityChange={setQuantityValid} />
      <ActionButton disabled={!ready || !quantityValid || !quantityWithinLimit || !town.canSubmit} label="조합" onPress={() => ready && void town.submit({ primaryCandidateId: selectedOptions[0]!.id, secondaryCandidateIds: selectedOptions.slice(1).map((item) => item!.id) as [string, string, string], quantity }).catch(() => undefined)} />
      {town.result ? <TownActionResult result={town.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
      {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
    </View>
    {activeSlot ? <SearchableCombineSelect key={activeSlot.id} group={activeSlot} selectedId={selections[activeSlot.id]} onClose={() => setActiveSlotId(null)} onSelect={(candidateId) => { setSelections((current) => ({ ...current, [activeSlot.id]: candidateId })); setActiveSlotId(null); }} /> : null}
  </View>;
}

type CombineSlotId = 'primary' | 'secondary-large' | 'secondary-medium' | 'secondary-small';
type CombineSlot = { id: CombineSlotId; label: string; items: CombineOptionResponse[] };
const EMPTY_COMBINE_SELECTIONS: Record<CombineSlotId, string | null> = { primary: null, 'secondary-large': null, 'secondary-medium': null, 'secondary-small': null };

function CombineSelectField({ group, selectedId, onPress }: { group: CombineSlot; selectedId: string | null; onPress: () => void }) {
  const selected = group.items.find((item) => item.id === selectedId) ?? null;
  return <Pressable accessibilityLabel={`${group.label} 선택`} accessibilityRole="button" accessibilityState={{ expanded: false }} onPress={onPress} style={({ pressed }) => [styles.combineField, pressed && styles.pressed]}>
    <Text style={styles.inputLabel}>{group.label}</Text>
    <Text numberOfLines={1} style={selected ? styles.combineValue : styles.combinePlaceholder}>{selected ? `${selected.label}${selected.quantity == null ? '' : ` x ${selected.quantity.toLocaleString()}`}` : '소재를 선택하세요.'}</Text>
    <Text style={styles.dropdownMark}>⌄</Text>
  </Pressable>;
}

function SearchableCombineSelect({ group, selectedId, onClose, onSelect }: { group: CombineSlot; selectedId: string | null; onClose: () => void; onSelect: (candidateId: string | null) => void }) {
  const search = useDebouncedSearch();
  const normalizedQuery = search.filter.trim().toLowerCase();
  const options = group.items.filter((item) => item.label.toLowerCase().includes(normalizedQuery));
  return (
    <AppModal
      visible
      onClose={onClose}
      presentation="sheet"
      title={`${group.label} 선택`}
      cardStyle={styles.modalSheet}
      footer={<PrimaryButton label="닫기" accessibilityLabel={`${group.label} 선택 닫기`} variant="secondary" size="compact" onPress={onClose} />}
    >
      <SearchInput accessibilityLabel={group.label + ' 소재 검색'} onChangeText={search.changeQuery} placeholder="소재명 검색" value={search.query} />
      <FlatList
        data={[{ id: '__none__', label: '선택 해제', quantity: null }, ...options]}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={styles.muted}>검색 결과가 없습니다.</Text>}
        renderItem={({ item }) => {
          const candidateId = item.id === '__none__' ? null : item.id;
          const selected = candidateId === selectedId;
          return (
            <Pressable
              accessibilityLabel={`${item.label} 선택`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onSelect(candidateId)}
              style={[styles.modalOption, selected && styles.modalOptionSelected]}
            >
              <View style={styles.modalOptionText}>
                <Text style={[styles.combineValue, selected && styles.combineValueSelected]}>{item.label}</Text>
                {item.quantity != null ? <Text style={styles.muted}>보유 {item.quantity.toLocaleString()}</Text> : null}
              </View>
              {selected ? <Text style={styles.selectedMark}>선택됨</Text> : null}
            </Pressable>
          );
        }}
        style={styles.modalList}
      />
    </AppModal>
  );
}

function QuantityInput({ label, inputAccessibilityLabel = label, value, max, shortcutMax = max, onChange, onValidityChange }: { inputAccessibilityLabel?: string; label: string; value: number; max: number; shortcutMax?: number; onChange: (value: number) => void; onValidityChange: (valid: boolean) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const parsed = Number(text);
  const valid = /^[1-9]\d*$/.test(text) && Number.isSafeInteger(parsed) && parsed <= max;
  const limit = Math.min(max, shortcutMax);
  const shortcuts = [
    { label: '-1', target: Math.max(1, value - 1) },
    { label: '+1', target: Math.min(value + 1, max) },
    { label: '+10', target: Math.min(value + 10, max) },
    { label: '최대', target: limit },
    { label: '전부-1', target: limit - 1 },
  ];
  return <View style={styles.quantityField}><Text style={styles.inputLabel}>{label}</Text><TextInput accessibilityLabel={inputAccessibilityLabel} keyboardType="number-pad" onChangeText={(next) => { setText(next); const number = Number(next); const nextValid = /^[1-9]\d*$/.test(next) && Number.isSafeInteger(number) && number <= max; onValidityChange(nextValid); if (nextValid) onChange(number); }} style={[styles.input, styles.quantityInput, !valid && styles.invalidInput]} value={text} />
    <View style={styles.chips}>
      {shortcuts.map(({ label, target }) => <PrimaryButton
        key={label}
        label={label}
        size="compact"
        variant="secondary"
        disabled={!isValidQuantity(target, max) || (valid && target === value)}
        onPress={() => { setText(String(target)); onChange(target); onValidityChange(true); }}
      />)}
    </View>{!valid ? <Text style={styles.error}>1~{max.toLocaleString()} 사이의 정수를 입력하세요.</Text> : null}</View>;
}
function filterShopItems(items: ShopItemResponse[], filter: string, type: string | null) {
  const options = [...new Set(items.flatMap((item) => item.type ? [item.type] : []))];
  const query = filter.trim().toLowerCase();
  const rows = items.filter((item) =>
    (type == null || !options.includes(type) || item.type === type)
    && [item.label, item.type, item.detail, item.price].join(' ').toLowerCase().includes(query));
  return { options, rows };
}

function ShopSearch({ search, options, type, onType }: {
  search: ReturnType<typeof useDebouncedSearch>;
  options: string[];
  type: string | null;
  onType: (value: string | null) => void;
}) {
  const selected = options.includes(type ?? '') ? type : null;
  const types = [null, ...options];
  const keyboard = useRovingWebFocus(types.indexOf(selected), (index) => onType(types[index]));
  return <View style={styles.searchHeader}>
    <SearchInput accessibilityLabel="상점 품목 검색" onChangeText={search.changeQuery} placeholder="이름·유형·설명·가격 검색" value={search.query} />
    {options.length ? <View {...keyboard.groupProps} accessibilityLabel="상점 품목 유형" accessibilityRole="radiogroup" style={styles.chips}>
      {types.map((option, index) => <Pressable
        {...keyboard.itemProps(index, 'tab')}
        key={option ?? ''}
        accessibilityRole="radio"
        accessibilityState={{ checked: option === selected }}
        onPress={() => onType(option)}
        style={[styles.typeChip, option === selected && styles.typeSelected]}
      ><Text style={styles.muted}>{option ?? '전체'}</Text></Pressable>)}
    </View> : null}
  </View>;
}

function ActionButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) { return <PrimaryButton label={label} accessibilityLabel={label} disabled={disabled} onPress={onPress} />; }
function LoadState({ loading, awaitingCaptcha = false, error, retry }: { loading: boolean; awaitingCaptcha?: boolean; error: string | null; retry: () => Promise<unknown> }) { return <View style={styles.container}><Text style={error ? styles.error : styles.muted}>{awaitingCaptcha ? 'HOF 인증을 기다리는 중...' : loading ? '목록을 불러오는 중...' : error ?? '목록이 없습니다.'}</Text>{!loading && !awaitingCaptcha ? <ActionButton label="다시 시도" disabled={false} onPress={() => void retry().catch(() => undefined)} /> : null}</View>; }
function info(message: string): TownActionResultResponse { return { status: 'INFORMATIONAL', messages: [message], items: [], refreshRequired: true }; }

const styles = StyleSheet.create({
  container: { flex: 1, gap: theme.spacing.sm },
  listArea: { flex: 1, minHeight: 0 },
  section: { gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  searchHeader: { backgroundColor: theme.colors.background, gap: theme.spacing.xs, paddingBottom: theme.spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.control.touchGap },
  typeChip: { justifyContent: 'center', minHeight: theme.control.touchTarget, paddingHorizontal: theme.spacing.lg, borderRadius: theme.radius.pill, backgroundColor: theme.colors.surfaceAlt },
  typeSelected: { backgroundColor: theme.colors.primarySoft },
  quantityField: { gap: theme.spacing.hairline },
  inputLabel: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, fontWeight: theme.fontWeight.medium, lineHeight: theme.lineHeight.caption },
  muted: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.textMuted, fontWeight: theme.fontWeight.regular },
  numeric: { fontVariant: ['tabular-nums'] },
  warning: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.warning, fontWeight: theme.fontWeight.medium },
  error: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.danger, fontWeight: theme.fontWeight.medium },
  total: { color: theme.colors.primary, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.bold, fontVariant: ['tabular-nums'] },
  input: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  quantityInput: { minHeight: theme.control.input, paddingVertical: theme.spacing.hairline },
  invalidInput: { borderColor: theme.colors.danger },
  purchaseActionBar: { backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.xs, padding: theme.layout.cardPadding },
  sellActionBar: { backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.xs, padding: theme.layout.cardPadding },
  combineFields: { gap: theme.spacing.sm },
  combineField: { backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.xs, minHeight: theme.control.touch, minWidth: theme.control.touch, paddingVertical: theme.layout.cardPadding, paddingLeft: theme.layout.cardPadding, paddingRight: theme.spacing.xxl },
  combineValue: { color: theme.colors.text, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.semibold },
  combineValueSelected: { color: theme.colors.primary },
  combinePlaceholder: { color: theme.colors.textMuted, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body },
  dropdownMark: { color: theme.colors.textMuted, fontSize: theme.fontSize.section, position: 'absolute', right: theme.spacing.md, top: 25 },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  modalSheet: { maxHeight: '80%' },
  modalList: { maxHeight: 280 },
  modalOption: { alignItems: 'center', borderBottomColor: theme.colors.borderSubtle, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', justifyContent: 'space-between', minHeight: theme.control.touch, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  modalOptionSelected: { backgroundColor: theme.colors.primarySoft },
  modalOptionText: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  selectedMark: { fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, color: theme.colors.primary, fontWeight: theme.fontWeight.semibold },
});

const MAX_QUANTITY = 2_147_483_647;
function maxForPrice(price: number): number { return price > 0 ? Math.min(MAX_QUANTITY, Math.floor(Number.MAX_SAFE_INTEGER / price)) : MAX_QUANTITY; }
function isValidQuantity(quantity: number, max: number): boolean { return Number.isSafeInteger(quantity) && quantity > 0 && quantity <= max; }

function presentShopItem(item: ShopItemResponse): ShopItemResponse {
  const raw = item.detail?.trim() ?? '';
  const withoutPrice = raw.replace(/^[$￦]\s*[0-9][0-9,]*\s*/, '').trim();
  let inferredType = item.type?.trim() || null;
  let detail = withoutPrice;
  if (withoutPrice.startsWith(item.label)) {
    detail = withoutPrice.slice(item.label.length).trim();
    const prefix = detail.match(/^((?:\s*\([^)]*\))+)(?:\s*\/\s*)?/);
    if (prefix) {
      const tokens = [...prefix[1].matchAll(/\(([^)]*)\)/g)];
      const typeToken = inferredType
        ? tokens.find((token) => token[1].trim().toLowerCase() === inferredType?.toLowerCase())
        : [...tokens].reverse().find((token) => /^[A-Za-z][A-Za-z &-]*$/.test(token[1].trim()));
      if (typeToken) {
        inferredType ??= typeToken[1].trim();
        const remainingPrefix = prefix[1].replace(typeToken[0], '').replace(/\s+/g, ' ').trim();
        const remainder = detail.slice(prefix[0].length).trim();
        detail = [remainingPrefix, remainder].filter(Boolean).join(' / ');
      }
    }
    detail = detail.replace(/^\/\s*/, '').trim();
  }
  const labelHasType = /\([^)]+\)\s*$/.test(item.label);
  return {
    ...item,
    accessibilityLabel: `${item.label} 선택`,
    label: inferredType && !labelHasType ? `${item.label} (${inferredType})` : item.label,
    detail: detail || null,
    type: inferredType,
  };
}

function presentSellItem(item: SellResponse['items'][number]): ShopItemResponse {
  const normalized = presentShopItem(item);
  const label = normalized.label.replace(/\s+(?:x|×)\s*[0-9][0-9,]*\s*$/i, '').trim();
  const detail = normalized.detail?.replace(/^(?:x|×|보유\s*)\s*[0-9][0-9,]*\s*(?:\/\s*)?/i, '').trim() || null;
  return {
    ...normalized,
    accessibilityLabel: `${item.label} 선택`,
    label: `${label}${item.quantity == null ? '' : ` x ${item.quantity.toLocaleString()}`}`,
    detail,
    quantity: null,
    selectable: item.selectable && item.quantity !== 0,
  };
}
