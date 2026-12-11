import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  buildQuestMissionSummary,
  buildQuestRewardSummary,
  isCombatMission,
  type QuestSelectionDraft,
  type QuestMapDraft,
} from '../../../domain/questAutomation';
import { theme } from '../../../styles/theme';
import type { BattleMapResponse, PartyPresetCatalogResponse, QuestSnapshot } from '../../../types/api';
import { QuestMapEditor } from './QuestMapEditor';

export type QuestSummaryCardProps = {
  snapshot: QuestSnapshot;
  selected: QuestSelectionDraft | null;
  sectionLabel: string;
  catalog: BattleMapResponse[];
  partyPresetCatalog: PartyPresetCatalogResponse;
  disabled: boolean;
  catalogLoading: boolean;
  catalogError: string | null;
  onRetryCatalog: () => void;
  onToggle: () => void;
  onAddMap: (map: BattleMapResponse) => void;
  onRemoveMap: (index: number) => void;
  onUpdateMaps: (maps: QuestMapDraft[]) => void;
};

export function QuestSummaryCard({
  snapshot,
  selected,
  sectionLabel,
  catalog,
  partyPresetCatalog,
  disabled,
  catalogLoading,
  catalogError,
  onRetryCatalog,
  onToggle,
  onAddMap,
  onRemoveMap,
  onUpdateMaps,
}: QuestSummaryCardProps) {
  const combatMissions = selected?.missions.filter(isCombatMission) ?? [];

  return (
    <View style={[styles.card, selected && styles.cardSelected]}>
      <Pressable
        accessibilityLabel={`${snapshot.name} 선택`}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected != null, disabled }}
        disabled={disabled}
        onPress={onToggle}
        style={({ pressed }) => [
          styles.summaryPressable,
          pressed && styles.summaryPressed,
          disabled && styles.summaryDisabled,
        ]}
      >
        <View style={styles.copy}>
          <View style={styles.titleRow}>
            <Text numberOfLines={1} style={styles.name}>{snapshot.name}</Text>
            <Text style={styles.section}>{sectionLabel}</Text>
          </View>
          <Text style={styles.summary}>{buildQuestMissionSummary(snapshot.missions)}</Text>
          <Text style={styles.reward}>{buildQuestRewardSummary(snapshot.rewards)}</Text>
        </View>
      </Pressable>
      {selected && combatMissions.length > 0 ? (
        <View style={styles.mapSection}>
          <QuestMapEditor
            catalog={catalog}
            catalogError={catalogError}
            catalogLoading={catalogLoading}
            disabled={disabled}
            partyPresetCatalog={partyPresetCatalog}
            quest={selected}
            onAddMap={onAddMap}
            onRemoveMap={onRemoveMap}
            onRetryCatalog={onRetryCatalog}
            onUpdateMaps={onUpdateMaps}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    gap: theme.spacing.hairline,
    padding: theme.layout.cardPadding,
  },
  cardSelected: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  summaryPressable: { justifyContent: 'center', minHeight: theme.control.touch, minWidth: theme.control.touch },
  summaryPressed: { opacity: 0.72 },
  summaryDisabled: { opacity: 0.5 },
  copy: { flex: 1, minWidth: 0 },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm },
  name: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  section: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  summary: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  reward: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  mapSection: {
    borderTopColor: theme.colors.borderSubtle,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: theme.spacing.xs,
    paddingTop: theme.spacing.xs,
  },
});
