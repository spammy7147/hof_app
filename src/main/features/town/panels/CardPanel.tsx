import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SearchInput, useDebouncedSearch } from '../../../components/SearchInput';
import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { theme } from '../../../styles/theme';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import type {
  CardChangeRequest, CardIdentifyRequest, CardIdentifyResponse, CardItemResponse, CardMode, CardPairOptionsRequest,
  CardPairResponse, CardSellRequest, CardSellResponse, CardUpgradeRequest, SoulEchoFuseRequest,
  SoulEchoResponse, TownActionResultResponse, TownRowResponse,
} from '../../../types/api';
import { soulEchoPath, type TownApi } from '../api/townApi';
import { QuantityShortcuts } from '../components/QuantityShortcuts';
import { TownActionResult } from '../components/TownActionResult';
import { TownCategoryDropdown } from '../components/TownCategoryDropdown';
import { TownItemList } from '../components/TownItemList';
import { useTownConfirmation } from '../hooks/useTownFacility';
import { executeWithCaptchaRetry, useTownFeature } from '../hooks/useTownFeature';

type Props = { api: TownApi; mode: CardMode; resolveCaptcha?: () => Promise<void> };

export function CardPanel({ api, mode, resolveCaptcha }: Props) {
  if (mode === 'identify') return <IdentifyPanel api={api} resolveCaptcha={resolveCaptcha} />;
  if (mode === 'upgrade' || mode === 'change') return <PairPanel key={mode} api={api} mode={mode} resolveCaptcha={resolveCaptcha} />;
  if (mode === 'sell') return <SellPanel api={api} resolveCaptcha={resolveCaptcha} />;
  return <SoulEchoPanel api={api} resolveCaptcha={resolveCaptcha} />;
}

function IdentifyPanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]); const [response, setResponse] = useState<CardIdentifyResponse | null>(null);
  const load = useCallback(() => api.load<CardIdentifyResponse>('/api/town/cards/identify'), [api]);
  const submitAction = useCallback(async (request: CardIdentifyRequest) => { const next = await api.submit<CardIdentifyRequest, CardIdentifyResponse>('/api/town/cards/identify', request); setResponse(next); if (next.result?.status === 'SUCCESS') setSelected([]); return next.result ?? info('카드 감정 결과를 갱신했습니다.'); }, [api]);
  const town = useTownFeature({ load, submitAction, resolveCaptcha, featureKey: 'card-identify', onReloaded: () => setResponse(null) }); const data = response ?? town.data;
  useEffect(() => { if (!data) return; const live = new Set(data.cards.filter((card) => card.selectable).map((card) => card.id)); setSelected((current) => current.filter((id) => live.has(id))); }, [data]);
  if (!data) return <LoadState loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const card = data.cards.find((it) => it.id === selected[0] && it.selectable);
  return <PanelList rows={filterCards(data.cards, query)} emptyMessage={query.trim() ? '검색 결과가 없습니다.' : undefined} selectedIds={selected} selectionMode="single" onSelectionChange={setSelected} header={<View style={styles.section}><CardSearch label="감정 카드 검색" value={query} onChange={setQuery} /><Text style={styles.muted}>감정할 카드 1장을 선택하세요.</Text></View>}
    fixedAction={<ActionButton label="선택 카드 감정" disabled={!card || !town.canSubmit} onPress={() => card && void town.submit({ candidateId: card.id }).catch(() => undefined)} />}
    footer={<View style={styles.section}>{data.result ?? town.result ? <TownActionResult result={(data.result ?? town.result)!} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}{town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}</View>} />;
}

