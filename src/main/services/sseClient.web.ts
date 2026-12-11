import type { SseConnectionHandlers, SseConnectionOptions, SseSubscription } from './sseClient';

/**
 * 브라우저 EventSource는 Authorization 헤더를 지원하지 않으므로 fetch stream으로 SSE를 읽는다.
 * 빈 줄로 구분된 event block에서 `event:`와 여러 `data:` 줄을 해석해 네이티브 구현과 같은 callback을 호출한다.
 */
export function createSseConnection(
  url: string,
  handlers: SseConnectionHandlers,
  options: SseConnectionOptions = {},
): SseSubscription {
  const controller = new AbortController();
  let closed = false;

  void fetch(url, {
    method: 'GET',
    credentials: options.credentials ?? 'omit',
    headers: {
      Accept: 'text/event-stream',
      ...options.headers,
    },
    signal: controller.signal,
  })
    .then(async (response) => {
      if (!response.ok || !response.body) throw new Error(`SSE 연결에 실패했습니다. (HTTP ${response.status})`);
      handlers.onOpen?.();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentBlockLines: string[] = [];

      const flushLines = (final: boolean) => {
        const lines = buffer.split('\n');
        buffer = final ? '' : (lines.pop() ?? '');
        for (const rawLine of lines) {
          const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
          if (line === '') {
            if (currentBlockLines.length > 0) {
              dispatchLines(currentBlockLines, handlers);
              currentBlockLines = [];
            }
          } else {
            currentBlockLines.push(line);
          }
        }
        if (final && currentBlockLines.length > 0) {
          dispatchLines(currentBlockLines, handlers);
          currentBlockLines = [];
        }
      };

      while (!closed) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        flushLines(done);
        if (done) break;
      }
    })
    .catch((error: unknown) => {
      if (!closed) handlers.onError?.(error);
    })
    .finally(() => {
      if (!closed) handlers.onClose?.();
    });

  return {
    close: () => {
      if (closed) return;
      closed = true;
      controller.abort();
      handlers.onClose?.();
    },
  };
}

function dispatchLines(lines: readonly string[], handlers: SseConnectionHandlers): void {
  let eventType = 'message';
  const data: string[] = [];
  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const separator = line.indexOf(':');
    const field = separator >= 0 ? line.slice(0, separator) : line;
    const value = separator >= 0 ? line.slice(separator + 1).replace(/^ /, '') : '';
    if (field === 'event') eventType = value;
    if (field === 'data') data.push(value);
  }
  if (!handlers.eventTypes.includes(eventType)) return;
  handlers.onMessage({ type: eventType, data: data.length > 0 ? data.join('\n') : null });
}
