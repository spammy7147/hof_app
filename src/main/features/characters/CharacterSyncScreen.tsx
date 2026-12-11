import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { CircleAlert, Pause, RefreshCw } from 'lucide-react-native';

import { AppModal } from '../../components/AppModal';
import { ScreenHeader } from '../../components/ScreenHeader';
import { SectionCard } from '../../components/SectionCard';
import type { CharacterManagementHubResource } from '../../domain/characterManagementHubModule';
import { operationNeedsAttention } from '../../domain/characterManagementHubModule';
import type { CharacterSyncJobResponse } from '../../types/api';
import { theme } from '../../styles/theme';
import { toUserFacingErrorMessage } from '../../domain/userFacingErrors';
import { characterSyncTitle } from '../../domain/characterSyncJobs';
import { CharacterRecoveryPanel } from './management/CharacterRecoveryPanel';

export type CharacterSyncControls = {
  characterSyncLabel?: string | null;
  characterSyncJob?: CharacterSyncJobResponse | null;
  characterSyncError?: string | null;
  characterRosterResult?: string | null;
  characterRosterError?: string | null;
  onSyncCharacterRoster?: () => Promise<void>;
  onStartCharacterFullSync?: () => Promise<void>;
  onStartCharacterDeepSync?: () => Promise<void>;
  onStopCharacterSync?: () => Promise<void>;
  onResumeCharacterSync?: () => Promise<void>;
  onCheckCharacterSync?: () => Promise<void>;
};