function PairPanel({ api, mode, resolveCaptcha }: Props & { mode: 'upgrade' | 'change' }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]); const [quantityText, setQuantityText] = useState('1'); const [response, setResponse] = useState<CardPairResponse | null>(null); const [options, setOptions] = useState<CardPairResponse | null>(null); const [optionsLoading, setOptionsLoading] = useState(false); const [optionsError, setOptionsError] = useState<string | null>(null); const [materialPickerOpen, setMaterialPickerOpen] = useState(false);
  const optionsController = useRef<AbortController | null>(null);
  const path = `/api/town/cards/${mode}` as const; const title = mode === 'upgrade' ? '카드 강화' : '카드 변화';
  const cancelOptions = useCallback(() => {
    optionsController.current?.abort();
    optionsController.current = null;
  }, []);
  const load = useCallback(() => {
    cancelOptions();
    setOptions(null);
    setOptionsError(null);
    setOptionsLoading(false);
    setMaterialPickerOpen(false);
    return api.load<CardPairResponse>(path);
  }, [api, cancelOptions, path]);
  const submitAction = useCallback(async (request: CardUpgradeRequest | CardChangeRequest) => { const next = await api.submit<typeof request, CardPairResponse>(path, request); setResponse(next); if (next.result?.status === 'SUCCESS') { setSelected([]); setOptions(null); setMaterialPickerOpen(false); } return next.result ?? info(`${title} 결과를 갱신했습니다.`); }, [api, path, title]);
  const town = useTownFeature({ load, submitAction, resolveCaptcha, featureKey: `card-${mode}`, onReloaded: () => { setResponse(null); setOptions(null); setSelected([]); } }); const data = response ?? town.data;
  useEffect(() => cancelOptions, [api, cancelOptions, mode]);
  if (!data) return <LoadState loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const materialLabel = mode === 'upgrade' ? '추가 카드' : '합성 재료';
  const baseCards = data.baseCards.length ? data.baseCards : town.data?.baseCards ?? [];
  const materialCards = options?.materialCards ?? [];
  const baseRows = filterCards(baseCards, query).map((it) => row(it, `base:${it.id}`, '베이스 카드'));
  const base = selected.find((id) => id.startsWith('base:')); const material = selected.find((id) => id.startsWith('material:'));
  const baseCard = baseCards.find((it) => `base:${it.id}` === base); const materialCard = materialCards.find((it) => `material:${it.id}` === material);
  const limit = options ?? data; const selectedMaxQuantity = Math.min(limit.maxQuantity, baseCard?.owned ?? limit.maxQuantity, materialCard?.owned ?? limit.maxQuantity);
  const quantity = Number(quantityText); const validQuantity = /^\d+$/.test(quantityText) && Number.isSafeInteger(quantity) && quantity >= data.minQuantity && quantity <= selectedMaxQuantity;
  const sameCard = baseCard != null && materialCard != null && baseCard.id === materialCard.id;
  const loadOptions = (candidateId: string) => {
    cancelOptions();
    setOptions(null); setOptionsError(null); setOptionsLoading(true);
    if (data.optionsRequired === false || (data.optionsRequired == null && data.materialCards.length > 0)) {
      setOptions({ ...data, selectedBaseCandidateId: candidateId });
      setOptionsLoading(false);
      return;
    }
    const controller = new AbortController();
    optionsController.current = controller;
    void executeWithCaptchaRetry(
      () => api.loadPost<CardPairOptionsRequest, CardPairResponse>(`${path}/options`, { baseCandidateId: candidateId }, controller.signal),
      resolveCaptcha,
      { isCancelled: () => controller.signal.aborted },
    )
      .then((next) => {
        if (controller.signal.aborted) return;
        if (next.selectedBaseCandidateId !== candidateId) { setOptionsError(`선택한 베이스 카드의 ${materialLabel} 후보를 확인하지 못했습니다. 다시 시도해 주세요.`); return; }
        setOptions(next);
        setSelected((current) => current.filter((id) => !id.startsWith('material:') || next.materialCards.some((card) => `material:${card.id}` === id)));
      })
      .catch((error: unknown) => { if (!controller.signal.aborted) setOptionsError(toUserFacingErrorMessage(error)); })
      .finally(() => {
        if (optionsController.current !== controller) return;
        optionsController.current = null;
        setOptionsLoading(false);
      });
  };
  const changeSelection = (ids: string[]) => {
    const nextBase = ids.find((id) => id.startsWith('base:'));
    if (nextBase === base) { setSelected([base, material].filter((id): id is string => id != null)); return; }
    const candidateId = nextBase?.slice('base:'.length);
    setSelected(nextBase ? [nextBase] : []); setOptions(null); setOptionsError(null); setQuantityText('1');
    setMaterialPickerOpen(false);
    if (!candidateId) { cancelOptions(); setOptionsLoading(false); return; }
    loadOptions(candidateId);
  };
  const action = <ActionButton label={title} disabled={!baseCard || !materialCard || sameCard || !validQuantity || optionsLoading || !town.canSubmit} onPress={() => baseCard && materialCard && validQuantity && void town.submit({ baseCandidateId: baseCard.id, materialCandidateId: materialCard.id, quantity }).catch(() => undefined)} />;
  const feedback = <>{data.result ?? town.result ? <TownActionResult result={(data.result ?? town.result)!} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}{town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}</>;
  const optionState = <>{optionsLoading ? <Text accessibilityLiveRegion="polite" style={styles.muted}>{materialLabel} 후보를 불러오는 중...</Text> : null}{optionsError ? <><Text accessibilityRole="alert" style={styles.error}>{optionsError}</Text>{baseCard ? <ActionButton label={`${materialLabel} 다시 불러오기`} disabled={optionsLoading} onPress={() => loadOptions(baseCard.id)} /> : null}</> : null}{baseCard && !optionsLoading && options && options.materialCards.length === 0 ? <Text style={styles.muted}>{materialLabel} 후보가 없습니다.</Text> : null}</>;
  const upgradeActionBar = <View style={styles.pairActionBar}>
    {optionState}
    <QuantityInput label={`${title} 수량`} value={quantityText} onChange={setQuantityText} min={data.minQuantity} max={selectedMaxQuantity} valid={validQuantity} />
    <MaterialSelectField disabled={!baseCard || optionsLoading || !!optionsError || materialCards.length === 0} label={materialLabel} open={materialPickerOpen} placeholder={!baseCard ? '베이스 카드를 먼저 선택하세요.' : optionsLoading ? `${materialLabel} 후보를 불러오는 중...` : materialCards.length === 0 ? `선택 가능한 ${materialLabel}가 없습니다.` : `${materialLabel}를 선택하세요.`} selected={materialCard} onOpen={() => setMaterialPickerOpen(true)} />
    {sameCard ? <Text accessibilityRole="alert" style={styles.error}>베이스 카드와 재료 카드는 서로 달라야 합니다.</Text> : null}
    {action}
    {feedback}
  </View>;
  const changeActionBar = <View style={styles.pairActionBar}>
    {optionState}
    <QuantityInput label={`${title} 수량`} value={quantityText} onChange={setQuantityText} min={data.minQuantity} max={selectedMaxQuantity} valid={validQuantity} />
    <MaterialSelectField disabled={!baseCard || optionsLoading || !!optionsError || materialCards.length === 0} label={materialLabel} open={materialPickerOpen} placeholder={!baseCard ? '베이스 카드를 먼저 선택하세요.' : optionsLoading ? `${materialLabel} 후보를 불러오는 중...` : materialCards.length === 0 ? `선택 가능한 ${materialLabel}가 없습니다.` : `${materialLabel}를 선택하세요.`} selected={materialCard} onOpen={() => setMaterialPickerOpen(true)} />
    {sameCard ? <Text accessibilityRole="alert" style={styles.error}>베이스 카드와 재료 카드는 서로 달라야 합니다.</Text> : null}
    {action}
    {feedback}
  </View>;
  const list = <PanelList rows={baseRows} emptyMessage={query.trim() ? '검색 결과가 없습니다.' : undefined} selectedIds={selected.filter((id) => id.startsWith('base:'))} selectionMode="single" onSelectionChange={changeSelection} selectionDisabled={!town.canSubmit}
    header={<View style={styles.section}><CardSearch label={mode === 'upgrade' ? '강화 카드 검색' : '변화 카드 검색'} value={query} onChange={setQuery} /><Text style={styles.muted}>베이스 카드 1장을 선택한 뒤 하단에서 {materialLabel}를 검색해 선택하세요.</Text>{data.history.length ? <History lines={data.history} /> : null}</View>}
    footer={null} />;
  return <>
    <View style={styles.container}>
      <View style={styles.listArea}>{list}</View>
      {mode === 'upgrade' ? upgradeActionBar : changeActionBar}
    </View>
    {materialPickerOpen ? <SearchableMaterialSelect cards={materialCards} label={materialLabel} selectedId={materialCard?.id ?? null} onClose={() => setMaterialPickerOpen(false)} onSelect={(candidateId) => { setSelected([base, candidateId ? `material:${candidateId}` : null].filter((id): id is string => id != null)); setMaterialPickerOpen(false); }} /> : null}
  </>;
}

function SellPanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const confirm = useTownConfirmation();
  const [selected, setSelected] = useState<string[]>([]); const [quantities, setQuantities] = useState<Record<string, string>>({}); const [query, setQuery] = useState(''); const [response, setResponse] = useState<CardSellResponse | null>(null);
  const load = useCallback(() => api.load<CardSellResponse>('/api/town/cards/sell'), [api]);
  const submitAction = useCallback(async (request: CardSellRequest) => { const next = await api.submit<CardSellRequest, CardSellResponse>('/api/town/cards/sell', request); setResponse(next); if (next.result?.status === 'SUCCESS') { setSelected([]); setQuantities({}); } return next.result ?? info('카드 판매 결과를 갱신했습니다.'); }, [api]);
  const town = useTownFeature({ load, submitAction, resolveCaptcha, featureKey: 'card-sell', onReloaded: () => setResponse(null) }); const data = response ?? town.data;
  const visibleCards = useMemo(() => filterCards(data?.cards ?? [], query), [data, query]);
  useEffect(() => { if (!data) return; const live = new Set(data.cards.filter((card) => card.selectable && cardSellMax(card) > 0).map((card) => card.id)); setSelected((current) => current.filter((id) => live.has(id))); }, [data]);
  if (!data) return <LoadState loading={town.status === 'loading'} error={town.error} retry={town.reload} />;
  const lines = selected.flatMap((id) => { const card = data.cards.find((it) => it.id === id); if (!card?.selectable || cardSellMax(card) <= 0) return []; const quantity = Number(quantities[id] ?? '1'); const valid = /^\d+$/.test(quantities[id] ?? '1') && Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= cardSellMax(card); return [{ card, quantity, valid }]; });
  const expected = lines.reduce((sum, it) => sum + (it.valid ? (it.card.blankCardValue ?? 0) * it.quantity : 0), 0);
  return <View style={styles.container}>
    <View style={styles.listArea}><TownItemList rows={visibleCards.map((card) => row({ ...card, selectable: card.selectable && cardSellMax(card) > 0 }))} emptyMessage={query.trim() ? '검색 결과가 없습니다.' : undefined} selectedIds={selected} selectionMode="multiple" onSelectionChange={(ids) => { setSelected(ids); setQuantities((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, current[id] ?? '1'])) })); }}
      header={<View style={styles.section}><CardSearch label="판매 카드 검색" value={query} onChange={setQuery} /><Text style={styles.muted}>판매 대가는 Funds가 아니라 Blank Card입니다. 판매할 카드만 직접 선택하세요.</Text></View>}
      renderSelectedFooter={(selectedRow) => { const line = lines.find(({ card }) => card.id === selectedRow.id); return line ? <QuantityInput inputAccessibilityLabel={`${line.card.label} 판매 수량`} label="판매 수량" value={quantities[line.card.id] ?? '1'} onChange={(value) => setQuantities((current) => ({ ...current, [line.card.id]: value }))} min={1} max={cardSellMax(line.card)} valid={line.valid} shortcuts /> : null; }}
      footer={data.result ?? town.result ? <View style={styles.section}><TownActionResult result={(data.result ?? town.result)!} onRefresh={() => void town.reload().catch(() => undefined)} /></View> : null} /></View>
    <View style={styles.sellActionBar}><Text style={styles.total}>예상 Blank Card +{expected.toLocaleString()}장</Text>{lines.some(({ card }) => card.blankCardValue == null) ? <Text accessibilityRole="alert" style={styles.error}>일부 카드의 교환량을 확인하지 못해 예상 합계가 실제와 다를 수 있습니다.</Text> : null}{data.blankCardsOwned != null ? <Text style={styles.muted}>현재 보유 {data.blankCardsOwned.toLocaleString()}장</Text> : null}<ActionButton label="선택 카드 판매" disabled={!lines.length || lines.some((it) => !it.valid) || !town.canSubmit} onPress={() => confirm?.({
      label: '카드 판매',
      detail: '카드 ' + lines.reduce((total, line) => total + line.quantity, 0).toLocaleString() + '장 · 예상 Blank Card +' + expected.toLocaleString() + '장',
      execute: () => void town.submit({ cards: lines.map(({ card, quantity }) => ({ candidateId: card.id, quantity })) }).catch(() => undefined),
    })} />{town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}</View>
  </View>;
}

