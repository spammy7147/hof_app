import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { BattlePartyPresetPicker, type PartySelectionMode } from '../../battle/components/BattlePartyPresetPicker';
import type { PartyPresetCatalogResource } from '../../../domain/partyPresetCatalogModule';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import { theme } from '../../../styles/theme';
import type {
  ChallengeColosseumRequest, ColosseumBattleResponse, ColosseumFighterResponse, ColosseumShopResponse, ColosseumTradeRequest,
  HofCharacter, PartyPresetResponse, SaveColosseumTeamRequest, TownActionResultResponse, TownRowResponse,
} from '../../../types/api';
import type { TownApi } from '../api/townApi';
import { TownActionResult } from '../components/TownActionResult';
import { TownItemList } from '../components/TownItemList';
import { useTownFeature } from '../hooks/useTownFeature';

type Props = {
  api: TownApi;
  mode: 'battle' | 'shop';
  characters?: HofCharacter[];
  partyPresetCatalog?: PartyPresetCatalogResource;
  resolveCaptcha?: () => Promise<void>;
};
type BattleMutation = { kind: 'team'; request: SaveColosseumTeamRequest } | { kind: 'challenge'; request: ChallengeColosseumRequest };
type ShopMutation = { request: ColosseumTradeRequest };
const apiKeys = new WeakMap<object, number>(); let nextApiKey = 1;

export function ColosseumPanel({ api, mode, characters, partyPresetCatalog, resolveCaptcha }: Props) {
  return mode === 'battle'
    ? <ColosseumBattlePanel api={api} characters={characters} partyPresetCatalog={partyPresetCatalog} resolveCaptcha={resolveCaptcha} />
    : <ColosseumShopPanel api={api} resolveCaptcha={resolveCaptcha} />;
}

