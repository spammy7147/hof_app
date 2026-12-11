import { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { AppModal } from "../../../components/AppModal";
import { useConfirmedAction } from "../../../components/useConfirmedAction";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { SectionCard } from "../../../components/SectionCard";
import type { CharacterStat, HofCharacterStatusEffect } from "../../../types/api";
import { theme } from "../../../styles/theme";
import { CHARACTER_PATTERN_THRESHOLDS, recommendPatternStats } from "../../../domain/characterStats";
import type { CharacterManagementHubResource } from "../../../domain/characterManagementHubModule";

const STAT_GUIDES: Array<[CharacterStat, string, string]> = [
  ["STR", "힘 기반 물리 공격력 증가", "HP 증가(상) · Real STR 10당 Handle 1 증가"],
  ["INT", "인트 기반 마법 공격력 증가", "HP 증가(하) · 패턴 요구 수치에 1:1 반영"],
  ["DEX", "덱스 기반 물리 공격력 증가", "HP 증가(하) · Real DEX 5당 Handle 1 증가 · 소환력 증가(하)"],
  ["SPD", "더 빠르게 행동", "패턴 요구 수치에 5:1 반영"],
  ["LUK", "럭 크리티컬·럭 회피에 영향", "소환력 증가(상)"],
];

export function CharacterStatusScreen({
  characterHub,
  helpOpen = false,
  onOpenHelp,
  onCloseHelp,
}: {
  characterHub: CharacterManagementHubResource;
  helpOpen?: boolean;
  onOpenHelp?: () => void;
  onCloseHelp?: () => void;
}) {
  const detail = characterHub.detail!;
  const allocateStats = characterHub.actions.allocateStats;
  const [targetOpen, setTargetOpen] = useState(false);
  const [targetPatterns, setTargetPatterns] = useState<number | null>(null);
  const [effectDetail, setEffectDetail] = useState<HofCharacterStatusEffect | null>(null);
  const [amounts, setAmounts] = useState<Partial<Record<CharacterStat, string>>>({});
  const { confirm, pending: allocating } = useConfirmedAction();
  const stats = detail.stats;
  const statRows: Array<[CharacterStat, number | null | undefined, number | null | undefined]> = [
    ["STR", stats.strReal, stats.strBonus],
    ["INT", stats.intReal, stats.intBonus],
    ["DEX", stats.dexReal, stats.dexBonus],
    ["SPD", stats.spdReal, stats.spdBonus],
    ["LUK", stats.lukReal, stats.lukBonus],
  ];
  const used = useMemo(
    () => Object.values(amounts).reduce((sum, value) => sum + (Number(value) || 0), 0),
    [amounts],
  );
  const canAllocate = allocateStats != null && used > 0 && used <= (stats.statusPoints ?? 0);
  const confirmAllocation = () => {
    if (!allocateStats || !canAllocate) return;
    const allocation: Partial<Record<CharacterStat, number>> = {};
    const summary = statRows.flatMap(([stat]) => {
      const points = Number(amounts[stat]) || 0;
      if (points === 0) return [];
      allocation[stat] = points;
      return [`${stat} +${points}`];
    });
    confirm({
      title: "스탯 배분",
      message: `${summary.join(", ")} (총 ${used}pt)를 배분할까요?`,
      label: "배분",
    }, async () => {
      await allocateStats(allocation);
      setAmounts({});
    });
  };
  const plans = CHARACTER_PATTERN_THRESHOLDS.map((_, index) =>
    recommendPatternStats(stats.intReal ?? 0, stats.spdReal ?? 0, stats.statusPoints ?? 0, index + 1),
  );
  const recommendations = plans.filter((value) => value != null);
  const recommendation = recommendations.find((value) => value.additionalPatterns === targetPatterns) ?? null;
  const displayEffects = useMemo(
    () => (detail.statusEffects ?? []).flatMap((effect) => {
      const valueText = effect.valueText.replace(/_{8,}/g, " ").replace(/\s+/g, " ").trim();
      if (!valueText || /^[|｜¦]+$/.test(valueText)) return [];
      return [{ ...effect, valueText }];
    }),
    [detail.statusEffects],
  );
  const expPercent = stats.expMaxed
    ? 100
    : Math.max(0, Math.min(100, ((stats.expCurrent ?? 0) / Math.max(1, stats.expMax ?? 1)) * 100));

  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <View style={styles.portrait}>
          {detail.imageUrl ? (
            <Image source={{ uri: detail.imageUrl }} resizeMode="contain" style={styles.portraitImage} />
          ) : (
            <Text style={styles.portraitFallback}>{detail.name.slice(0, 1)}</Text>
          )}
        </View>
        <View style={styles.heroBody}>
          <View style={styles.nameRow}>
            <View style={styles.heroBody}>
              <Text style={styles.characterName}>{detail.name}</Text>
              <Text style={styles.characterMeta}>Lv.{detail.level ?? "-"} · {detail.job}</Text>
            </View>
            <Pressable
              accessibilityLabel="스탯 도움말"
              accessibilityRole="button"
              onPress={onOpenHelp}
              style={({ pressed }) => [styles.helpButton, pressed && styles.pressed]}
            >
              <Text style={styles.helpButtonText}>?</Text>
            </Pressable>
          </View>
          <View style={styles.expHead}>
            <Text style={styles.caption}>EXP</Text>
            <Text style={styles.captionValue}>
              {stats.expMaxed ? "MAX" : `${formatNumber(stats.expCurrent)} / ${formatNumber(stats.expMax)}`}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${expPercent}%` }]} />
          </View>
          <Text style={styles.freshness}>{formatFreshness(detail.detailSyncedAt ?? null)}</Text>
        </View>
      </View>

      <View style={styles.vitals}>
        <Vital label="HP" base={stats.hpBase} bonus={stats.hpBonus} />
        <Vital label="SP" base={stats.spBase} bonus={stats.spBonus} />
      </View>

      <View style={styles.statStrip}>
        {statRows.map(([name, real, bonus]) => (
          <View key={name} style={styles.statSummary}>
            <Text style={styles.caption}>{name}</Text>
            <Text style={styles.statSummaryValue}>{real ?? "-"} + {bonus ?? 0}</Text>
          </View>
        ))}
      </View>

      {displayEffects.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>상태 효과</Text>
          <View style={styles.effects}>
            {displayEffects.map((effect, index) => (
              <Pressable
                key={`${effect.name}-${index}`}
                accessibilityRole={effect.description ? "button" : undefined}
                disabled={!effect.description}
                onPress={() => setEffectDetail(effect)}
                style={[styles.effect, effect.active === true && styles.effectActive, effect.active === false && styles.effectInactive]}
              >
                <Text style={[styles.effectText, effect.active === true && styles.effectTextActive]}>{effect.valueText}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {detail.faith ? (
        <SectionCard style={styles.faith}>
          <View style={styles.faithHead}>
            <Text style={styles.caption}>신앙 · {detail.faith.godName}</Text>
            <Text style={styles.faithValue}>{detail.faith.current.toLocaleString()} / {detail.faith.max.toLocaleString()}</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.min(100, (detail.faith.current / Math.max(1, detail.faith.max)) * 100)}%` }]} />
          </View>
        </SectionCard>
      ) : null}

      <SectionCard>
        <View style={styles.allocateHead}>
          <Text style={styles.sectionTitle}>스탯 배분</Text>
          <View style={styles.pointValue}>
            <Text style={styles.caption}>남은 STATUS POINT</Text>
            <Text style={styles.pointNumber}>{Math.max(0, (stats.statusPoints ?? 0) - used)}</Text>
          </View>
        </View>
        <View style={styles.allocateList}>
          {statRows.map(([name, real]) => {
            const added = Number(amounts[name]) || 0;
            return (
              <View key={name} style={styles.allocateRow}>
                <Text style={styles.allocateName}>{name}</Text>
                <Text style={styles.allocateValue}>{real ?? "-"}{added > 0 ? ` → ${(real ?? 0) + added}` : ""}</Text>
                <TextInput
                  accessibilityRole="spinbutton"
                  accessibilityLabel={`${name} 추가 포인트`}
                  keyboardType="number-pad"
                  editable={!allocating}
                  value={amounts[name] ?? ""}
                  onChangeText={(value) => setAmounts((current) => ({ ...current, [name]: value.replace(/\D/g, "") }))}
                  placeholder="0"
                  placeholderTextColor={theme.colors.textMuted}
                  style={styles.pointInput}
                />
              </View>
            );
          })}
        </View>
        <PrimaryButton
          disabled={!canAllocate}
          label={`스탯 올리기${used > 0 ? ` · ${used}pt` : ""}`}
          loading={allocating}
          onPress={confirmAllocation}
        />
      </SectionCard>

      <AppModal
        accessibilityLabel="스탯 역할"
        animationType="slide"
        cardStyle={styles.sheetCard}
        footer={
          <PrimaryButton
            accessibilityLabel="스탯 도움말 닫기"
            label="닫기"
            onPress={() => onCloseHelp?.()}
            size="compact"
            style={styles.fullWidthButton}
            variant="secondary"
          />
        }
        onClose={() => onCloseHelp?.()}
        presentation="sheet"
        subtitle="패턴 요구 수치는 Real INT와 Real SPD만 사용합니다."
        title="스탯 역할"
        visible={helpOpen}
      >
        <ScrollView showsVerticalScrollIndicator={false} style={styles.sheetScroll}>
          {STAT_GUIDES.map(([name, primary, secondary]) => (
            <View key={name} style={styles.guideRow}>
              <Text style={styles.guideName}>{name}</Text>
              <Text style={styles.guideText}>{primary}{"\n"}{secondary}</Text>
            </View>
          ))}
          <View style={styles.formula}>
            <Text style={styles.formulaLabel}>패턴 요구 수치</Text>
            <Text style={styles.formulaText}>Real INT + (Real SPD ÷ 5의 정수 몫)</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTargetOpen(true)}
            style={({ pressed }) => [styles.targetSelect, pressed && styles.pressed]}
          >
            <Text style={styles.targetLabel}>원하는 추가 패턴 수</Text>
            <View style={styles.targetValueRow}>
              <Text style={styles.targetValue}>기본 + {targetPatterns ?? "선택"}</Text>
              <Text style={styles.chevron}>⌄</Text>
            </View>
          </Pressable>
          <View style={styles.thresholds}>
            {CHARACTER_PATTERN_THRESHOLDS.map((threshold, index) => (
              <View key={threshold} style={[styles.threshold, targetPatterns != null && index < targetPatterns && styles.thresholdActive]}>
                <Text style={[styles.thresholdValue, targetPatterns != null && index < targetPatterns && styles.thresholdValueActive]}>
                  {threshold}
                </Text>
                <Text style={styles.thresholdLabel}>기본 +{index + 1}</Text>
              </View>
            ))}
          </View>
          {recommendation ? (
            <View style={styles.recommendation}>
              <View style={styles.recommendCells}>
                <RecommendCell label="Real INT" value={`+${recommendation.addInt}`} />
                <RecommendCell label="Real SPD" value={`+${recommendation.addSpd}`} />
              </View>
              <View style={styles.recommendSummary}>
                <Text style={styles.recommendText}>{recommendation.pointsUsed}pt 사용</Text>
                <Text style={styles.recommendRemaining}>{recommendation.pointsRemaining}pt 남음</Text>
              </View>
              <PrimaryButton
                label="배분에 반영"
                onPress={() => {
                  if (allocating) return;
                  setAmounts((current) => ({ ...current, INT: String(recommendation.addInt), SPD: String(recommendation.addSpd) }));
                  onCloseHelp?.();
                }}
                size="compact"
              />
            </View>
          ) : null}
        </ScrollView>
      </AppModal>

      <AppModal
        accessibilityLabel="원하는 추가 패턴 수"
        animationType="slide"
        cardStyle={styles.sheetCard}
        footer={
          <PrimaryButton
            accessibilityLabel="추가 패턴 수 선택 취소"
            label="취소"
            onPress={() => setTargetOpen(false)}
            size="compact"
            style={styles.fullWidthButton}
            variant="secondary"
          />
        }
        onClose={() => setTargetOpen(false)}
        presentation="sheet"
        title="원하는 추가 패턴 수"
        visible={targetOpen}
      >
        <ScrollView contentContainerStyle={styles.targetOptions} style={styles.targetScroll}>
          {CHARACTER_PATTERN_THRESHOLDS.map((_, index) => {
            const plan = plans[index];
            return (
              <Pressable
                key={index}
                accessibilityRole="button"
                disabled={!plan}
                onPress={() => { setTargetPatterns(index + 1); setTargetOpen(false); }}
                style={({ pressed }) => [
                  styles.targetOption,
                  !plan && styles.disabled,
                  pressed && Boolean(plan) && styles.pressed,
                ]}
              >
                <Text style={styles.targetOptionText}>기본 + {index + 1}</Text>
                <Text style={styles.targetOptionMeta}>{plan ? `INT +${plan.addInt} · SPD +${plan.addSpd}` : "선택할 수 없음"}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </AppModal>

      <AppModal
        accessibilityLabel={effectDetail?.valueText ?? "상태 효과"}
        animationType="slide"
        footer={
          <PrimaryButton
            label="닫기"
            onPress={() => setEffectDetail(null)}
            size="compact"
            style={styles.fullWidthButton}
            variant="secondary"
          />
        }
        onClose={() => setEffectDetail(null)}
        presentation="sheet"
        subtitle={effectDetail?.description ?? undefined}
        title={effectDetail?.valueText ?? ""}
        visible={effectDetail != null}
      >
        <View />
      </AppModal>
    </View>
  );
}

function Vital({ label, base, bonus }: { label: string; base?: number | null; bonus?: number | null }) {
  const total = base == null ? null : base + (bonus ?? 0);
  return (
    <View style={styles.vital}>
      <Text style={styles.caption}>{label}</Text>
      <Text style={styles.vitalTotal}>{total == null ? "-" : total.toLocaleString()}</Text>
      <Text style={styles.vitalBreakdown}>{base == null ? "" : `${formatNumber(base)} + ${formatNumber(bonus ?? 0)}`}</Text>
    </View>
  );
}

function RecommendCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.recommendCell}>
      <Text style={styles.caption}>{label}</Text>
      <Text style={styles.recommendCellValue}>{value}</Text>
    </View>
  );
}

