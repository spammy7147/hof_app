import EventSource from 'react-native-sse';

import type { SseConnectionHandlers, SseConnectionOptions, SseSubscription } from './sseClient';

/**
 * iOS/Android에서 react-native-sse를 이용해 Spring SSE endpoint에 연결한다.
 */
export function createSseConnection(
  url: string,
  handlers: SseConnectionHandlers,
  options: SseConnectionOptions = {},
): SseSubscription {
  const eventSource = new EventSource<string>(url, {
    headers: {
      Accept: 'text/event-stream',
      ...options.headers,
    },
  });

  const listeners = handlers.eventTypes.map((eventType) => {
    const listener = (event: { type: string; data?: string | null }) => {
      handlers.onMessage({
        type: event.type,
        data: event.data ?? null,
      });
    };
    eventSource.addEventListener(eventType, listener);
    return { eventType, listener };
  });

  const onOpen = () => handlers.onOpen?.();
  const onError = (event: unknown) => handlers.onError?.(event);
  const onClose = () => handlers.onClose?.();

  eventSource.addEventListener('open', onOpen);
  eventSource.addEventListener('error', onError);
  eventSource.addEventListener('close', onClose);

  return {
    close: () => {
      listeners.forEach(({ eventType, listener }) => {
        eventSource.removeEventListener(eventType, listener);
      });
      eventSource.removeEventListener('open', onOpen);
      eventSource.removeEventListener('error', onError);
      eventSource.removeEventListener('close', onClose);
      eventSource.close();
      // react-native-sse는 error callback이 반환된 뒤에도 polling을 예약한다.
      // callback 안에서 닫은 경우 그 뒤에 생긴 예약까지 취소한다.
      queueMicrotask(() => eventSource.close());
    },
  };
}
