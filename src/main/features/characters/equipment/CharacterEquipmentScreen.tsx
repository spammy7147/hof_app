import { Check } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { AppModal } from "../../../components/AppModal";
import { ThemedTextInput } from "../../../components/FormField";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { useConfirmedAction } from "../../../components/useConfirmedAction";
import { ScreenHeader } from "../../../components/ScreenHeader";
import type { HofCharacterEquipmentCandidate } from "../../../types/api";
import { theme } from "../../../styles/theme";
import type { CharacterManagementHubResource } from "../../../domain/characterManagementHubModule";

export function CharacterEquipmentScreen({
  characterHub,
}: {
  characterHub: CharacterManagementHubResource;
}) {
  const detail = characterHub.detail!;
  const actions = characterHub.actions;
  const { confirm, pending: removingEquipment } = useConfirmedAction();
  const confirmRemoveEquipment = () => {
    const removeAllEquipment = actions.removeAllEquipment;
    if (!removeAllEquipment) return;
    confirm({
      title: "전체 장비 해제",
      message: "현재 착용 중인 모든 장비를 해제할까요?",
      label: "전체 해제",
      destructive: true,
    }, removeAllEquipment);
  };
  const [part, setPart] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<HofCharacterEquipmentCandidate | null>(
    null,
  );
  const listRef = useRef<FlatList<HofCharacterEquipmentCandidate>>(null);
  const scrollOffset = useRef(0);
  const candidateType = part === "shield" ? "armor" : part;
  const candidates = useMemo(
    () =>
      (detail.equipmentCandidates ?? []).filter(
        (item) =>
          (!candidateType || item.typeCode === candidateType) &&
          `${item.name} ${item.description}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [candidateType, detail.equipmentCandidates, query],
  );
  return (
    <View style={styles.screen}>
      <View style={styles.stats}>
        <Stat label="Atk" value={detail.stats.atk} />
        <Stat label="Matk" value={detail.stats.matk} />
        <Stat
          label="Handle"
          value={`${detail.stats.handleUsed ?? "-"} / ${detail.stats.handleMax ?? "-"}`}
        />
        <Stat
          label="Def"
          value={`${detail.stats.defBase ?? "-"} + ${detail.stats.defBonus ?? 0}`}
        />
        <Stat
          label="Mdef"
          value={`${detail.stats.mdefBase ?? "-"} + ${detail.stats.mdefBonus ?? 0}`}
        />
        <Stat
          label="Cost"
          value={`${detail.stats.costUsed ?? "-"} / ${detail.stats.costMax ?? "-"}`}
        />
      </View>
      <View style={styles.presetBox}>
        <View style={styles.presetGrid}>
          <PresetCard slotNumber={1} actions={actions} />
          <PresetCard slotNumber={2} actions={actions} />
        </View>
        <PrimaryButton
          label="전체 해제"
          accessibilityLabel="전체 장비 해제"
          disabled={!actions.removeAllEquipment}
          loading={removingEquipment}
          onPress={confirmRemoveEquipment}
          size="compact"
          variant="danger"
        />
      </View>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>현재 장비</Text>
        <Text style={styles.sectionHint}>카드를 눌러 변경</Text>
      </View>
      <View style={styles.list}>
        {detail.equipment.map((item) => {
          const partLabel = item.part || item.slot;
          return (
            <Pressable
              key={item.slot}
              accessibilityRole="button"
              accessibilityLabel={`${partLabel} 장비 변경`}
              onPress={() => {
                setPart(item.slot);
                setChosen(null);
              }}
              style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
            >
              <View style={styles.icon}>
                {item.iconUrl ? (
                  <Image
                    source={{ uri: item.iconUrl }}
                    style={styles.image}
                    resizeMode="contain"
                  />
                ) : null}
              </View>
              <View style={styles.body}>
                <View style={styles.slotHeader}>
                  <View style={styles.slotIdentity}>
                    <Text style={styles.part}>{partLabel}</Text>
                    <Text style={styles.name}>{item.name || "비어 있음"}</Text>
                  </View>
                  <Text style={styles.slotAction}>변경 ›</Text>
                </View>
                {item.description ? (
                  <Text style={styles.description}>{item.description}</Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <AppModal
        accessibilityLabel={`${part ?? ""} 장비`}
        animationType="slide"
        cardStyle={styles.modal}
        onClose={() => setPart(null)}
        presentation="fullscreen"
        visible={part !== null}
      >
        <ScreenHeader
          backAccessibilityLabel="장비 화면 닫기"
          onBack={() => setPart(null)}
          style={styles.modalHeader}
          title={`${part ?? ""} 장비`}
        />
        <View style={styles.modalBody}>
          <ThemedTextInput
            accessibilityLabel="장비 검색"
            onChangeText={(value) => {
              setQuery(value);
              setChosen(null);
              scrollOffset.current = 0;
            }}
            placeholder="이름·능력치·설명 검색"
            value={query}
          />
          <FlatList
            ref={listRef}
            style={styles.candidateList}
            data={candidates}
            initialNumToRender={16}
            windowSize={7}
            onScroll={(event) => {
              scrollOffset.current = event.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={32}
            onContentSizeChange={() => {
              if (scrollOffset.current > 0) {
                listRef.current?.scrollToOffset({
                  offset: scrollOffset.current,
                  animated: false,
                });
              }
            }}
            keyExtractor={(item, index) => `${item.value}-${index}`}
            renderItem={({ item }) => (
              <Candidate
                item={item}
                selected={chosen?.value === item.value}
                onSelect={() => setChosen(item)}
              />
            )}
            ListHeaderComponent={
              <Pressable
                accessibilityRole="button"
                onPress={() => void actions.removeEquipment?.(part ?? "")}
                style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
              >
                <Text style={styles.removeText}>이 부위 해제</Text>
              </Pressable>
            }
          />
          {chosen ? (
            <View style={styles.compare}>
              <View style={styles.compareColumns}>
                <View style={styles.body}>
                  <Text style={styles.compareLabel}>현재</Text>
                  <Text style={styles.name}>
                    {detail.equipment.find((item) => item.slot === part)?.name || "비어 있음"}
                  </Text>
                </View>
                <Text style={styles.arrow}>→</Text>
                <View style={styles.body}>
                  <Text style={styles.compareLabel}>변경</Text>
                  <Text style={styles.name}>{chosen.name}</Text>
                </View>
              </View>
              <PrimaryButton
                label="장착"
                onPress={() => void actions.equipItem?.(chosen.value)}
                size="compact"
              />
            </View>
          ) : null}
        </View>
      </AppModal>
    </View>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: number | string | null;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value ?? "-"}</Text>
    </View>
  );
}

function Action({
  label,
  accessibilityLabel,
  onPress,
  danger = false,
  fill = false,
  wide = false,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  danger?: boolean;
  fill?: boolean;
  wide?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        fill && styles.actionFill,
        wide && styles.actionWide,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.actionText, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

function PresetCard({
  slotNumber,
  actions,
}: {
  slotNumber: 1 | 2;
  actions: CharacterManagementHubResource["actions"];
}) {
  return (
    <View style={styles.presetCard}>
      <Text style={styles.presetLabel}>장비 {slotNumber}</Text>
      <Action
        label="불러오기"
        accessibilityLabel={`장비 ${slotNumber} 불러오기`}
        fill
        onPress={() => void actions.loadEquipmentPreset?.(slotNumber)}
      />
      <Action
        label="저장"
        accessibilityLabel={`장비 ${slotNumber} 저장`}
        fill
        onPress={() => void actions.saveEquipmentPreset?.(slotNumber)}
      />
    </View>
  );
}

function Candidate({
  item,
  selected,
  onSelect,
}: {
  item: HofCharacterEquipmentCandidate;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onSelect}
      style={({ pressed }) => [
        styles.candidate,
        selected && styles.candidateSelected,
        pressed && styles.pressed,
      ]}
    >
      {item.iconUrl ? (
        <Image
          source={{ uri: item.iconUrl }}
          style={styles.candidateImage}
          resizeMode="contain"
        />
      ) : (
        <View style={styles.candidateImage} />
      )}
      <View style={styles.body}>
        <Text style={[styles.name, selected && styles.selectedName]}>{item.name}</Text>
        <Text style={styles.description}>{item.description}</Text>
      </View>
      {selected ? <Check aria-hidden color={theme.colors.primary} size={16} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    gap: theme.layout.sectionGap,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.md,
  },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: theme.layout.rowGap },
  stat: {
    width: "31%",
    flexGrow: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    padding: theme.spacing.sm,
  },
  statLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  statValue: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  presetBox: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: theme.layout.rowGap,
  },
  presetGrid: { flex: 1, flexDirection: "row", gap: theme.layout.rowGap },
  presetCard: {
    flex: 1,
    gap: theme.spacing.xs,
    padding: theme.spacing.xs,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  presetLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    textAlign: "center",
  },
  action: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    paddingHorizontal: theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
  },
  actionFill: { width: "100%" },
  actionWide: {
    width: 82,
    alignSelf: "stretch",
    paddingHorizontal: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.dangerSoft,
  },
  actionText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  danger: { color: theme.colors.danger },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing.hairline,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  sectionHint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  list: { gap: theme.layout.rowGap },
  slot: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    padding: theme.spacing.sm,
    gap: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  icon: {
    width: 44,
    height: 44,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.sm,
  },
  image: { width: 44, height: 44 },
  body: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  slotHeader: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
  },
  slotIdentity: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  part: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  name: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
  },
  selectedName: {
    color: theme.colors.primary,
  },
  slotAction: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  description: {
    fontSize: theme.fontSize.caption,
    flexShrink: 1,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  modal: {
    flex: 1,
    backgroundColor: theme.colors.background,
    padding: 0,
    gap: 0,
  },
  modalHeader: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.header,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  modalBody: {
    flex: 1,
    minHeight: 0,
    padding: theme.layout.screenPadding,
    gap: theme.spacing.md,
  },
  candidateList: { flex: 1 },
  remove: {
    minHeight: theme.control.touch,
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  removeText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.danger,
    fontWeight: theme.fontWeight.semibold,
  },
  candidate: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    gap: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: "transparent",
    minWidth: theme.control.touch,
  },
  candidateSelected: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  candidateImage: {
    width: 48,
    height: 48,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.sm,
  },
  compare: {
    gap: theme.spacing.sm,
    padding: theme.layout.cardPadding,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  compareColumns: { flexDirection: "row", alignItems: "center", gap: theme.spacing.xs },
  compareLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  arrow: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.section,
    fontWeight: theme.fontWeight.semibold,
  },
});