function ColosseumBattlePanel({ api, characters = [], partyPresetCatalog, resolveCaptcha }: Omit<Props, 'mode'>) {
  const apiKey = identifyApi(api);
  const [selectedTeam, setSelectedTeam] = useState<Array<string | null>>(() => emptyTeamSlots());
  const [partySelectionMode, setPartySelectionMode] = useState<PartySelectionMode>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null);
  const [openTeamSlot, setOpenTeamSlot] = useState<number | null>(null);
  const [response, setResponse] = useState<ColosseumBattleResponse | null>(null);
  const staged = useRef<ColosseumBattleResponse | null>(null);
  const latestData = useRef<ColosseumBattleResponse | null>(null);
  const activeApi = useRef(api); activeApi.current = api;
  const load = useCallback(() => api.load<ColosseumBattleResponse>('/api/town/pvp/colosseum'), [api]);
  const submitAction = useCallback(async (mutation: BattleMutation) => {
    const next = mutation.kind === 'team'
      ? await api.submit<SaveColosseumTeamRequest, ColosseumBattleResponse>('/api/town/pvp/colosseum/team', mutation.request)
      : await api.submit<ChallengeColosseumRequest, ColosseumBattleResponse>('/api/town/pvp/colosseum/challenge', mutation.request);
    if (activeApi.current !== api) return next.result ?? info('이전 계정의 완료 응답을 폐기했습니다.');
    let current = next;
    if (mutation.kind === 'challenge') {
      // 결과 화면에는 팀 설정이 없으므로 GET만 보충하고 직접 전투 결과를 유지한다.
      try { current = { ...await load(), battleResult: next.battleResult, result: next.result }; }
      catch { current = { ...(latestData.current ?? next), challengeAvailable: false, battleResult: next.battleResult, result: next.result }; }
    }
    if (activeApi.current === api) staged.current = current;
    return next.result ?? info(mutation.kind === 'team' ? '팀을 저장했습니다.' : '전투가 끝났습니다.');
  }, [api, load]);
  const town = useTownFeature<ColosseumBattleResponse, BattleMutation>({ load, submitAction, resolveCaptcha, featureKey: `colosseum-battle-${apiKey}`, onReloaded: () => setResponse(null), describeError: toUserFacingErrorMessage });
  const data = response ?? town.data;
  latestData.current = data;
  useEffect(() => { if (!data) return; setSelectedTeam((current) => current.some((id) => id != null) ? current.map((id) => id != null && data.fighters.some((f) => f.id === id) ? id : null) : toTeamSlots(data.selectedTeam)); }, [data]);
  useEffect(() => { setResponse(null); setSelectedTeam(emptyTeamSlots()); setOpenTeamSlot(null); setPartySelectionMode(null); setSelectedPresetId(null); }, [api]);
  if (!data) return <LoadState label="콜로세움" loading={town.status === 'loading'} error={town.error} reload={town.reload} />;
  const busy = town.status === 'loading' || town.status === 'submitting';
  const rows: TownRowResponse[] = [
    ...data.topRankings.map((ranking, index) => ({ id: `top-${index}`, label: `TOP 5 · ${ranking.rank}`, detail: ranking.teams.join('\n') })),
    ...data.nearRankings.map((ranking, index) => ({ id: `near-${index}`, label: `NEAR 5 · ${ranking.rank}`, detail: ranking.teams.join('\n') })),
  ].map((row) => ({ ...row, imageUrl: null, price: null, quantity: null, selectable: false }));
  const selectDirectParty = () => {
    setPartySelectionMode('direct');
    setSelectedPresetId(null);
    setOpenTeamSlot(null);
  };
  const selectPresetParty = (preset: PartyPresetResponse) => {
    setPartySelectionMode('preset');
    setSelectedPresetId(preset.id);
    setSelectedTeam(teamSlotsFromPreset(preset, data.fighters));
    setOpenTeamSlot(null);
  };
  const finish = (_result: TownActionResultResponse) => { if (staged.current) { setResponse(staged.current); setSelectedTeam(toTeamSlots(staged.current.selectedTeam)); } staged.current = null; };
  const submit = (mutation: BattleMutation) => { const submissionApi = api; staged.current = null; setResponse({ ...data, battleResult: mutation.kind === 'challenge' ? null : data.battleResult, result: null }); void town.submit(mutation).then((result) => { if (activeApi.current === submissionApi) finish(result); }).catch(() => undefined); };
  const battle = data.battleResult;
  const ids = selectedFighterIds(selectedTeam);
  const teamReady = ids.length === 5 && new Set(ids).size === 5;
  const teamDirty = ids.length !== data.selectedTeam.length || ids.some((id) => !data.selectedTeam.includes(id));
  const refresh = () => { void town.reload().then((next) => {
    if (activeApi.current === api) setResponse({ ...next, battleResult: data.battleResult });
  }).catch(() => undefined); };
  const fixedAction = <View style={styles.fixedActions}>
    <ActionButton label="팀 저장" disabled={!town.canSubmit || busy || !teamReady || !data.teamSaveAvailable} onPress={() => submit({ kind: 'team', request: { fighterCandidateIds: ids } })} />
    <ActionButton label="Challenge" disabled={!town.canSubmit || busy || !data.challengeAvailable || data.selectedTeam.length !== 5 || teamDirty} onPress={() => submit({ kind: 'challenge', request: {} })} />
  </View>;
  return <View style={styles.container}><TownItemList rows={rows} selectionMode="none" fixedAction={fixedAction}
    header={<View style={styles.section}>
      <Text style={styles.hint}>출전할 5명을 저장한 뒤 랭킹에 도전하세요. 상대는 HOF에서 결정합니다.</Text>
      <Text style={styles.hint}>저장 시점의 캐릭터 정보로 전투합니다. 캐릭터 정보를 변경했다면 팀을 다시 저장하세요.</Text>
      {data.challengeNotice ? <Text style={styles.hint}>{data.challengeNotice}</Text> : null}
      {!data.challengeAvailable && !data.challengeNotice ? <Text style={styles.hint}>현재 도전할 수 없습니다. 새로고침하여 다시 확인하세요.</Text> : null}
      {battle ? <View accessibilityLabel="콜로세움 전투 결과" accessibilityLiveRegion="polite" style={styles.resultBox}>
        <Text style={styles.resultTitle}>{battle.summary}</Text>
        <Text style={styles.hint}>{battle.turns == null ? '턴 확인 불가' : `${battle.turns}턴`}</Text>
        {battle.teams.map((team, index) => <View key={index} style={styles.section}>
          <Text style={styles.teamTitle}>{team.label ?? `${index === 0 ? '왼쪽' : '오른쪽'} 팀`}</Text>
          <Text style={styles.hint}>남은 HP {team.hp ?? '-'} · 생존자 {team.survivors ?? '-'}</Text>
          {team.totalDamage != null ? <Text style={styles.hint}>총 데미지 {team.totalDamage.toLocaleString()}</Text> : null}
        </View>)}
        {battle.reward ? <Text style={styles.reward}>{battle.reward}</Text> : null}
        {battle.detailUrl ? <Pressable accessibilityRole="link" accessibilityLabel="세부 전투 로그 보기" onPress={() => void Linking.openURL(battle.detailUrl!).catch(() => undefined)}><Text style={styles.link}>세부 전투 로그 보기</Text></Pressable> : null}
      </View> : null}
      <View style={styles.teamEditor}>
        <Text style={styles.stepLabel}>팀 설정</Text>
        <BattlePartyPresetPicker
          characters={characters}
          catalog={partyPresetCatalog?.catalog ?? EMPTY_PRESET_CATALOG}
          loading={partyPresetCatalog?.loading ?? false}
          errorMessage={partyPresetCatalog?.error ?? null}
          selectedMode={partySelectionMode}
          selectedPresetId={selectedPresetId}
          onRetry={partyPresetCatalog?.retry ?? doNothing}
          onSelectDirect={selectDirectParty}
          onSelectPreset={selectPresetParty}
        />
        <Text style={styles.hint}>팀원 {ids.length}/5명 · 저장된 팀 {data.selectedTeam.length}/5명</Text>
        {teamDirty ? <Text style={styles.hint}>변경한 팀을 저장한 뒤 도전할 수 있습니다.</Text> : null}
        <ColosseumTeamSlots busy={busy} fighters={data.fighters} openSlot={openTeamSlot} selectedTeam={selectedTeam} onOpenSlot={setOpenTeamSlot} onTeamChange={setSelectedTeam} />
      </View>
      {data.result ? <TownActionResult result={data.result} onRefresh={refresh} /> : null}{town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
    </View>}
    emptyMessage="현재 랭킹 정보를 표시할 수 없습니다." />
  </View>;
}

