import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BattlePartySelector } from '../../../components/BattlePartySelector';
import { FixedBottomAction } from '../../../components/FixedBottomAction';
import { PrimaryButton } from '../../../components/PrimaryButton';
import {
  type BattlePartyMember,
  isBattlePartyReady,
  replaceBattlePartyCharacterIds,
  sanitizeBattlePartyForCharacters,
} from '../../../domain/battleParty';
import {
  formatBattleOutcome,
  formatBattleProgressRow,
  formatBattleSideRow,
  getBattleResultRounds,
} from '../../../domain/battleResults';
import type { PartyPresetCatalogResource } from '../../../domain/partyPresetCatalogModule';
import {
  createExecutablePartyFromPreset,
  createPartyFromPreset,
  emptyPartyMembers,
  getChangedBattlePartySlotIndexes,
  rehydrateExecutablePartyFromPresetSeed,
} from '../../../domain/partyPresets';
import { theme } from '../../../styles/theme';
import type {
  BattleResultResponse,
  BattleRoundResultResponse,
  HofCharacter,
  PartyPresetResponse,
} from '../../../types/api';
import {
  BattlePartyPresetPicker,
  type PartySelectionMode,
} from './BattlePartyPresetPicker';

type BattleRunPanelProps = {
  characters: HofCharacter[];
  partyPresetCatalog: PartyPresetCatalogResource;
  isRunning?: boolean;
  runningBattleCount?: 1 | 3;
  unavailable?: boolean;
  result: BattleResultResponse | null;
  errorMessage: string | null;
  allowedBattleCounts?: readonly (1 | 3)[];
  onRunBattle: (party: BattlePartyMember[], battleCount: 1 | 3) => void;
};

/**
 * 펼친 맵 안에서 파티·패턴을 편집하고 1회 또는 3회 전투 실행 의도를 상위 화면에 전달한다.
 *
 * 프리셋 또는 직접 선택 방식이 정해진 뒤 편집기를 열며, 캐릭터 동기화 결과가 바뀌면 유효한 편집은
 * 유지하고 더 이상 존재하지 않는 캐릭터만 비운다. 실제 API 호출과 결과 저장은 상위 계층의 책임이다.
 */
export function BattleRunPanel({
  characters,
  partyPresetCatalog,
  isRunning = false,
  runningBattleCount,
  unavailable = false,
  result,
  errorMessage,
  allowedBattleCounts = [1, 3],
  onRunBattle,
}: BattleRunPanelProps) {
  const [selectedMode, setSelectedMode] = useState<PartySelectionMode>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null);
  const [party, setParty] = useState<BattlePartyMember[]>(emptyPartyMembers);
  const [activeSlotIndex, setActiveSlotIndex] = useState(0);
  const presetSeedRef = useRef<BattlePartyMember[] | null>(null);
  const dirtySlotIndexesRef = useRef<Set<number>>(new Set());
  const previousCharactersRef = useRef(characters);
  const ready = isBattlePartyReady(party, characters);
  const sortieCount = party.filter((member) => member.characterId != null).length;
  const partySelectionComplete = selectedMode != null;
  const activeCount = runningBattleCount ?? (isRunning && allowedBattleCounts.length === 1 ? allowedBattleCounts[0] : undefined);
  const runDisabled = isRunning || activeCount != null || unavailable || !ready;

  useEffect(() => {
    const previousCharacters = previousCharactersRef.current;
    previousCharactersRef.current = characters;
    if (presetSeedRef.current) {
      presetSeedRef.current = replaceBattlePartyCharacterIds(presetSeedRef.current, previousCharacters, characters);
    }
    setParty((current) => {
      const replaced = replaceBattlePartyCharacterIds(current, previousCharacters, characters);
      const presetSeed = presetSeedRef.current;
      return selectedMode === 'preset' && presetSeed != null
        ? rehydrateExecutablePartyFromPresetSeed(
          presetSeed,
          replaced,
          dirtySlotIndexesRef.current,
          characters,
        )
        : sanitizeBattlePartyForCharacters(replaced, characters);
    });
    setActiveSlotIndex(0);
  }, [characters, selectedMode]);

  const handleSelectDirect = useCallback(() => {
    setSelectedMode('direct');
    setSelectedPresetId(null);
    presetSeedRef.current = null;
    dirtySlotIndexesRef.current.clear();
    setParty(emptyPartyMembers());
    setActiveSlotIndex(0);
  }, []);

  const handleSelectPreset = useCallback((preset: PartyPresetResponse) => {
    presetSeedRef.current = createPartyFromPreset(preset);
    dirtySlotIndexesRef.current.clear();
    setSelectedMode('preset');
    setSelectedPresetId(preset.id);
    setParty(createExecutablePartyFromPreset(preset, characters));
    setActiveSlotIndex(0);
  }, [characters]);

  const handlePartyChange = useCallback((nextParty: BattlePartyMember[]) => {
    if (selectedMode === 'preset') {
      getChangedBattlePartySlotIndexes(party, nextParty).forEach((slotIndex) => {
        dirtySlotIndexesRef.current.add(slotIndex);
      });
    }
    setParty(nextParty);
  }, [party, selectedMode]);

  return (
    <View style={styles.runPanel}>
      <Text style={styles.stepLabel}>파티 선택</Text>
      <BattlePartyPresetPicker
        characters={characters}
        catalog={partyPresetCatalog.catalog}
        loading={partyPresetCatalog.loading}
        errorMessage={partyPresetCatalog.error}
        selectedMode={selectedMode}
        selectedPresetId={selectedPresetId}
        onRetry={partyPresetCatalog.retry}
        onSelectDirect={handleSelectDirect}
        onSelectPreset={handleSelectPreset}
      />
      {characters.length === 0 ? (
        <Text style={styles.stateText}>동기화된 캐릭터가 없습니다.</Text>
      ) : null}
      {partySelectionComplete ? (
        <>
          {characters.length > 0 ? (
            <>
              <BattlePartySelector
                activeSlotIndex={activeSlotIndex}
                characters={characters}
                party={party}
                onActiveSlotChange={setActiveSlotIndex}
                onPartyChange={handlePartyChange}
              />
              <Text style={styles.sortieCountText}>{sortieCount}명 출정 예정</Text>
              <FixedBottomAction>
                <View style={styles.actionRow}>
                  {allowedBattleCounts.includes(1) ? (
                    <PrimaryButton
                      label="1회 전투"
                      loading={activeCount === 1}
                      disabled={runDisabled}
                      onPress={() => onRunBattle(party, 1)}
                      style={styles.actionButton}
                    />
                  ) : null}
                  {allowedBattleCounts.includes(3) ? (
                    <PrimaryButton
                      label="3회 전투"
                      variant="secondary"
                      loading={activeCount === 3}
                      disabled={runDisabled}
                      onPress={() => onRunBattle(party, 3)}
                      style={styles.actionButton}
                    />
                  ) : null}
                </View>
              </FixedBottomAction>
            </>
          ) : null}
        </>
      ) : null}
      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
      {result ? <BattleResultSummary result={result} /> : null}
    </View>
  );
}

