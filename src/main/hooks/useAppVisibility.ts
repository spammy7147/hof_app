import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

function readIsVisible(): boolean {
  if (typeof document !== 'undefined' && typeof document.visibilityState === 'string') {
    return document.visibilityState === 'visible';
  }
  const current = AppState?.currentState;
  return current == null || current === 'active';
}

/** 앱 포그라운드(RN AppState)와 브라우저 탭 가시성(document.visibilityState)을 통합해 반환한다. */
export function useAppVisibility(): boolean {
  const [visible, setVisible] = useState<boolean>(readIsVisible);

  useEffect(() => {
    setVisible(readIsVisible());
    const hasDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    const onVisibilityChange = () => setVisible(readIsVisible());
    if (hasDocument) {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    const subscription = AppState?.addEventListener?.('change', () => {
      setVisible(readIsVisible());
    });
    return () => {
      if (hasDocument) {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      subscription?.remove();
    };
  }, []);

  return visible;
}
