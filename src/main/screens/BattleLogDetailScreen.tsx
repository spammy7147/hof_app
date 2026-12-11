import { Linking, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '../components/PrimaryButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { SectionCard } from '../components/SectionCard';
import { theme } from '../styles/theme';

export type BattleLogDetailScreenProps = {
  title: string;
  url: string;
  html?: string;
  notice?: string;
  archiveOnly?: boolean;
  onBack: () => void;
};

/** 웹에서 HTML 보관본을 표시·다운로드하고 원본 링크는 새 창으로 연다. */
export function BattleLogDetailScreen({ title, url, html, notice, archiveOnly, onBack }: BattleLogDetailScreenProps) {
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
      {html ? (
        <iframe
          title="보관된 전투 HTML"
          sandbox=""
          srcDoc={html}
          style={{ flex: 1, width: '100%', border: 0, backgroundColor: theme.colors.webDocumentBg }}
        />
      ) : archiveOnly ? (
        <SectionCard style={styles.panel}>
          <Text style={styles.message}>상세 보관본이 없습니다.</Text>
        </SectionCard>
      ) : (
        <SectionCard style={styles.panel}>
          <Text style={styles.message}>웹에서는 원본 전투 로그를 새 창으로 엽니다.</Text>
          <PrimaryButton label="상세 보기" onPress={() => { void Linking.openURL(url); }} />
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