function formatNumber(value: number | null | undefined) {
  return value == null ? "-" : value.toLocaleString();
}

function formatFreshness(value: string | null) {
  if (!value) return "동기화 필요";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  return minutes < 1 ? "방금 동기화" : `${minutes}분 전 동기화`;
}

const styles = StyleSheet.create({
  screen: {
    gap: theme.layout.sectionGap,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.md,
  },
  hero: { flexDirection: "row", gap: theme.spacing.md },
  portrait: {
    width: 72,
    height: 72,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: theme.colors.surfaceAlt,
  },
  portraitImage: { width: 68, height: 68 },
  portraitFallback: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    lineHeight: theme.lineHeight.title,
    fontWeight: theme.fontWeight.bold,
  },
  heroBody: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.xs },
  characterName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.bold,
  },
  characterMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  helpButton: {
    width: theme.control.touch,
    height: theme.control.touch,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    backgroundColor: theme.colors.surfaceAlt,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  helpButtonText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.bold,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  expHead: { flexDirection: "row", justifyContent: "space-between", marginTop: theme.spacing.xs },
  caption: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  captionValue: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
  },
  progressTrack: {
    marginTop: theme.spacing.hairline,
    borderRadius: theme.radius.pill,
    overflow: "hidden",
    backgroundColor: theme.colors.surfaceAlt,
  },
  progressFill: { height: 5, backgroundColor: theme.colors.primary },
  freshness: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.xs,
    textAlign: "right",
  },
  vitals: { flexDirection: "row", gap: theme.layout.rowGap },
  vital: {
    flex: 1,
    padding: theme.layout.cardPadding,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  vitalTotal: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.bold,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  vitalBreakdown: {
    color: theme.colors.info,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  statStrip: { flexDirection: "row", gap: theme.layout.rowGap },
  statSummary: {
    flex: 1,
    alignItems: "center",
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  statSummaryValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  section: { gap: theme.spacing.xs },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  effects: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs },
  effect: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  effectActive: { backgroundColor: theme.colors.successSoft },
  effectInactive: { opacity: 0.6 },
  effectText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  effectTextActive: { color: theme.colors.success },
  faith: { gap: theme.spacing.xs },
  faithHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  faithValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  allocateHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  pointValue: { alignItems: "flex-end" },
  pointNumber: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.bold,
    fontVariant: ["tabular-nums"],
  },
  allocateList: { gap: theme.spacing.xs },
  allocateRow: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
  allocateName: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    width: 42,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
  },
  allocateValue: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
  },
  pointInput: {
    flexBasis: 92,
    flexShrink: 1,
    minWidth: theme.control.touchTarget,
    minHeight: theme.control.input,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    paddingVertical: 0,
    textAlign: "center",
    textAlignVertical: "center",
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  disabled: { opacity: 0.4 },
  sheetCard: { maxHeight: "86%" },
  sheetScroll: { flexShrink: 1, maxHeight: 440 },
  targetScroll: { flexShrink: 1, maxHeight: 360 },
  targetOptions: { gap: theme.layout.rowGap },
  guideRow: {
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.borderSubtle,
  },
  guideName: {
    color: theme.colors.info,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  guideText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    marginTop: theme.spacing.hairline,
  },
  formula: {
    gap: theme.spacing.hairline,
    marginTop: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.header,
  },
  formulaLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  formulaText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.semibold,
    lineHeight: theme.lineHeight.section,
  },
  targetSelect: {
    marginTop: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  targetLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  targetValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: theme.spacing.hairline,
  },
  targetValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  chevron: { color: theme.colors.textMuted, fontSize: theme.fontSize.section },
  thresholds: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing.xs,
    marginTop: theme.spacing.xs,
  },
  threshold: {
    width: "18%",
    flexGrow: 1,
    alignItems: "center",
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  thresholdActive: {
    backgroundColor: theme.colors.primarySoft,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
  },
  thresholdValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  thresholdValueActive: { color: theme.colors.primary },
  thresholdLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.regular,
    marginTop: theme.spacing.hairline,
  },
  recommendation: {
    gap: theme.spacing.xs,
    marginTop: theme.spacing.sm,
    padding: theme.layout.cardPadding,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primarySoft,
  },
  recommendCells: { flexDirection: "row", gap: theme.spacing.xs },
  recommendCell: {
    flex: 1,
    padding: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  recommendCellValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.bold,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  recommendSummary: { flexDirection: "row", justifyContent: "space-between" },
  recommendText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
  },
  recommendRemaining: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  fullWidthButton: { flex: 1 },
  targetOption: {
    minHeight: theme.control.input,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    minWidth: theme.control.touch,
  },
  targetOptionText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  targetOptionMeta: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
  },
});
