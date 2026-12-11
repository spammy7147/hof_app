import { Check } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { FixedBottomAction } from "../../../components/FixedBottomAction";
import { ThemedTextInput } from "../../../components/FormField";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { useConfirmedAction } from "../../../components/useConfirmedAction";
import { SegmentedControl } from "../../../components/SegmentedControl";
import type { HofCharacterSkill } from "../../../types/api";
import { theme } from "../../../styles/theme";
import type { CharacterManagementHubResource } from "../../../domain/characterManagementHubModule";

export function CharacterSkillsScreen({
  characterHub,
}: {
  characterHub: CharacterManagementHubResource;
}) {
  const detail = characterHub.detail!;
  const learnSkill = characterHub.actions.learnSkill;
  const [mode, setMode] = useState<"owned" | "learn">("owned");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<HofCharacterSkill | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const { confirm, pending: learning } = useConfirmedAction();
  const skills = mode === "owned" ? detail.learnedSkills : detail.learnableSkills;
  const categories = useMemo(
    () => Array.from(new Set(skills.map((skill) => skill.category || "기타"))),
    [skills],
  );
  const visible = useMemo(
    () => skills.filter((skill) =>
      (!category || (skill.category || "기타") === category) &&
      `${skill.name} ${skill.targetText} ${skill.scopeText} ${skill.spCost} ${skill.multiplierText} ${skill.description} ${skill.category}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ),
    [category, query, skills],
  );
  const groups = useMemo(() => {
    const values = new Map<string, HofCharacterSkill[]>();
    for (const skill of visible) {
      const key = skill.category || "기타";
      values.set(key, [...(values.get(key) ?? []), skill]);
    }
    return Array.from(values.entries());
  }, [visible]);

  const changeMode = (next: "owned" | "learn") => {
    setMode(next);
    setSelected(null);
    setCategory(null);
    setQuery("");
  };

  const selectedSkill = mode === "learn" ? skills.find((skill) => skill.value === selected?.value) : undefined;
  const cost = selectedSkill?.spCost;
  const points = detail.stats.skillPoints;
  const insufficientPoints = points != null && (points <= 0 || (cost != null && cost > points));

  function confirmLearnSkill() {
    if (!learnSkill || !selectedSkill || insufficientPoints || learning) return;
    confirm({
      title: "스킬 배우기",
      message: cost == null
        ? selectedSkill.name + " 스킬에 포인트를 투자할까요?"
        : selectedSkill.name + " 스킬에 포인트 " + cost + "점을 투자할까요?",
      label: "배우기",
    }, () => learnSkill(selectedSkill.value));
  }

  return (
    <View style={styles.screen}>
      <SegmentedControl
        containerRole="tablist"
        itemRole="tab"
        onChange={changeMode}
        options={[
          { value: "owned", label: "보유 스킬" },
          { value: "learn", label: "배우기" },
        ]}
        value={mode}
      />

      <View style={styles.pointsRow}>
        <Text style={styles.pointsLabel}>남은 Skill Point</Text>
        <Text style={styles.points}>{detail.stats.skillPoints ?? "-"}</Text>
      </View>

      <ThemedTextInput
        accessibilityLabel="스킬 검색"
        onChangeText={setQuery}
        placeholder="이름·대상·효과 검색"
        value={query}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}
      >
        <Filter label="전체" active={category == null} onPress={() => { setCategory(null); setSelected(null); }} />
        {categories.map((value) => (
          <Filter
            key={value}
            label={value}
            active={category === value}
            onPress={() => { setCategory(value); setSelected(null); }}
          />
        ))}
      </ScrollView>

      <View style={styles.groups}>
        {groups.map(([group, groupSkills]) => (
          <View key={group} style={styles.group}>
            <View style={styles.groupHead}>
              <Text style={styles.groupTitle}>{group}</Text>
              <Text style={styles.groupCount}>{groupSkills.length}</Text>
            </View>
            <View style={styles.groupList}>
              {groupSkills.map((skill, index) => (
                <SkillRow
                  key={`${skill.value}-${skill.name}-${index}`}
                  skill={skill}
                  selected={selectedSkill === skill}
                  selectable={mode === "learn" && !learning}
                  onPress={() => mode === "learn" && setSelected(skill)}
                />
              ))}
            </View>
          </View>
        ))}
        {groups.length === 0 && <Text style={styles.empty}>표시할 스킬이 없습니다.</Text>}
      </View>

      {selectedSkill ? (
        <FixedBottomAction>
          <View style={styles.learnBar}>
            <View style={styles.learnSummary}>
              <Text style={styles.learnLabel}>선택한 스킬</Text>
              <Text style={styles.learnName}>{selectedSkill.name}</Text>
              {cost != null ? <Text style={styles.learnCost}>필요 Skill Point {cost}</Text> : null}
              {insufficientPoints ? <Text style={styles.insufficientPoints}>Skill Point 부족</Text> : null}
            </View>
            <PrimaryButton
              label="배우기"
              disabled={!learnSkill || insufficientPoints}
              loading={learning}
              onPress={confirmLearnSkill}
              size="compact"
              style={styles.learn}
            />
          </View>
        </FixedBottomAction>
      ) : null}
    </View>
  );
}

function Filter({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filter,
        active && styles.filterActive,
        pressed && !active && styles.pressed,
      ]}
    >
      {active ? <Check aria-hidden color={theme.colors.primary} size={14} /> : null}
      <Text style={[styles.filterText, active && styles.filterTextActive]}>{label}</Text>
    </Pressable>
  );
}

function cleanSkillText(value: string): string {
  return value.replace(/\binvalid\b/gi, "").replace(/\s+/g, " ").trim();
}

function SkillRow({
  skill,
  selected,
  selectable,
  onPress,
}: {
  skill: HofCharacterSkill;
  selected: boolean;
  selectable: boolean;
  onPress: () => void;
}) {
  const metadata = [skill.targetText, skill.scopeText, skill.multiplierText]
    .flatMap((value) => (value ?? "").split("·"))
    .map((value) => cleanSkillText(value))
    .filter(Boolean);
  const spToken = /^\d+\s*sp$/i;
  const fallbackCost = metadata.find((part) => spToken.test(part));
  const cost = skill.spCost ?? (fallbackCost == null ? null : Number.parseInt(fallbackCost, 10));
  const judgement = [
    ...new Set(metadata.filter((part) => !spToken.test(part))),
    cost == null ? null : cost + " SP",
  ].filter(Boolean).join(" · ");
  const description = cleanSkillText((skill.description ?? "").replace(/항상\s*적용[.·\s]*/gi, ""));
  return (
    <Pressable
      accessibilityRole={selectable ? "button" : undefined}
      accessibilityState={selectable ? { selected } : undefined}
      disabled={!selectable}
      onPress={onPress}
      style={({ pressed }) => [
        styles.skill,
        selected && styles.selected,
        pressed && selectable && styles.pressed,
      ]}
    >
      {skill.iconUrl ? (
        <Image source={{ uri: skill.iconUrl }} style={styles.icon} resizeMode="contain" />
      ) : (
        <View style={styles.icon} />
      )}
      <View style={styles.body}>
        <Text style={[styles.name, selected && styles.selectedName]}>{skill.name}</Text>
        {judgement ? <Text style={styles.judgement}>{judgement}</Text> : null}
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
      {selected ? <Check aria-hidden color={theme.colors.primary} size={16} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    gap: theme.spacing.md,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.md,
  },
  pointsRow: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  pointsLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  points: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.bold,
    fontVariant: ["tabular-nums"],
  },
  filters: { gap: theme.spacing.xs },
  filter: {
    flexDirection: "row",
    gap: theme.spacing.xs,
    minHeight: theme.control.touch,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    minWidth: theme.control.touch,
  },
  filterActive: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  filterText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  filterTextActive: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  groups: { gap: theme.layout.sectionGap },
  group: { gap: theme.spacing.xs },
  groupHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.xs,
  },
  groupTitle: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  groupCount: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
  },
  groupList: { gap: theme.spacing.xs },
  skill: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: "transparent",
    minWidth: theme.control.touch,
  },
  selected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  icon: {
    width: 30,
    height: 30,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceAlt,
  },
  body: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  name: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.semibold,
    lineHeight: theme.lineHeight.body,
  },
  selectedName: { color: theme.colors.primary },
  judgement: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
    lineHeight: theme.lineHeight.caption,
  },
  description: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    fontWeight: theme.fontWeight.regular,
    lineHeight: theme.lineHeight.caption,
  },
  empty: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    color: theme.colors.textMuted,
    paddingVertical: theme.spacing.lg,
    textAlign: "center",
  },
  learnBar: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    padding: theme.layout.cardPadding,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  learnSummary: { flex: 1, minWidth: 0 },
  learnLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  learnName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    marginTop: theme.spacing.hairline,
  },
  learnCost: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  insufficientPoints: { color: theme.colors.danger, fontSize: theme.fontSize.caption },
  learn: { minWidth: 88 },
});
