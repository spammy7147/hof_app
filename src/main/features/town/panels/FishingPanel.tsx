import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { theme } from '../../../styles/theme';
import { toRunBattleRequest, type BattlePartyMember } from '../../../domain/battleParty';
import type { PartyPresetCatalogResource } from '../../../domain/partyPresetCatalogModule';
import { BattleRunPanel } from '../../battle/components/BattleRunPanel';
import type { ManualBattleResource } from '../../battle/useBattleResource';
import type {
  BattleResultResponse,
  FishingAction,
  FishingBattleTarget,
  FishingExchangeRequest,
  FishingExchangeResponse,
  FishingResponse,
  HofCharacter,
  TownActionResultResponse,
} from '../../../types/api';
import { normalizeTownRow, type TownApi } from '../api/townApi';
import { TownActionResult } from '../components/TownActionResult';
import { TownItemList } from '../components/TownItemList';
import { useTownFeature } from '../hooks/useTownFeature';

type FishingPanelProps = {
  api: TownApi;
  mode?: 'fishing' | 'exchange';
  resolveCaptcha?: () => Promise<void>;
  characters?: HofCharacter[];
  partyPresetCatalog?: PartyPresetCatalogResource;
  battle?: ManualBattleResource;
};

export function FishingPanel({ api, mode = 'fishing', resolveCaptcha, characters, partyPresetCatalog, battle }: FishingPanelProps) {
  return mode === 'exchange'
    ? <FishingExchangePanel api={api} resolveCaptcha={resolveCaptcha} />
    : <FishingLoopPanel api={api} characters={characters} partyPresetCatalog={partyPresetCatalog} battle={battle} resolveCaptcha={resolveCaptcha} />;
}

