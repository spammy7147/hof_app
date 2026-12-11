import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import { ScreenHeader } from '../components/ScreenHeader';
import { theme } from '../styles/theme';
import type { BattleLogDetailScreenProps } from './BattleLogDetailScreen';

/** 패배 HTML 보관본 또는 공개 로그 URL을 앱 내부 WebView로 표시한다. */
export function BattleLogDetailScreen({ title, url, html, notice, archiveOnly, onBack }: BattleLogDetailScreenProps) {
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={title}
        onBack={onBack}
        backAccessibilityLabel="돌아가기"
        style={styles.header}
      />
      {notice ? <Text style={[styles.stateText, styles.notice]}>{notice}</Text> : null}
      {!html && archiveOnly ? (
        <View style={styles.statePanel}>
          <Text style={styles.stateText}>상세 보관본이 없습니다.</Text>
        </View>
      ) : (
        <WebView
          allowsBackForwardNavigationGestures
          mixedContentMode="always"
          originWhitelist={html ? ['about:*'] : ['http://*', 'https://*']}
          javaScriptEnabled={!html}
          onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => !html || request.url === 'about:blank'}
          renderError={() => (
            <View style={styles.statePanel}>
              <Text style={styles.errorText}>전투 로그를 열지 못했습니다.</Text>
            </View>
          )}
          renderLoading={() => (
            <View style={styles.statePanel}>
              <ActivityIndicator color={theme.colors.primary} />
              <Text style={styles.stateText}>전투 로그 불러오는 중</Text>
            </View>
          )}
          setSupportMultipleWindows={false}
          source={html ? { html } : { uri: url }}
          startInLoadingState
          style={styles.webView}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    gap: theme.spacing.md,
    paddingTop: theme.layout.screenPadding,
  },
  header: {
    paddingHorizontal: theme.layout.screenPadding,
  },
  notice: {
    paddingHorizontal: theme.layout.screenPadding,
  },
  webView: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  statePanel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.background,
    padding: theme.layout.cardPadding,
  },
  stateText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
    textAlign: 'center',
  },
});
