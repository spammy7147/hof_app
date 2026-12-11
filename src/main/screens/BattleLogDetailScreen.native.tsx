import { useEffect } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import { BattleLogCopyButton } from '../components/BattleLogCopyButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { safeBattleLogUrl } from '../domain/battleLogs';
import { theme } from '../styles/theme';
import type { BattleLogDetailScreenProps } from './BattleLogDetailScreen';

/** 패배 HTML 보관본 또는 공개 로그 URL을 앱 내부 WebView로 표시한다. */
export function BattleLogDetailScreen({ active = true, title, url, html, notice, archiveOnly, onBack }: BattleLogDetailScreenProps) {
  const liveUrl = safeBattleLogUrl(url);
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [active, onBack]);

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={title}
        onBack={onBack}
        backAccessibilityLabel="돌아가기"
        style={styles.header}
      />
      {notice ? <Text style={[styles.stateText, styles.notice]}>{notice}</Text> : null}
      {liveUrl ? (
        <View style={styles.linkActions}>
          <BattleLogCopyButton url={liveUrl} />
        </View>
      ) : null}
      {!html && (archiveOnly || !liveUrl) ? (
        <View style={styles.statePanel}>
          <Text style={styles.stateText}>{archiveOnly ? '상세 보관본이 없습니다.' : '원본 전투 로그 주소를 확인할 수 없습니다.'}</Text>
        </View>
      ) : (
        <WebView
          allowsBackForwardNavigationGestures
          originWhitelist={['*']}
          javaScriptEnabled={!html}
          onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => (
            html ? request.url === 'about:blank' : safeBattleLogUrl(request.url) != null
          )}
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
          source={html ? { html } : { uri: liveUrl ?? '' }}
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
  linkActions: {
    alignItems: 'flex-end',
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