function cardSellMax(card: Pick<CardItemResponse, 'maxQuantity' | 'owned'>): number {
  return card.maxQuantity && card.maxQuantity > 0 ? Math.min(card.maxQuantity, card.owned ?? card.maxQuantity) : card.owned ?? 0;
}

function SoulEchoPanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const [selected, setSelected] = useState<string[]>([]);
  const [requestedCategoryId, setRequestedCategoryId] = useState<string | null>(null);
  const [lastCategories, setLastCategories] = useState<SoulEchoResponse['categories']>([]);
  const search = useDebouncedSearch();
  const query = search.filter.trim().toLowerCase();
  const path = soulEchoPath(requestedCategoryId);
  const load = useCallback(async () => {
    const next = await api.load<SoulEchoResponse>(path);
    if (requestedCategoryId != null && next.currentCategoryId !== requestedCategoryId) {
      throw new Error('HOF에서 선택한 소울 에코 분류를 확인하지 못했습니다.');
    }
    return next;
  }, [api, path, requestedCategoryId]);
  const town = useTownFeature<SoulEchoResponse, SoulEchoFuseRequest>({
    load,
    submitAction: (request) => api.submit<SoulEchoFuseRequest, SoulEchoResponse>(soulEchoPath(), request),
    projectAction: (raw) => {
      const data = raw as SoulEchoResponse;
      return { data, result: data.result ?? info('소울 에코 융합 결과를 갱신했습니다.') };
    },
    resolveCaptcha,
    featureKey: path,
    onReloaded: (data) => setLastCategories(data.categories),
  });
  const { data, error, status } = town;
  const categories = data?.categories ?? lastCategories;
  const categoryId = requestedCategoryId ?? data?.currentCategoryId ?? null;
  const currentCategory = categories.find((category) => category.id === categoryId);
  const loading = status === 'idle' || status === 'loading';
  const waitingForCaptcha = status === 'awaiting-captcha';
  const reload = () => void town.reload().catch(() => undefined);
  const recipes = (data?.recipes ?? []).filter((recipe) => recipe.category === categoryId
    && [recipe.label, ...recipe.requiredEchoes].join(' ').toLowerCase().includes(query));
  const owned = data?.ownedEchoes.filter((echo) => `${echo.region ?? ''} ${echo.name}`.toLowerCase().includes(query)) ?? [];
  useEffect(() => {
    if (!data) return;
    const live = new Set(data.recipes.filter((recipe) => recipe.selectable).map((recipe) => `recipe:${recipe.id}`));
    setSelected((current) => current.filter((id) => live.has(id)));
  }, [data]);

  if (!data && !categories.length) {
    if (waitingForCaptcha) return <Text accessibilityLiveRegion="polite" style={styles.muted}>HOF 인증을 기다리는 중...</Text>;
    return <LoadState loading={loading} error={error} retry={town.reload} />;
  }

  const rows: TownRowResponse[] = [
    ...recipes.map((recipe) => ({
      id: `recipe:${recipe.id}`,
      label: recipe.label,
      selectable: recipe.selectable && recipe.category === data?.currentCategoryId,
      detail: [currentCategory?.label, ...recipe.requiredEchoes, recipe.successBonus != null ? `성공 보정 +${recipe.successBonus}%` : null].filter(Boolean).join(' · '),
      imageUrl: null,
      price: recipe.cost,
      quantity: null,
    })),
    ...owned.map((echo, index) => ({ id: `owned:${echo.region ?? '기타'}:${echo.name}:${index}`, label: echo.name, selectable: false, detail: `보유 Echo · ${echo.region ?? '기타'}`, imageUrl: null, price: null, quantity: echo.quantity })),
  ];
  const recipe = recipes.find((recipe) => `recipe:${recipe.id}` === selected[0] && recipe.selectable && recipe.category === data?.currentCategoryId);
  const result = data?.result ?? town.result;
  return <PanelList rows={rows} selectedIds={selected} selectionMode="single" onSelectionChange={setSelected}
    selectionDisabled={!town.canSubmit} emptyMessage={null}
    fixedAction={<ActionButton label="소울 에코 융합" disabled={!categoryId || !recipe || !town.canSubmit} onPress={() => categoryId && recipe && void town.submit({ categoryCandidateId: categoryId, recipeCandidateId: recipe.id }).catch(() => undefined)} />}
    displayOnlyRow={(item) => item.id.startsWith('owned:')}
    header={<View style={styles.section}>
      <TownCategoryDropdown
        data={{ currentCategoryId: categoryId, categories: categories.map((category) => ({ ...category, current: category.id === categoryId })) }}
        triggerLabel="소울 에코 분류 선택"
        onSelect={(id) => { setRequestedCategoryId(id); setSelected([]); }}
        disabled={status === 'submitting' || waitingForCaptcha}
      />
      <SearchInput accessibilityLabel="소울 에코 레시피 및 보유 검색" value={search.query} onChangeText={search.changeQuery} placeholder="레시피·재료·지역 검색" />
      {loading ? <Text accessibilityLiveRegion="polite" style={styles.muted}>레시피를 불러오는 중...</Text> : null}
      {waitingForCaptcha ? <Text accessibilityLiveRegion="polite" style={styles.muted}>HOF 인증을 기다리는 중...</Text> : null}
      {data && !recipes.length && !loading && !waitingForCaptcha && !error ? <Text style={styles.muted}>표시할 레시피가 없습니다.</Text> : null}
      {data?.history.length ? <History lines={data.history.map((item) => (item.success ? '성공' : '실패') + ' · ' + item.text)} /> : null}
    </View>}
    footer={<View style={styles.section}>
      {data && !categoryId ? <Text accessibilityRole="alert" style={styles.error}>현재 품목 분류를 확인하지 못했습니다.</Text> : null}
      {result ? <TownActionResult result={result} onRefresh={reload} /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {error && !data ? <ActionButton label="레시피 다시 불러오기" disabled={false} onPress={reload} /> : null}
    </View>} />;
}

