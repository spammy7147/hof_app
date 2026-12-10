import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { HofCharacter, TypedAutomationAggregateResponse } from '../../main/types/api';
import { App, api, fileSystem, installer, refreshTokenStorage, ui } from './nativeApp';

afterEach(async () => {
  await ui.cleanup();
  await api.clearLocalSession();
});

it('로그인한 사용자가 홈에서 계정을 확인하고 설정에서 로그아웃한다', async (t) => {
  const { writes } = serveBackend(t);
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.type(await ui.screen.findByPlaceholderText('HOF ID'), 'scenario');
  await user.type(ui.screen.getByPlaceholderText('비밀번호'), 'scenario-password');
  await user.press(ui.screen.getByRole('button', { name: '로그인' }));
  assert.ok(await ui.screen.findByText('시나리오 계정'));
  assert.equal(await refreshTokenStorage.load(), 'scenario-refresh');

  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(await refreshTokenStorage.load(), null);
  assert.deepEqual(writes, [
    ['/api/auth/login', { loginId: 'scenario', password: 'scenario-password', clientType: 'NATIVE' }],
    ['/api/auth/logout', { refreshToken: 'scenario-refresh' }],
  ]);
});

it('저장된 세션으로 홈에 돌아와 자동화를 실행하고 일시정지·재개한 뒤 정지한다', async (t) => {
  const { writes } = serveBackend(t);
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '실행' }));
  assert.ok(await ui.screen.findByText('실행 중'));
  await user.press(ui.screen.getByRole('button', { name: '일시정지' }));
  assert.ok(await ui.screen.findByText('일시정지'));
  await user.press(ui.screen.getByRole('button', { name: '실행' }));
  assert.ok(await ui.screen.findByText('실행 중'));
  await user.press(ui.screen.getByRole('button', { name: '정지' }));
  assert.ok(await ui.screen.findByText('중지됨'));
  assert.deepEqual(writes.map(([path]) => path), [
    '/api/auth/refresh', '/api/automation/unified/start', '/api/automation/unified/pause',
    '/api/automation/unified/resume', '/api/automation/unified/stop',
  ]);
});

it('필수 업데이트가 있으면 앱 진입을 막고 다운로드한 APK를 Android 설치 화면에 넘긴다', async (t) => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => {
    if (previousEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else process.env.NODE_ENV = previousEnv;
  });
  const { writes } = serveBackend(t, 47);
  const download = t.mock.method(fileSystem, 'downloadAsync');
  const open = t.mock.method(installer, 'startActivityAsync');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText(/새 버전 1\.0\.47/));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  await ui.userEvent.setup().press(ui.screen.getByRole('button', { name: '업데이트' }));
  await ui.waitFor(() => assert.equal(open.mock.callCount(), 1));
  assert.deepEqual(download.mock.calls.map(call => call.arguments), [
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
  ]);
  assert.deepEqual(open.mock.calls[0].arguments, [
    'android.intent.action.VIEW',
    { data: 'content://scenario/hof-update-47.apk', flags: 1, type: 'application/vnd.android.package-archive' },
  ]);
  assert.deepEqual(writes, []);
});

