import { CompactSwitch as Switch } from '../../../components/CompactSwitch';
import { useAutomationEditorBack } from '../useAutomationEditorBack';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, Save, Trash2 } from 'lucide-react-native';

import { ThemedTextInput } from '../../../components/FormField';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';
import { buildHomeQuestAutomationRequest } from '../../../domain/typedAutomation';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import { AppAlert } from '../../../platform/AppAlert';
import { useRovingWebFocus } from '../../../platform/webAccessibility';
import { theme } from '../../../styles/theme';
import type { HomeQuestResponse, HomeResponse, TypedAutomationEntryResponse, UpdateHomeQuestAutomationRequest } from '../../../types/api';

type Props = {
  entry: TypedAutomationEntryResponse;
  saving: boolean;
  mutationMessage: string | null;
  loadHome: () => Promise<HomeResponse>;
  onBack: () => void;
  onDelete: () => Promise<boolean>;
  onSave: (request: UpdateHomeQuestAutomationRequest) => Promise<boolean>;
};

const STATE_LABEL: Record<HomeQuestResponse['state'], string> = {
  AVAILABLE: '수락 가능', ACTIVE: '진행 중', CLAIMABLE: '완료 가능', COMPLETED: '완료', WAITING: '대기 중',
};

const TABS: readonly { state: HomeQuestResponse['state']; label: string; empty: string }[] = [
  { state: 'ACTIVE', label: '진행 중', empty: '진행 중인 자택 퀘스트가 없습니다.' },
  { state: 'CLAIMABLE', label: '완료 가능', empty: '완료 가능한 자택 퀘스트가 없습니다.' },
  { state: 'AVAILABLE', label: '수락 가능', empty: '수락 가능한 자택 퀘스트가 없습니다.' },
  { state: 'WAITING', label: '대기 중', empty: '대기 중인 자택 퀘스트가 없습니다.' },
  { state: 'COMPLETED', label: '완료', empty: '완료한 자택 퀘스트가 없습니다.' },
];

