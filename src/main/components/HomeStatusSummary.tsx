import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Info, Settings } from 'lucide-react-native';

import { describeCaptchaPassMaintenance } from '../domain/captchaPassMaintenance';
import {
  estimateActionTime,
  formatActionTime,
  formatPlayerDisplayName,
  formatStatusBarFunds,
  formatStatusBarStateValue,
} from '../domain/hofStatus';
import type { CaptchaPassResource } from '../features/captcha/useCaptchaPassMaintenance';
import { theme } from '../styles/theme';
import type { HofObservedStatusResponse } from '../types/api';

type HomeStatusSummaryProps = {
  status: HofObservedStatusResponse | null;
  onOpenSettings: () => void;
  onOpenCaptcha?: () => void;
  passMaintenance?: CaptchaPassResource;
  rulesOpen?: boolean;
  onToggleRules?: () => void;
};

/**
 * 홈 허브 상단에 고정되는 계정 상태 크롬 바이다.
 *
 * 플레이어명·설정 진입 버튼과 함께 Time·Fund·통행증 3열 지표 칩을 한눈에 제공한다.
 */
export function HomeStatusSummary({
  status,
  onOpenSettings,
  onOpenCaptcha,
  passMaintenance,
  rulesOpen = false,
  onToggleRules,
}: HomeStatusSummaryProps) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const intervalId = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(intervalId);
  }, []);

  const estimatedTime = useMemo(() => {
    if (status?.timeCurrent == null || status.timeMax == null) return null;
    const observedAt = Date.parse(status.observedAt);
    if (Number.isNaN(observedAt)) {
      return { current: status.timeCurrent, max: status.timeMax };
    }

    return estimateActionTime(
      {
        current: status.timeCurrent,
        max: status.timeMax,
        observedAt,
      },
      now,
    );
  }, [now, status]);

  const passDescription = useMemo(() => {
    const state = passMaintenance?.state ?? null;
    if (state == null) return null;
    return describeCaptchaPassMaintenance(state, now);
  }, [now, passMaintenance?.state]);

  const playerName = status?.playerName
    ? formatPlayerDisplayName(status.playerName)
    : 'spammy ZeroHOF';
  const timeText = estimatedTime == null ? '-' : formatActionTime(estimatedTime);
  const timeFull = estimatedTime != null && estimatedTime.max > 0 && estimatedTime.current >= estimatedTime.max;
  const fundsText = status?.funds == null ? '$-' : formatStatusBarFunds(status.funds);
  const workText = formatStatusBarStateValue(status?.work);
  const auctionText = formatStatusBarStateValue(status?.auction);

  const passState = passMaintenance?.state ?? null;
  const passAlert = Boolean(passMaintenance?.warning) || passState?.passState === 'REQUIRED';
  const passValid = passState?.passState === 'VALID';
  const compactRemaining = passDescription?.remainingLabel
    ? passDescription.remainingLabel.replace(/\s*\d+초$/, '').trim() || passDescription.remainingLabel
    : null;
  const passChipValue = passAlert
    ? '직접 인증'
    : passValid && compactRemaining && compactRemaining !== '확인되지 않음'
      ? compactRemaining
      : passDescription?.stateLabel ?? '확인 중';
  const onPressPassChip = passMaintenance?.manualAvailable && onOpenCaptcha
    ? onOpenCaptcha
    : onOpenSettings;

  return (
    <View accessibilityLabel="홈 게임 상태" style={styles.container}>
      <View style={styles.topRow}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={styles.playerName}
        >
          {playerName}
        </Text>
        <View style={styles.topActions}>
          {onToggleRules ? (
            <Pressable
              accessibilityLabel="자동화 실행 규칙 보기"
              accessibilityRole="button"
              accessibilityState={{ expanded: rulesOpen }}
              onPress={onToggleRules}
              style={({ pressed }) => [
                styles.iconButton,
                rulesOpen && styles.iconButtonActive,
                pressed && styles.iconButtonPressed,
              ]}
            >
              <Info
                color={rulesOpen ? theme.colors.primary : theme.colors.textMuted}
                size={18}
                strokeWidth={1.75}
              />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityLabel="앱 설정 열기"
            accessibilityRole="button"
            onPress={onOpenSettings}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && styles.iconButtonPressed,
            ]}
          >
            <Settings color={theme.colors.textSecondary} size={18} strokeWidth={1.75} />
          </Pressable>
        </View>
      </View>

      <View style={styles.chipsRow}>
        <View style={styles.metricChip}>
          <Text numberOfLines={1} style={styles.metricLabel}>Time</Text>
          <Text style={[styles.metricValue, timeFull && styles.metricValueHealthy]}>
            {timeText}
          </Text>
        </View>
        <View style={styles.metricChip}>
          <Text numberOfLines={1} style={styles.metricLabel}>Fund</Text>
          <Text style={styles.fundsValue}>
            {fundsText}
          </Text>
        </View>
        {passMaintenance ? (
          <Pressable
            accessibilityLabel={`통행증 상태 ${passChipValue}, ${passMaintenance.manualAvailable ? '직접 인증 열기' : '설정 열기'}`}
            accessibilityRole="button"
            onPress={onPressPassChip}
            style={({ pressed }) => [
              styles.metricChip,
              passAlert && styles.metricChipAlert,
              pressed && styles.metricChipPressed,
            ]}
          >
            <Text numberOfLines={1} style={[styles.metricLabel, passAlert && styles.metricLabelAlert]}>통행증</Text>
            <Text
              style={[
                styles.metricValue,
                passValid && styles.metricValueHealthy,
                passAlert && styles.metricValueWarning,
              ]}
            >
              {passChipValue}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Text numberOfLines={1} style={styles.subStatusText}>
        Work {workText} · Auction {auctionText}
      </Text>
    </View>
  );
}

const iconTarget = Platform.OS === 'android' ? theme.control.touchAndroid : theme.control.touch;

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.header,
    borderBottomColor: theme.colors.borderSubtle,
    borderBottomWidth: 1,
    gap: theme.spacing.md,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.lg,
  },
  topRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
    minHeight: theme.control.touch,
  },
  playerName: {
    color: theme.colors.text,
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.title,
    lineHeight: theme.lineHeight.title,
    fontWeight: theme.fontWeight.bold,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.lg,
    flexShrink: 0,
  },
  iconButton: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: iconTarget,
    minWidth: iconTarget,
  },
  iconButtonActive: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  iconButtonPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  metricChip: {
    flex: 1,
    minWidth: 0,
    minHeight: theme.control.primary,
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    justifyContent: 'center',
  },
  metricChipAlert: {
    backgroundColor: theme.colors.warningSoft,
    borderColor: theme.colors.warningBorder,
  },
  metricChipPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  metricLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  metricLabelAlert: {
    color: theme.colors.warning,
  },
  metricValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.fontWeight.bold,
  },
  metricValueHealthy: {
    color: theme.colors.success,
  },
  metricValueWarning: {
    color: theme.colors.warning,
  },
  fundsValue: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.fontWeight.bold,
  },
  subStatusText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
  },
});
