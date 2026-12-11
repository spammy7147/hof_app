import { useEffect, useState } from 'react';
import { BackHandler, Linking, StyleSheet, Text, View } from 'react-native';

import { BattleLogCopyButton } from '../components/BattleLogCopyButton';
import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { SectionCard } from '../components/SectionCard';
import { safeBattleLogUrl } from '../domain/battleLogs';
import { theme } from '../styles/theme';

export type BattleLogDetailScreenProps = {
  active?: boolean;
  title: string;
  url: string;
  html?: string;
  notice?: string;
  archiveOnly?: boolean;
  onBack: () => void;
};

/** 웹에서 HTML 보관본을 표시·다운로드하고 원본 링크는 새 창으로 연다. */
export function BattleLogDetailScreen({ active = true, title, url, html, notice, archiveOnly, onBack }: BattleLogDetailScreenProps) {
  const [openError, setOpenError] = useState(false);
  const liveUrl = safeBattleLogUrl(url);
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler?.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription?.remove();
  }, [active, onBack]);

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={title}
        onBack={onBack}
        backAccessibilityLabel="돌아가기"
        right={html ? (
          <PrimaryButton
            label="HTML 저장"
            size="compact"
            onPress={() => {
              const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
              const link = document.createElement('a');
              link.href = blobUrl;
              link.download = 'defeated-battle-log.html';
              link.click();
              setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            }}
          />
        ) : undefined}
      />
      {notice ? <Text style={styles.message}>{notice}</Text> : null}
      {liveUrl ? (
        <View style={styles.linkActions}>
          <BattleLogCopyButton url={liveUrl} />
        </View>
      ) : null}
      {html ? (
        <iframe
          title="보관된 전투 HTML"
          sandbox=""
          srcDoc={html}
          style={{ flex: 1, width: '100%', border: 0, backgroundColor: theme.colors.webDocumentBg }}
        />
      ) : archiveOnly || !liveUrl ? (
        <SectionCard style={styles.panel}>
          <Text style={styles.message}>{archiveOnly ? '상세 보관본이 없습니다.' : '원본 전투 로그 주소를 확인할 수 없습니다.'}</Text>
        </SectionCard>
      ) : (
        <SectionCard style={styles.panel}>
          <Text style={styles.message}>웹에서는 원본 전투 로그를 새 창으로 엽니다.</Text>
          <PrimaryButton label="상세 보기" onPress={() => {
            setOpenError(false);
            void Linking.openURL(liveUrl).catch(() => setOpenError(true));
          }} />
          {openError ? <Text accessibilityRole="alert" style={styles.error}>원본 전투 로그를 열지 못했습니다.</Text> : null}
        </SectionCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    gap: theme.layout.sectionGap,
    padding: theme.layout.screenPadding,
  },
  linkActions: { alignItems: 'flex-end' },
  error: { color: theme.colors.danger, fontSize: theme.fontSize.body },
  panel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.lg,
  },
  message: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    textAlign: 'center',
  },
});
