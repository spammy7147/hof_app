import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { HofCharacter, TypedAutomationAggregateResponse } from '../../main/types/api';
import { App, api, application, backHandler, DeviceFile, installer, refreshTokenStorage, ui } from './nativeApp';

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

it('홈 명단 반영을 기다리는 동안 Funds와 Time, 저장 목록을 보고 완료되면 새 목록을 한 번 읽는다', async (t) => {
  const observedAt = '2060-01-01T00:00:00Z';
  const status = { playerName: '시나리오 계정', funds: 4200, timeCurrent: 62, timeMax: 100, work: '', auction: '', observedAt };
  const saved: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: observedAt,
  };
  const newCharacter: HofCharacter = { ...saved, id: 18, hofCharacterId: '102', name: '새로 반영된 캐릭터' };
  const observation = Promise.withResolvers<Response>();
  let committed = false;
  let statusReads = 0;
  let observationReads = 0;
  let rosterReads = 0;
  const { writes } = serveBackend(t, 46, (method, path) => {
    if (method !== 'GET') return;
    if (path === '/api/status') {
      statusReads += 1;
      return Response.json({
        ...status, accountId: 1, totalCharacterCount: 1, synchronizedCharacterCount: 1,
        characterSyncRequired: false, characterRosterObservationPending: true,
        characterRosterObservationRequestedAt: observedAt,
      });
    }
    if (path === '/api/status/roster-observation') {
      observationReads += 1;
      return observationReads === 1 ? Response.json({ pending: true }) : observation.promise;
    }
    if (path === '/api/characters') {
      rosterReads += 1;
      return Response.json(committed ? [newCharacter] : [saved], committed ? {
        headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
      } : {});
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText('$4,200'));
  assert.ok(ui.screen.getByText('62/100'));
  await ui.userEvent.setup().press(ui.screen.getByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));
  await ui.waitFor(() => assert.equal(observationReads, 2), { timeout: 2_000 });

  committed = true;
  observation.resolve(Response.json({ pending: false }, {
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
  }));
  assert.ok(await ui.screen.findByText('새로 반영된 캐릭터'));
  assert.equal(ui.screen.queryByText('저장된 캐릭터'), null);
  assert.equal(statusReads, 1);
  assert.equal(rosterReads, 2);
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);
});

it('명단 반영 중에 완료된 상세 동기화는 새 작업으로 다시 시작하지 않는다', async (t) => {
  const observedAt = '2060-01-01T00:00:00.000020Z';
  const status = { playerName: '시나리오 계정', funds: 4200, timeCurrent: 62, timeMax: 100, work: '', auction: '', observedAt };
  const saved: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: null,
  };
  const observation = Promise.withResolvers<Response>();
  let committed = false;
  let observationReads = 0;
  const { writes } = serveBackend(t, 46, (method, path) => {
    if (method !== 'GET') return;
    if (path === '/api/status') {
      return Response.json({
        ...status, accountId: 1, totalCharacterCount: 1, synchronizedCharacterCount: 0,
        characterSyncRequired: true, characterRosterObservationPending: true,
        characterRosterObservationRequestedAt: observedAt,
      });
    }
    if (path === '/api/status/roster-observation') {
      observationReads += 1;
      return observation.promise;
    }
    if (path === '/api/characters') {
      return Response.json(committed ? [{ ...saved, name: '상세가 동기화된 캐릭터', detailSyncedAt: observedAt }] : [saved]);
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));
  await ui.waitFor(() => assert.equal(observationReads, 1));
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);

  committed = true;
  observation.resolve(Response.json({ pending: false }, {
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
  }));
  assert.ok(await ui.screen.findByText('상세가 동기화된 캐릭터'));
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);
});

it('홈 응답 전에 명단 반영과 마지막 캐릭터 상세가 끝나면 새 상세 동기화를 시작하지 않는다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const saved: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: null,
  };
  const home = Promise.withResolvers<Response>();
  let completed = false;
  let observationReads = 0;
  const { writes } = serveBackend(t, 46, (method, path) => {
    if (method !== 'GET') return;
    if (path === '/api/status') return home.promise;
    if (path === '/api/status/roster-observation') {
      observationReads += 1;
      return Response.json({ pending: false }, { headers });
    }
    if (path === '/api/characters') {
      return Response.json(completed ? [{ ...saved, name: '상세가 동기화된 캐릭터', detailSyncedAt: status.observedAt }] : [saved]);
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));

  completed = true;
  home.resolve(Response.json({
    ...status, synchronizedCharacterCount: 0, characterSyncRequired: true, characterRosterObservationPending: false,
  }, { headers }));
  assert.ok(await ui.screen.findByText('상세가 동기화된 캐릭터'));
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);
  assert.equal(observationReads, 0);
});

