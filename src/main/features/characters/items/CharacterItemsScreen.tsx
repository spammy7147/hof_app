import { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ThemedTextInput } from "../../../components/FormField";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { ScreenHeader } from "../../../components/ScreenHeader";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { AppAlert as Alert } from "../../../platform/AppAlert";
import type { HofCharacterDetail } from "../../../types/api";
import { theme } from "../../../styles/theme";
import type { CharacterManagementHubResource } from "../../../domain/characterManagementHubModule";

export function CharacterItemsScreen({
  characterHub,
  onBack,
}: {
  characterHub: CharacterManagementHubResource;
  onBack: () => void;
}) {
  const detail = characterHub.detail!;
  const useItem = characterHub.actions.useItem;
  const [tab, setTab] = useState<"growth" | "other">("growth");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [lastUse, setLastUse] = useState<{
    value: string;
    name: string;
    before: number | null;
    observation: HofCharacterDetail["equipmentCandidates"];
  } | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const allItems = useMemo(
    () => (detail.equipmentCandidates ?? []).filter((item) =>
      ["resetitem", "characteritem"].includes(item.typeCode)),
    [detail.equipmentCandidates],
  );
  const items = useMemo(
    () => allItems.filter((item) => {
      const matchesTab = query.trim()
        ? true
        : tab === "growth"
          ? item.typeCode === "resetitem"
          : item.typeCode === "characteritem";
      return matchesTab && `${item.name} ${item.description}`
        .toLowerCase()
        .includes(query.toLowerCase());
    }),
    [allItems, query, tab],
  );
  const chosen = items.find((item) => item.value === selected);
  useEffect(() => {
    if (!lastUse || detail.equipmentCandidates === lastUse.observation) return;
    const after = allItems.find((item) => item.value === lastUse.value)?.quantity ?? 0;
    setOutcome(
      lastUse.before == null
        ? `${lastUse.name} 사용 후 캐릭터 정보를 갱신했습니다.`
        : `${lastUse.name} 수량 ${lastUse.before} → ${after}`,
    );
    setLastUse(null);
    setSelected(null);
  }, [allItems, detail.equipmentCandidates, lastUse]);
  return (
    <View style={styles.screen}>
      <ScreenHeader
        backAccessibilityLabel="관리로 돌아가기"
        onBack={onBack}
        style={styles.header}
        title="아이템 사용"
      />
      <View style={styles.content}>
        <SegmentedControl
          itemRole="tab"
          onChange={(next) => {
            setTab(next);
            setSelected(null);
          }}
          options={[
            { value: "growth", label: "성장·초기화" },
            { value: "other", label: "기타 아이템" },
          ]}
          value={tab}
        />
        <ThemedTextInput
          accessibilityLabel="아이템 검색"
          onChangeText={setQuery}
          placeholder="이름·효과 검색"
          value={query}
        />
        <FlatList
          accessibilityLabel="사용 가능한 아이템"
          contentContainerStyle={styles.listContent}
          data={items}
          extraData={selected}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(item, index) => `${item.value}-${index}`}
          ListHeaderComponent={query.trim() ? (
            <Text style={styles.searchSummary}>성장·초기화와 기타 아이템을 함께 검색합니다.</Text>
          ) : null}
          ListFooterComponent={outcome ? <Text style={styles.outcome}>{outcome}</Text> : null}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSelected(item.value)}
              style={({ pressed }) => [
                styles.item,
                selected === item.value && styles.selected,
                pressed && styles.pressed,
              ]}
            >
              {item.iconUrl ? (
                <Image source={{ uri: item.iconUrl }} style={styles.icon} />
              ) : (
                <View style={styles.fallbackIcon}>
                  <Text style={styles.fallbackText}>{item.name.slice(0, 1)}</Text>
                </View>
              )}
              <View style={styles.body}>
                <View style={styles.itemTitleRow}>
                  <Text style={[styles.name, selected === item.value && styles.selectedName]}>
                    {item.name}
                  </Text>
                  {item.quantity != null ? <Text style={styles.quantity}>x{item.quantity}</Text> : null}
                </View>
                {query.trim() ? (
                  <Text style={styles.category}>
                    {itemCategoryLabel(item.typeCode)}
                  </Text>
                ) : null}
                <Text style={styles.description}>{item.description}</Text>
              </View>
            </Pressable>
          )}
          style={styles.list}
        />
        {chosen ? (
          <View style={styles.bottom}>
            <View style={styles.body}>
              <Text style={styles.name}>{chosen.name}</Text>
              <Text style={styles.description}>
                {detail.name}에게 사용합니다.
              </Text>
            </View>
            <PrimaryButton
              label="사용"
              onPress={() => Alert.alert(
                "아이템 사용",
                `${detail.name}에게 ${chosen.name}${chosen.quantity != null ? ` x${chosen.quantity}` : ""}을(를) 사용하시겠습니까?\n${chosen.description}`,
                [
                  { text: "취소", style: "cancel" },
                  {
                    text: "사용",
                    onPress: () => {
                      setOutcome(null);
                      const pendingUse = {
                        value: chosen.value,
                        name: chosen.name,
                        before: chosen.quantity ?? null,
                        observation: detail.equipmentCandidates,
                      };
                      const use = useItem?.(chosen.value);
                      if (!use) return;
                      void use.then(
                        () => setLastUse(pendingUse),
                        () => undefined,
                      );
                    },
                  },
                ],
              )}
              size="compact"
              style={styles.use}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function itemCategoryLabel(typeCode: string): string {
  if (typeCode === "resetitem") return "성장·초기화";
  return "기타 아이템";
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.header,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  content: {
    flex: 1,
    gap: theme.spacing.md,
    padding: theme.layout.screenPadding,
  },
  list: { flex: 1 },
  listContent: { gap: theme.layout.rowGap },
  searchSummary: {
    fontSize: theme.fontSize.caption,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    paddingVertical: theme.spacing.hairline,
  },
  item: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    gap: theme.spacing.sm,
    padding: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    minWidth: theme.control.touch,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  selected: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  icon: { width: 44, height: 44 },
  fallbackIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceAlt,
  },
  fallbackText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.textMuted,
    fontWeight: theme.fontWeight.semibold,
  },
  body: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  itemTitleRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
  name: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
  },
  selectedName: { color: theme.colors.primary },
  quantity: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  category: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  description: {
    fontSize: theme.fontSize.caption,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  outcome: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
    color: theme.colors.success,
    backgroundColor: theme.colors.successSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    padding: theme.layout.cardPadding,
    borderRadius: theme.radius.md,
  },
  use: {
    minWidth: 90,
  },
});