/** 백엔드가 파싱한 단일·다중 회차 결과를 원본 실행 순서대로 모두 표시한다. */
function BattleResultSummary({ result }: { result: BattleResultResponse }) {
  const rounds = getBattleResultRounds(result);
  return (
    <View style={styles.resultStack}>
      {rounds.map((round, index) => (
        <BattleRoundSummary
          key={`${round.title}:${round.ally.totalDamage ?? 'damage'}:${index}`}
          round={round}
          roundIndex={rounds.length > 1 ? index : null}
        />
      ))}
    </View>
  );
}

/** 전투 한 회차의 승패, 양측 상태, 보상과 전리품을 구조화된 row로 표시한다. */
function BattleRoundSummary({
  round,
  roundIndex,
}: {
  round: BattleRoundResultResponse;
  roundIndex: number | null;
}) {
  const outcomeTone = round.outcome === 'DEFEAT'
    ? styles.outcomeDefeat
    : round.outcome === 'DRAW'
      ? styles.outcomeDraw
      : styles.outcomeVictory;

  return (
    <View style={styles.resultPanel}>
      <View style={styles.resultHeader}>
        <Text style={[styles.resultOutcome, outcomeTone]}>{formatBattleOutcome(round.outcome)}</Text>
        <Text style={styles.resultTurns}>
          {[
            roundIndex == null ? null : `${roundIndex + 1}회차`,
            round.turns == null ? '-' : `${round.turns}턴`,
          ].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Text style={styles.resultTitle} numberOfLines={2}>{round.title}</Text>
      <View style={styles.resultRows}>
        <Text style={styles.resultText}>{formatBattleSideRow('적군', round.enemy)}</Text>
        <Text style={styles.resultText}>{formatBattleSideRow('아군', round.ally)}</Text>
        <Text style={styles.resultText}>{formatBattleProgressRow(round)}</Text>
      </View>
      {round.loots.length > 0 ? (
        <View style={styles.lootSection}>
          <Text style={styles.lootTitle}>전리품</Text>
          {round.loots.map((loot, index) => (
            <Text key={`${loot.name}:${index}`} style={styles.lootText}>{loot.name}</Text>
          ))}
        </View>
      ) : null}
      {round.quest ? <Text style={styles.questText} numberOfLines={2}>{round.quest}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  runPanel: {
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    padding: theme.layout.cardPadding,
  },
  stepLabel: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  sortieCountText: {
    minWidth: 0,
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  actionButton: {
    minWidth: theme.control.touch,
    flex: 1,
  },
  resultStack: {
    gap: theme.spacing.sm,
  },
  resultPanel: {
    gap: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    padding: theme.layout.cardPadding,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  resultOutcome: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  outcomeVictory: {
    color: theme.colors.success,
  },
  outcomeDefeat: {
    color: theme.colors.danger,
  },
  outcomeDraw: {
    color: theme.colors.info,
  },
  resultTurns: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  resultTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  resultRows: {
    gap: theme.spacing.hairline,
  },
  resultText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  lootSection: {
    gap: theme.spacing.hairline,
  },
  lootTitle: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  lootText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  questText: {
    color: theme.colors.info,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
});