function filterCards(cards: CardItemResponse[], query: string) {
  const needle = query.trim().toLowerCase();
  return cards.filter((card) => !needle || [card.label, card.rarity, ...card.restrictions, card.detail].filter(Boolean).join(' ').toLowerCase().includes(needle));
}
function CardSearch({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <TextInput accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} returnKeyType="search" value={value} onChangeText={onChange} placeholder="카드명·등급·설명 검색" placeholderTextColor={theme.colors.textMuted} style={styles.input} />;
}
function PanelList({ rows, ...props }: { rows: CardItemResponse[] | TownRowResponse[] } & Omit<ComponentProps<typeof TownItemList>, 'rows'>) { return <View style={styles.container}><TownItemList rows={rows.map((it) => 'imageUrl' in it ? it : row(it))} {...props} /></View>; }
function row(item: CardItemResponse, id = item.id, prefix?: string): TownRowResponse { const detail = [prefix, item.rarity, ...item.restrictions, item.detail].filter(Boolean).join(' · '); return { id, label: item.label, accessibilityLabel: prefix ? `${prefix} ${item.label} 선택` : undefined, selectable: item.selectable, detail: detail || null, imageUrl: null, price: item.cost, quantity: item.owned }; }
function MaterialSelectField({ disabled, label, open, placeholder, selected, onOpen }: { disabled: boolean; label: string; open: boolean; placeholder: string; selected: CardItemResponse | undefined; onOpen: () => void }) {
  return <View style={styles.materialField}>
    <Text style={styles.label}>{label}</Text>
    <Pressable accessibilityLabel={`${label} 선택`} accessibilityRole="button" accessibilityState={{ disabled, expanded: open }} disabled={disabled} onPress={onOpen} style={({ pressed }) => [styles.materialSelect, disabled && styles.disabled, pressed && !disabled && styles.pressed]}>
      <View style={styles.materialSelectText}>
        <Text numberOfLines={1} style={selected ? styles.materialValue : styles.materialPlaceholder}>{selected?.label ?? placeholder}</Text>
        {selected ? <Text style={styles.materialMeta}>{[selected.rarity, selected.owned != null ? `보유 ${selected.owned.toLocaleString()}장` : null].filter(Boolean).join(' · ')}</Text> : null}
      </View>
      <Text style={styles.chevron}>⌄</Text>
    </Pressable>
  </View>;
}
function SearchableMaterialSelect({ cards, label, selectedId, onClose, onSelect }: { cards: CardItemResponse[]; label: string; selectedId: string | null; onClose: () => void; onSelect: (candidateId: string) => void }) {
  const search = useDebouncedSearch();
  const visibleCards = filterCards(cards, search.filter).filter((card) => card.selectable);
  return (
    <AppModal
      visible
      onClose={onClose}
      presentation="sheet"
      title={`${label} 선택`}
      cardStyle={styles.modalSheet}
      footer={<PrimaryButton label="닫기" accessibilityLabel={`${label} 선택 닫기`} variant="secondary" size="compact" onPress={onClose} />}
    >
      <SearchInput accessibilityLabel={`${label} 검색`} autoFocus value={search.query} onChangeText={search.changeQuery} placeholder="카드명·등급 검색" />
      <FlatList
        accessibilityRole="radiogroup"
        data={visibleCards}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.id}
        ListEmptyComponent={<Text style={styles.muted}>검색 결과가 없습니다.</Text>}
        contentContainerStyle={styles.modalList}
        style={styles.modalScroll}
        renderItem={({ item }) => {
          const checked = item.id === selectedId;
          return (
            <Pressable
              accessibilityLabel={`${label} ${item.label} 선택`}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => onSelect(item.id)}
              style={[styles.modalOption, checked && styles.modalOptionSelected]}
            >
              <View style={styles.modalOptionText}>
                <Text style={[styles.modalOptionLabel, checked && styles.modalOptionLabelSelected]}>{item.label}</Text>
                <Text style={styles.modalOptionDetail}>{[item.rarity, ...item.restrictions, item.detail, item.owned != null ? `보유 ${item.owned.toLocaleString()}장` : null, item.cost != null ? `${item.cost.toLocaleString()} Funds` : null].filter(Boolean).join(' · ')}</Text>
              </View>
              {checked ? <Text style={styles.selectedMark}>✓</Text> : null}
            </Pressable>
          );
        }}
      />
    </AppModal>
  );
}
function QuantityInput({ label, inputAccessibilityLabel = label, value, onChange, min, max, valid, shortcuts = false }: {
  label: string; inputAccessibilityLabel?: string; value: string; onChange: (value: string) => void;
  min: number; max: number; valid: boolean; shortcuts?: boolean;
}) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={inputAccessibilityLabel} keyboardType="number-pad" value={value} onChangeText={onChange} style={[styles.input, !valid && styles.invalid]} />
    {shortcuts ? <QuantityShortcuts value={valid ? Number(value) : min} max={max} valid={valid} onChange={(quantity) => onChange(String(quantity))} /> : null}
    {!valid ? <Text style={styles.error}>{min}~{max.toLocaleString()} 사이의 정수를 입력하세요.</Text> : null}
  </View>;
}
function History({ lines }: { lines: string[] }) { const [open, setOpen] = useState(false); return <View><Pressable accessibilityLabel="최근 카드 결과 펼치기" accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)}><Text style={styles.historyTitle}>최근 결과 {open ? '접기' : '펼치기'}</Text></Pressable>{open ? lines.slice(-30).map((line, index) => <Text key={`${line}-${index}`} style={styles.muted}>{line}</Text>) : null}</View>; }
function ActionButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) { return <PrimaryButton label={label} accessibilityLabel={label} disabled={disabled} onPress={onPress} />; }
function LoadState({ loading, error, retry }: { loading: boolean; error: string | null; retry: () => Promise<unknown> }) { return <View style={styles.container}><Text accessibilityRole={error ? 'alert' : undefined} style={error ? styles.error : styles.muted}>{loading ? '카드 정보를 불러오는 중...' : error ?? '카드 정보가 없습니다.'}</Text>{!loading ? <ActionButton label="다시 시도" disabled={false} onPress={() => void retry().catch(() => undefined)} /> : null}</View>; }
function info(message: string): TownActionResultResponse { return { status: 'INFORMATIONAL', messages: [message], items: [], refreshRequired: true }; }

