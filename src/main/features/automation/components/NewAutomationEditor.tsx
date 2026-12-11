import { CompactSwitch as Switch } from '../../../components/CompactSwitch';
import { useAutomationEditorBack } from '../useAutomationEditorBack';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Save, Trash2 } from 'lucide-react-native';
import { NestableScrollContainer } from 'react-native-draggable-flatlist';

import { ThemedTextInput } from '../../../components/FormField';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';
import { AppAlert } from '../../../platform/AppAlert';

import type { PartyPresetCatalogResource } from '../../../domain/partyPresetCatalogModule';
import { formatAutomationPresetSelection } from '../../../domain/partyPresets';
import { AUTOMATION_TYPE_METADATA } from '../../../domain/typedAutomation';
import { resolveUnionMapDisplayName } from '../../../domain/unionAutomation';
import { theme } from '../../../styles/theme';
import type {
  BattleMapResponse, PresetSelection, RaidPubResponse, TypedAutomationEntryResponse,
  UpdateFishingAutomationRequest, UpdateRaidAutomationRequest, UpdateUnionAutomationRequest,
} from '../../../types/api';
import { BattleMapPresetPickerModal } from './BattleMapPresetPickerModal';
import { AutomationMapEditorTabs, type AutomationMapEditorTab } from './AutomationMapEditorTabs';
import { AutomationMapOrderList } from './AutomationMapOrderList';
import { BattleMapCatalogMapRow } from './BattleMapCatalogRows';

type SaveRequest = UpdateFishingAutomationRequest | UpdateRaidAutomationRequest | UpdateUnionAutomationRequest;
type Props = {
  entry: TypedAutomationEntryResponse; saving: boolean; mutationMessage: string | null;
  onBack: () => void; onLoadBattleMaps: (categoryId: string) => Promise<BattleMapResponse[]>;
  onLoadRaidTargets: () => Promise<RaidPubResponse>;
  partyPresetCatalog: PartyPresetCatalogResource; onSave: (request: SaveRequest) => Promise<boolean>;
};
type SelectedTarget = { key: string; name: string; preset: PresetSelection };
type AvailableTarget = { key: string; name: string; map?: BattleMapResponse };

function initialSelectedTargets(entry: TypedAutomationEntryResponse): SelectedTarget[] {
  if (entry.type === 'FISHING') return (entry.fishingMaps ?? []).map((item) => ({ key: item.mapCode, name: item.displayName ?? item.mapCode, preset: item }));
  if (entry.type === 'UNION') return (entry.unionMaps ?? []).map((item) => ({
    key: item.mapCode,
    name: resolveUnionMapDisplayName(item.mapCode, item.displayName),
    preset: item,
  }));
  if (entry.type === 'RAID') return (entry.raidTargets ?? []).map((item) => ({ key: item.raidId, name: item.displayName, preset: item }));
  return [];
}

function serializeSelectionState(enabled: boolean, selected: readonly SelectedTarget[]): string {
  return JSON.stringify([
    enabled,
    selected.map(({ key, preset }) => [key, preset.presetMode, preset.partyPresetId]),
  ]);
}