function ColosseumTeamSlots({ busy, fighters, openSlot, selectedTeam, onOpenSlot, onTeamChange }: {
  busy: boolean;
  fighters: ColosseumFighterResponse[];
  openSlot: number | null;
  selectedTeam: Array<string | null>;
  onOpenSlot: (slot: number | null) => void;
  onTeamChange: (team: Array<string | null>) => void;
}) {
  const [query, setQuery] = useState('');
  const selectedFighter = openSlot == null ? null : fighters.find((fighter) => fighter.id === selectedTeam[openSlot]) ?? null;
  const options = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return fighters;
    return fighters.filter((fighter) => `${fighter.label} ${fighter.detail ?? ''}`.toLocaleLowerCase().includes(normalized));
  }, [fighters, query]);
  const close = () => { setQuery(''); onOpenSlot(null); };
  const select = (fighterId: string | null) => {
    if (openSlot == null) return;
    const slots = [...selectedTeam];
    if (fighterId != null) {
      slots.forEach((id, index) => { if (id === fighterId && index !== openSlot) slots[index] = null; });
    }
    slots[openSlot] = fighterId;
    onTeamChange(slots);
    close();
  };

  return <View style={styles.teamSlots}>{Array.from({ length: 5 }, (_, slot) => {
    const fighter = fighters.find((candidate) => candidate.id === selectedTeam[slot]);
    return <Pressable key={slot} accessibilityRole="button" accessibilityLabel={`${slot + 1}번 팀원 선택`} accessibilityState={{ disabled: busy, expanded: openSlot === slot }} disabled={busy} onPress={() => { setQuery(''); onOpenSlot(slot); }} style={({ pressed }) => [styles.teamSlot, pressed && styles.pressed]}>
      {fighter?.imageUrl ? <Image accessible={false} source={{ uri: fighter.imageUrl }} style={styles.fighterImage} /> : null}
      <View style={styles.teamSlotText}><Text style={styles.teamSlotName} numberOfLines={1}>{fighter?.label ?? '캐릭터 선택'}</Text><Text style={styles.teamSlotDetail} numberOfLines={1}>{fighter?.detail ?? '비어 있음'}</Text></View><Text style={styles.dropdownMark}>⌄</Text>
    </Pressable>;
  })}
    {openSlot != null ? (
      <AppModal
        visible
        onClose={close}
        presentation="sheet"
        title={`${openSlot + 1}번 팀원 선택`}
        cardStyle={styles.modalSheet}
        footer={<PrimaryButton label="닫기" accessibilityLabel="캐릭터 선택 닫기" variant="secondary" size="compact" onPress={close} />}
      >
        <TextInput accessibilityLabel={`${openSlot + 1}번 팀원 검색`} autoCapitalize="none" autoCorrect={false} onChangeText={setQuery} placeholder="캐릭터 이름 / 상세 정보 검색" placeholderTextColor={theme.colors.textMuted} style={styles.searchInput} value={query} />
        <FlatList
          data={options}
          keyExtractor={(fighter) => fighter.id}
          keyboardShouldPersistTaps="handled"
          style={styles.modalList}
          ListHeaderComponent={<Pressable accessibilityLabel="선택 없음" accessibilityRole="button" accessibilityState={{ selected: selectedFighter == null }} onPress={() => select(null)} style={styles.pickerOption}><Text style={styles.teamSlotName}>선택 없음</Text></Pressable>}
          ListEmptyComponent={<Text style={styles.empty}>검색 결과가 없습니다.</Text>}
          renderItem={({ item }) => (
            <Pressable
              accessibilityLabel={`${item.label} 팀원 선택`}
              accessibilityRole="button"
              accessibilityState={{ selected: item.id === selectedFighter?.id }}
              onPress={() => select(item.id)}
              style={[styles.pickerOption, item.id === selectedFighter?.id && styles.pickerOptionSelected]}
            >
              {item.imageUrl ? <Image accessible={false} source={{ uri: item.imageUrl }} style={styles.fighterImage} /> : null}
              <View style={styles.teamSlotText}>
                <Text style={styles.teamSlotName}>{item.label}</Text>
                {item.detail ? <Text style={styles.teamSlotDetail}>{item.detail}</Text> : null}
              </View>
              {selectedTeam.includes(item.id) ? <Text style={styles.selectedMark}>{item.id === selectedFighter?.id ? '선택됨' : '다른 슬롯'}</Text> : null}
            </Pressable>
          )}
        />
      </AppModal>
    ) : null}
  </View>;
}

