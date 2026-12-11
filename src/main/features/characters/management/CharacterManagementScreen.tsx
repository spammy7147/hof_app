import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  ChevronRight,
  ChevronsDown,
  Copy,
  GraduationCap,
  PackageOpen,
  Pencil,
  RefreshCw,
  Sparkles,
  UserRoundX,
  type LucideIcon,
} from "lucide-react-native";

import { AppModal } from "../../../components/AppModal";
import { ThemedTextInput } from "../../../components/FormField";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { CardDivider, SectionCard } from "../../../components/SectionCard";
import { AppAlert as Alert } from "../../../platform/AppAlert";
import { theme } from "../../../styles/theme";
import { toUserFacingErrorMessage } from "../../../domain/userFacingErrors";
import type { CharacterManagementHubResource } from "../../../domain/characterManagementHubModule";
import { CharacterSyncControl } from "../CharacterSyncScreen";
import { CharacterItemsScreen } from "../items/CharacterItemsScreen";

export function CharacterManagementScreen({
  characterHub,
  onImportSettings,
}: {
  characterHub: CharacterManagementHubResource;
  onImportSettings: () => void;
}) {
  const detail = characterHub.detail!;
  const actions = characterHub.actions;
  const [newName, setNewName] = useState("");
  const [renameOpen, setRenameOpen] = useState(false);
  const [kickName, setKickName] = useState("");
  const [kickOpen, setKickOpen] = useState(false);
  const [knockbackOpen, setKnockbackOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [itemsBusy, setItemsBusy] = useState(false);
  const [classOpen, setClassOpen] = useState(false);
  const [selectedClass, setSelectedClass] = useState<string | null>(null);
  const identityResolution = characterHub.identityResolution;
  const [showAllIdentityCandidates, setShowAllIdentityCandidates] =
    useState(false);
  const [identityLinkPending, setIdentityLinkPending] = useState(false);
  const canTransfer = characterHub.actions.previewTransfer != null
    && characterHub.actions.executeTransfer != null;
  const classOptions = (detail.patternOptions ?? []).filter(
    (option) => option.type === "CLASS",
  );
  useEffect(() => {
    setShowAllIdentityCandidates(
      identityResolution?.candidates.every(
        (candidate) => candidate.matchingFields.length === 0,
      ) ?? false,
    );
  }, [identityResolution]);
  const linkCandidate = async (hofCharacterId: string) => {
    if (!actions.linkCharacter || identityLinkPending) return;
    setIdentityLinkPending(true);
    try {
      await actions.linkCharacter(hofCharacterId);
    } catch (error) {
      Alert.alert("새 HOF ID 연결 실패", toUserFacingErrorMessage(error));
    } finally {
      setIdentityLinkPending(false);
    }
  };
  const run = (action: () => Promise<void>, confirm?: string) =>
    confirm
      ? Alert.alert("확인", confirm, [
          { text: "취소", style: "cancel" },
          {
            text: "실행",
            style: "destructive",
            onPress: () => void action(),
          },
        ])
      : void action();
  return (
    <View style={styles.screen}>
      <AppModal
        accessibilityLabel="아이템 사용"
        animationType="slide"
        cardStyle={styles.itemsModal}
        onClose={() => setItemsOpen(false)}
        presentation="fullscreen"
        visible={itemsOpen}
      >
        <CharacterItemsScreen
          characterHub={characterHub}
          onBack={() => setItemsOpen(false)}
        />
      </AppModal>

      <View style={styles.sectionBlock}>
        <SectionHeader title="일반 관리" />
        <SectionCard padded={false}>
          <ActionRow
            icon={Pencil}
            title="이름 변경"
            description={`현재 이름 · ${detail.name}`}
            onPress={() => {
              setNewName("");
              setRenameOpen(true);
            }}
          />
          <CardDivider />
          <ActionRow
            icon={PackageOpen}
            title={itemsBusy ? "아이템 확인 중…" : "아이템 사용"}
            description="성장·초기화와 기타 아이템을 찾아 사용합니다."
            disabled={itemsBusy}
            onPress={() => {
              if (!actions.prepareItems) {
                setItemsOpen(true);
                return;
              }
              setItemsBusy(true);
              void actions.prepareItems()
                .then(() => setItemsOpen(true))
                .catch((error) => Alert.alert("아이템 확인 실패", toUserFacingErrorMessage(error)))
                .finally(() => setItemsBusy(false));
            }}
          />
          <CardDivider />
          <ActionRow
            icon={Sparkles}
            title="기도"
            description={
              detail.faith
                ? `${detail.faith.godName} · ${detail.faith.current.toLocaleString()} / ${detail.faith.max.toLocaleString()}`
                : "현재 캐릭터로 기도합니다."
            }
            onPress={() => actions.pray && run(actions.pray)}
          />
          <CardDivider />
          <ActionRow
            icon={GraduationCap}
            title="전직"
            description={classOptions.length > 0 ? `전직 가능한 직업 ${classOptions.length}개` : "현재 전직할 수 없습니다."}
            disabled={classOptions.length === 0}
            onPress={() => {
              setSelectedClass(null);
              setClassOpen(true);
            }}
          />
        </SectionCard>
      </View>

      <View style={styles.sectionBlock}>
        <SectionHeader title="설정 도구" />
        <SectionCard padded={false}>
          <ActionRow
            icon={Copy}
            title="설정 가져오기"
            description="같은 HOF 계정의 다른 캐릭터 설정을 복사합니다."
            disabled={!canTransfer}
            onPress={onImportSettings}
          />
          <CardDivider />
          <CharacterSyncControl
            characterHub={characterHub}
            renderTrigger={({ onPress, label, status }) => (
              <ActionRow
                icon={RefreshCw}
                title="동기화"
                accessibilityLabel={label}
                description={status || "현재 캐릭터의 설정과 저장 패턴·장비를 갱신합니다."}
                onPress={onPress}
              />
            )}
          />
        </SectionCard>
      </View>

      <AppModal
        animationType="slide"
        footer={
          <View style={styles.inline}>
            <PrimaryButton
              label="취소"
              onPress={() => setRenameOpen(false)}
              size="compact"
              style={styles.modalButton}
              variant="secondary"
            />
            <PrimaryButton
              disabled={!newName.trim()}
              label="변경"
              onPress={() =>
                Alert.alert("이름 변경", `${detail.name}의 이름을 ${newName}으로 변경하시겠습니까?`, [
                  { text: "취소", style: "cancel" },
                  {
                    text: "변경",
                    onPress: () => {
                      setRenameOpen(false);
                      void actions.rename?.(newName);
                    },
                  },
                ])
              }
              size="compact"
              style={styles.modalButton}
            />
          </View>
        }
        onClose={() => setRenameOpen(false)}
        presentation="sheet"
        subtitle="반각 16문자까지 입력할 수 있습니다. 이름 변경 중에는 Knockback을 실행할 수 없습니다."
        title="이름 변경"
        visible={renameOpen}
      >
        <ThemedTextInput
          accessibilityLabel="새 캐릭터명"
          autoFocus
          maxLength={16}
          onChangeText={setNewName}
          value={newName}
        />
      </AppModal>

      <AppModal
        animationType="slide"
        cardStyle={styles.sheetCard}
        footer={
          <View style={styles.inline}>
            <PrimaryButton
              label="취소"
              onPress={() => setClassOpen(false)}
              size="compact"
              style={styles.modalButton}
              variant="secondary"
            />
            <PrimaryButton
              disabled={!selectedClass}
              label="전직"
              onPress={() => {
                if (!selectedClass) return;
                const classValue = selectedClass;
                setClassOpen(false);
                if (actions.changeClass) {
                  run(
                    () => actions.changeClass!(classValue),
                    `${detail.job}에서 ${classOptions.find((option) => option.value === classValue)?.label} 직업으로 전직하시겠습니까?`,
                  );
                }
              }}
              size="compact"
              style={styles.modalButton}
            />
          </View>
        }
        onClose={() => setClassOpen(false)}
        presentation="sheet"
        subtitle="서버에서 현재 가능한 전직 후보만 표시합니다."
        title="전직"
        visible={classOpen}
      >
        <ScrollView contentContainerStyle={styles.classOptions} style={styles.sheetScroll}>
          {classOptions.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              onPress={() => setSelectedClass(option.value)}
              style={[styles.classChoice, selectedClass === option.value && styles.classSelected]}
            >
              <Text style={[styles.label, selectedClass === option.value && styles.labelSelected]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
          <View style={styles.classCompare}>
            <View style={styles.compareCard}>
              <Text style={styles.compareLabel}>현재</Text>
              <Text style={styles.label}>{detail.job}</Text>
            </View>
            <Text style={styles.arrow}>→</Text>
            <View style={styles.compareCard}>
              <Text style={styles.compareLabel}>변경</Text>
              <Text style={styles.label}>
                {classOptions.find((option) => option.value === selectedClass)?.label ?? "선택"}
              </Text>
            </View>
          </View>
        </ScrollView>
      </AppModal>

      {identityResolution ? (
        <SectionCard title="새 HOF ID 연결">
          <Text style={styles.description}>{identityResolution.message}</Text>
          {identityResolution.candidates
            .filter(
              (candidate) =>
                showAllIdentityCandidates ||
                candidate.matchingFields.length > 0,
            )
            .map((candidate) => (
              <Pressable
                key={candidate.hofCharacterId}
                accessibilityRole="button"
                disabled={!actions.linkCharacter || identityLinkPending}
                onPress={() => void linkCandidate(candidate.hofCharacterId)}
                style={[styles.classChoice, identityLinkPending && styles.disabled]}
              >
                <Text style={styles.label}>{candidate.name}</Text>
                <Text style={styles.candidateMeta}>
                  Lv.{candidate.level ?? "-"} · {candidate.job} · ID {candidate.hofCharacterId}
                </Text>
              </Pressable>
            ))}
          {!showAllIdentityCandidates &&
            identityResolution.candidates.some(
              (candidate) => candidate.matchingFields.length === 0,
            ) ? (
              <PrimaryButton
                label="전체 캐릭터 보기"
                onPress={() => setShowAllIdentityCandidates(true)}
                size="compact"
                variant="secondary"
              />
            ) : null}
        </SectionCard>
      ) : null}

      <View style={styles.dangerZone}>
        <SectionHeader title="위험 작업" danger />
        <SectionCard padded={false} style={styles.dangerList}>
          <ActionRow
            icon={ChevronsDown}
            title="Knockback"
            description="목록 맨 뒤로 이동하고 변경된 HOF ID를 다시 연결합니다."
            danger
            onPress={() => setKnockbackOpen(true)}
          />
          <CardDivider />
          <ActionRow
            icon={UserRoundX}
            title="Kick"
            description="HOF 서버에서 캐릭터를 해고하고 앱의 보관함으로 이동합니다."
            danger
            onPress={() => {
              setKickName("");
              setKickOpen(true);
            }}
          />
        </SectionCard>
      </View>

      <AppModal
        animationType="slide"
        footer={
          <View style={styles.inline}>
            <PrimaryButton
              label="취소"
              onPress={() => setKnockbackOpen(false)}
              size="compact"
              style={styles.modalButton}
              variant="secondary"
            />
            <PrimaryButton
              label="계속"
              onPress={() => {
                setKnockbackOpen(false);
                void actions.knockback?.(detail.name);
              }}
              size="compact"
              style={styles.modalButton}
              variant="danger"
            />
          </View>
        }
        onClose={() => setKnockbackOpen(false)}
        presentation="sheet"
        subtitle={`${detail.name}을 HOF 캐릭터 목록 맨 뒤로 이동합니다.`}
        title="Knockback"
        visible={knockbackOpen}
      >
        <View style={styles.warningBox}>
          <Text style={styles.warningTitle}>실행하면</Text>
          <Text style={styles.warningText}>• HOF 저장 파티와 콜로세움 팀 연결이 사라질 수 있습니다.</Text>
          <Text style={styles.warningText}>• 캐릭터의 HOF ID가 변경됩니다.</Text>
          <Text style={styles.warningText}>• 앱이 새 ID를 찾고 기존 캐릭터와 다시 연결합니다.</Text>
        </View>
      </AppModal>

      <AppModal
        animationType="slide"
        footer={
          <View style={styles.inline}>
            <PrimaryButton
              label="취소"
              onPress={() => setKickOpen(false)}
              size="compact"
              style={styles.modalButton}
              variant="secondary"
            />
            <PrimaryButton
              disabled={kickName !== detail.name}
              label="Kick"
              onPress={() => {
                setKickOpen(false);
                void actions.kick?.(kickName);
              }}
              size="compact"
              style={styles.modalButton}
              variant="dangerSolid"
            />
          </View>
        }
        onClose={() => setKickOpen(false)}
        presentation="sheet"
        subtitle="캐릭터는 HOF 서버에서 해고되고 앱의 보관함으로 이동합니다."
        title="Kick"
        visible={kickOpen}
      >
        <View style={styles.dangerNotice}>
          <Text style={styles.dangerNoticeText}>
            이 작업은 HOF 서버에서 되돌릴 수 없습니다. 계속하려면 캐릭터명 {detail.name}을 입력해 주세요.
          </Text>
        </View>
        <ThemedTextInput
          accessibilityLabel="삭제 확인 캐릭터명"
          onChangeText={setKickName}
          placeholder={`${detail.name} 입력`}
          value={kickName}
        />
      </AppModal>
    </View>
  );
}

function SectionHeader({ title, danger = false }: { title: string; danger?: boolean }) {
  return <Text style={[styles.heading, danger && styles.dangerHeading]}>{title}</Text>;
}

function ActionRow({
  icon: Icon,
  title,
  description,
  onPress,
  accessibilityLabel,
  danger = false,
  disabled = false,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  onPress: () => void;
  accessibilityLabel?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? theme.colors.danger : theme.colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <View style={[styles.actionIcon, danger && styles.dangerIcon]}>
        <Icon color={color} size={18} />
      </View>
      <View style={styles.actionBody}>
        <Text style={[styles.actionTitle, danger && styles.dangerText]}>{title}</Text>
        <Text style={styles.actionDescription}>{description}</Text>
      </View>
      <ChevronRight color={theme.colors.textMuted} size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    gap: theme.layout.sectionGap,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.md,
  },
  sectionBlock: {
    gap: theme.spacing.sm,
  },
  itemsModal: {
    flex: 1,
    backgroundColor: theme.colors.background,
    padding: 0,
    gap: 0,
  },
  heading: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  dangerHeading: {
    color: theme.colors.danger,
  },
  actionRow: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
  pressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  actionIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.primarySoft,
  },
  dangerIcon: {
    backgroundColor: theme.colors.dangerSoft,
  },
  actionBody: {
    flex: 1,
    minWidth: 0,
  },
  actionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  actionDescription: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
    marginTop: theme.spacing.hairline,
  },
  dangerZone: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
    paddingTop: theme.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.borderSubtle,
  },
  dangerList: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.borderSubtle,
  },
  label: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
  },
  labelSelected: {
    color: theme.colors.primary,
  },
  description: {
    fontSize: theme.fontSize.body,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  candidateMeta: {
    fontSize: theme.fontSize.caption,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
  },
  inline: {
    flex: 1,
    flexDirection: "row",
    gap: theme.spacing.sm,
  },
  modalButton: {
    flex: 1,
  },
  classChoice: {
    minHeight: theme.control.input,
    justifyContent: "center",
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surfaceAlt,
    minWidth: theme.control.touch,
  },
  classSelected: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  classOptions: {
    gap: theme.spacing.sm,
  },
  classCompare: {
    minHeight: theme.control.input,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.md,
  },
  compareCard: {
    flex: 1,
    gap: theme.spacing.hairline,
    padding: theme.spacing.sm,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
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
  dangerText: {
    color: theme.colors.danger,
  },
  warningBox: {
    gap: theme.spacing.xs,
    padding: theme.spacing.lg,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.warningSoft,
  },
  warningTitle: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.warning,
    fontWeight: theme.fontWeight.semibold,
  },
  warningText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  dangerNotice: {
    padding: theme.spacing.lg,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.dangerSoft,
  },
  dangerNoticeText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  disabled: {
    opacity: 0.45,
  },
  sheetCard: {
    maxHeight: "86%",
  },
  sheetScroll: {
    flexShrink: 1,
    maxHeight: 380,
  },
});
