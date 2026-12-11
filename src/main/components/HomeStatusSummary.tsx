import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Settings } from 'lucide-react-native';

import {
  estimateActionTime,
  formatActionTime,
  formatPlayerDisplayName,
  formatStatusBarFunds,
  formatStatusBarStateValue,
} from '../domain/hofStatus';
import { theme } from '../styles/theme';
import type { HofObservedStatusResponse } from '../types/api';

type HomeStatusSummaryProps = {
  status: HofObservedStatusResponse | null;
  onOpenSettings: () => void;
};

/**
 * 홈 대시보드 상단에 플레이어와 게임 상태를 요약한다.
 *
 * 전역 고정 헤더가 아니므로 홈을 스크롤하면 다른 콘텐츠와 함께 사라진다.
 */
export function HomeStatusSummary({
  status,
  onOpenSettings,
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

  const playerName = status?.playerName
    ? formatPlayerDisplayName(status.playerName)
    : '플레이어 정보 확인 중';
  const timeText = estimatedTime == null ? '-' : formatActionTime(estimatedTime);
  const timeFull = estimatedTime != null && estimatedTime.max > 0 && estimatedTime.current >= estimatedTime.max;
  const fundsText = status?.funds == null ? '$-' : formatStatusBarFunds(status.funds);
  const workText = formatStatusBarStateValue(status?.work);
  const auctionText = formatStatusBarStateValue(status?.auction);

  return (
    <View accessibilityLabel="홈 게임 상태" style={styles.container}>
      <View style={styles.topRow}>
        <Text
          numberOfLines={1}
          style={styles.playerName}
        >
          {playerName}
        </Text>
        <Pressable
          accessibilityLabel="앱 설정 열기"
          accessibilityRole="button"
          onPress={onOpenSettings}
          style={({ pressed }) => [
            styles.settingsButton,
            pressed && styles.settingsButtonPressed,
          ]}
        >
          <Settings color={theme.colors.textMuted} size={20} strokeWidth={1.75} />
        </Pressable>
      </View>

      <View style={styles.metrics}>
        <View style={styles.metricRow}>
          <Text style={styles.metricLabel}>Time</Text>
          <Text style={[styles.metricValue, timeFull && styles.metricValueHealthy]}>{timeText}</Text>
        </View>
        <View style={styles.metricRow}>
          <Text style={styles.metricLabel}>Fund</Text>
          <Text
            numberOfLines={1}
            style={styles.fundsValue}
          >
            {fundsText}
          </Text>
        </View>
      </View>

      <Text
        style={styles.subStatusText}
      >
        Work {workText} · Auction {auctionText}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomColor: theme.colors.borderSubtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: theme.spacing.sm,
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
  settingsButton: {
    alignItems: 'center',
    borderRadius: theme.radius.md,
    height: theme.control.touch,
    justifyContent: 'center',
    width: theme.control.touch,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  settingsButtonPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: theme.spacing.xxl,
    rowGap: theme.spacing.xs,
  },
  metricRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: theme.spacing.md,
    minWidth: 0,
    flexShrink: 0,
  },
  metricLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  metricValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.fontWeight.semibold,
  },
  metricValueHealthy: {
    color: theme.colors.success,
  },
  fundsValue: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.fontWeight.bold,
    flexGrow: 0,
    flexShrink: 0,
  },
  subStatusText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
});
