import { CompactSwitch as Switch } from '../../../components/CompactSwitch';
import { useAutomationEditorBack } from '../useAutomationEditorBack';
import { Fragment, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { RefreshCw, Save, Trash2 } from 'lucide-react-native';
import { toUserFacingErrorMessage } from '../../../domain/userFacingErrors';
import { FixedBottomAction } from '../../../components/FixedBottomAction';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { ScreenHeader } from '../../../components/ScreenHeader';
import { CardDivider, SectionCard } from '../../../components/SectionCard';
import { AppAlert } from '../../../platform/AppAlert';
import { theme } from '../../../styles/theme';
import type { ColosseumBattleResponse, TypedAutomationEntryResponse, UpdateColosseumAutomationRequest } from '../../../types/api';

type Props = {
  entry: TypedAutomationEntryResponse;
  saving: boolean;
  mutationMessage: string | null;
  loadColosseum: () => Promise<ColosseumBattleResponse>;
  onBack: () => void;
  onDelete: () => Promise<boolean>;
  onSave: (request: UpdateColosseumAutomationRequest) => Promise<boolean>;
};

export function ColosseumAutomationEditor({ entry, saving, mutationMessage, loadColosseum, onBack, onDelete, onSave }: Props) {
  useAutomationEditorBack(onBack, saving);
  const mountedRef = useRef(true);
  const [enabled, setEnabled] = useState(entry.enabled);
  const [team, setTeam] = useState<ColosseumBattleResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void loadColosseum().then((value) => { if (active) setTeam(value); })
      .catch((reason: unknown) => { if (active) { setTeam(null); setError(toUserFacingErrorMessage(reason)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadColosseum, refresh]);

  function confirmDelete() {
    if (saving) return;
    AppAlert.alert(
      '콜로세움 자동화를 삭제할까요?',
      '저장한 콜로세움 자동화 설정도 함께 삭제됩니다.',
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
    <View style={styles.container}>
      <ScreenHeader
        backAccessibilityLabel="콜로세움 자동화 뒤로"
        onBack={() => { if (!saving) onBack(); }}
        right={(
          <Switch
            accessibilityLabel="콜로세움 자동화 사용"
            disabled={saving}
            onValueChange={setEnabled}
            value={enabled}
          />
        )}
        title="콜로세움 전투 자동화"
      />
      <ScrollView style={styles.scroller} contentContainerStyle={styles.content}>
        <View style={styles.guide}>
          <Text style={styles.text}>마을의 콜로세움 전투에서 저장한 5인 팀으로 랭킹에 도전합니다.</Text>
          <Text style={styles.text}>팀은 저장 시점의 캐릭터 정보로 싸웁니다. 캐릭터 정보를 바꿨다면 마을에서 팀을 다시 저장해 주세요.</Text>
          <Text style={styles.text}>쿨다운과 결과 확인 대기 중에는 다른 자동화 항목을 계속 판단합니다.</Text>
        </View>
        <View style={styles.teamHeader}>
          <View style={styles.teamHeading}>
            <Text style={styles.sectionTitle}>저장된 팀</Text>
            {team ? <Text style={styles.teamCount}>{team.selectedTeam.length}/5명</Text> : null}
          </View>
          <PrimaryButton
            accessibilityLabel="콜로세움 팀 새로고침"
            disabled={saving || loading}
            icon={<RefreshCw color={theme.colors.text} size={15} />}
            label="팀 새로고침"
            onPress={() => setRefresh((value) => value + 1)}
            size="compact"
            variant="secondary"
          />
        </View>
        <SectionCard style={styles.teamCard}>
          {loading ? <ActivityIndicator accessibilityLabel="콜로세움 팀 조회 중" color={theme.colors.primary} /> : null}
          {team ? (
            <>
              {team.fighters.filter((fighter) => team.selectedTeam.includes(fighter.id)).map((fighter, index) => (
                <Fragment key={fighter.id}>
                  {index > 0 ? <CardDivider /> : null}
                  <View style={styles.fighterRow}>
                    <Text style={styles.fighterNumber}>{index + 1}</Text>
                    <Text style={styles.fighterName}>{fighter.label}</Text>
                  </View>
                </Fragment>
              ))}
              {team.selectedTeam.length !== 5 ? <Text accessibilityRole="alert" style={styles.error}>마을에서 출전할 5명을 먼저 저장해 주세요.</Text> : null}
              {team.challengeNotice ? <Text style={styles.text}>{team.challengeNotice}</Text> : null}
            </>
          ) : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </SectionCard>
        {mutationMessage ? <Text accessibilityRole="alert" style={styles.error}>{mutationMessage}</Text> : null}
      </ScrollView>
      <FixedBottomAction>
        <View style={styles.footer}>
          <PrimaryButton
            accessibilityLabel="콜로세움 자동화 삭제"
            disabled={saving}
            icon={<Trash2 color={theme.colors.danger} size={17} />}
            label="삭제"
            onPress={confirmDelete}
            variant="danger"
          />
          <PrimaryButton
            accessibilityLabel="콜로세움 자동화 저장"
            disabled={saving}
            icon={<Save color={theme.colors.primaryInk} size={17} />}
            label={saving ? '저장 중...' : '저장'}
            loading={saving}
            onPress={() => { void onSave({ enabled }); }}
            style={styles.saveButton}
            variant="primary"
          />
        </View>
      </FixedBottomAction>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, gap: theme.spacing.sm, paddingHorizontal: theme.layout.screenPadding, paddingVertical: theme.spacing.sm },
  scroller: { flex: 1, minHeight: 0 },
  content: { gap: theme.layout.sectionGap, paddingBottom: theme.spacing.lg },
  guide: { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.md, gap: theme.spacing.sm, padding: theme.layout.cardPadding },
  text: {
    fontSize: theme.fontSize.caption,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  teamHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.sm },
  teamHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.md },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  teamCount: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  teamCard: { gap: theme.spacing.xs },
  fighterRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg, paddingVertical: theme.spacing.md },
  fighterNumber: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ['tabular-nums'],
  },
  fighterName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    flex: 1,
    minWidth: 0,
  },
  error: {
    fontSize: theme.fontSize.caption,
    color: theme.colors.danger,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  footer: { flexDirection: 'row', gap: theme.spacing.sm },
  saveButton: { flex: 1 },
});
