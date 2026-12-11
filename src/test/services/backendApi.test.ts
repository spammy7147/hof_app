import assert from 'node:assert/strict';
import Module from 'node:module';
import { after, afterEach, describe, it } from 'node:test';

import type { CaptchaChallengeResponse } from '../../main/types/api';

type BackendApiModule = typeof import('../../main/services/backendApi');

const moduleLoader = Module as typeof Module & {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};
const originalModuleLoad = moduleLoader._load;
let platformOS: 'ios' | 'android' | 'web' = 'ios';

moduleLoader._load = function loadWithReactNativeStub(
  this: unknown,
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === 'react-native') {
    return { Platform: { get OS() { return platformOS; } } };
  }
  return originalModuleLoad.call(this, request, parent, isMain);
};

let backendApiModulePromise: Promise<BackendApiModule> | null = null;
const originalFetch = globalThis.fetch;
const originalBroadcastChannel = globalThis.BroadcastChannel;
const extensionGlobal = globalThis as typeof globalThis & { chrome?: unknown };
const originalChrome = extensionGlobal.chrome;
const activeClients: Array<{ dispose: () => void }> = [];

afterEach(() => {
  while (activeClients.length > 0) {
    activeClients.pop()?.dispose();
  }
  FakeBroadcastChannel.reset();
  platformOS = 'ios';
  globalThis.fetch = originalFetch;
  globalThis.BroadcastChannel = originalBroadcastChannel;
  extensionGlobal.chrome = originalChrome;
});

after(() => {
  moduleLoader._load = originalModuleLoad;
});

