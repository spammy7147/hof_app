import { useCallback, useEffect, useRef, useState } from 'react';

import { toUserFacingErrorMessage } from '../domain/userFacingErrors';
import { AppAlert } from '../platform/AppAlert';

type Confirmation = {
  title: string;
  message: string;
  label: string;
  destructive?: boolean;
};

export function useConfirmedAction() {
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const confirm = useCallback(({ title, message, label, destructive }: Confirmation, action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    let answered = false;
    const cancel = () => {
      if (answered) return;
      answered = true;
      locked.current = false;
    };
    const submit = async () => {
      if (answered || !mounted.current) return;
      answered = true;
      setPending(true);
      try {
        await action();
      } catch (error) {
        if (mounted.current) AppAlert.alert(`${title} 실패`, toUserFacingErrorMessage(error));
      } finally {
        locked.current = false;
        if (mounted.current) setPending(false);
      }
    };

    AppAlert.alert(title, message, [
      { text: '취소', style: 'cancel', onPress: cancel },
      { text: label, style: destructive ? 'destructive' : 'default', onPress: () => { void submit(); } },
    ], { cancelable: true, onDismiss: cancel });
  }, []);

  return { confirm, pending };
}