it('명단 반영이 끝나면 상세가 없는 캐릭터를 확인하고 진행 중인 상세 동기화를 보존한다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const character: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '상세가 없는 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'new', detailSyncedAt: null,
  };
  let complete = false;
  let jobChecks = 0;
  const { writes } = serveBackend(t, 46, (method, path) => {
    if (method !== 'GET') return;
    if (path === '/api/status') return Response.json({ ...status, characterSyncRequired: true });
    if (path === '/api/status/roster-observation') {
      complete = true;
      return Response.json({ pending: false }, { headers });
    }
    if (path === '/api/characters') return Response.json(complete ? [character] : []);
    if (path === '/api/characters/sync-jobs/current') {
      jobChecks += 1;
      assert.equal(complete, true);
      return Response.json({
        jobId: 3, accountId: 1, status: 'running', rosterCount: 1, syncedCount: 0,
        failedCharacterIds: [], characters: [character], message: null, startedAt: status.observedAt,
        finishedAt: null, stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: '101',
      });
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('상세가 없는 캐릭터'));
  await ui.waitFor(() => assert.equal(jobChecks, 1));
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);
});

for (const needsDetail of [false, true]) {
  it(needsDetail
    ? '완료된 작업을 조회해도 최신 명단에 상세가 남아 있으면 동기화를 시작한다'
    : '저장 명단을 읽은 뒤 마지막 상세가 끝나면 완료 작업의 최신 명단으로 중복 제출을 막는다', async (t) => {
    const { status, headers } = rosterStatusFixture();
    const character: HofCharacter = {
      id: 17, hofCharacterId: '101', name: '저장된 캐릭터', job: '전사', level: 10,
      patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'saved', detailSyncedAt: null,
    };
    const current = Promise.withResolvers<Response>();
    let jobChecks = 0;
    const { writes } = serveBackend(t, 46, (method, path) => {
      if (method !== 'GET') return;
      if (path === '/api/status') return Response.json({ ...status, characterRosterObservationPending: false }, { headers });
      if (path === '/api/characters') return Response.json([character]);
      if (path === '/api/characters/sync-jobs/current') {
        jobChecks += 1;
        return current.promise;
      }
    });
    await refreshTokenStorage.save('stored-session');
    await ui.render(React.createElement(App));
    await ui.waitFor(() => assert.equal(jobChecks, 1));
    assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);

    const latestCharacter = needsDetail ? character : { ...character, detailSyncedAt: status.observedAt };
    await ui.act(() => current.resolve(Response.json({
      jobId: 3, accountId: 1, status: 'completed', rosterCount: 1, syncedCount: 1,
      failedCharacterIds: [], characters: [latestCharacter], message: null, startedAt: status.observedAt,
      finishedAt: status.observedAt, stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: null,
    })));
    assert.deepEqual(writes.map(([path]) => path), needsDetail
      ? ['/api/auth/refresh', '/api/characters/sync-jobs']
      : ['/api/auth/refresh']);
  });
}

it('명단 반영 뒤 저장 목록 읽기가 실패하면 홈을 다시 요청하지 않고 저장 목록을 재시도한다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const character: HofCharacter = {
    id: 17, hofCharacterId: '101', name: '재시도 후 표시된 캐릭터', job: '전사', level: 10,
    patternSlotCount: 1, lifecycle: 'ACTIVE', revision: 'new', detailSyncedAt: status.observedAt,
  };
  let statusReads = 0;
  let observationReads = 0;
  let rosterReads = 0;
  serveBackend(t, 46, (method, path) => {
    if (method !== 'GET') return;
    if (path === '/api/status') {
      statusReads += 1;
      return Response.json(status);
    }
    if (path === '/api/status/roster-observation') {
      observationReads += 1;
      return Response.json({ pending: false }, { headers });
    }
    if (path === '/api/characters') {
      rosterReads += 1;
      if (rosterReads === 1) return Response.json([]);
      if (rosterReads === 2) return Response.json({ message: '목록을 읽지 못했습니다.' }, { status: 503, headers });
      return Response.json([character], { headers });
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('재시도 후 표시된 캐릭터', {}, { timeout: 2_000 }));
  assert.equal(statusReads, 1);
  assert.equal(observationReads, 1);
  assert.equal(rosterReads, 3);
});

