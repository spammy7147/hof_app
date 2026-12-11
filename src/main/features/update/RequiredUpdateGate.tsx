import * as Application from 'expo-application';
import { File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '../../components/PrimaryButton';
import type { BackendApiClient } from '../../services/backendApi';
import type { AndroidReleaseResponse } from '../../types/api';
import { theme } from '../../styles/theme';

type UpdateApi = Pick<BackendApiClient, 'fetchLatestAndroidRelease'>;

type Props = {
  api: UpdateApi;
  children: ReactNode;
};

type GateState =
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'required'; release: AndroidReleaseResponse; message: string | null }
  | { kind: 'checkingFailed'; message: string }
  | { kind: 'installing'; release: AndroidReleaseResponse };

function requiresAndroidUpdateCheck(): boolean {
  return Platform.OS === 'android' && process.env.NODE_ENV === 'production';
}

/** 운영 Android APK가 최신 필수 버전인지 확인하기 전에는 앱 본문을 마운트하지 않는다. */
export function RequiredUpdateGate({ api, children }: Props) {
  const [state, setState] = useState<GateState>(() => (
    requiresAndroidUpdateCheck() ? { kind: 'checking' } : { kind: 'ready' }
  ));
  const updateInProgressRef = useRef(false);
  const lastCheckedAtRef = useRef(0);

  const checkForUpdate = useCallback(async (silent = false) => {
    if (!requiresAndroidUpdateCheck()) {
      setState({ kind: 'ready' });
      return;
    }

    if (!silent) setState({ kind: 'checking' });
    lastCheckedAtRef.current = Date.now();
    try {
      const currentVersionCode = parseAndroidVersionCode(Application.nativeBuildVersion);
      const latest = await api.fetchLatestAndroidRelease(currentVersionCode);
      setState((current) => {
        if (current.kind === 'installing') return current;
        if (latest.release.versionCode <= currentVersionCode) return { kind: 'ready' };
        const message = current.kind === 'required' && current.release.versionCode === latest.release.versionCode
          ? current.message
          : null;
        return { kind: 'required', release: latest.release, message };
      });
    } catch {
      if (silent) return;
      setState({
        kind: 'checkingFailed',
        message: '최신 버전을 확인하지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.',
      });
    }
  }, [api]);

  useEffect(() => {
    if (!requiresAndroidUpdateCheck()) return;
    void checkForUpdate();
  }, [checkForUpdate]);

  useEffect(() => {
    if (!requiresAndroidUpdateCheck()) return undefined;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active'
        && !updateInProgressRef.current
        && Date.now() - lastCheckedAtRef.current >= ACTIVE_RECHECK_INTERVAL_MS
      ) {
        void checkForUpdate(true);
      }
    });
    return () => subscription.remove();
  }, [checkForUpdate]);

  const blocked = state.kind !== 'ready' && state.kind !== 'checking';
  useEffect(() => {
    if (!blocked || Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => subscription.remove();
  }, [blocked]);

  const installUpdate = useCallback(async (release: AndroidReleaseResponse) => {
    if (updateInProgressRef.current) return;
    updateInProgressRef.current = true;
    setState({ kind: 'installing', release });
    let apk: File | undefined;
    let failureMessage = '업데이트 파일을 내려받지 못했습니다.';
    try {
      apk = new File(Paths.cache, `hof-update-${release.versionCode}.apk`);
      const download = await File.downloadFileAsync(release.downloadUrl, apk, { idempotent: true });
      failureMessage = '설치 화면을 열지 못했습니다.';
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: download.contentUri,
        flags: 1,
        type: APK_MEDIA_TYPE,
      });
    } catch {
      updateInProgressRef.current = false;
      setState({
        kind: 'required',
        release,
        message: failureMessage,
      });
      return;
    } finally {
      try {
        if (apk?.exists) apk.delete();
      } catch (error) {
        console.warn('Could not remove the temporary update APK.', error);
      }
    }
    // 설치 화면에서 돌아오면 종료하고, 다음 실행에서 설치된 versionCode를 검사한다.
    BackHandler.exitApp();
  }, []);

  if (state.kind === 'ready') return children;

  if (state.kind === 'checking') {
    return (
      <UpdateScreen
        description="최신 앱 버전을 확인하고 있습니다."
        title="버전 확인 중"
      />
    );
  }

  if (state.kind === 'checkingFailed') {
    return (
      <UpdateScreen
        description={state.message}
        primaryLabel="다시 확인"
        onPrimary={() => { void checkForUpdate(); }}
        onExit={BackHandler.exitApp}
        title="버전 확인 필요"
      />
    );
  }

  const release = state.release;
  const errorMessage = state.kind === 'required' ? state.message : null;
  const installing = state.kind === 'installing';
  return (
    <UpdateScreen
      description={`새 버전 ${formatReleaseVersionName(release.versionName)}이 준비되었습니다. 업데이트 후 앱을 이용할 수 있습니다.`}
      errorMessage={errorMessage}
      installing={installing}
      primaryLabel={errorMessage ? '다시 시도' : '업데이트'}
      onPrimary={() => { void installUpdate(release); }}
      onExit={BackHandler.exitApp}
      title="필수 업데이트"
    />
  );
}

