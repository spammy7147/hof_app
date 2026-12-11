import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CompactSwitch as Switch } from '../components/CompactSwitch';
import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { CardDivider, SectionCard } from '../components/SectionCard';
import {
  describeCaptchaPassMaintenance,
  formatPassTimestamp,
} from '../domain/captchaPassMaintenance';
import type { CaptchaPassResource } from '../features/captcha/useCaptchaPassMaintenance';
import { theme } from '../styles/theme';
import { AppAlert } from '../platform/AppAlert';

type SettingsTabScreenProps = {
  authenticated: boolean;
  onBack: () => void;
  onLogout: () => void;
  onOpenCaptcha: () => void;
  passMaintenance?: CaptchaPassResource;
};

/**
 * 홈 상단에서 여는 앱 설정 화면이다.
 *
 * 수동 캡차 확인과 로그아웃 동작을 제공한다.
 */
export function SettingsTabScreen({
  authenticated,
  onBack,
  onLogout,
  onOpenCaptcha,
  passMaintenance: pass,
}: SettingsTabScreenProps) {
  const passMaintenance = pass?.state ?? null;
  const pendingPassAction = pass?.pendingAction ?? null;
  const passMaintenanceBusy = pendingPassAction != null;
  const passMaintenanceError = pass?.errorMessage ?? null;
  const onRefreshPassMaintenance = pass?.refresh;
  const onTogglePassMaintenance = pass?.updateEnabled;
  const [nowMs, setNowMs] = useState(Date.now());
  useEffect(() => {
    if (passMaintenance?.passState !== 'VALID' || passMaintenance.validUntil == null) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [passMaintenance?.passState, passMaintenance?.validUntil]);
  const passDescription = passMaintenance == null
    ? null
    : describeCaptchaPassMaintenance(passMaintenance, nowMs);
  const manualAvailable = pass?.manualAvailable ?? false;

  function confirmLogout() {
    AppAlert.alert('로그아웃할까요?', '마지막 로그인 세션이면 자동화와 통행증 자동 갱신이 인증 일시중단됩니다.', [
      { text: '취소', style: 'cancel', isPreferred: true },
      { text: '로그아웃', style: 'destructive', onPress: onLogout },
    ], { cancelable: true });
  }

  return (
    <View style={styles.container}>
      <ScreenHeader
        chrome
        backAccessibilityLabel="홈으로 돌아가기"
        onBack={onBack}
        title="앱 설정"
      />

      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        style={styles.scroller}
      >
        <View style={styles.contentColumn}>
          <SectionCard
            right={passMaintenance ? (
              <View style={styles.policyControl}>
                <Switch
                  accessibilityLabel="통행증 자동 갱신"
                  disabled={!authenticated || passMaintenanceBusy}
                  onValueChange={(enabled) => {
                    void onTogglePassMaintenance?.(enabled).catch(() => undefined);
                  }}
                  value={passMaintenance.enabled}
                />
                {pendingPassAction === 'toggle' ? (
                  <ActivityIndicator accessibilityLabel="통행증 자동 갱신 설정 변경 중"
                    accessibilityLiveRegion="polite" color={theme.colors.primary} size="small" />
                ) : null}
              </View>
            ) : <Text style={styles.mutedText}>미확인</Text>}
            title="통행증 자동 갱신"
          >
            <Text style={styles.mutedText}>
              인증 성공 후 30분~2시간 사이에 다음 인증을 예약합니다.
            </Text>

            <CardDivider />

            <View style={styles.statusGroup}>
              <Text style={styles.groupTitle}>핵심 상태</Text>
              <StatusRow label="정책" value={passDescription?.policyLabel ?? '정책 미확인'} />
              <StatusRow label="유지 상태" value={passDescription?.lifecycleLabel ?? '상태 미확인'} />
              <StatusRow label="통행증" value={passDescription?.stateLabel ?? '미확인'} />
              <StatusRow label="남은 시간" value={passDescription?.remainingLabel ?? '확인되지 않음'} />
            </View>

            {passMaintenance?.enabled && passMaintenance.lifecycleState !== 'DISABLED' ? (
              <>
                <CardDivider />
                <View style={styles.statusGroup}>
                  <Text style={styles.groupTitle}>예정 시각</Text>
                  <StatusRow label="다음 인증" value={formatPassTimestamp(passMaintenance.nextAuthenticationAt ?? null)} />
                  <StatusRow label="다음 상태 확인" value={formatPassTimestamp(passMaintenance.nextRefreshAt ?? null)} />
                </View>
              </>
            ) : null}

            <CardDivider />

            <View style={styles.statusGroup}>
              <Text style={styles.groupTitle}>최근 관측</Text>
              <StatusRow label="최근 결과" value={passDescription?.lastResultLabel ?? '기록 없음'} />
              <StatusRow
                label="최근 관측"
                value={formatPassTimestamp(passMaintenance?.observedAt ?? null)}
              />
            </View>

            {passMaintenanceError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {passMaintenanceError}
              </Text>
            ) : null}
            {!authenticated ? <Text style={styles.mutedText}>로그인이 필요합니다.</Text> : null}

            <View style={styles.actionRow}>
              <PrimaryButton
                disabled={!authenticated || passMaintenanceBusy}
                label="상태 새로고침"
                loading={pendingPassAction === 'refresh'}
                onPress={() => {
                  void onRefreshPassMaintenance?.().catch(() => undefined);
                }}
                size="compact"
                style={styles.actionButton}
                variant="secondary"
              />
              <PrimaryButton
                disabled={!authenticated || passMaintenanceBusy || !manualAvailable}
                label="직접 인증"
                onPress={onOpenCaptcha}
                size="compact"
                style={styles.actionButton}
                variant="secondary"
              />
            </View>
          </SectionCard>

          <PrimaryButton label="로그아웃" onPress={confirmLogout} variant="danger" />
        </View>
      </ScrollView>
    </View>
  );
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statusRow}>
      <Text style={styles.statusLabel}>{label}</Text>
      <Text style={styles.statusValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scroller: {
    flex: 1,
  },
  body: {
    paddingTop: theme.layout.screenPadding,
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.xxl,
  },
  contentColumn: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    gap: theme.layout.sectionGap,
  },
  mutedText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  statusGroup: {
    gap: theme.spacing.sm,
  },
  policyControl: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  groupTitle: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  statusRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: theme.spacing.md,
    justifyContent: 'space-between',
  },
  statusLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  statusValue: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    paddingTop: theme.spacing.xs,
  },
  actionButton: {
    alignSelf: 'flex-start',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
});