it('같은 밀리초의 오래된 명단을 완료로 처리하지 않고 다음 정상 관측에서 복구한다', async (t) => {
  const { status, headers } = rosterStatusFixture('2060-01-01T00:00:00.000010Z');
  const recovery = rosterStatusFixture();
  let progressReads = 0;
  let statusReads = 0;
  const { writes } = serveBackend(t, 46, (method, path) => {
    if (method !== 'GET') return;
    if (path === '/api/status') {
      statusReads += 1;
      return statusReads === 1 ? Response.json({ ...status, characterSyncRequired: true }) : Response.json({
        ...recovery.status, characterRosterObservationPending: false,
      }, { headers: recovery.headers });
    }
    if (path === '/api/status/roster-observation') {
      progressReads += 1;
      return Response.json({ pending: false }, { headers });
    }
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  await user.press(await ui.screen.findByRole('button', { name: '동기화 · 확인 필요' }));
  assert.ok(await ui.screen.findByText('캐릭터 목록을 반영하지 못했습니다. 목록 동기화를 다시 시도해 주세요.'));
  await user.press(ui.screen.getByRole('button', { name: '목록 동기화' }));
  assert.ok(await ui.screen.findByText(/목록 동기화 완료/));
  assert.equal(statusReads, 2);
  assert.equal(progressReads, 1);
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh']);
});

it('로그아웃하면 진행 중인 명단 확인을 취소하고 완료 응답도 다시 반영하지 않는다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const observation = Promise.withResolvers<Response>();
  let observationSignal: AbortSignal | null | undefined;
  let rosterReads = 0;
  const { writes } = serveBackend(t, 46, (method, path, init) => {
    if (method !== 'GET') return;
    if (path === '/api/status') return Response.json({ ...status, characterSyncRequired: true });
    if (path === '/api/status/roster-observation') {
      observationSignal = init?.signal;
      return observation.promise;
    }
    if (path === '/api/characters') rosterReads += 1;
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await ui.waitFor(() => assert.ok(observationSignal));
  await user.press(await ui.screen.findByRole('button', { name: '앱 설정 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '로그아웃' }));
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(observationSignal?.aborted, true);

  observation.resolve(Response.json({ pending: false }, { headers }));
  await user.type(ui.screen.getByPlaceholderText('HOF ID'), 'new-account');
  assert.equal(rosterReads, 1);
  assert.deepEqual(writes.map(([path]) => path), ['/api/auth/refresh', '/api/auth/logout']);
});

it('필수 APK를 Android 설치 화면에 넘기고 앱 재실행 시 설치된 버전을 확인한다', async (t) => {
  const { writes, versionChecks } = serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync');
  const open = t.mock.method(installer, 'startActivityAsync');
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText(/새 버전 1\.0\.47/));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  await ui.userEvent.setup().press(ui.screen.getByRole('button', { name: '업데이트' }));
  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
  assert.equal(open.mock.callCount(), 1);
  assert.deepEqual(download.mock.calls.map(({ arguments: [url, apk] }) => [url, apk.uri]), [
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
  ]);
  assert.deepEqual(open.mock.calls[0].arguments, [
    'android.intent.action.VIEW',
    { data: 'content://scenario/hof-update-47.apk', flags: 1, type: 'application/vnd.android.package-archive' },
  ]);

  await ui.screen.unmount();
  const previousVersion = application.nativeBuildVersion;
  application.nativeBuildVersion = '47';
  t.after(() => { application.nativeBuildVersion = previousVersion; });
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.deepEqual(versionChecks, [46, 47]);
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

it('Android 설치 화면을 열지 못하면 필수 업데이트 화면에서 다시 시도할 수 있다', async (t) => {
  serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync');
  let shouldReject = true;
  const open = t.mock.method(installer, 'startActivityAsync', async () => {
    if (shouldReject) {
      shouldReject = false;
      throw new Error('Installer launch failed');
    }
    return { resultCode: 0 };
  });
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '업데이트' }));

  assert.ok(await ui.screen.findByText('설치 화면을 열지 못했습니다.'));
  assert.ok(ui.screen.getByText('필수 업데이트'));
  assert.ok(ui.screen.getByText(/새 버전 1\.0\.47/));
  assert.equal(exit.mock.callCount(), 0);
  assert.equal(download.mock.calls[0].arguments[1].exists, false);
  await user.press(ui.screen.getByRole('button', { name: '다시 시도', disabled: false }));

  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
  assert.equal(download.mock.callCount(), 2);
  assert.equal(open.mock.callCount(), 2);
});

it('다운로드 중 남은 임시 APK를 정리하고 같은 화면에서 다시 내려받아 설치할 수 있다', async (t) => {
  serveRequiredUpdate(t);
  let shouldReject = true;
  const download = t.mock.method(DeviceFile, 'downloadFileAsync', async (_url: string, apk: DeviceFile) => {
    apk.create();
    if (shouldReject) {
      shouldReject = false;
      throw new Error('APK transfer interrupted');
    }
    return apk;
  });
  const open = t.mock.method(installer, 'startActivityAsync');
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '업데이트' }));

  assert.ok(await ui.screen.findByText('업데이트 파일을 내려받지 못했습니다.'));
  assert.equal(download.mock.calls[0].arguments[1].exists, false);
  assert.equal(open.mock.callCount(), 0);
  assert.equal(exit.mock.callCount(), 0);
  await user.press(ui.screen.getByRole('button', { name: '다시 시도', disabled: false }));

  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
  assert.deepEqual(download.mock.calls.map(({ arguments: [url, apk] }) => [url, apk.uri]), [
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
    ['https://backend.test/api/app-releases/android/47/download', 'file:///cache/hof-update-47.apk'],
  ]);
  assert.equal(open.mock.callCount(), 1);
});

it('필수 업데이트 버튼을 연달아 눌러도 APK 다운로드와 설치 화면 실행이 한 번만 시작된다', async (t) => {
  serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync');
  const installerReturn = Promise.withResolvers<{ resultCode: number }>();
  const open = t.mock.method(installer, 'startActivityAsync', () => installerReturn.promise);
  const exit = t.mock.method(backHandler, 'exitApp');
  await ui.render(React.createElement(App));
  const button = await ui.screen.findByRole('button', { name: '업데이트' });

  // 두 터치가 같은 React 렌더링 단계에 도착하는 경우를 재현한다.
  await ui.act(async () => {
    await ui.fireEvent.press(button);
    await ui.fireEvent.press(button);
  });
  assert.equal(download.mock.callCount(), 1);
  assert.equal(open.mock.callCount(), 1);
  assert.equal(exit.mock.callCount(), 0);

  installerReturn.resolve({ resultCode: 0 });
  await ui.waitFor(() => assert.equal(exit.mock.callCount(), 1));
});

function serveRequiredUpdate(t: TestContext) {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => {
    if (previousEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else process.env.NODE_ENV = previousEnv;
  });
  return serveBackend(t, 47);
}

function rosterStatusFixture(committedAt = '2060-01-01T00:00:00.000020Z') {
  const observedAt = '2060-01-01T00:00:00.000020Z';
  const display = { playerName: '시나리오 계정', funds: 4200, timeCurrent: 62, timeMax: 100, work: '', auction: '', observedAt };
  return {
    status: {
      ...display, accountId: 1, totalCharacterCount: 1, synchronizedCharacterCount: 1, characterSyncRequired: false,
      characterRosterObservationPending: true, characterRosterObservationRequestedAt: observedAt,
    },
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...display, characterRosterObservedAt: committedAt })) },
  };
}

function serveBackend(
  t: TestContext,
  versionCode = 46,
  respond?: (method: string, path: string, init?: RequestInit) => Promise<Response> | Response | undefined,
) {
  const writes: [string, unknown][] = [];
  const versionChecks: number[] = [];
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
      const currentVersionCode = Number(url.searchParams.get('currentVersionCode'));
      versionChecks.push(currentVersionCode);
      return Response.json({ updateAvailable: versionCode > currentVersionCode, release: {
        versionCode, versionName: `1.0.${versionCode}`, downloadUrl: `/api/app-releases/android/${versionCode}/download`,
        fileSize: 128, sha256: 'a'.repeat(64), gitRevision: 'b'.repeat(40), jenkinsBuild: versionCode, publishedAt: '2026-09-04T00:00:00Z',
      } });
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer scenario-access');
    const scenarioResponse = await respond?.(method, path, init);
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
  return { writes, versionChecks };
}