export function HomeQuestAutomationEditor({ entry, saving, mutationMessage, loadHome, onBack, onDelete, onSave }: Props) {
  useAutomationEditorBack(onBack, saving);
  const mountedRef = useRef(true);
  const [enabled, setEnabled] = useState(entry.enabled);
  const [quests, setQuests] = useState<HomeQuestResponse[]>([]);
  const [selected, setSelected] = useState(() => new Set((entry.homeQuests ?? []).filter((quest) => quest.enabled).map((quest) => quest.questId)));
  const [tab, setTab] = useState<HomeQuestResponse['state']>('ACTIVE');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isWeb = Platform.OS === 'web';
  const selectedTabIndex = Math.max(0, TABS.findIndex(({ state }) => state === tab));
  const tabKeyboard = useRovingWebFocus(selectedTabIndex, (index) => setTab(TABS[index].state));

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadHome().then((response) => {
      if (!cancelled) { setQuests(response.quests); setError(null); }
    }).catch((cause: unknown) => {
      if (!cancelled) setError(toUserFacingErrorMessage(cause));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [loadHome]);

  const storedById = useMemo(() => new Map((entry.homeQuests ?? []).map((quest) => [quest.questId, quest])), [entry.homeQuests]);
  const allQuests = useMemo(() => {
    const liveIds = new Set(quests.map((quest) => quest.id));
    return [
      ...quests,
      ...(entry.homeQuests ?? []).filter((quest) => !liveIds.has(quest.questId)).map((quest) => ({
        id: quest.questId, name: quest.questName, state: 'WAITING' as const, mission: null, reward: null, details: [], actionId: null,
      })),
    ];
  }, [entry.homeQuests, quests]);
  const visibleQuests = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return allQuests.filter((quest) => quest.state === tab
      && `${quest.name} ${quest.mission ?? ''} ${quest.reward ?? ''}`.toLocaleLowerCase().includes(normalizedQuery));
  }, [allQuests, query, tab]);
  const activeTab = TABS.find(({ state }) => state === tab)!;

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function save() {
    const configured = allQuests.filter((quest) => selected.has(quest.id)).map((quest, sourceOrder) => ({
      questId: quest.id,
      questName: quest.name || storedById.get(quest.id)?.questName || quest.id,
      enabled: true,
      sourceOrder,
    }));
    await onSave(buildHomeQuestAutomationRequest(enabled, configured));
  }

  function confirmDelete() {
    if (saving) return;
    AppAlert.alert(
      '자택 관리 자동화를 삭제할까요?',
      '저장한 자택 퀘스트 자동화 설정도 함께 삭제됩니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => {
            void onDelete().then((deleted) => {
              if (deleted && mountedRef.current) onBack();
            });
          },
        },
      ],
    );
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader
        backAccessibilityLabel="자동화 설정으로"
        onBack={() => { if (!saving) onBack(); }}
        subtitle="수락·완료 가능한 자택 퀘스트를 화면 순서대로 처리합니다."
        title="자택 관리 자동화"
      />
      <View style={styles.enabledRow}>
        <Text style={styles.enabledLabel}>자동화 사용</Text>
        <Switch
          accessibilityLabel="자택 관리 자동화 사용"
          disabled={saving}
          onValueChange={setEnabled}
          value={enabled}
        />
      </View>
      <ScrollView
        contentContainerStyle={styles.tabsContent}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
      >
        <View
          {...tabKeyboard.groupProps}
          accessibilityLabel="자택 퀘스트 상태 분류"
          accessibilityRole="tablist"
          style={styles.tabs}
        >
          {TABS.map(({ state, label }, index) => {
            const count = allQuests.filter((quest) => quest.state === state).length;
            const active = tab === state;
            return (
              <Pressable
                {...tabKeyboard.itemProps(index, 'tab')}
                key={state}
                accessibilityLabel={`${label} ${count}개 탭`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                aria-selected={isWeb ? active : undefined}
                onPress={() => setTab(state)}
                style={[styles.tab, active && styles.tabActive]}
              >
                <Text numberOfLines={1} style={[styles.tabText, active && styles.tabTextActive]}>{label} {count}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <ThemedTextInput
        accessibilityLabel="자택 퀘스트 검색"
        onChangeText={setQuery}
        placeholder="작업명·조건·보상 검색"
        value={query}
      />
      {mutationMessage || error ? <Text accessibilityLiveRegion="polite" style={styles.message}>{mutationMessage ?? error}</Text> : null}
      {loading ? <ActivityIndicator color={theme.colors.primary} style={styles.loading} /> : (
        <FlatList
          contentContainerStyle={styles.list}
          data={visibleQuests}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(quest) => quest.id}
          ListEmptyComponent={<Text style={styles.empty}>{activeTab.empty}</Text>}
          renderItem={({ item }) => {
            const active = selected.has(item.id);
            return (
              <Pressable
                accessibilityLabel={`${item.name}, ${STATE_LABEL[item.state]}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                onPress={() => toggle(item.id)}
                style={[styles.card, active && styles.cardSelected]}
              >
                <View style={styles.cardTitleRow}>
                  <Text style={styles.cardTitle}>{item.name}</Text>
                  {active ? <Check color={theme.colors.primary} size={18} /> : null}
                </View>
                <Text style={styles.state}>{STATE_LABEL[item.state]}</Text>
                {item.mission ? <Text style={styles.detail}>조건 · {item.mission}</Text> : null}
                {item.reward ? <Text style={styles.reward}>보상 · {item.reward}</Text> : null}
              </Pressable>
            );
          }}
        />
      )}
      <View style={styles.actions}>
        <PrimaryButton
          accessibilityLabel="자택 관리 자동화 삭제"
          disabled={saving}
          icon={<Trash2 color={theme.colors.danger} size={17} />}
          label="삭제"
          onPress={confirmDelete}
          variant="danger"
        />
        <PrimaryButton
          accessibilityLabel="자택 관리 자동화 저장"
          disabled={saving || loading}
          icon={<Save color={theme.colors.primaryInk} size={17} />}
          label="저장"
          loading={saving}
          onPress={() => { void save(); }}
          style={styles.saveButton}
          variant="primary"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: theme.colors.background,
    flex: 1,
    gap: theme.spacing.sm,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.sm,
  },
  enabledRow: {
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: theme.layout.cardPadding,
  },
  enabledLabel: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  tabsScroll: { flexGrow: 0 },
  tabsContent: { flexGrow: 1 },
  tabs: { flexDirection: 'row', gap: theme.spacing.xs },
  tab: {
    alignItems: 'center',
    borderBottomColor: theme.colors.borderSubtle,
    borderBottomWidth: 2,
    justifyContent: 'center',
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
    paddingHorizontal: theme.spacing.lg,
  },
  tabActive: { borderBottomColor: theme.colors.primary },
  tabText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  tabTextActive: { color: theme.colors.primary, fontWeight: theme.fontWeight.semibold },
  message: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  loading: { flex: 1 },
  list: { gap: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  empty: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    color: theme.colors.textMuted,
    padding: theme.spacing.xl,
    textAlign: 'center',
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    padding: theme.layout.cardPadding,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    gap: theme.spacing.xs,
  },
  cardSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  cardTitleRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm },
  cardTitle: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  state: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  detail: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  reward: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  actions: {
    borderTopColor: theme.colors.borderSubtle,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: theme.spacing.sm,
    paddingBottom: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
  },
  saveButton: { flex: 1 },
});