function FishingLoopPanel({ api, resolveCaptcha, characters, partyPresetCatalog, battle }: Omit<FishingPanelProps, 'mode'>) {
  const [actionState, setActionState] = useState<FishingResponse | null>(null);
  const load = useCallback(() => api.load<FishingResponse>('/api/town/fishing'), [api]);
  const submitAction = useCallback(async (action: FishingAction): Promise<TownActionResultResponse> => {
    const response = await api.submit<undefined, FishingResponse>(`/api/town/fishing/actions/${action}`, undefined);
    setActionState(response);
    return response.result ?? informational(action === 'CATCH' ? '낚시 결과를 갱신했습니다.' : '낚시 상태를 갱신했습니다.');
  }, [api]);
  const town = useTownFeature({
    load,
    submitAction,
    resolveCaptcha,
    featureKey: 'fishing',
    onReloaded: () => setActionState(null),
  });
  const state = actionState ?? town.data;

  const escapeSeconds = useEscapeCountdown(state);
  if (!state && town.status === 'loading') return <Text style={styles.muted}>낚시터를 불러오는 중...</Text>;
  if (!state) return <ErrorState message={town.error} onRetry={town.reload} />;

  const completed = state.remainingCasts === 0 && state.primaryAction !== 'CATCH';
  const primary = completed || state.primaryAction === 'NONE' ? null : state.primaryAction;
  return (
    <View style={styles.container}>
      {state.notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{state.notice}</Text> : null}
      <View style={styles.summary}>
        <Text style={styles.summaryLabel}>낚시 위치</Text>
        <Text style={styles.waterStatus}>{state.locationName || '확인 불가'}</Text>
        <Text style={styles.summaryLabel}>남은 낚시 횟수</Text>
        <Text style={styles.remainingCasts}>{value(state.remainingCasts, '회')}</Text>
        <Text style={styles.summaryLabel}>현재 물고기 상태</Text>
        <Text style={styles.waterStatus}>{fishingStatus(state.waterStatus)}</Text>
        <Text style={styles.baitStatus}>미끼 경단 {value(state.baitCount, '개')} · 빛나는 미끼 {value(state.shiningBaitCount, '개')}</Text>
        {escapeSeconds !== null ? <Text style={styles.warning}>도망까지 {escapeSeconds}초</Text> : null}
        {state.combo !== null ? <Text style={styles.notice}>현재 {state.combo} 콤보</Text> : null}
      </View>

      {state.blockedByBattle ? (
        <FishingBattlePanel
          key={JSON.stringify([state.battleTarget?.categoryId, state.battleTarget?.mapCode])}
          characters={characters}
          partyPresetCatalog={partyPresetCatalog}
          target={state.battleTarget}
          onRefresh={async () => {
            const latest = await town.reload();
            setActionState(null);
            return latest;
          }}
          battle={battle}
        />
      ) : completed ? (
        <Text style={styles.notice}>오늘 낚시를 완료했습니다. 일일 횟수가 초기화되면 다시 시작할 수 있습니다.</Text>
      ) : primary ? (
        <Pressable
          accessibilityLabel={primary === 'START' ? '낚시를 시작한다' : '낚는다'}
          accessibilityRole="button"
          disabled={!town.canSubmit}
          onPress={() => { void town.submit(primary).catch(() => undefined); }}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        ><Text style={styles.primaryText}>{primary === 'START' ? '낚시를 시작한다' : '낚는다'}</Text></Pressable>
      ) : null}

      {!state.blockedByBattle ? (
        <View style={styles.secondaryActions}>
          <SecondaryAction action="STATUS" enabled={town.canSubmit && state.availableActions.includes('STATUS')} label="상태를 본다" onPress={town.submit} />
          <SecondaryAction action="FILTER" enabled={town.canSubmit && state.availableActions.includes('FILTER')} label="거른다" onPress={town.submit} />
        </View>
      ) : null}
      {state.catches?.length ? <View style={styles.summary}>
        <Text style={styles.summaryLabel}>어획물</Text>
        {state.catches.map((item, index) => <Text key={item.name + '-' + index} style={styles.muted}>
          {item.name} ×{item.quantity}{item.remainingUses == null ? '' : ' · 남은 사용 ' + item.remainingUses + '회'}{item.effect ? ' · ' + item.effect : ''}
        </Text>)}
      </View> : null}
      {actionState?.result ? <TownActionResult result={actionState.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
      {state.battleObservationComplete === false ? <ErrorState message="낚시 전투 정보를 확인하지 못했습니다." onRetry={town.reload} /> : null}
      {state.lastOutcome === 'ESCAPED' && !completed ? <Text style={styles.muted}>물고기가 도망쳤습니다. 다음 낚시를 시작할 수 있습니다.</Text> : null}
      {town.error ? <ErrorState message={town.error} onRetry={town.reload} /> : null}
    </View>
  );
}

function useEscapeCountdown(state: FishingResponse | null): number | null {
  const [elapsed, setElapsed] = useState(0);
  const seconds = state?.escapeSeconds ?? null;
  useEffect(() => {
    setElapsed(0);
    if (seconds == null || seconds <= 0) return;
    const observedAt = Date.now();
    const timer = setInterval(() => {
      const next = Math.floor((Date.now() - observedAt) / 1_000);
      setElapsed(next);
      if (next >= seconds) clearInterval(timer);
    }, 1_000);
    return () => clearInterval(timer);
  }, [seconds, state]);
  return seconds == null ? null : Math.max(0, seconds - elapsed);
}

function FishingBattlePanel({ characters, partyPresetCatalog, target, onRefresh, battle }: {
  characters?: HofCharacter[];
  partyPresetCatalog?: PartyPresetCatalogResource;
  target: FishingBattleTarget | null;
  onRefresh: () => Promise<FishingResponse>;
  battle?: ManualBattleResource;
}) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BattleResultResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const mounted = useRef(false);
  const checkPending = useRef(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const unconfirmed = target != null && battle?.hasUnconfirmedBattle(target);
  const unavailable = target != null && battle?.isBattleUnavailable(target);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const run = useCallback(async (party: BattlePartyMember[], battleCount: 1 | 3) => {
    if (!target || !characters || !battle || checkPending.current
      || battle.hasUnconfirmedBattle(target) || battle.isBattleUnavailable(target)) return;
    setRunning(true);
    setError(null);
    try {
      setResult(await battle.run(toRunBattleRequest({
        categoryId: target.categoryId,
        mapCode: target.mapCode,
        party,
        characters,
        battleCount,
      })));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '낚시 전투를 진행하지 못했습니다.');
    } finally {
      setRunning(false);
    }
  }, [battle, characters, target]);

  const confirm = async () => {
    if (!target || !battle || checkPending.current) return;
    checkPending.current = true;
    setChecking(true);
    setCheckFailed(false);
    try {
      const latest = await onRefresh();
      if (!mounted.current || !latest.blockedByBattle
        || latest.battleTarget?.mapCode !== target.mapCode || latest.battleTarget.categoryId !== target.categoryId) return;
      await battle.confirmBattleAvailability(target.categoryId, () => mounted.current);
      if (!mounted.current) return;
      setError(null);
      setResult(null);
    } catch {
      if (mounted.current) setCheckFailed(true);
    } finally {
      checkPending.current = false;
      if (mounted.current) setChecking(false);
    }
  };

  return (
    <View style={styles.battleCard}>
      <Text style={styles.warning}>낚시터에 나타난 몬스터를 처치해야 낚시를 계속할 수 있습니다.</Text>
      {target ? <Text style={styles.battleMapName}>{target.name ?? '낚시 전투'}</Text> : null}
      {unconfirmed || unavailable || checking ? (
        <View style={styles.battleRecoveryBox}>
          <Text accessibilityRole="alert" style={styles.error}>{unconfirmed
            ? '결과 미확인. 낚시 전투 상태를 확인한 뒤 새로 선택해 주세요.'
            : '현재 이 낚시 전투를 실행할 수 없습니다.'}</Text>
          <Text style={styles.muted}>데이터 탭에서 전투 로그를 확인할 수 있습니다.</Text>
          {checkFailed ? <Text accessibilityRole="alert" style={styles.error}>최신 낚시 전투 상태를 확인하지 못했습니다.</Text> : null}
          <PrimaryButton label="낚시 전투 상태 다시 확인" variant="secondary" size="compact" loading={checking} onPress={() => { void confirm(); }} />
        </View>
      ) : target && characters && partyPresetCatalog && battle ? (
        <BattleRunPanel
          allowedBattleCounts={[1]}
          characters={characters}
          partyPresetCatalog={partyPresetCatalog}
          isRunning={running}
          result={result}
          errorMessage={error}
          onRunBattle={(party, battleCount) => { void run(party, battleCount); }}
        />
      ) : (
        <Text style={styles.muted}>현재 출현한 낚시 전투 맵을 확인하는 중입니다.</Text>
      )}
      {!unconfirmed && !unavailable && !checking ? <Pressable accessibilityLabel="낚시 상태 새로고침" accessibilityRole="button" onPress={() => { void onRefresh().catch(() => undefined); }} style={styles.battleButton}>
        <Text style={styles.buttonText}>낚시 상태 새로고침</Text>
      </Pressable> : null}
    </View>
  );
}

function FishingExchangePanel({ api, resolveCaptcha }: Pick<FishingPanelProps, 'api' | 'resolveCaptcha'>) {
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState('1');
  const [actionResponse, setActionResponse] = useState<FishingExchangeResponse | null>(null);
  const path = categoryId == null
    ? '/api/town/fishing-exchange' as const
    : `/api/town/fishing-exchange?categoryCandidateId=${encodeURIComponent(categoryId)}` as const;
  const load = useCallback(async () => normalizeFishingExchangeResponse(await api.load<unknown>(path)), [api, path]);
  const submitAction = useCallback(async (request: FishingExchangeRequest): Promise<TownActionResultResponse> => {
    const response = normalizeFishingExchangeResponse(
      await api.submit<FishingExchangeRequest, unknown>('/api/town/fishing-exchange', request),
    );
    setActionResponse(response);
    setSelectedIds((current) => current.filter((id) => response.items.some((item) => item.id === id && item.selectable)).slice(0, 1));
    return response.result ?? informational('교환 결과를 갱신했습니다.');
  }, [api]);
  const town = useTownFeature({
    load, submitAction, resolveCaptcha,
    featureKey: 'fishing-exchange-' + (categoryId ?? 'default'),
    onReloaded: () => setActionResponse(null),
  });
  const current = actionResponse ?? town.data;
  const lastData = useRef<FishingExchangeResponse | null>(null);
  if (current) lastData.current = current;
  const data = current ?? lastData.current;
  const changingCategory = categoryId != null && categoryId !== current?.currentCategoryId;
  const busy = town.status === 'submitting' || town.status === 'awaiting-captcha';
  useEffect(() => {
    if (!data) return;
    setSelectedIds((current) => current.filter((id) => data.items.some((item) => item.id === id && item.selectable)).slice(0, 1));
  }, [data]);
  useEffect(() => {
    setSelectedIds([]);
    setActionResponse(null);
    setCategoryDropdownOpen(false);
  }, [api, categoryId]);
  if (!data && town.status === 'loading') return <Text style={styles.muted}>낚시 교환소를 불러오는 중...</Text>;
  if (!data) return <ErrorState message={town.error} onRetry={town.reload} />;
  const selected = selectedIds[0];
  const quantityValid = /^[1-9]\d*$/.test(quantity) && Number.isSafeInteger(Number(quantity)) && Number(quantity) <= 2_147_483_647;
  const parsedQuantity = quantityValid ? Number(quantity) : null;
  const quantityError = quantityValid ? null : '수량은 1~2,147,483,647 사이의 정수로 입력하세요.';
  const selectedItem = data.items.find((item) => item.id === selected) ?? null;
  const canExchange = Boolean(town.canSubmit && !busy && !changingCategory && selectedItem?.selectable && data.currentCategoryId && quantityValid);
  const currentCategory = data.categories.find((category) => category.current)
    ?? data.categories.find((category) => category.id === data.currentCategoryId)
    ?? null;
  const materialsByItemId = new Map(data.items.map((item) => [item.id, item.materials]));
  return (
    <View accessibilityLabel="낚시 교환소 화면" style={styles.exchangeScreen}>
      <View style={styles.categoryDropdown}>
        <Text style={styles.summaryLabel}>교환 품목 분류</Text>
        <Pressable
          accessibilityLabel="교환 품목 분류 선택"
          accessibilityRole="button"
          accessibilityState={{ expanded: categoryDropdownOpen, disabled: data.categories.length === 0 || busy }}
          disabled={data.categories.length === 0 || busy}
          onPress={() => setCategoryDropdownOpen(true)}
          style={[styles.categoryDropdownButton, data.categories.length === 0 && styles.disabled]}
        >
          <Text style={styles.categoryDropdownText}>{currentCategory?.label ?? '분류를 불러오지 못했습니다.'}</Text>
          <Text style={styles.categoryDropdownArrow}>{categoryDropdownOpen ? '▲' : '▼'}</Text>
        </Pressable>
        <AppModal
          visible={categoryDropdownOpen}
          onClose={() => setCategoryDropdownOpen(false)}
          presentation="sheet"
          title="교환 품목 분류"
          cardStyle={styles.categoryDropdownSheet}
          footer={(
            <PrimaryButton
              label="닫기"
              accessibilityLabel="교환 품목 분류 선택 닫기"
              variant="secondary"
              size="compact"
              onPress={() => setCategoryDropdownOpen(false)}
            />
          )}
        >
          <ScrollView accessibilityRole="menu" keyboardShouldPersistTaps="handled" style={styles.categoryDropdownMenu}>
            {data.categories.map((category) => (
              <Pressable
                key={category.id}
                accessibilityLabel={`${category.label} 분류`}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: category.current, disabled: busy }}
                disabled={busy}
                onPress={() => {
                  setCategoryDropdownOpen(false);
                  if (category.id !== (categoryId ?? data.currentCategoryId)) {
                    setSelectedIds([]);
                    setActionResponse(null);
                    setCategoryId(category.id);
                  }
                }}
                style={[styles.categoryDropdownOption, category.current && styles.categoryDropdownOptionSelected]}
              >
                <Text style={[styles.categoryText, category.current && styles.categoryTextSelected]}>{category.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </AppModal>
      </View>
      {changingCategory && !town.error ? <Text accessibilityLiveRegion="polite" style={styles.muted}>선택한 분류를 불러오는 중...</Text> : null}
      {town.result ? <TownActionResult result={town.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
      {town.error ? <ErrorState message={town.error} onRetry={town.reload} /> : null}
      <TownItemList
        onSelectionChange={setSelectedIds}
        renderItemFooter={(item) => {
          const materials = materialsByItemId.get(item.id) ?? [];
          const itemSelected = item.id === selected;
          if (materials.length === 0 && !itemSelected) return null;
          return (
            <View style={styles.exchangeItemFooter}>
              {materials.length > 0 ? (
                <Pressable
                  accessibilityLabel={`${item.label} 교환 재료`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: itemSelected, disabled: !item.selectable || busy || changingCategory }}
                  disabled={!item.selectable || busy || changingCategory}
                  onPress={() => setSelectedIds([item.id])}
                  style={({ pressed }) => [styles.exchangeMaterials, pressed && styles.pressed]}
                >
                  <Text style={styles.exchangeMaterialsTitle}>교환 재료</Text>
                  {materials.map((material) => <Text key={material} style={styles.exchangeMaterial}>{material}</Text>)}
                </Pressable>
              ) : null}
              {itemSelected ? (
                <View style={styles.exchangeQuantityField}>
                  <Text style={styles.exchangeMaterialsTitle}>교환 수량</Text>
                  <TextInput
                    accessibilityLabel="교환 수량"
                    keyboardType="number-pad"
                    onChangeText={setQuantity}
                    style={styles.quantityInput}
                    value={quantity}
                  />
                  {quantityError ? <Text accessibilityLiveRegion="polite" style={styles.error}>{quantityError}</Text> : null}
                </View>
              ) : null}
            </View>
          );
        }}
        rows={data.items}
        selectionDisabled={busy || changingCategory}
        selectedIds={selectedIds}
        selectionMode="single"
        showSelectionAvailability
        style={styles.exchangeList}
      />
      <View accessibilityLabel="낚시 교환 작업" style={styles.exchangeActionBar}>
        <Text numberOfLines={1} style={styles.exchangeSelection}>
          {selectedItem ? `선택: ${selectedItem.label}` : '교환할 품목을 선택하세요.'}
        </Text>
        <Pressable
          accessibilityLabel="선택한 낚시 품목 교환"
          accessibilityRole="button"
          disabled={!canExchange}
          onPress={() => {
            if (!canExchange || !selected || parsedQuantity === null || !data.currentCategoryId) return;
            void town.submit({ candidateId: selected, categoryCandidateId: data.currentCategoryId, quantity: parsedQuantity }).catch(() => undefined);
          }}
          style={[styles.exchangeButton, !canExchange && styles.disabled]}
        ><Text style={styles.primaryText}>교환</Text></Pressable>
      </View>
    </View>
  );
}

function SecondaryAction({ action, enabled, label, onPress }: {
  action: FishingAction;
  enabled: boolean;
  label: string;
  onPress: (action: FishingAction) => Promise<unknown>;
}) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" disabled={!enabled} onPress={() => void onPress(action).catch(() => undefined)} style={[styles.secondaryButton, !enabled && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
}

function ErrorState({ message, onRetry }: { message: string | null; onRetry: () => Promise<unknown> }) {
  return <View style={styles.container}><Text style={styles.error}>{message ?? '낚시 정보를 불러오지 못했습니다.'}</Text><Pressable accessibilityLabel="낚시 정보 다시 불러오기" accessibilityRole="button" onPress={() => void onRetry().catch(() => undefined)} style={styles.secondaryButton}><Text style={styles.buttonText}>다시 시도</Text></Pressable></View>;
}

function informational(message: string): TownActionResultResponse {
  return { status: 'INFORMATIONAL', messages: [message], items: [], refreshRequired: true };
}

function fishingStatus(status: string | null): string {
  if (!status) return '물고기 움직임을 확인할 수 없습니다.';
  const cleaned = status.replace(/^\s*[（(]?\s*오늘의 남은 낚시 횟수\s*[:：]?\s*\d+회\s*[）)]?\s*/, '').trim();
  return cleaned || '물고기 움직임을 확인할 수 없습니다.';
}

function normalizeFishingExchangeResponse(value: unknown): FishingExchangeResponse {
  if (!isRecord(value) || !Array.isArray(value.categories) || !Array.isArray(value.items)) {
    throw new Error('낚시 교환소 응답 형식을 확인할 수 없습니다.');
  }
  const categories = value.categories.filter(isRecord).map((category) => ({
    id: typeof category.id === 'string' ? category.id.trim() : '',
    label: typeof category.label === 'string' ? category.label.trim() : '',
    current: category.current === true,
  })).filter((category) => category.id.length > 0 && category.label.length > 0);
  const currentCategoryId = typeof value.currentCategoryId === 'string' ? value.currentCategoryId.trim() : '';
  const currentCategories = categories.filter((category) => category.current);
  if (categories.length === 0 || currentCategoryId.length === 0 || currentCategories.length !== 1 || currentCategories[0]?.id !== currentCategoryId) {
    throw new Error('낚시 교환소 응답 형식을 확인할 수 없습니다.');
  }
  const items = value.items.filter(isRecord).map((item) => ({
    ...normalizeTownRow(item),
    materials: Array.isArray(item.materials)
      ? item.materials.filter((material): material is string => typeof material === 'string').map((material) => material.trim()).filter(Boolean)
      : [],
  })).filter((item) => item.id.length > 0);
  return {
    categories,
    currentCategoryId,
    items,
    result: isRecord(value.result) ? value.result as TownActionResultResponse : null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function value(input: number | null, suffix: string) { return input === null ? '확인 불가' : `${input}${suffix}`; }

const styles = StyleSheet.create({
  container: { gap: theme.spacing.md },
  exchangeScreen: { flex: 1, gap: theme.spacing.sm, minHeight: 0 },
  exchangeList: { flex: 1, minHeight: 0 },
  exchangeItemFooter: { gap: theme.spacing.sm },
  exchangeMaterials: { gap: theme.spacing.xs, minHeight: theme.control.touch, minWidth: theme.control.touch },
  exchangeMaterialsTitle: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontWeight: theme.fontWeight.medium },
  exchangeMaterial: { color: theme.colors.text, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.regular },
  exchangeActionBar: { backgroundColor: theme.colors.background, borderTopColor: theme.colors.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth, gap: theme.spacing.xs, paddingTop: theme.spacing.sm },
  exchangeSelection: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption },
  exchangeButton: { alignItems: 'center', backgroundColor: theme.colors.primaryFill, borderRadius: theme.radius.md, justifyContent: 'center', minHeight: theme.control.primary, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg, width: '100%' },
  exchangeQuantityField: { gap: theme.spacing.xs },
  summary: { backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderWidth: 1, borderRadius: theme.radius.md, gap: theme.spacing.xs, padding: theme.layout.cardPadding },
  summaryLabel: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontWeight: theme.fontWeight.medium },
  remainingCasts: { color: theme.colors.primary, fontSize: theme.fontSize.title, lineHeight: theme.lineHeight.title, fontWeight: theme.fontWeight.bold, fontVariant: ['tabular-nums'] },
  waterStatus: { color: theme.colors.text, fontSize: theme.fontSize.body, fontWeight: theme.fontWeight.semibold, lineHeight: theme.lineHeight.section },
  baitStatus: { color: theme.colors.textSecondary, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontVariant: ['tabular-nums'], marginTop: theme.spacing.xs },
  notice: { color: theme.colors.success, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.semibold },
  warning: { color: theme.colors.warning, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.semibold },
  muted: { color: theme.colors.textMuted, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.regular },
  error: { color: theme.colors.danger, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.medium },
  primaryButton: { alignItems: 'center', backgroundColor: theme.colors.primaryFill, borderRadius: theme.radius.md, minHeight: theme.control.primary, minWidth: theme.control.touch, justifyContent: 'center', padding: theme.spacing.md },
  primaryText: { color: theme.colors.primaryInk, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.semibold },
  secondaryActions: { flexDirection: 'row', gap: theme.spacing.sm },
  secondaryButton: { alignItems: 'center', backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, flex: 1, minHeight: theme.control.touch, minWidth: theme.control.touch, justifyContent: 'center', padding: theme.spacing.sm },
  battleCard: { backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, gap: theme.spacing.sm, padding: theme.layout.cardPadding },
  battleRecoveryBox: { backgroundColor: theme.colors.dangerSoft, borderRadius: theme.radius.md, gap: theme.spacing.sm, padding: theme.layout.cardPadding },
  battleMapName: { color: theme.colors.text, fontSize: theme.fontSize.section, lineHeight: theme.lineHeight.section, fontWeight: theme.fontWeight.semibold },
  battleButton: { alignItems: 'center', backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderWidth: 1, borderRadius: theme.radius.md, minHeight: theme.control.touch, minWidth: theme.control.touch, justifyContent: 'center' },
  buttonText: { color: theme.colors.text, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.semibold },
  disabled: { opacity: 0.48 },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  categoryDropdown: { gap: theme.spacing.xs },
  categoryDropdownButton: { alignItems: 'center', backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  categoryDropdownText: { color: theme.colors.text, flex: 1, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.medium },
  categoryDropdownArrow: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, marginLeft: theme.spacing.sm },
  categoryDropdownSheet: { maxHeight: '72%' },
  categoryDropdownMenu: { maxHeight: 280 },
  categoryDropdownOption: { borderBottomColor: theme.colors.borderSubtle, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: theme.control.touch, minWidth: theme.control.touch, justifyContent: 'center', paddingHorizontal: theme.spacing.md },
  categoryDropdownOptionSelected: { backgroundColor: theme.colors.primarySoft },
  categoryText: { color: theme.colors.text, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.medium },
  categoryTextSelected: { color: theme.colors.primary, fontWeight: theme.fontWeight.semibold },
  quantityInput: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg, width: '100%' },
});
