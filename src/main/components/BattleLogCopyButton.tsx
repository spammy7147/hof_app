import * as Clipboard from 'expo-clipboard';
import { Check, CircleAlert, Copy } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { theme } from '../styles/theme';
import { PrimaryButton } from './PrimaryButton';

type CopyStatus = 'idle' | 'copying' | 'copied' | 'error';

export function BattleLogCopyButton({ url, iconOnly = false }: { url: string; iconOnly?: boolean }) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const request = useRef(0);
  const writing = useRef(false);
  useEffect(() => {
    setStatus('idle');
    return () => {
      request.current += 1;
      writing.current = false;
    };
  }, [url]);
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus('idle'), 2_000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    if (writing.current) return;
    const requestId = ++request.current;
    writing.current = true;
    setStatus('copying');
    let outcome: CopyStatus = 'error';
    try {
      if (await Clipboard.setStringAsync(url)) outcome = 'copied';
    } catch {
      outcome = 'error';
    } finally {
      if (requestId === request.current) {
        writing.current = false;
        setStatus(outcome);
      }
    }
  }

  const label = status === 'copied' ? '복사됨' : status === 'error' ? '복사 실패 · 다시 시도' : '링크 복사';
  const busy = status === 'copying';
  if (!iconOnly) {
    return <PrimaryButton label={label} loading={busy} onPress={() => { void copy(); }} size="compact" variant="secondary" />;
  }
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={() => { void copy(); }}
      style={({ pressed }) => [
        styles.button,
        status === 'copied' && styles.copied,
        pressed && styles.pressed,
      ]}
    >
      {busy ? <ActivityIndicator color={theme.colors.primary} size="small" /> :
        status === 'copied' ? <Check aria-hidden color={theme.colors.success} size={16} /> :
        status === 'error' ? <CircleAlert aria-hidden color={theme.colors.danger} size={16} /> :
        <Copy aria-hidden color={theme.colors.textSecondary} size={16} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: theme.control.touchTarget,
    minHeight: theme.control.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    backgroundColor: theme.colors.surfaceAlt,
  },
  copied: {
    backgroundColor: theme.colors.successSoft,
    borderColor: theme.colors.borderSubtle,
  },
  pressed: { backgroundColor: theme.colors.surfacePressed },
});