describe('BackendApiClient pure unit and contract tests', () => {
  it('rejects plaintext or invalid backend URLs in production and strips trailing slashes', async () => {
    const { normalizeBackendBaseUrl } = await loadBackendApi();

    assert.throws(() => normalizeBackendBaseUrl('http://api.example.com/', true), /HTTPS/);
    assert.throws(() => normalizeBackendBaseUrl('not-a-url', true), /HTTPS URL/);
    assert.equal(normalizeBackendBaseUrl('https://api.example.com///', true), 'https://api.example.com');
    assert.equal(normalizeBackendBaseUrl('http://10.0.2.2:8080/', false), 'http://10.0.2.2:8080');
  });

  it('uses the public HOF API as the production default base URL', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalConfiguredUrl = process.env.EXPO_PUBLIC_HOF_BACKEND_URL;
    process.env.NODE_ENV = 'production';
    delete process.env.EXPO_PUBLIC_HOF_BACKEND_URL;

    try {
      const { BackendApiClient } = await loadBackendApi();
      const client = track(new BackendApiClient(undefined, memoryTokenStorage()));
      assert.equal(client.baseUrl, 'https://api-hof.spammy.app');
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      if (originalConfiguredUrl === undefined) {
        delete process.env.EXPO_PUBLIC_HOF_BACKEND_URL;
      } else {
        process.env.EXPO_PUBLIC_HOF_BACKEND_URL = originalConfiguredUrl;
      }
    }
  });

  it('stores only the native refresh token and sends the access token as Bearer authorization', async () => {
    const { BackendApiClient } = await loadBackendApi();
    const storage = memoryTokenStorage();
    const requests: CapturedRequest[] = [];
    const responses = [
      tokenResponse('access-1', 'refresh-1'),
      makeStatusPayload(),
    ];
    globalThis.fetch = (async (url: RequestInfo | URL, init: RequestInit = {}) => {
      requests.push({ url: String(url), init });
      return mockResponse(responses.shift());
    }) as unknown as typeof fetch;
    const client = track(new BackendApiClient('http://backend.test', storage));

    await client.login({ loginId: 'hof-id', password: 'hof-password' });
    await client.fetchStatus();

    assert.equal(storage.value, 'refresh-1');
    assert.equal(requests[0]?.url, 'http://backend.test/api/auth/login');
    assert.equal(requests[0]?.init.body, '{"loginId":"hof-id","password":"hof-password","clientType":"NATIVE"}');
    assert.equal(readHeader(requests[1]?.init.headers, 'Authorization'), 'Bearer access-1');
  });

  it('uses the refresh-token body flow inside a Chrome extension web page', async () => {
    const { BackendApiClient } = await loadBackendApi();
    platformOS = 'web';
    extensionGlobal.chrome = { runtime: { id: 'extension-id' } };
    const storage = memoryTokenStorage();
    let loginBody: string | null = null;
    globalThis.fetch = (async (_url: RequestInfo | URL, init: RequestInit = {}) => {
      loginBody = String(init.body);
      return mockResponse(tokenResponse('access-1', 'refresh-1'));
    }) as unknown as typeof fetch;
    const client = track(new BackendApiClient('http://backend.test', storage));

    await client.login({ loginId: 'hof-id', password: 'hof-password' });

    assert.equal(loginBody, '{"loginId":"hof-id","password":"hof-password","clientType":"NATIVE"}');
    assert.equal(storage.value, 'refresh-1');
  });

  it('uses one single-flight refresh request for concurrent 401 responses and retries each once', async () => {
    const { BackendApiClient } = await loadBackendApi();
    const storage = memoryTokenStorage('refresh-old');
    const bothInitial401s = deferred<void>();
    const refreshResponse = deferred<Response>();
    let refreshCalls = 0;
    const authorizationHeaders: Array<string | null> = [];
    globalThis.fetch = (async (url: RequestInfo | URL, init: RequestInit = {}) => {
      if (String(url).endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
        return refreshResponse.promise;
      }
      const authorization = readHeader(init.headers, 'Authorization');
      authorizationHeaders.push(authorization);
      if (authorizationHeaders.length === 2) bothInitial401s.resolve();
      return authorization === 'Bearer access-new'
        ? mockResponse(makeStatusPayload())
        : mockResponse({ code: 'AUTH_TOKEN_INVALID', message: '로그인이 필요합니다.' }, 401);
    }) as unknown as typeof fetch;
    const client = track(new BackendApiClient('http://backend.test', storage));
    const sessionEvents: unknown[] = [];
    client.subscribeSessionRefreshEvents((event) => sessionEvents.push(event));

    const statuses = Promise.all([client.fetchStatus(), client.fetchStatus()]);
    await bothInitial401s.promise;
    refreshResponse.resolve(mockResponse(tokenResponse('access-new', 'refresh-new')));
    await statuses;

    assert.equal(refreshCalls, 1);
    assert.equal(storage.value, 'refresh-new');
    assert.deepEqual(authorizationHeaders, [null, null, 'Bearer access-new', 'Bearer access-new']);
    assert.deepEqual(sessionEvents, [{ type: 'refresh-succeeded' }]);
  });

  it('recovers a web refresh grace conflict (409) from the token broadcast by another tab', async () => {
    const { BackendApiClient } = await loadBackendApi();
    platformOS = 'web';
    globalThis.BroadcastChannel = FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    const firstRefreshResponse = deferred<Response>();
    const secondRefreshRequested = deferred<void>();
    let refreshCalls = 0;

    globalThis.fetch = (async (url: RequestInfo | URL, init: RequestInit = {}) => {
      const requestUrl = String(url);
      if (requestUrl.endsWith('/api/auth/login')) {
        return mockResponse(tokenResponse('access-old'));
      }
      if (requestUrl.endsWith('/api/auth/refresh')) {
        refreshCalls += 1;
        if (refreshCalls === 1) return firstRefreshResponse.promise;
        secondRefreshRequested.resolve();
        return mockResponse({
          code: 'REFRESH_RETRY_REQUIRED',
          message: '다른 요청에서 로그인 정보가 갱신되었습니다.',
        }, 409);
      }
      return readHeader(init.headers, 'Authorization') === 'Bearer access-new'
        ? mockResponse(makeStatusPayload())
        : mockResponse({ code: 'AUTH_TOKEN_INVALID', message: '로그인이 필요합니다.' }, 401);
    }) as unknown as typeof fetch;

    const firstTab = track(new BackendApiClient('http://backend.test', memoryTokenStorage()));
    const secondTab = track(new BackendApiClient('http://backend.test', memoryTokenStorage()));
    await firstTab.login({ loginId: 'hof-id', password: 'hof-password' });
    await secondTab.login({ loginId: 'hof-id', password: 'hof-password' });

    const statuses = Promise.all([firstTab.fetchStatus(), secondTab.fetchStatus()]);
    await secondRefreshRequested.promise;
    firstRefreshResponse.resolve(mockResponse(tokenResponse('access-new')));
    const [firstStatus, secondStatus] = await statuses;

    assert.equal(refreshCalls, 2);
    assert.equal(firstStatus.playerName, '공민이');
    assert.equal(secondStatus.playerName, '공민이');
  });

  it('blocks authenticated mutations while session recovery is waiting but allows GET reads', async () => {
    const { BackendApiClient, SessionRecoveryMutationBlockedError } = await loadBackendApi();
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return mockResponse({ entries: [] });
    }) as unknown as typeof fetch;
    const client = track(new BackendApiClient('http://backend.test'));
    client.setSessionMutationsBlocked(true);

    await assert.rejects(
      client.changeUnifiedAutomationState('pause'),
      SessionRecoveryMutationBlockedError,
    );
    await assert.rejects(
      client.submitTownAction('/api/town/fishing/catch', { candidateId: 'fish-1' }),
      SessionRecoveryMutationBlockedError,
    );

    assert.equal(fetchCalls, 0);
    await client.fetchUnifiedAutomation();
    assert.equal(fetchCalls, 1);
  });

  it('discards stale refresh results finishing after logout or after a new login starts', async () => {
    const { BackendApiClient } = await loadBackendApi();

    const logoutStorage = memoryTokenStorage('refresh-old');
    const refreshForLogout = deferred<Response>();
    globalThis.fetch = (async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/api/auth/refresh')) return refreshForLogout.promise;
      if (String(url).endsWith('/api/auth/logout')) return mockResponse(null, 204);
      throw new Error(`Unexpected request: ${String(url)}`);
    }) as unknown as typeof fetch;
    const logoutClient = track(new BackendApiClient('http://backend.test', logoutStorage));
    const restoringBeforeLogout = logoutClient.restoreSession();
    await logoutClient.logout();
    refreshForLogout.resolve(mockResponse(tokenResponse('stale-access', 'stale-refresh')));
    await restoringBeforeLogout;
    assert.equal(logoutClient.getAccessToken(), null);
    assert.equal(logoutStorage.value, null);

    const reloginStorage = memoryTokenStorage('refresh-old');
    const refreshForRelogin = deferred<Response>();
    globalThis.fetch = (async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/api/auth/refresh')) return refreshForRelogin.promise;
      if (String(url).endsWith('/api/auth/login')) return mockResponse(tokenResponse('new-access', 'new-refresh'));
      throw new Error(`Unexpected request: ${String(url)}`);
    }) as unknown as typeof fetch;
    const reloginClient = track(new BackendApiClient('http://backend.test', reloginStorage));
    const restoringBeforeLogin = reloginClient.restoreSession();
    await reloginClient.login({ loginId: 'new-account', password: 'password' });
    refreshForRelogin.resolve(mockResponse(tokenResponse('stale-access', 'stale-refresh')));
    await restoringBeforeLogin;
    assert.equal(reloginClient.getAccessToken(), 'new-access');
    assert.equal(reloginStorage.value, 'new-refresh');
  });

  it('does not publish observed status headers or refresh events from an expired auth epoch', async () => {
    const { BackendApiClient } = await loadBackendApi();
    const client = track(new BackendApiClient('http://backend.test', memoryTokenStorage('old-refresh')));
    const firstResponse = deferred<Response>();
    const observed: unknown[] = [];
    const refreshEvents: unknown[] = [];
    client.subscribeHofStatus((status) => observed.push(status));
    client.subscribeSessionRefreshEvents((event) => refreshEvents.push(event));

    globalThis.fetch = (async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/api/auth/login')) {
        return mockResponse(tokenResponse('new-access', 'new-refresh'));
      }
      return firstResponse.promise;
    }) as unknown as typeof fetch;

    const staleRequest = client.fetchStatus();
    await client.login({ loginId: 'new-account', password: 'password' });
    firstResponse.resolve(mockResponse(makeStatusPayload(), 200, {
      'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({
        playerName: '이전 계정',
        funds: 100,
        timeCurrent: 20,
        timeMax: 30,
        work: 'Nothing',
        auction: 'Nothing',
        observedAt: '2026-12-11T00:00:00Z',
      })),
    }));

    await assert.rejects(staleRequest, /로그인 세션이 변경/);
    assert.deepEqual(observed, []);
    assert.deepEqual(refreshEvents, []);
  });

  it('cancels refresh before posting if local session is cleared while loading refresh token', async () => {
    const { BackendApiClient } = await loadBackendApi();
    const loadStarted = deferred<void>();
    const storedToken = deferred<string | null>();
    const requests: string[] = [];
    const client = track(new BackendApiClient('http://backend.test', {
      ...memoryTokenStorage('old-refresh'),
      load: () => {
        loadStarted.resolve();
        return storedToken.promise;
      },
    }));
    globalThis.fetch = (async (url: RequestInfo | URL) => {
      requests.push(new URL(String(url)).pathname);
      return mockResponse(tokenResponse('should-not-happen'));
    }) as unknown as typeof fetch;

    const restoring = client.restoreSession();
    await loadStarted.promise;
    await client.clearLocalSession();
    storedToken.resolve('old-refresh');
    await restoring;

    assert.deepEqual(requests, []);
    assert.equal(client.getAccessToken(), null);
  });

  it('persists a failed remote logout and completes it before later session restore or login', async () => {
    const { BackendApiClient, BackendApiError } = await loadBackendApi();
    const storage = memoryTokenStorage('refresh-old');
    const calls: Array<{ path: string; body: unknown }> = [];
    let logoutAttempts = 0;
    globalThis.fetch = (async (url: RequestInfo | URL, init: RequestInit = {}) => {
      const path = new URL(String(url)).pathname;
      const body = init.body ? JSON.parse(String(init.body)) : null;
      calls.push({ path, body });
      if (path === '/api/auth/logout') {
        logoutAttempts += 1;
        if (logoutAttempts === 1) throw new Error('network unavailable');
        return mockResponse(null, 204);
      }
      if (path === '/api/auth/login') {
        return mockResponse(tokenResponse('next-access', 'next-refresh'));
      }
      throw new Error(`Unexpected path: ${path}`);
    }) as unknown as typeof fetch;
    const client = track(new BackendApiClient('http://backend.test', storage));

    await assert.rejects(client.logout(), /network unavailable/);
    assert.equal(storage.value, null);
    assert.equal(storage.pendingLogout, 'refresh-old');

    await assert.rejects(
      client.restoreSession(),
      (error: unknown) => error instanceof BackendApiError && error.code === 'AUTH_TOKEN_INVALID',
    );
    assert.equal(logoutAttempts, 2);
    assert.equal(storage.pendingLogout, null);

    // Also verify login() drains any persisted pending logout before posting /api/auth/login.
    storage.pendingLogout = 'stale-refresh';
    await client.login({ loginId: 'hof-id', password: 'hof-password' });
    assert.deepEqual(calls.slice(-2), [
      { path: '/api/auth/logout', body: { refreshToken: 'stale-refresh' } },
      { path: '/api/auth/login', body: { loginId: 'hof-id', password: 'hof-password', clientType: 'NATIVE' } },
    ]);
    assert.equal(storage.pendingLogout, null);
  });

  it('clears local credentials even when storage reads or pending-logout persistence fail during logout', async () => {
    const { BackendApiClient } = await loadBackendApi();
    let removeCalls = 0;
    const loadFailingStorage = {
      async load(): Promise<string | null> { throw new Error('read failed'); },
      async save(): Promise<void> {},
      async remove(): Promise<void> { removeCalls += 1; },
    };
    globalThis.fetch = (async () => mockResponse(null, 204)) as unknown as typeof fetch;
    const clientA = track(new BackendApiClient('http://backend.test', loadFailingStorage));
    await clientA.logout();
    assert.equal(clientA.getAccessToken(), null);
    assert.equal(removeCalls, 1);

    let stored: string | null = 'refresh-old';
    let logoutBody: unknown = null;
    const pendingFailingStorage = {
      async load() { return stored; },
      async save(token: string) { stored = token; },
      async remove() { stored = null; },
      async savePendingLogout(): Promise<void> { throw new Error('write failed'); },
      async removePendingLogout(): Promise<void> {},
    };
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      logoutBody = JSON.parse(String(init?.body));
      return mockResponse(null, 204);
    }) as unknown as typeof fetch;
    const clientB = track(new BackendApiClient('http://backend.test', pendingFailingStorage));
    await clientB.logout();
    assert.equal(stored, null);
    assert.deepEqual(logoutBody, { refreshToken: 'refresh-old' });
  });

  it('ignores late web token broadcasts after logout or disposal', async () => {
    const { BackendApiClient } = await loadBackendApi();
    platformOS = 'web';
    globalThis.BroadcastChannel = FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    let loginCount = 0;
    globalThis.fetch = (async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/api/auth/login')) {
        loginCount += 1;
        return mockResponse(tokenResponse(`access-${loginCount}`));
      }
      if (String(url).endsWith('/api/auth/logout')) return mockResponse(null, 204);
      throw new Error(`Unexpected request: ${String(url)}`);
    }) as unknown as typeof fetch;

    const firstTab = track(new BackendApiClient('http://backend.test', memoryTokenStorage()));
    const secondTab = track(new BackendApiClient('http://backend.test', memoryTokenStorage()));
    await firstTab.login({ loginId: 'hof-id', password: 'pw' });
    await secondTab.login({ loginId: 'hof-id', password: 'pw' });

    await firstTab.logout();
    await secondTab.login({ loginId: 'hof-id', password: 'pw' });
    assert.equal(firstTab.getAccessToken(), null);

    secondTab.dispose();
    await firstTab.login({ loginId: 'hof-id', password: 'pw' });
    assert.equal(secondTab.getAccessToken(), 'access-3');
  });

  it('blocks duplicate manual actions and publishes busy state transitions until settlement', async () => {
    const { BackendApiClient, ManualActionBusyError } = await loadBackendApi();
    const pending = deferred<Response>();
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return pending.promise;
    }) as unknown as typeof fetch;
    const client = track(new BackendApiClient('http://backend.test'));
    const states: boolean[] = [];
    const unsubscribe = client.subscribeManualActionState((state) => states.push(state));

    const first = client.submitTownAction('/api/town/fishing/catch', { candidateId: 'fish-1' });
    await assert.rejects(
      client.submitTownAction('/api/town/fishing/catch', { candidateId: 'fish-1' }),
      ManualActionBusyError,
    );
    assert.equal(fetchCalls, 1);
    assert.deepEqual(states, [false, true]);

    pending.resolve(mockResponse({ status: 'SUCCESS', messages: [] }));
    await first;
    assert.deepEqual(states, [false, true, false]);
    unsubscribe();
  });

  it('preserves backward compatibility when API responses add unknown fields or omit optional fields', async () => {
    const { BackendApiClient, parseObservedHofStatusHeader } = await loadBackendApi();

    // 1. Extra unknown fields in JSON response + omitted optional fields in observed status header
    const observedHeader = encodeURIComponent(JSON.stringify({
      playerName: '공민이',
      funds: 1200,
      timeCurrent: 80,
      timeMax: 100,
      work: 'Nothing',
      auction: 'Nothing',
      observedAt: '2026-12-11T00:00:00Z',
      unknownServerField: { nested: true },
    }));
    assert.equal(parseObservedHofStatusHeader(observedHeader)?.playerName, '공민이');
    assert.equal(parseObservedHofStatusHeader('not-json%'), null);
    assert.equal(parseObservedHofStatusHeader(encodeURIComponent(JSON.stringify({ playerName: '공민이' }))), null);

    const observed: unknown[] = [];
    globalThis.fetch = (async (url: RequestInfo | URL) => {
      const path = new URL(String(url)).pathname;
      if (path === '/api/status') {
        return mockResponse({
          ...makeStatusPayload(),
          futureBanner: 'v2-extra',
        }, 200, { 'X-HOF-Observed-Status': observedHeader });
      }
      if (path === '/api/quests') {
        return mockResponse([
          {
            questKey: 'quest-omitted-rewards',
            name: '보상 누락 퀘스트',
            state: 'ACTIVE',
            section: 'ACTIVE',
            sourceOrder: 0,
            missions: [],
            actionNo: null,
            futureMetadata: 123,
          },
          {
            questKey: 'quest-mixed-rewards',
            name: '혼합 보상 퀘스트',
            state: 'AVAILABLE',
            section: 'AVAILABLE',
            sourceOrder: 1,
            missions: [],
            actionNo: null,
            rewards: ['Gold ×10', null, 99, '   ', 'Potion'],
          },
        ]);
      }
      if (path === '/api/app-releases/android/latest') {
        return mockResponse({
          updateAvailable: true,
          extraReleaseHint: 'ignore-me',
          release: {
            versionCode: 47,
            versionName: '1.0.0+47',
            fileSize: 1024,
            sha256: 'a'.repeat(64),
            gitRevision: 'b'.repeat(40),
            jenkinsBuild: 47,
            publishedAt: '2026-08-03T00:00:00Z',
            downloadUrl: '/api/app-releases/android/47/download',
            extraArtifactField: true,
          },
        });
      }
      if (path === '/api/captcha/current') {
        return mockResponse(makeCaptchaChallenge({ imageUrl: '//cdn.example/captcha.png' }));
      }
      throw new Error(`Unexpected path: ${path}`);
    }) as unknown as typeof fetch;

    const client = track(new BackendApiClient('https://backend.test/'));
    client.subscribeHofStatus((status) => observed.push(status));

    const status = await client.fetchStatus();
    assert.equal(status.playerName, '공민이');
    assert.equal(observed.length, 1);

    const quests = await client.fetchQuests();
    assert.deepEqual(quests[0]?.rewards, []);
    assert.deepEqual(quests[1]?.rewards, ['Gold ×10', 'Potion']);

    const release = await client.fetchLatestAndroidRelease(46);
    assert.equal(release.release.downloadUrl, 'https://backend.test/api/app-releases/android/47/download');

    const captcha = await client.fetchCurrentCaptcha();
    assert.equal(captcha?.imageUrl, 'https://cdn.example/captcha.png');
  });

  it('falls back safely on malformed, non-JSON, empty, or partial error payloads and parses Retry-After', async () => {
    const { BackendApiClient, BackendApiError } = await loadBackendApi();
    const client = track(new BackendApiClient('http://backend.test'));

    // Standard JSON error + numeric Retry-After
    globalThis.fetch = (async () => mockResponse(
      { code: 'RATE_LIMITED', message: '잠시 후 다시 시도해 주세요.', extra: true },
      429,
      { 'Retry-After': '37' },
    )) as unknown as typeof fetch;
    await assert.rejects(
      client.fetchStatus(),
      (error: unknown) => {
        assert.ok(error instanceof BackendApiError);
        assert.equal(error.statusCode, 429);
        assert.equal(error.code, 'RATE_LIMITED');
        assert.equal(error.message, '잠시 후 다시 시도해 주세요.');
        assert.equal(error.retryAfterSeconds, 37);
        return true;
      },
    );

    // Non-JSON HTML/plain error payload + invalid Retry-After
    globalThis.fetch = (async () => ({
      ok: false,
      status: 502,
      headers: new Headers({ 'Retry-After': 'not-a-valid-header' }),
      text: async () => '<html>Bad Gateway</html>',
    }) as Response) as unknown as typeof fetch;
    await assert.rejects(
      client.fetchStatus(),
      (error: unknown) => {
        assert.ok(error instanceof BackendApiError);
        assert.equal(error.statusCode, 502);
        assert.equal(error.code, null);
        assert.equal(error.message, '요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요. (HTTP 502)');
        assert.equal(error.retryAfterSeconds, null);
        return true;
      },
    );

    // JSON object with blank code/message and non-string fields
    globalThis.fetch = (async () => mockResponse(
      { code: '   ', message: 12345 },
      500,
    )) as unknown as typeof fetch;
    await assert.rejects(
      client.fetchStatus(),
      (error: unknown) => {
        assert.ok(error instanceof BackendApiError);
        assert.equal(error.statusCode, 500);
        assert.equal(error.code, null);
        assert.equal(error.message, '요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요. (HTTP 500)');
        return true;
      },
    );

    // Empty body on 503
    globalThis.fetch = (async () => mockResponse(null, 503)) as unknown as typeof fetch;
    await assert.rejects(
      client.fetchStatus(),
      (error: unknown) => {
        assert.ok(error instanceof BackendApiError);
        assert.equal(error.statusCode, 503);
        assert.equal(error.code, null);
        assert.equal(error.message, '요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요. (HTTP 503)');
        return true;
      },
    );
  });
});