export function NewAutomationEditor({ entry, saving, mutationMessage, onBack, onLoadBattleMaps, onLoadRaidTargets, partyPresetCatalog, onSave }: Props) {
  const [enabled, setEnabled] = useState(entry.enabled);
  const [catalog, setCatalog] = useState<AvailableTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catalogReload, setCatalogReload] = useState(0);
  const [activeTab, setActiveTab] = useState<AutomationMapEditorTab>('SELECTED');
  const [query, setQuery] = useState('');
  const [activePresetKey, setActivePresetKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedTarget[]>(() => initialSelectedTargets(entry));
  const baselineRef = useRef<string>(serializeSelectionState(entry.enabled, initialSelectedTargets(entry)));
  const dirty = serializeSelectionState(enabled, selected) !== baselineRef.current;

  const requestBack = useCallback(() => {
    if (saving) return;
    if (!dirty) {
      onBack();
      return;
    }
    const typeLabel = AUTOMATION_TYPE_METADATA[entry.type].label;
    AppAlert.alert(
      '변경 사항을 버릴까요?',
      `저장하지 않은 ${typeLabel} 자동화 설정이 있습니다.`,
      [
        { text: '계속 편집', style: 'cancel' },
        { text: '나가기', style: 'destructive', onPress: () => { if (!saving) onBack(); } },
      ],
    );
  }, [dirty, entry.type, onBack, saving]);

  useAutomationEditorBack(requestBack, saving);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const request = entry.type === 'FISHING'
      ? onLoadBattleMaps('battle_map').then((maps) => maps
        .filter((map): map is BattleMapResponse & { mapCode: string } => Boolean(
          map.mapCode && map.resolved && isFishingBattleMap(map),
        ))
        .map((map) => ({ key: map.mapCode, name: map.name })))
      : entry.type === 'UNION'
      ? onLoadBattleMaps('union').then((maps) => maps
        .filter((map): map is BattleMapResponse & { mapCode: string } => Boolean(map.mapCode && map.resolved))
        .map((map) => {
          const name = resolveUnionMapDisplayName(map.mapCode, map.name);
          return { key: map.mapCode, name, map: { ...map, name } };
        }))
      : onLoadRaidTargets().then((pub) => pub.raids
        .filter(({ playable }) => playable)
        .map((raid) => ({ key: raid.id, name: raid.name })));
    void request.then((targets) => { if (active) setCatalog(targets); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : '목록을 불러오지 못했습니다.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [catalogReload, entry.type, onLoadBattleMaps, onLoadRaidTargets]);
  useEffect(() => {
    if (catalog.length === 0) return;
    setSelected((current) => {
      return current.map((item) => ({
        ...item,
        name: catalog.find(({ key }) => key === item.key)?.name ?? item.name,
      }));
    });
  }, [catalog]);
  const presets = partyPresetCatalog.catalog.presets;
  const primary = useMemo<PresetSelection>(() => ({ presetMode: 'PRIMARY', partyPresetId: null }), []);
  const activePreset = selected.find(({ key }) => key === activePresetKey)?.preset ?? null;
  const activePresetName = selected.find(({ key }) => key === activePresetKey)?.name ?? '';
  const filteredCatalog = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return catalog;
    return catalog.filter(({ key, name }) => `${name} ${key}`.toLocaleLowerCase().includes(normalized));
  }, [catalog, query]);

  function toggle(target: AvailableTarget) {
    const key = target.key;
    setSelected((current) => current.some((item) => item.key === key)
      ? current.filter((item) => item.key !== key)
      : [...current, { key, name: target.name, preset: primary }]);
  }
  function setTargetPreset(key: string, preset: PresetSelection) {
    setSelected((current) => current.map((item) => item.key === key ? { ...item, preset } : item));
  }
  async function save() {
    let saved = false;
    if (entry.type === 'FISHING') {
      saved = await onSave({ enabled, maps: selected.map((item, executionOrder) => ({
        ...item.preset, categoryId: 'battle_map', mapCode: item.key, executionOrder,
      })) });
    } else if (entry.type === 'UNION') {
      saved = await onSave({ enabled, maps: selected.map((item, executionOrder) => ({
        ...item.preset, categoryId: 'union', mapCode: item.key, executionOrder,
      })) });
    } else {
      saved = await onSave({ enabled, targets: selected.map((item, executionOrder) => ({
        ...item.preset, raidId: item.key, displayName: item.name, executionOrder,
      })) });
    }
    if (saved) baselineRef.current = serializeSelectionState(enabled, selected);
    return saved;
  }

  function moveSelected(key: string, offset: -1 | 1) {
    setSelected((current) => {
      const from = current.findIndex((item) => item.key === key);
      const to = from + offset;
      if (from < 0 || to < 0 || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function reorderSelected(orderedKeys: string[]) {
    setSelected((current) => {
      if (orderedKeys.length !== current.length || new Set(orderedKeys).size !== current.length) return current;
      const byKey = new Map(current.map((item) => [item.key, item]));
      const next = orderedKeys.map((key) => byKey.get(key));
      return next.some((item) => item == null) ? current : next as SelectedTarget[];
    });
  }

  if (entry.type === 'UNION' || entry.type === 'RAID') {
    const isUnion = entry.type === 'UNION';
    const typeLabel = isUnion ? '유니온' : '레이드';
    const controlsDisabled = saving;
    return <View style={styles.screen}>
      <ScreenHeader
        backAccessibilityLabel={`${typeLabel} 자동화 뒤로`}
        onBack={requestBack}
        right={(
          <Switch
            accessibilityLabel={`${typeLabel} 자동화 사용`}
            disabled={controlsDisabled}
            onValueChange={setEnabled}
            value={enabled}
          />
        )}
        subtitle={description(entry.type)}
        title={`${typeLabel} 자동화`}
      />
      {mutationMessage ? <Text accessibilityLiveRegion="assertive" accessibilityRole="alert" style={styles.warning}>{mutationMessage}</Text> : null}
      <AutomationMapEditorTabs activeTab={activeTab} onChange={setActiveTab} selectedCount={selected.length} />
      {activeTab === 'CATALOG' ? (
        <ThemedTextInput
          accessibilityLabel={`${typeLabel} 맵 검색`}
          editable={!controlsDisabled}
          onChangeText={setQuery}
          placeholder={isUnion ? '추가할 유니온 맵 이름 또는 코드 검색' : '추가할 레이드 이름 검색'}
          value={query}
        />
      ) : null}
      <NestableScrollContainer contentContainerStyle={styles.unionContent} style={styles.scroller}>
        {activeTab === 'SELECTED' ? <>
          <Text style={styles.section}>선택한 맵 · 실행 순서</Text>
          {selected.length === 0 ? <Text style={styles.muted}>맵 추가 탭에서 실행할 맵을 추가해 주세요.</Text> : <AutomationMapOrderList
            data={selected}
            disabled={controlsDisabled}
            getId={(item) => item.key}
            getLabel={(item) => item.name}
            nested
            onDelete={(key) => setSelected((current) => current.filter((item) => item.key !== key))}
            onMove={moveSelected}
            onReorder={reorderSelected}
            renderContent={(item, { disabled }) => <>
              <Text ellipsizeMode="tail" numberOfLines={2} style={styles.mapName}>{item.name}</Text>
              <Text style={styles.mapMeta}>{isUnion ? '유니온 맵 · 공유 쿨다운마다 1회 전투' : '레이드 · 완료 후 다음 대상으로 순환'}</Text>
              <Pressable
                accessibilityLabel={`${item.name} 프리셋 선택 열기`}
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => setActivePresetKey(item.key)}
                style={[styles.choice, disabled && styles.disabled]}
              >
                <Text style={styles.choiceLabel}>프리셋</Text>
                <Text numberOfLines={1} style={styles.choiceText}>{formatAutomationPresetSelection(item.preset, presets)}</Text>
                <ChevronRight color={theme.colors.textMuted} size={16} />
              </Pressable>
            </>}
          />}
        </> : <>
          <Text style={styles.section}>맵 찾기</Text>
          {loading ? <View style={styles.loadingRow}><ActivityIndicator color={theme.colors.primary} /><Text style={styles.muted}>{typeLabel} 목록 불러오는 중</Text></View> : null}
          {error ? (
            <View style={styles.errorRow}>
              <Text accessibilityRole="alert" style={[styles.warning, styles.errorCopy]}>{error}</Text>
              <PrimaryButton
                accessibilityLabel="목록 다시 불러오기"
                disabled={loading || controlsDisabled}
                label="다시 시도"
                onPress={() => setCatalogReload((value) => value + 1)}
                size="compact"
                variant="secondary"
              />
            </View>
          ) : null}
          {!loading && !error && filteredCatalog.length === 0 ? <Text style={styles.muted}>검색 가능한 {typeLabel} 대상이 없습니다.</Text> : null}
          {filteredCatalog.map((target) => {
            const targetSelected = selected.some((item) => item.key === target.key);
            return isUnion && target.map ? <BattleMapCatalogMapRow
              key={target.key}
              disabled={controlsDisabled}
              map={target.map}
              onPress={() => toggle(target)}
              selected={targetSelected}
            /> : <Pressable
              key={target.key}
              accessibilityLabel={`${target.name} 레이드 ${targetSelected ? '선택 해제' : '선택'}`}
              accessibilityRole="button"
              accessibilityState={{ disabled: controlsDisabled, selected: targetSelected }}
              disabled={controlsDisabled}
              onPress={() => toggle(target)}
              style={[styles.catalogCard, targetSelected && styles.catalogCardSelected, controlsDisabled && styles.disabled]}
            >
              <Text numberOfLines={2} style={styles.mapName}>{target.name}</Text>
              {targetSelected ? <Text style={styles.selectedMeta}>선택한 레이드</Text> : null}
            </Pressable>;
          })}
        </>}
      </NestableScrollContainer>
      <BattleMapPresetPickerModal
        catalog={partyPresetCatalog.catalog}
        disabled={saving}
        mapName={activePresetName}
        onClose={() => setActivePresetKey(null)}
        onSelect={(presetId) => {
          const preset: PresetSelection = presetId == null
            ? { presetMode: 'PRIMARY', partyPresetId: null }
            : { presetMode: 'EXPLICIT', partyPresetId: presetId };
          if (activePresetKey != null) setTargetPreset(activePresetKey, preset);
          setActivePresetKey(null);
        }}
        selectedPresetId={activePreset?.partyPresetId ?? null}
        selectedPresetMode={activePreset?.presetMode ?? 'PRIMARY'}
        visible={activePreset != null}
      />
      <View style={styles.footer}>
        <PrimaryButton
          accessibilityLabel={`${typeLabel} 자동화 저장`}
          disabled={saving}
          icon={<Save color={theme.colors.primaryInk} size={17} />}
          label="저장"
          loading={saving}
          onPress={() => { void save(); }}
          style={styles.save}
          variant="primary"
        />
      </View>
    </View>;
  }

  return <View style={styles.screen}>
    <ScreenHeader
      backAccessibilityLabel="자동화 설정으로"
      onBack={requestBack}
      subtitle={description(entry.type)}
      title={`${AUTOMATION_TYPE_METADATA[entry.type].label} 자동화`}
    />
    <NestableScrollContainer contentContainerStyle={styles.unionContent} style={styles.scroller}>
    <View style={styles.card}>
      <Text style={styles.label}>자동화 사용</Text>
      <Switch
        accessibilityLabel="자동화 사용"
        disabled={saving}
        onValueChange={setEnabled}
        value={enabled}
      />
    </View>
    {mutationMessage ? <Text accessibilityRole="alert" style={styles.warning}>{mutationMessage}</Text> : null}
    <>
      <Text style={styles.section}>{entry.type === 'FISHING' ? '선택한 낚시 전투 맵' : '선택한 대상 · 위에서부터 순환'}</Text>
      {selected.length === 0 ? <Text style={styles.muted}>대상을 하나 이상 선택해 주세요.</Text> : selected.map((item, index) => <View key={item.key} style={styles.target}>
        <View style={styles.targetHeader}>
          <Text style={styles.targetName}>{index + 1}. {item.name}</Text>
          <Pressable
            accessibilityLabel={`${item.name} 제거`}
            accessibilityRole="button"
            accessibilityState={{ disabled: saving }}
            disabled={saving}
            onPress={() => setSelected((current) => current.filter((candidate) => candidate.key !== item.key))}
            style={({ pressed }) => [styles.removeButton, saving && styles.disabled, pressed && !saving && styles.pressed]}
          >
            <Trash2 color={theme.colors.danger} size={15} />
            <Text style={styles.removeButtonText}>제거</Text>
          </Pressable>
        </View>
        <PresetTrigger disabled={saving} name={item.name} value={item.preset} presets={presets} onPress={() => setActivePresetKey(item.key)} />
      </View>)}
      <Text style={styles.section}>{entry.type === 'FISHING' ? '관측된 낚시 전투 맵' : '선택 가능 목록'}</Text>
      {loading ? <ActivityIndicator color={theme.colors.primary} /> : null}
      {error ? (
        <View style={styles.errorRow}>
          <Text accessibilityRole="alert" style={[styles.warning, styles.errorCopy]}>{error}</Text>
          <PrimaryButton
            accessibilityLabel="목록 다시 불러오기"
            disabled={loading || saving}
            label="다시 시도"
            onPress={() => setCatalogReload((value) => value + 1)}
            size="compact"
            variant="secondary"
          />
        </View>
      ) : null}
      {catalog.map((target) => <Pressable key={target.key} accessibilityLabel={`${target.name} ${entry.type === 'RAID' ? '레이드 ' : ''}${selected.some((item) => item.key === target.key) ? '선택됨' : '추가'}`} accessibilityRole="checkbox" accessibilityState={{ checked: selected.some((item) => item.key === target.key), disabled: saving }} disabled={saving} onPress={() => toggle(target)} style={styles.catalogRow}>
        <Text style={styles.targetName}>{target.name}</Text><Text style={styles.state}>{selected.some((item) => item.key === target.key) ? '선택됨' : '추가'}</Text>
      </Pressable>)}
    </>
    <BattleMapPresetPickerModal
      catalog={partyPresetCatalog.catalog}
      disabled={saving}
      mapName={activePresetName}
      onClose={() => setActivePresetKey(null)}
      onSelect={(presetId) => {
        const preset: PresetSelection = presetId == null
          ? { presetMode: 'PRIMARY', partyPresetId: null }
          : { presetMode: 'EXPLICIT', partyPresetId: presetId };
        if (activePresetKey != null) setTargetPreset(activePresetKey, preset);
        setActivePresetKey(null);
      }}
      selectedPresetId={activePreset?.partyPresetId ?? null}
      selectedPresetMode={activePreset?.presetMode ?? 'PRIMARY'}
      visible={activePreset != null}
    />
    <PrimaryButton
      accessibilityLabel="자동화 저장"
      disabled={saving}
      icon={<Save color={theme.colors.primaryInk} size={17} />}
      label={saving ? '저장 중' : '저장'}
      loading={saving}
      onPress={() => { void save(); }}
      variant="primary"
    />
  </NestableScrollContainer></View>;
}

function PresetTrigger({ disabled, name, value, presets, onPress }: { disabled?: boolean; name: string; value: PresetSelection; presets: Parameters<typeof formatAutomationPresetSelection>[1]; onPress: () => void }) {
  return <Pressable accessibilityLabel={`${name} 프리셋 선택 열기`} accessibilityRole="button" accessibilityState={{ disabled }} accessibilityValue={{ text: formatAutomationPresetSelection(value, presets) }} disabled={disabled} onPress={onPress} style={[styles.presetTrigger, disabled && styles.disabled]}>
    <Text style={styles.presetTriggerText}>{formatAutomationPresetSelection(value, presets)}</Text>
  </Pressable>;
}
function description(type: TypedAutomationEntryResponse['type']) {
  if (type === 'FISHING') return '시작과 잡기를 반복하고 전투가 생기면 선택 프리셋으로 처리합니다.';
  if (type === 'UNION') return '공유 쿨다운이 끝날 때마다 선택 맵을 순서대로 한 번 전투합니다.';
  return '등록부터 시작·누적 전투·보상 후 확인까지 진행합니다. 대기 중에는 다른 자동화가 계속됩니다. 진행 중 대상을 해제하면 수동 레이드로 인계합니다.';
}
function isFishingBattleMap(map: BattleMapResponse): boolean {
  return map.groupName?.trim().startsWith('낚시') === true
    || map.name.trim().toLocaleLowerCase().startsWith('fishing-');
}
const styles = StyleSheet.create({
  screen: { flex: 1, gap: theme.spacing.sm, paddingHorizontal: theme.layout.screenPadding, paddingVertical: theme.spacing.sm },
  scroller: { flex: 1 },
  unionContent: { gap: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  card: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: theme.layout.cardPadding,
  },
  label: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
  },
  section: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  muted: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  warning: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  target: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderWidth: 1,
    borderRadius: theme.radius.md,
    gap: theme.spacing.xs,
    padding: theme.layout.cardPadding,
  },
  targetHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
    justifyContent: 'space-between',
  },
  removeButton: {
    alignItems: 'center',
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.sm,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    justifyContent: 'center',
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
    paddingHorizontal: theme.spacing.md,
  },
  removeButtonText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  errorRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
    justifyContent: 'space-between',
  },
  errorCopy: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.78 },
  targetName: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  mapName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  mapMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  catalogCard: {
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    gap: theme.spacing.hairline,
    minHeight: theme.control.input,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  catalogCardSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  selectedMeta: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  catalogRow: {
    alignItems: 'center',
    borderBottomColor: theme.colors.borderSubtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    minHeight: theme.control.input,
    paddingHorizontal: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  state: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  presetTrigger: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.sm,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  presetTriggerText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  choice: {
    alignItems: 'center',
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.xs,
    marginTop: theme.spacing.hairline,
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  choiceLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  choiceText: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  loadingRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm, minHeight: theme.control.touch },
  footer: { flexDirection: 'row', gap: theme.spacing.sm },
  save: { flex: 1 },
  disabled: { opacity: 0.45 },
});