/** 화면 표시만 소유한다. 닫아도 계정의 동기화·복구 실행과 배경 화면은 유지한다. */
export function CharacterSyncControl({ characterHub, renderTrigger, ...sync }: CharacterSyncControls & {
  characterHub: CharacterManagementHubResource;
  renderTrigger?: (props: { onPress: () => void; label: string; status: string }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const state = characterHub.deepSync;
  const job = state.job;
  const fullJob = sync.characterSyncJob;
  const executing = job?.status === 'RUNNING' || job?.status === 'PENDING';
  const recoveryRequired = !executing && operationNeedsAttention(job);
  const failed = Boolean(fullJob?.failedCharacterIds.length) || sync.characterRosterError || sync.characterSyncError || state.errorMessage || fullJob?.status === 'failed'
    || (!executing && job?.recoveryStatus !== 'ACCEPTED'
      && (job?.status === 'FAILED' || job?.collectionStatus === 'INCOMPLETE' || job?.collectionStatus === 'FAILED'));
  const running = executing || state.status === 'running' || state.recoveryBusy
    || sync.characterSyncLabel || fullJob?.status === 'running' || fullJob?.status === 'pending';
  const stopped = fullJob?.status === 'stopped' || (job?.status === 'STOPPED' && job.recoveryStatus !== 'ACCEPTED');
  const description = recoveryRequired ? '복구 필요' : failed ? '확인 필요' : running ? '진행 중' : stopped ? '중지됨' : '';
  const target = characterHub.selectedCharacter;
  const busy = Boolean(sync.characterSyncLabel) || fullJob?.status === 'running' || fullJob?.status === 'pending';
  const deepBusy = state.status === 'running' || state.recoveryBusy || operationNeedsAttention(job);
  const completedCharacterName = characterHub.characters.find((item) => item.id === job?.targetCharacterId)?.name;
  const fullNeedsDetail = Boolean(fullJob && (fullJob.status !== 'completed' || fullJob.failedCharacterIds.length > 0))
    || Boolean(sync.characterSyncLabel || sync.characterSyncError);
  const deepNeedsDetail = Boolean(executing || recoveryRequired || state.errorMessage || state.recoveryBusy
    || state.status === 'running' || (job && job.status !== 'COMPLETED' && job.recoveryStatus !== 'ACCEPTED'));
  // 전체 작업의 자식이 바뀌는 동안에도 복구가 필요한 현재 작업을 놓치지 않는다.
  useEffect(() => {
    if (!open || fullJob?.syncMode !== 'DEEP') return;
    void characterHub.actions.checkRecovery?.();
  }, [open, fullJob?.jobId, fullJob?.syncedCount, fullJob?.status, fullJob?.syncMode]);
  const close = () => {
    characterHub.actions.dismissRecoveryPreview?.();
    setOpen(false);
  };
  const openSync = () => {
    setOpen(true);
    void characterHub.actions.checkRecovery?.();
    void sync.onCheckCharacterSync?.();
  };
  const triggerLabel = description ? `동기화 · ${description}` : '동기화';

  return (
    <>
      {renderTrigger ? renderTrigger({ onPress: openSync, label: triggerLabel, status: description }) : (
        <Pressable
          accessible
          accessibilityRole="button"
          accessibilityLabel={triggerLabel}
          onPress={openSync}
          style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
        >
          {recoveryRequired || failed ? <CircleAlert color={theme.colors.warning} size={16} />
            : stopped && !running ? <Pause color={theme.colors.textMuted} size={16} />
              : <RefreshCw color={running ? theme.colors.primary : theme.colors.textMuted} size={16} />}
          <Text style={[styles.triggerText, (recoveryRequired || Boolean(failed)) && styles.warning]}>{triggerLabel}</Text>
        </Pressable>
      )}
      <AppModal
        accessibilityLabel="동기화"
        animationType="slide"
        cardStyle={styles.modalScreen}
        onClose={() => {
          if (state.preview) characterHub.actions.dismissRecoveryPreview?.();
          else close();
        }}
        presentation="fullscreen"
        visible={open}
      >
        <ScreenHeader
          backAccessibilityLabel="동기화 화면 닫기"
          onBack={close}
          style={styles.header}
          title="동기화"
        />
        <ScrollView contentContainerStyle={styles.content}>
          {target ? (
            <SectionCard title={target.name}>
              <Text style={styles.text}>현재 설정과 저장 패턴·장비 저장 1·2를 수집하고 시작 전 설정으로 복원합니다.</Text>
              <SyncAction label="전체 설정 동기화" disabled={Boolean(deepBusy || busy)} action={characterHub.actions.deepSync} />
            </SectionCard>
          ) : (
            <SectionCard title="전체 캐릭터">
              <Text style={styles.text}>목록 동기화는 캐릭터 목록을, 전체 상세 동기화는 각 캐릭터의 상세 정보를 갱신합니다.</Text>
              <SyncAction label="목록 동기화" disabled={Boolean(busy || deepBusy || fullJob?.status === 'stopped')} action={sync.onSyncCharacterRoster} />
              <SyncAction label="전체 상세 동기화" disabled={Boolean(busy || deepBusy || fullJob?.status === 'stopped')} action={sync.onStartCharacterFullSync} />
              <Text style={styles.text}>전체 설정 동기화는 모든 캐릭터의 저장 패턴과 장비 저장까지 수집한 뒤 각 캐릭터의 시작 전 설정을 복원합니다.</Text>
              <SyncAction label="전체 캐릭터 설정 동기화" disabled={Boolean(busy || deepBusy || fullJob?.status === 'stopped')} action={sync.onStartCharacterDeepSync} />
              {sync.characterRosterResult ? <Text style={styles.text}>{sync.characterRosterResult}</Text> : null}
              {sync.characterRosterError ? <Text accessibilityRole="alert" style={styles.warning}>{sync.characterRosterError}</Text> : null}
            </SectionCard>
          )}
          {fullNeedsDetail ? (
            <SectionCard title="동기화 진행 상황">
              {sync.characterSyncLabel ? <Text style={styles.text}>{sync.characterSyncLabel}</Text> : null}
              {fullJob ? (
                <>
                  <Text style={styles.text}>{`${characterSyncTitle(fullJob.syncMode)} · ${fullSyncLabels[fullJob.status]}`}</Text>
                  <Text style={styles.countText}>{`${fullJob.syncedCount}/${fullJob.rosterCount}`}</Text>
                  {fullJob.failedCharacterIds.length > 0 ? <Text style={styles.warning}>{`수집 실패 ${fullJob.failedCharacterIds.length}명`}</Text> : null}
                  {fullJob.message ? <Text style={styles.text}>{fullJob.message}</Text> : null}
                  {busy ? <SyncAction label="현재 캐릭터 후 중지" action={sync.onStopCharacterSync} /> : null}
                  {fullJob.status === 'stopped' ? <SyncAction label="이어하기" action={sync.onResumeCharacterSync} /> : null}
                </>
              ) : null}
              {sync.characterSyncError ? <Text accessibilityRole="alert" style={styles.warning}>{sync.characterSyncError}</Text> : null}
              <SyncAction label="동기화 상태 다시 확인" action={sync.onCheckCharacterSync} />
            </SectionCard>
          ) : null}
          {fullJob?.status === 'completed' && !fullNeedsDetail ? (
            <Text style={styles.note}>
              {`${characterSyncTitle(fullJob.syncMode)} 완료 · ${fullJob.syncedCount}/${fullJob.rosterCount}`}
            </Text>
          ) : null}
          {!job && state.status === 'running' ? <Text style={styles.text}>전체 설정 동기화를 시작하고 있습니다.</Text> : null}
          {deepNeedsDetail ? <CharacterRecoveryPanel characterHub={characterHub} /> : null}
          {!deepNeedsDetail && job?.status === 'COMPLETED' && !busy ? (
            <Text style={styles.note}>
              {`최근 캐릭터 설정 동기화 완료${completedCharacterName ? ` · ${completedCharacterName}` : ''} · 원래 설정 복원됨`}
            </Text>
          ) : null}
          <Text style={styles.note}>화면을 닫아도 진행 중인 동기화와 원본 복구는 계속됩니다.</Text>
        </ScrollView>
      </AppModal>
    </>
  );
}

function SyncAction({ label, action, disabled = false }: {
  label: string;
  action?: () => Promise<unknown>;
  disabled?: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!action) return null;
  return (
    <>
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: disabled || submitting }}
        disabled={disabled || submitting}
        onPress={() => {
          if (disabled || submitting) return;
          setSubmitting(true);
          setError(null);
          void action().catch((cause: unknown) => setError(toUserFacingErrorMessage(cause))).finally(() => setSubmitting(false));
        }}
        style={({ pressed }) => [
          styles.action,
          (disabled || submitting) && styles.disabled,
          pressed && !(disabled || submitting) && styles.pressed,
        ]}
      >
        <Text style={styles.actionText}>{label}</Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={styles.warning}>{error}</Text> : null}
    </>
  );
}

const fullSyncLabels = { pending: '준비 중', running: '진행 중', stopped: '중지됨', completed: '완료', failed: '실패' };

const styles = StyleSheet.create({
  trigger: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surface,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  triggerText: {
    flexShrink: 1,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
  },
  warning: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.warning,
  },
  modalScreen: {
    backgroundColor: theme.colors.background,
    padding: 0,
    gap: 0,
  },
  header: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.header,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  content: {
    paddingTop: theme.layout.screenPadding,
    paddingHorizontal: theme.layout.screenPadding,
    gap: theme.layout.sectionGap,
    paddingBottom: theme.spacing.xxl,
  },
  text: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  countText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  note: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  action: {
    minHeight: theme.control.touch,
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    backgroundColor: theme.colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: theme.control.touch,
  },
  actionText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
    textAlign: 'center',
  },
  disabled: { opacity: 0.48 },
});