const styles = StyleSheet.create({
  container: { flex: 1, gap: theme.spacing.md },
  listArea: { flex: 1, minHeight: 0 },
  sellActionBar: { backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.xs, padding: theme.layout.cardPadding },
  pairActionBar: { backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.sm, marginTop: theme.spacing.md, padding: theme.layout.cardPadding },
  section: { gap: theme.spacing.sm, paddingVertical: theme.spacing.md },
  muted: { fontSize: theme.fontSize.body, color: theme.colors.textMuted, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.regular },
  owned: { color: theme.colors.text, fontSize: theme.fontSize.body },
  total: { color: theme.colors.primary, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.bold, fontVariant: ['tabular-nums'] },
  error: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.danger, fontWeight: theme.fontWeight.medium },
  field: { gap: theme.spacing.xs },
  materialField: { gap: theme.spacing.xs },
  label: { fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, color: theme.colors.textMuted, fontWeight: theme.fontWeight.medium },
  materialSelect: { alignItems: 'center', backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, flexDirection: 'row', minHeight: theme.control.touch, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  materialSelectText: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  materialValue: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.text, fontWeight: theme.fontWeight.semibold },
  materialPlaceholder: { fontSize: theme.fontSize.body, color: theme.colors.textMuted },
  materialMeta: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontVariant: ['tabular-nums'] },
  chevron: { color: theme.colors.textMuted, fontSize: theme.fontSize.section, marginLeft: theme.spacing.sm },
  input: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  invalid: { borderColor: theme.colors.danger },
  disabled: { opacity: 0.48 },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  historyTitle: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.info, fontWeight: theme.fontWeight.medium, paddingVertical: theme.spacing.sm },
  modalSheet: { maxHeight: '78%' },
  modalScroll: { maxHeight: 280 },
  modalList: { gap: theme.spacing.xs, paddingBottom: theme.spacing.md },
  modalOption: { alignItems: 'center', borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, flexDirection: 'row', minHeight: theme.control.touch, minWidth: theme.control.touch, padding: theme.layout.cardPadding },
  modalOptionSelected: { borderColor: theme.colors.primaryBorder, backgroundColor: theme.colors.primarySoft },
  modalOptionText: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  modalOptionLabel: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.text, fontWeight: theme.fontWeight.semibold },
  modalOptionLabelSelected: { color: theme.colors.primary },
  modalOptionDetail: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontWeight: theme.fontWeight.regular },
  selectedMark: { color: theme.colors.primary, fontSize: theme.fontSize.section, fontWeight: theme.fontWeight.semibold, marginLeft: theme.spacing.sm },
});
