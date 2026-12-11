import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import {
  api,
  application,
  backHandler,
  deviceAlert,
  DeviceFile,
  fileSystem,
  installer,
  refreshTokenStorage,
  resetNativeAppState,
} from './nativeApp';

afterEach(async () => {
  await resetNativeAppState();
});

it('resetNativeAppState는 저장소·보류 로그아웃·세션 차단·수동 잠금·네이티브 스텁을 초기 상태로 되돌린다', async (t) => {
  const requests: { method: string; path: string; body: unknown }[] = [];
  let failLogout = true;

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
    requests.push({ method, path: url.pathname, body });
    if (url.pathname === '/api/auth/login') {
      return Response.json({
        accessToken: 'dirty-access', tokenType: 'Bearer', refreshToken: 'dirty-refresh',
        accessTokenExpiresAt: '2060-01-01T00:00:00Z', refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (url.pathname === '/api/push/android/targets') {
      return Response.json({ id: 77, installationId: 'install-1', active: true });
    }
    if (url.pathname === '/api/auth/logout') {
      return failLogout
        ? Response.json({ message: '일시적 오류' }, { status: 503 })
        : new Response(null, { status: 204 });
    }
    return Response.json({ enabled: true, lifecycleState: 'ACTIVE', passState: 'VALID', userActionRequired: false });
  });

  await api.login({ loginId: 'dirty', password: 'dirty-password' });
  await api.registerAndroidPushTarget({ installationId: 'install-1', nativeToken: 'token-1' });
  await assert.rejects(api.logout(), { name: 'BackendApiError', statusCode: 503 });
  assert.equal(await refreshTokenStorage.loadPendingLogout?.(), 'dirty-refresh');

  api.setSessionMutationsBlocked(true);
  const danglingManual = api.runManualSequence(async () => new Promise<never>(() => undefined));
  void danglingManual.catch(() => undefined);

  let leakedManualNotifications = 0;
  api.subscribeManualActionState(() => { leakedManualNotifications += 1; });

  application.nativeBuildVersion = '999';
  fileSystem.Paths.cache = 'file:///dirty-cache/';
  DeviceFile.downloadFileAsync = async () => { throw new Error('dirty download'); };
  installer.startActivityAsync = async () => { throw new Error('dirty installer'); };
  backHandler.exitApp = () => { throw new Error('dirty exit'); };
  deviceAlert.alert = () => { throw new Error('dirty alert'); };

  await resetNativeAppState();
  leakedManualNotifications = 0;

  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(await refreshTokenStorage.loadPendingLogout?.(), null);
  assert.equal(application.nativeBuildVersion, '46');
  assert.equal(fileSystem.Paths.cache, 'file:///cache/');
  assert.equal(fileSystem.File, DeviceFile);
  const downloaded = await DeviceFile.downloadFileAsync('https://backend.test/a.apk', new DeviceFile(fileSystem.Paths.cache, 'a.apk'));
  assert.equal(downloaded.exists, true);
  assert.deepEqual(await installer.startActivityAsync('android.intent.action.VIEW', {}), { resultCode: 0 });
  assert.doesNotThrow(() => backHandler.exitApp());
  assert.doesNotThrow(() => deviceAlert.alert('ok'));

  // 보류 로그아웃이 남지 않았으므로 새 로그인 전에 /api/auth/logout이 호출되지 않는다.
  requests.length = 0;
  await api.login({ loginId: 'clean', password: 'clean-password' });
  assert.deepEqual(requests.map((entry) => entry.path), ['/api/auth/login']);

  // 세션 변경 차단이 해제되었고, 수동 잠금과 이전 리스너도 누수되지 않았다.
  await api.updateCaptchaPassMaintenance(true);
  await api.runManualSequence(async () => 'clean-manual');
  assert.equal(leakedManualNotifications, 0);

  // 이전 테스트의 pushTargetId가 새 로그아웃 본문에 섞이지 않는다.
  requests.length = 0;
  failLogout = false;
  await api.logout();
  assert.deepEqual(requests, [{ method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'dirty-refresh' } }]);
});

it('resetNativeAppState는 미완료 푸시 등록과 등록된 pushTargetId를 정리해 다음 로그아웃을 막지 않는다', async (t) => {
  const stuckPush = Promise.withResolvers<Response>();
  t.after(() => stuckPush.resolve(Response.json({ id: 88, installationId: 'install-2', active: true })));
  const logoutBodies: unknown[] = [];

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/auth/login') {
      return Response.json({
        accessToken: 'clean-access', tokenType: 'Bearer', refreshToken: 'clean-refresh',
        accessTokenExpiresAt: '2060-01-01T00:00:00Z', refreshTokenExpiresAt: '2060-02-01T00:00:00Z',
      });
    }
    if (url.pathname === '/api/push/android/targets') {
      return stuckPush.promise;
    }
    if (url.pathname === '/api/auth/logout') {
      logoutBodies.push(typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null);
      return new Response(null, { status: 204 });
    }
    return Response.json({});
  });

  await api.login({ loginId: 'u1', password: 'pw' });
  const inFlight = api.registerAndroidPushTarget({ installationId: 'install-2', nativeToken: 'token-2' });
  void inFlight.catch(() => undefined);

  await resetNativeAppState();

  await api.login({ loginId: 'u2', password: 'pw' });
  await api.logout();
  assert.deepEqual(logoutBodies, [{ refreshToken: 'clean-refresh' }]);
});