it('파티 프리셋에 쓰인 새 ID는 안내를 표시하고 같은 입력으로 연결을 다시 시도할 수 있다', async (t) => {
  const oldCharacter: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '기존 캐릭터', job: '전사',
    level: 10, patternSlotCount: 1, lifecycle: 'MISSING', revision: 'old',
  };
  const linkedCharacter: HofCharacter = { ...oldCharacter, hofCharacterId: '202', lifecycle: 'ACTIVE', revision: 'new' };
  const detail = '새 캐릭터를 사용하는 파티 프리셋을 수정한 뒤 다시 시도해 주세요. 원정 파티';
  let referenced = true;
  const { writes } = serveBackend(t, 46, (method, path) => {
    if (method === 'GET' && path === '/api/characters') {
      return Response.json(referenced ? [oldCharacter] : [linkedCharacter]);
    }
    if (method === 'POST' && path === '/api/characters/identity/link') {
      return referenced
        ? Response.json({
          code: 'CHARACTER_LINK_PRESET_CONFLICT', message: detail,
          details: { affectedPresets: [{ id: 5, name: '원정 파티' }] },
        }, { status: 409 })
        : Response.json([linkedCharacter]);
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  await user.press(await ui.screen.findByRole('button', { name: '사라짐' }));
  await user.press(await ui.screen.findByRole('button', { name: '새 ID 연결' }));
  await user.type(ui.screen.getByLabelText('새 HOF 캐릭터 ID'), '202');
  await user.press(ui.screen.getByRole('button', { name: '연결' }));

  assert.ok(await ui.screen.findByText(detail));
  assert.ok(ui.screen.getByDisplayValue('202'));
  referenced = false;
  await user.press(ui.screen.getByRole('button', { name: '연결' }));

  await ui.waitFor(() => assert.equal(ui.screen.queryByText('새 HOF ID 연결'), null));
  assert.deepEqual(writes.filter(([path]) => path === '/api/characters/identity/link'), [
    ['/api/characters/identity/link', { characterId: 17, newHofCharacterId: '202' }],
    ['/api/characters/identity/link', { characterId: 17, newHofCharacterId: '202' }],
  ]);
});

function serveBackend(
  t: TestContext,
  versionCode = 46,
  respond?: (method: string, path: string) => Response | undefined,
) {
  const writes: [string, unknown][] = [];
  const aggregate: TypedAutomationAggregateResponse = {
    entries: [],
    runtime: {
      lifecycle: 'STOPPED', stopReason: null, nextAttemptAt: null, warnings: [], lastError: null,
      currentAction: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null },
    },
  };
  const states = new Map<string, typeof aggregate.runtime.lifecycle>([
    ['/api/automation/unified/start', 'RUNNING'], ['/api/automation/unified/pause', 'PAUSED'],
    ['/api/automation/unified/resume', 'RUNNING'], ['/api/automation/unified/stop', 'STOPPED'],
  ]);
  const homeData: Record<string, unknown> = {
    '/api/status': {
      accountId: 1, playerName: '시나리오 계정', funds: 1000, timeCurrent: 80, timeMax: 100, work: '', auction: '',
      totalCharacterCount: 0, synchronizedCharacterCount: 0, characterSyncRequired: false, observedAt: '2026-09-04T00:00:00Z',
    },
    '/api/automation/unified': aggregate,
    '/api/characters': [], '/api/characters/sync-jobs/current': null, '/api/characters/operation-jobs/current': { job: null },
    '/api/party-presets/catalog': { folders: [], presets: [] },
    '/api/captcha/pass-maintenance': { enabled: false, lifecycleState: 'DISABLED', passState: 'UNKNOWN', userActionRequired: false },
  };
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const method = init?.method ?? 'GET';
    assert.equal(url.origin, 'https://backend.test');
    if (method === 'POST') writes.push([path, init?.body ? JSON.parse(String(init.body)) : null]);
    if (method === 'POST' && (path === '/api/auth/login' || path === '/api/auth/refresh')) {
      return Response.json({
        accessToken: 'scenario-access', tokenType: 'Bearer', refreshToken: 'scenario-refresh',
        accessTokenExpiresAt: '2060-01-01T00:00:00Z', refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (method === 'POST' && path === '/api/auth/logout') return new Response(null, { status: 204 });
    if (method === 'GET' && path === '/api/app-releases/android/latest') {
      assert.equal(url.searchParams.get('currentVersionCode'), '46');
      return Response.json({ updateAvailable: versionCode > 46, release: {
        versionCode, versionName: `1.0.${versionCode}`, downloadUrl: `/api/app-releases/android/${versionCode}/download`,
        fileSize: 128, sha256: 'a'.repeat(64), gitRevision: 'b'.repeat(40), jenkinsBuild: versionCode, publishedAt: '2026-09-04T00:00:00Z',
      } });
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer scenario-access');
    const scenarioResponse = respond?.(method, path);
    if (scenarioResponse) return scenarioResponse;
    if (method === 'GET' && Object.hasOwn(homeData, path)) return Response.json(homeData[path]);
    const next = states.get(path);
    if (method === 'POST' && next) {
      aggregate.runtime.lifecycle = next;
      aggregate.runtime.stopReason = next === 'STOPPED' ? 'MANUAL_STOP' : null;
      return Response.json(aggregate);
    }
    return new Response(null, { status: 404 });
  });
  return { writes };
}
