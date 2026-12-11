import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { TypedAutomationAggregateResponse } from '../../main/types/api';

export type MutatingHttpMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RecordedBackendWrite = {
  method: MutatingHttpMethod;
  path: string;
  body: unknown;
};

export type ScenarioBackendRequest = {
  method: string;
  path: string;
  url: URL;
  init?: RequestInit;
  body: unknown;
};

export type ScenarioBackendResponder = (
  request: ScenarioBackendRequest,
) => Promise<Response | undefined> | Response | undefined;

export type ScenarioBackendOptions = {
  versionCode?: number;
  accessToken?: string;
  refreshToken?: string;
  requireAuth?: boolean;
  reads?: Record<string, unknown>;
  respond?: ScenarioBackendResponder;
  failOnUnexpectedAtCleanup?: boolean;
};

const BACKEND_ORIGIN = 'https://backend.test';
const PUBLIC_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/app-releases/android/latest',
]);

function isMutatingMethod(method: string): method is MutatingHttpMethod {
  return method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
}

function parseRequestBody(body: RequestInit['body']): unknown {
  if (body == null || body === '') return null;
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

/**
 * 앱 시나리오 테스트용 공통 백엔드 HTTP 대역이다.
 *
 * 모든 상태 변경 메서드(POST/PUT/PATCH/DELETE)를 기록하고,
 * 명시적으로 처리하지 않은 경로는 묵시적 404 대신 즉시 실패시킨다.
 */
export function serveScenarioBackend(t: TestContext, options: ScenarioBackendOptions = {}) {
  const {
    versionCode = 46,
    accessToken = 'scenario-access',
    refreshToken = 'scenario-refresh',
    requireAuth = true,
    reads = {},
    respond,
    failOnUnexpectedAtCleanup = true,
  } = options;

  const writes: RecordedBackendWrite[] = [];
  const versionChecks: number[] = [];
  const unexpectedRequests: string[] = [];

  const aggregate: TypedAutomationAggregateResponse = {
    entries: [],
    runtime: {
      lifecycle: 'STOPPED',
      stopReason: null,
      nextAttemptAt: null,
      warnings: [],
      lastError: null,
      currentAction: null,
      dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };

  const automationTransitions = new Map<string, TypedAutomationAggregateResponse['runtime']['lifecycle']>([
    ['/api/automation/unified/start', 'RUNNING'],
    ['/api/automation/unified/pause', 'PAUSED'],
    ['/api/automation/unified/resume', 'RUNNING'],
    ['/api/automation/unified/stop', 'STOPPED'],
  ]);

  const defaultReads: Record<string, unknown> = {
    '/api/status': {
      accountId: 1,
      playerName: '시나리오 계정',
      funds: 1000,
      timeCurrent: 80,
      timeMax: 100,
      work: '',
      auction: '',
      totalCharacterCount: 0,
      synchronizedCharacterCount: 0,
      characterSyncRequired: false,
      observedAt: '2026-09-04T00:00:00Z',
    },
    '/api/automation/unified': aggregate,
    '/api/automation/unified/convergence': { battleGate: null, items: [] },
    '/api/automation/unified/presets': [],
    '/api/automation/unified/presets/applied': null,
    '/api/characters': [],
    '/api/characters/sync-jobs/current': null,
    '/api/characters/operation-jobs/current': { job: null },
    '/api/party-presets/catalog': { folders: [], presets: [] },
    '/api/captcha/pass-maintenance': {
      enabled: false,
      lifecycleState: 'DISABLED',
      passState: 'UNKNOWN',
      userActionRequired: false,
    },
    ...reads,
  };

  if (failOnUnexpectedAtCleanup) {
    t.after(() => {
      assert.deepEqual(
        unexpectedRequests,
        [],
        `테스트 중 처리하지 않은 시나리오 요청이 발생했습니다: ${unexpectedRequests.join(', ')}`,
      );
    });
  }

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = parseRequestBody(init?.body);

    assert.equal(url.origin, BACKEND_ORIGIN);
    if (isMutatingMethod(method)) {
      writes.push({ method, path, body });
    }

    if (requireAuth && !PUBLIC_PATHS.has(path)) {
      assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${accessToken}`);
    }

    const customResponse = await respond?.({ method, path, url, init, body });
    if (customResponse) return customResponse;

    if (method === 'POST' && (path === '/api/auth/login' || path === '/api/auth/refresh')) {
      return Response.json({
        accessToken,
        tokenType: 'Bearer',
        refreshToken,
        accessTokenExpiresAt: '2060-01-01T00:00:00Z',
        refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      return new Response(null, { status: 204 });
    }
    if (method === 'GET' && path === '/api/app-releases/android/latest') {
      const currentVersionCode = Number(url.searchParams.get('currentVersionCode'));
      versionChecks.push(currentVersionCode);
      return Response.json({
        updateAvailable: versionCode > currentVersionCode,
        release: {
          versionCode,
          versionName: `1.0.${versionCode}`,
          downloadUrl: `/api/app-releases/android/${versionCode}/download`,
          fileSize: 128,
          sha256: 'a'.repeat(64),
          gitRevision: 'b'.repeat(40),
          jenkinsBuild: versionCode,
          publishedAt: '2026-09-04T00:00:00Z',
        },
      });
    }

    if (method === 'GET' && Object.hasOwn(defaultReads, path)) {
      return Response.json(defaultReads[path]);
    }

    const nextLifecycle = automationTransitions.get(path);
    if (method === 'POST' && nextLifecycle) {
      aggregate.runtime.lifecycle = nextLifecycle;
      aggregate.runtime.stopReason = nextLifecycle === 'STOPPED' ? 'MANUAL_STOP' : null;
      return Response.json(aggregate);
    }

    const summary = `${method} ${url.pathname}${url.search}`;
    unexpectedRequests.push(summary);
    throw new assert.AssertionError({
      message: `처리하지 않은 시나리오 요청입니다: ${summary}`,
    });
  });

  return { writes, versionChecks, unexpectedRequests };
}