function ColosseumShopPanel({ api, resolveCaptcha }: Omit<Props, 'mode'>) {
  const apiKey = identifyApi(api);
  const [categoryId, setCategoryId] = useState<string | null>(null); const [selected, setSelected] = useState<string[]>([]); const [quantityText, setQuantityText] = useState('1'); const [response, setResponse] = useState<ColosseumShopResponse | null>(null); const staged = useRef<ColosseumShopResponse | null>(null); const activeApi = useRef(api); activeApi.current = api;
  const path = categoryId ? `/api/town/pvp/colosseum-shop?categoryCandidateId=${encodeURIComponent(categoryId)}` as const : '/api/town/pvp/colosseum-shop' as const;
  const load = useCallback(() => api.load<ColosseumShopResponse>(path), [api, path]);
  const submitAction = useCallback(async ({ request }: ShopMutation) => { const next = await api.submit<ColosseumTradeRequest, ColosseumShopResponse>('/api/town/pvp/colosseum-shop/trade', request); if (activeApi.current === api) staged.current = next; return next.result ?? info('교환 정보를 갱신했습니다.'); }, [api]);
  const town = useTownFeature<ColosseumShopResponse, ShopMutation>({ load, submitAction, resolveCaptcha, featureKey: `colosseum-shop-${apiKey}-${categoryId ?? 'default'}`, onReloaded: () => setResponse(null), describeError: toUserFacingErrorMessage }); const data = response ?? town.data;
  useEffect(() => { staged.current = null; setSelected([]); setResponse(null); }, [api, categoryId]);
  if (!data) return <LoadState label="콜로세움 교환소" loading={town.status === 'loading'} error={town.error} reload={town.reload} />;
  const busy = town.status === 'loading' || town.status === 'submitting' || town.status === 'awaiting-captcha';
  const item = data.items.find((row) => row.id === selected[0] && row.selectable);
  const quantity = Number(quantityText);
  const min = item?.minQuantity ?? 1;
  const max = Math.min(item?.maxQuantity ?? 2_147_483_647, 2_147_483_647);
  const valid = /^\d+$/.test(quantityText) && Number.isSafeInteger(quantity) && quantity >= min && quantity <= max;
  const rows = data.items.map((row): TownRowResponse => ({ id: row.id, label: row.label, detail: row.detail, imageUrl: row.imageUrl ?? null, price: row.cost, quantity: row.owned, selectable: row.selectable }));
  return <View style={styles.container}><TownItemList rows={rows} selectionMode="single" selectedIds={selected} onSelectionChange={setSelected}
    selectionDisabled={busy} showSelectionAvailability
    fixedAction={item ? <View style={styles.section}>
      <TextInput accessibilityLabel="교환 수량" keyboardType="number-pad" editable={!busy} value={quantityText} onChangeText={setQuantityText} style={styles.input} />
      <Text accessibilityRole={valid ? undefined : 'alert'} style={valid ? styles.hint : styles.error}>{min.toLocaleString()}~{max.toLocaleString()}개</Text>
      <ActionButton label="교환" disabled={!town.canSubmit || busy || !item || !valid} onPress={() => { if (!item || !valid) return; const request = { candidateId: item.id, categoryCandidateId: data.currentCategoryId, quantity }; const submissionApi = api; staged.current = null; setResponse({ ...data, result: null }); void town.submit({ request }).then(() => { if (activeApi.current !== submissionApi) return; if (staged.current) setResponse(staged.current); staged.current = null; }).catch(() => undefined); }} /></View> : null}
    header={<View style={styles.section}><View accessibilityRole="radiogroup" style={styles.chips}>{data.categories.map((category) => <Pressable key={category.id} accessibilityRole="radio" accessibilityState={{ checked: category.current, disabled: busy }} accessibilityLabel={`${category.label} 분류`} disabled={busy} onPress={() => !category.current && setCategoryId(category.id)} style={[styles.chip, category.current && styles.chipSelected]}><Text style={styles.chipText}>{category.label}</Text></Pressable>)}</View>{data.currencies.map((currency) => <Text key={currency.label} style={styles.hint}>{currency.label}: {currency.quantity?.toLocaleString() ?? '수량 확인 불가'}</Text>)}</View>}
    emptyMessage="현재 표시할 교환 품목이 없습니다." />
    {town.result ? <TownActionResult result={town.result} onRefresh={() => void town.reload().catch(() => undefined)} /> : null}
    {town.error ? <Text accessibilityRole="alert" style={styles.error}>{town.error}</Text> : null}
  </View>;
}

function ActionButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) { return <PrimaryButton label={label} accessibilityLabel={label} disabled={disabled} onPress={onPress} />; }
function LoadState({ label, loading, error, reload }: { label: string; loading: boolean; error: string | null; reload: () => Promise<unknown> }) { return <View style={styles.container}><Text accessibilityRole={error ? 'alert' : undefined} style={error ? styles.error : styles.hint}>{loading ? `${label} 정보를 불러오는 중...` : error ?? `${label} 정보가 없습니다.`}</Text>{!loading ? <ActionButton label="다시 시도" disabled={false} onPress={() => void reload().catch(() => undefined)} /> : null}</View>; }
function info(message: string): TownActionResultResponse { return { status: 'INFORMATIONAL', messages: [message], items: [], refreshRequired: true }; }
const EMPTY_PRESET_CATALOG = { folders: [], presets: [] };
function doNothing() {}
function emptyTeamSlots(): Array<string | null> { return Array.from({ length: 5 }, () => null); }
function toTeamSlots(ids: readonly string[]): Array<string | null> { return Array.from({ length: 5 }, (_, index) => ids[index] ?? null); }
function teamSlotsFromPreset(preset: PartyPresetResponse, fighters: readonly ColosseumFighterResponse[]): Array<string | null> {
  const fighterIds = new Map(fighters.map((fighter) => [fighter.characterId, fighter.id]));
  const slots = emptyTeamSlots();
  preset.members.forEach((member) => {
    if (member.slotIndex < 0 || member.slotIndex >= slots.length || member.characterId == null) return;
    slots[member.slotIndex] = fighterIds.get(member.characterId) ?? null;
  });
  return slots;
}
function selectedFighterIds(slots: readonly (string | null)[]): string[] { return slots.filter((id): id is string => id != null); }
function identifyApi(api: TownApi) { const key = api as object; const existing = apiKeys.get(key); if (existing != null) return existing; const next = nextApiKey++; apiKeys.set(key, next); return next; }
const styles = StyleSheet.create({
  container: { flex: 1, gap: theme.spacing.md },
  section: { gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  fixedActions: { gap: theme.spacing.sm },
  stepLabel: { color: theme.colors.primary, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontWeight: theme.fontWeight.semibold },
  hint: { fontSize: theme.fontSize.body, color: theme.colors.textMuted, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.regular },
  error: { fontSize: theme.fontSize.body, color: theme.colors.danger, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.medium },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  resultBox: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, gap: theme.spacing.xs, padding: theme.layout.cardPadding },
  resultTitle: { color: theme.colors.text, fontSize: theme.fontSize.section, lineHeight: theme.lineHeight.section, fontWeight: theme.fontWeight.semibold },
  reward: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.success, fontWeight: theme.fontWeight.semibold },
  link: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.info, fontWeight: theme.fontWeight.medium, paddingVertical: theme.spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  chip: { borderColor: theme.colors.borderSubtle, backgroundColor: theme.colors.surface, borderRadius: theme.radius.pill, borderWidth: 1, minHeight: theme.control.touch, minWidth: theme.control.touch, justifyContent: 'center', paddingHorizontal: theme.spacing.lg },
  chipSelected: { borderColor: theme.colors.primaryBorder, backgroundColor: theme.colors.primarySoft },
  chipText: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, color: theme.colors.text, fontWeight: theme.fontWeight.medium },
  input: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  teamEditor: { borderTopColor: theme.colors.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth, gap: theme.spacing.sm, marginTop: theme.spacing.sm, paddingTop: theme.spacing.md },
  teamTitle: { color: theme.colors.text, fontSize: theme.fontSize.section, lineHeight: theme.lineHeight.section, fontWeight: theme.fontWeight.semibold },
  teamSlots: { gap: theme.spacing.xs },
  teamSlot: { alignItems: 'center', backgroundColor: theme.colors.surface, borderColor: theme.colors.borderSubtle, borderRadius: theme.radius.md, borderWidth: 1, flexDirection: 'row', minHeight: theme.control.touch, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.xs },
  fighterImage: { width: 32, height: 32, borderRadius: theme.radius.sm },
  teamSlotText: { flex: 1, gap: theme.spacing.hairline, minWidth: 0 },
  teamSlotName: { color: theme.colors.text, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, fontWeight: theme.fontWeight.semibold },
  teamSlotDetail: { color: theme.colors.textMuted, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontWeight: theme.fontWeight.regular },
  dropdownMark: { color: theme.colors.textMuted, fontSize: theme.fontSize.section },
  modalSheet: { maxHeight: '78%' },
  modalList: { maxHeight: 280 },
  searchInput: { fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body, backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.borderDefault, borderRadius: theme.radius.md, borderWidth: 1, color: theme.colors.text, minHeight: theme.control.input, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.lg },
  pickerOption: { alignItems: 'center', borderBottomColor: theme.colors.borderSubtle, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', minHeight: theme.control.touch, minWidth: theme.control.touch, paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  pickerOptionSelected: { backgroundColor: theme.colors.primarySoft },
  selectedMark: { color: theme.colors.primary, fontSize: theme.fontSize.caption, lineHeight: theme.lineHeight.caption, fontWeight: theme.fontWeight.semibold },
  empty: { fontSize: theme.fontSize.body, color: theme.colors.textMuted, padding: theme.spacing.xl, textAlign: 'center' },
});