type UpdateScreenProps = {
  title: string;
  description: string;
  errorMessage?: string | null;
  primaryLabel?: string;
  installing?: boolean;
  onPrimary?: () => void;
  onExit?: () => void;
};

function UpdateScreen({
  title,
  description,
  errorMessage,
  primaryLabel,
  installing = false,
  onPrimary,
  onExit,
}: UpdateScreenProps) {
  return (
    <ScrollView contentContainerStyle={styles.screenContent} style={styles.screen}>
      <View accessibilityViewIsModal style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        <Text style={styles.description}>{description}</Text>
        {errorMessage ? (
          <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.description, styles.error]}>
            {errorMessage}
          </Text>
        ) : null}
        {primaryLabel && onPrimary ? (
          <PrimaryButton
            label={installing ? '업데이트 준비 중' : primaryLabel}
            loading={installing}
            onPress={onPrimary}
            style={styles.button}
          />
        ) : null}
        {onExit ? (
          <PrimaryButton
            disabled={installing}
            label="앱 종료"
            onPress={onExit}
            variant="secondary"
            style={styles.button}
          />
        ) : null}
      </View>
      <StatusBar style="light" />
    </ScrollView>
  );
}

export function parseAndroidVersionCode(nativeBuildVersion: string | null): number {
  if (nativeBuildVersion == null || !/^\d+$/.test(nativeBuildVersion)) {
    throw new Error('Android versionCode is unavailable.');
  }
  const versionCode = Number(nativeBuildVersion);
  if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
    throw new Error('Android versionCode is invalid.');
  }
  return versionCode;
}

export function formatReleaseVersionName(versionName: string): string {
  const legacy = /^(\d+)\.(\d+)\.0\+(\d+)$/.exec(versionName.trim());
  return legacy ? `${legacy[1]}.${legacy[2]}.${legacy[3]}` : versionName;
}

const APK_MEDIA_TYPE = 'application/vnd.android.package-archive';
const ACTIVE_RECHECK_INTERVAL_MS = 60_000;

const styles = StyleSheet.create({
  screen: {
    backgroundColor: theme.colors.background,
    flex: 1,
  },
  screenContent: {
    alignItems: 'center',
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    maxWidth: 480,
    padding: theme.spacing.xl,
    width: '100%',
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    fontWeight: '800',
    marginBottom: theme.spacing.md,
    textAlign: 'center',
  },
  description: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.section,
    marginBottom: theme.spacing.xl,
    textAlign: 'center',
  },
  error: {
    color: theme.colors.danger,
  },
  button: {
    marginTop: theme.spacing.sm,
    minWidth: theme.control.touch,
  },
});
