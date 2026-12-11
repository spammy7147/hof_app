import { Image } from 'expo-image';
import { AlertCircle, CheckCircle2, HelpCircle, Info } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { theme } from '../../../styles/theme';
import type { TownActionResultResponse, TownResultStatus } from '../../../types/api';
import { normalizeTownResult } from '../api/townApi';

type TownActionResultProps = {
  result: TownActionResultResponse;
  onRefresh?: () => void;
  successNoticeTitle?: string;
};

/** backend가 추출한 문구와 item만 표시하며 HOF HTML을 받을 prop 자체를 제공하지 않는다. */
export function TownActionResult({ result, onRefresh, successNoticeTitle }: TownActionResultProps) {
  const displayResult = normalizeTownResult(result);
  const [noticeVisible, setNoticeVisible] = useState(true);
  const emptyUnknown = displayResult.status === 'UNKNOWN'
    && displayResult.messages.length === 0
    && displayResult.items.length === 0;

  useEffect(() => {
    setNoticeVisible(true);
  }, [result]);

  const statusColor = statusTintColor(displayResult.status);
  const StatusIcon = statusIcon(displayResult.status);

  return (
    <AppModal
      visible={noticeVisible}
      onClose={() => setNoticeVisible(false)}
      presentation="dialog"
      accessibilityLabel={noticeAccessibilityLabel(displayResult.status, successNoticeTitle)}
      cardStyle={styles.modalCard}
      footer={(
        <>
          {displayResult.refreshRequired && onRefresh ? (
            <PrimaryButton
              label="새로고침"
              accessibilityLabel="마을 정보 새로고침"
              variant="secondary"
              size="compact"
              onPress={() => {
                setNoticeVisible(false);
                onRefresh();
              }}
              style={styles.actionButton}
            />
          ) : null}
          <PrimaryButton
            label="확인"
            accessibilityLabel="결과 확인"
            size="compact"
            onPress={() => setNoticeVisible(false)}
            style={styles.actionButton}
          />
        </>
      )}
    >
      <View
        accessibilityLabel={noticeAccessibilityLabel(displayResult.status, successNoticeTitle)}
        accessibilityRole="alert"
        style={styles.alertBody}
      >
        <View style={[styles.noticeHeader, statusSurfaceStyle(displayResult.status)]}>
          <StatusIcon color={statusColor} size={20} strokeWidth={2} />
          <Text style={[styles.noticeTitle, { color: statusColor }]}>
            {noticeTitle(displayResult.status, successNoticeTitle)}
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.noticeContent} style={styles.noticeScroll}>
          <ResultContent emptyUnknown={emptyUnknown} result={displayResult} />
        </ScrollView>
      </View>
    </AppModal>
  );
}

function ResultContent({ emptyUnknown, result }: { emptyUnknown: boolean; result: TownActionResultResponse }) {
  return (
    <>
      {result.messages.map((message, index) => (
        <Text key={`${message}-${index}`} style={styles.message}>{message}</Text>
      ))}
      {result.items.map((item, index) => (
        <View key={`${item.name}-${index}`} style={styles.item}>
          {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={styles.image} /> : null}
          <View style={styles.itemText}>
            <Text style={styles.itemName}>
              {`${item.name}${item.quantity !== null ? ` ×${item.quantity}` : ''}`}
            </Text>
            {item.detail ? <Text style={styles.detail}>{item.detail}</Text> : null}
          </View>
        </View>
      ))}
      {emptyUnknown ? <Text style={styles.message}>결과를 확인하지 못했습니다. 정보를 새로고침해 주세요.</Text> : null}
    </>
  );
}

function noticeTitle(status: TownResultStatus, successTitle?: string): string {
  if (status === 'SUCCESS') return successTitle ?? '작업 완료';
  if (status === 'FAILURE') return '작업 실패';
  if (status === 'INFORMATIONAL') return '안내';
  return '결과 확인 필요';
}

function noticeAccessibilityLabel(status: TownResultStatus, successTitle?: string): string {
  if (status === 'SUCCESS') return `${successTitle ?? '작업 완료'} 알림`;
  if (status === 'FAILURE') return '작업 실패 알림';
  if (status === 'INFORMATIONAL') return '작업 안내 알림';
  return '결과 확인 필요 알림';
}

function statusIcon(status: TownResultStatus) {
  if (status === 'SUCCESS') return CheckCircle2;
  if (status === 'FAILURE') return AlertCircle;
  if (status === 'INFORMATIONAL') return Info;
  return HelpCircle;
}

function statusTintColor(status: TownResultStatus): string {
  if (status === 'SUCCESS') return theme.colors.success;
  if (status === 'FAILURE') return theme.colors.danger;
  if (status === 'INFORMATIONAL') return theme.colors.info;
  return theme.colors.warning;
}

function statusSurfaceStyle(status: TownResultStatus) {
  if (status === 'SUCCESS') return styles.successSurface;
  if (status === 'FAILURE') return styles.failureSurface;
  if (status === 'INFORMATIONAL') return styles.infoSurface;
  return styles.warningSurface;
}

const styles = StyleSheet.create({
  modalCard: {
    maxHeight: '80%',
  },
  alertBody: {
    gap: theme.spacing.md,
  },
  noticeHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.md,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  successSurface: { backgroundColor: theme.colors.successSoft },
  failureSurface: { backgroundColor: theme.colors.dangerSoft },
  infoSurface: { backgroundColor: theme.colors.infoSoft },
  warningSurface: { backgroundColor: theme.colors.warningSoft },
  noticeTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  noticeScroll: {
    maxHeight: 280,
  },
  noticeContent: {
    gap: theme.spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
  message: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  item: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  image: {
    borderRadius: theme.radius.sm,
    height: 36,
    width: 36,
  },
  itemText: {
    flex: 1,
    minWidth: 0,
  },
  itemName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  detail: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    marginTop: theme.spacing.hairline,
  },
});
