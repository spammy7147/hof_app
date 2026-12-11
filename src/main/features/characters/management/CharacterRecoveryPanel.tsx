import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { AppModal } from '../../../components/AppModal';
import { SectionCard } from '../../../components/SectionCard';
import type { CharacterManagementHubResource } from '../../../domain/characterManagementHubModule';
import { theme } from '../../../styles/theme';
import type { CharacterOperationJob } from '../../../types/api';

export function CharacterRecoveryPanel({ characterHub }: { characterHub: CharacterManagementHubResource }) {
  const state = characterHub.deepSync;
  const job = state.job;
  const actions = characterHub.actions;
  if (!job && !state.errorMessage) return null;
  const busy = state.recoveryBusy || state.status === 'running';
  const executing = job?.status === 'RUNNING' || job?.status === 'PENDING';
  const restored = job?.recoveryStatus === 'RESTORED';
  const collectionIncomplete = job?.collectionStatus === 'FAILED' || job?.collectionStatus === 'INCOMPLETE';
  const collectionMessage = job?.collectionMessage || (collectionIncomplete ? job?.message : null);
  const errorMessage = restored && (state.errorMessage === job?.message || state.errorMessage === collectionMessage)
    ? null : state.errorMessage;
  const lastStep = job?.deepSync?.progress.at(-1);
  const restoring = job?.recoveryStatus === 'RESTORING' || (executing && job?.collectionStatus === 'FAILED');
  const needsReview = !executing && job && ['REQUIRED', 'RESTORING', 'UNAVAILABLE'].includes(job.recoveryStatus ?? '');
  const canRetry = needsReview && job.recoveryStatus !== 'UNAVAILABLE' && job.canRetryRecovery !== false;
  const preview = state.preview?.jobId === job?.id ? state.preview : null;
  const characterName = characterHub.characters.find((character) => character.id === job?.targetCharacterId)?.name;
  const button = (label: string, action: (() => Promise<void>) | undefined, disabled = false) => action && (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(busy || disabled) }}
      disabled={Boolean(busy || disabled)}
      onPress={() => void action()}
      style={({ pressed }) => [
        styles.button,
        (busy || disabled) && styles.disabled,
        pressed && !(busy || disabled) && styles.pressed,
      ]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
  return (
    <SectionCard title={`전체 설정 동기화${job ? ` #${job.id}${characterName ? ` · ${characterName}` : ''}` : ''}`}>
      {job ? (
        <>
          <Text style={styles.text}>{`수집: ${collectionLabel(job)}`}</Text>
          <Text style={styles.text}>{`원본 복구: ${recoveryLabel(job)}`}</Text>
          {restored && job.collectionStatus === 'COMPLETED' ? (
            <Text style={styles.text}>
              전체 설정 동기화를 완료했고 시작 전 설정으로 복원했습니다.
            </Text>
          ) : null}
          {restored && collectionIncomplete ? (
            <Text style={styles.text}>
              설정 수집을 완료하지 못했지만 시작 전 설정으로 복원했습니다.
            </Text>
          ) : null}
          {executing ? (
            <Text style={styles.note}>서버에서 작업을 진행 중입니다. 아래 버튼으로 최신 상태를 확인할 수 있습니다.</Text>
          ) : null}
          {job.recoveryStatus === 'ACCEPTED' ? (
            <Text style={styles.note}>확인한 현재 상태로 작업을 종료했습니다. 자동화는 자동 재개하지 않았습니다.</Text>
          ) : null}
          {collectionMessage && (restored || collectionMessage !== errorMessage) ? (
            <Text style={styles.note}>
              {restored ? `이전 수집 실패 사유: ${collectionMessage}` : collectionMessage}
            </Text>
          ) : null}
          {executing ? (
            <Text style={styles.note}>
              {restoring ? '시작 전 설정 복원 중' : lastStep?.phase === 'RESTORE' ? '시작 전 설정 복원 확인'
                : lastStep ? `${phaseLabels[lastStep.phase]} · ${lastStep.completedSteps}/${lastStep.totalSteps}` : '작업 시작 중'}
            </Text>
          ) : null}
        </>
      ) : null}
      {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
      {button('작업 상태 다시 확인', actions.checkRecovery)}
      {canRetry ? button('보존된 원본으로 복구 재시도', actions.retryRecovery, executing) : null}
      {needsReview ? button('원본 서버의 현재 상태 확인', actions.previewRecovery, executing) : null}
      <AppModal
        accessibilityLabel="현재 서버 설정 확인"
        animationType="slide"
        backdropDismissible={!busy}
        cardStyle={styles.sheetCard}
        onClose={() => {
          actions.dismissRecoveryPreview?.();
        }}
        presentation="sheet"
        visible={preview != null}
      >
        {preview ? (
          <>
            <Pressable
              accessible
              accessibilityRole="button"
              accessibilityLabel="현재 상태 수락 취소"
              disabled={Boolean(busy)}
              accessibilityState={{ disabled: Boolean(busy) }}
              style={({ pressed }) => [styles.button, Boolean(busy) && styles.disabled, pressed && !busy && styles.pressed]}
              onPress={actions.dismissRecoveryPreview}
            >
              <Text style={styles.buttonText}>취소</Text>
            </Pressable>
            <ScrollView contentContainerStyle={styles.previewContent} style={styles.previewScroll}>
              <Text accessibilityRole="header" style={styles.title}>현재 서버 설정 확인</Text>
              <Text style={styles.text}>{preview.name}</Text>
              <Text style={styles.note}>작업 #{preview.jobId} · {new Date(preview.observedAt).toLocaleString()} 관측</Text>
              <Text style={styles.sectionLabel}>장비</Text>
              {preview.equipment.length === 0 ? <Text style={styles.note}>장착 장비 없음</Text>
                : preview.equipment.map((item, index) => <Text key={`${item.slot}-${index}`} style={styles.note}>{item.name}</Text>)}
              <Text style={styles.sectionLabel}>행동 패턴</Text>
              {preview.patterns.map((row) => (
                <Text key={row.index} style={styles.note}>
                  {row.index + 1}. {row.judgeText || row.judge} {row.quantityText || row.quantity} → {row.skillText || row.skill}
                </Text>
              ))}
              <Text style={styles.text}>위치 · {positionLabel(preview.positionGuard.selectedPosition)} / 호위 · {preview.positionGuard.guardText || preview.positionGuard.guardValue}</Text>
              <Text style={styles.note}>이 설정을 현재 상태로 수락해 작업을 종료합니다. 최초 설정의 복원 성공으로 기록하지 않으며 자동화를 정지합니다. 수락 시 서버 상태를 다시 확인합니다.</Text>
              {button('이 상태로 종료하고 자동화 정지', actions.acceptRecovery)}
            </ScrollView>
          </>
        ) : null}
      </AppModal>
    </SectionCard>
  );
}

function collectionLabel(job: CharacterOperationJob): string {
  const status = job.collectionStatus ?? (job.status === 'COMPLETED' ? 'COMPLETED' : 'UNKNOWN');
  return { NOT_STARTED: '시작 전', INCOMPLETE: '일부 저장됨', COMPLETED: '완료', FAILED: '실패', UNKNOWN: '확인 필요' }[status];
}

function recoveryLabel(job: CharacterOperationJob): string {
  if ((job.status === 'RUNNING' || job.status === 'PENDING') && job.recoveryStatus === 'REQUIRED') {
    return '수집 후 시작 전 설정으로 복원 예정';
  }
  return job.recoveryStatus ? {
    NOT_STARTED: '원격 변경 전', REQUIRED: '복구 필요', RESTORING: '복원 중 · 아직 확인되지 않음',
    RESTORED: '복원 완료', UNAVAILABLE: '원본 없음 · 현재 상태 확인 필요', ACCEPTED: '현재 상태 수락',
  }[job.recoveryStatus] : '확인 정보 없음';
}

function positionLabel(value: string): string {
  return ({ front: '전열', back: '후열' } as Record<string, string>)[value] ?? value;
}

const phaseLabels = { CURRENT: '현재 설정 확인', SAVED_PATTERN: '저장 패턴 수집', EQUIPMENT_PRESET: '장비 저장 수집', RESTORE: '원본 복원 확인', COMPLETED: '전체 작업 완료' };

const styles = StyleSheet.create({
  title: {
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
  },
  sectionLabel: {
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
  },
  text: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  note: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
  error: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  button: {
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  buttonText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primary,
    textAlign: 'center',
    fontWeight: theme.fontWeight.semibold,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  disabled: { opacity: 0.48 },
  sheetCard: { maxHeight: '88%' },
  previewScroll: { flexShrink: 1, maxHeight: 480 },
  previewContent: { paddingVertical: theme.spacing.sm, gap: theme.spacing.md },
});