function loadBackendApi(): Promise<BackendApiModule> {
  backendApiModulePromise ??= import('../../main/services/backendApi');
  return backendApiModulePromise;
}

function track<T extends { dispose: () => void }>(client: T): T {
  activeClients.push(client);
  return client;
}

type CapturedRequest = {
  url: string;
  init: RequestInit;
};

function makeStatusPayload() {
  return {
    accountId: 1,
    playerName: '공민이',
    funds: 100,
    timeCurrent: 100,
    timeMax: 100,
    work: 'Nothing',
    auction: 'Nothing',
    observedAt: '2026-12-11T00:00:00Z',
  };
}

function makeCaptchaChallenge(
  overrides: Partial<CaptchaChallengeResponse> = {},
): CaptchaChallengeResponse {
  return {
    id: 3,
    accountId: 1,
    status: 'DETECTED',
    prompt: 'Enter captcha',
    imageUrl: null,
    sourceUrl: 'https://hof.example/captcha',
    preparationVersion: 0,
    createdAt: '2026-07-10T00:00:00Z',
    answeredAt: null,
    ...overrides,
  };
}

function tokenResponse(accessToken: string, refreshToken?: string) {
  return {
    accessToken,
    tokenType: 'Bearer',
    accessTokenExpiresAt: '2026-12-11T00:30:00Z',
    ...(refreshToken ? { refreshToken } : {}),
    refreshTokenExpiresAt: '2027-01-10T00:00:00Z',
  };
}

function mockResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => (body == null ? '' : JSON.stringify(body)),
  } as Response;
}

function memoryTokenStorage(initialValue: string | null = null) {
  return {
    value: initialValue,
    pendingLogout: null as string | null,
    async load() {
      return this.value;
    },
    async save(token: string) {
      this.value = token;
    },
    async remove() {
      this.value = null;
    },
    async loadPendingLogout() {
      return this.pendingLogout;
    },
    async savePendingLogout(token: string | null) {
      this.pendingLogout = token ?? 'WEB_COOKIE';
    },
    async removePendingLogout() {
      this.pendingLogout = null;
    },
  };
}

function readHeader(headers: HeadersInit | undefined, name: string): string | null {
  if (!headers) return null;
  return new Headers(headers).get(name);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

class FakeBroadcastChannel {
  private static readonly channels = new Map<string, Set<FakeBroadcastChannel>>();
  readonly name: string;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;

  constructor(name: string) {
    this.name = name;
    const peers = FakeBroadcastChannel.channels.get(name) ?? new Set<FakeBroadcastChannel>();
    peers.add(this);
    FakeBroadcastChannel.channels.set(name, peers);
  }

  postMessage(message: unknown): void {
    for (const peer of FakeBroadcastChannel.channels.get(this.name) ?? []) {
      if (peer !== this) peer.onmessage?.({ data: message } as MessageEvent<unknown>);
    }
  }

  close(): void {
    FakeBroadcastChannel.channels.get(this.name)?.delete(this);
  }

  static reset(): void {
    FakeBroadcastChannel.channels.clear();
  }
}
