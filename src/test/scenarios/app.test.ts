import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import React from 'react';
import type { HofCharacter } from '../../main/types/api';
import { serveScenarioBackend, type ScenarioBackendOptions } from './backendStub';
import { App, api, application, backHandler, DeviceFile, installer, refreshTokenStorage, resetNativeAppState, ui } from './nativeApp';

afterEach(async () => {
  await resetNativeAppState();
});

it('로그인한 사용자가 홈에서 계정을 확인하고 설정에서 로그아웃한다', async (t) => {
  const { writes } = serveScenarioBackend(t);
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.type(await ui.screen.findByPlaceholderText('HOF ID'), 'scenario');
  await user.type(ui.screen.getByPlaceholderText('비밀번호'), 'scenario-password');
  await user.press(ui.screen.getByRole('button', { name: '로그인' }));
  assert.ok(await ui.screen.findByText('시나리오 계정'));
  assert.equal(await refreshTokenStorage.load(), 'scenario-refresh');

  await user.press(ui.screen.getByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('동기화된 캐릭터가 없습니다'));
  assert.ok(ui.screen.getByRole('button', { name: '목록 동기화' }));

  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));
  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(await refreshTokenStorage.load(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/login', body: { loginId: 'scenario', password: 'scenario-password', clientType: 'NATIVE' } },
    { method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'scenario-refresh' } },
  ]);
});

it('마을 탭을 다시 열면 검색어와 검색 결과가 남아 있다', async (t) => {
  serveScenarioBackend(t);
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  await user.type(ui.screen.getByLabelText('마을 메뉴 검색'), '일반상점');
  assert.ok(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(ui.screen.getByRole('tab', { name: '홈' }));
  assert.equal(ui.screen.queryByLabelText('마을 메뉴 검색'), null);
  await user.press(ui.screen.getByRole('tab', { name: '마을' }));
  assert.ok(ui.screen.getByDisplayValue('일반상점'));
  assert.ok(ui.screen.getByRole('button', { name: '일반상점 열기' }));
});

it('저장된 세션으로 홈에 돌아와 자동화를 실행하고 일시정지·재개한 뒤 정지한다', async (t) => {
  const { writes } = serveScenarioBackend(t);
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
  assert.deepEqual(writes.map(({ path }) => path), [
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
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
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
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  assert.ok(await ui.screen.findByText('$4,200'));
  assert.ok(ui.screen.getByText('62/100'));
  const user = ui.userEvent.setup();
  await user.press(ui.screen.getByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));
  await user.type(ui.screen.getByLabelText('캐릭터 검색'), '없는 캐릭터');
  assert.equal(ui.screen.queryByText('저장된 캐릭터'), null);
  await user.press(ui.screen.getByRole('button', { name: '검색어 지우기' }));
  assert.ok(ui.screen.getByText('저장된 캐릭터'));
  await ui.waitFor(() => assert.equal(observationReads, 2), { timeout: 2_000 });

  committed = true;
  observation.resolve(Response.json({ pending: false }, {
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
  }));
  assert.ok(await ui.screen.findByText('새로 반영된 캐릭터'));
  assert.equal(ui.screen.queryByText('저장된 캐릭터'), null);
  assert.equal(statusReads, 1);
  assert.equal(rosterReads, 2);
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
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
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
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
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('저장된 캐릭터'));
  await ui.waitFor(() => assert.equal(observationReads, 1));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);

  committed = true;
  observation.resolve(Response.json({ pending: false }, {
    headers: { 'X-HOF-Observed-Status': encodeURIComponent(JSON.stringify({ ...status, characterRosterObservedAt: observedAt })) },
  }));
  assert.ok(await ui.screen.findByText('상세가 동기화된 캐릭터'));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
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
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') return home.promise;
      if (path === '/api/status/roster-observation') {
        observationReads += 1;
        return Response.json({ pending: false }, { headers });
      }
      if (path === '/api/characters') {
        return Response.json(completed ? [{ ...saved, name: '상세가 동기화된 캐릭터', detailSyncedAt: status.observedAt }] : [saved]);
      }
    },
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
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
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
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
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
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  await ui.userEvent.setup().press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('상세가 없는 캐릭터'));
  await ui.waitFor(() => assert.equal(jobChecks, 1));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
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
    const { writes } = serveScenarioBackend(t, {
      respond: ({ method, path }) => {
        if (method === 'POST' && path === '/api/characters/sync-jobs') {
          return Response.json({
            jobId: 4, accountId: 1, status: 'completed', rosterCount: 1, syncedCount: 1,
            failedCharacterIds: [], characters: [{ ...character, detailSyncedAt: status.observedAt }],
            message: null, startedAt: status.observedAt, finishedAt: status.observedAt,
            stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: null,
          });
        }
        if (method !== 'GET') return;
        if (path === '/api/status') return Response.json({ ...status, characterRosterObservationPending: false }, { headers });
        if (path === '/api/characters') return Response.json([character]);
        if (path === '/api/characters/sync-jobs/current') {
          jobChecks += 1;
          return current.promise;
        }
      },
    });
    await refreshTokenStorage.save('stored-session');
    await ui.render(React.createElement(App));
    await ui.waitFor(() => assert.equal(jobChecks, 1));
    assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);

    const latestCharacter = needsDetail ? character : { ...character, detailSyncedAt: status.observedAt };
    await ui.act(() => current.resolve(Response.json({
      jobId: 3, accountId: 1, status: 'completed', rosterCount: 1, syncedCount: 1,
      failedCharacterIds: [], characters: [latestCharacter], message: null, startedAt: status.observedAt,
      finishedAt: status.observedAt, stopRequested: false, lastCompletedRosterIndex: 0, currentHofCharacterId: null,
    })));
    assert.deepEqual(writes.map(({ path }) => path), needsDetail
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
  serveScenarioBackend(t, {
    respond: ({ method, path }) => {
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
    },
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
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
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
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  assert.ok(await ui.screen.findByText('캐릭터 목록을 반영하지 못했습니다. 목록 동기화를 다시 시도해 주세요.'));
  await user.press(ui.screen.getByRole('button', { name: '목록 동기화' }));
  assert.ok(await ui.screen.findByText(/목록 동기화 완료/));
  assert.equal(statusReads, 2);
  assert.equal(progressReads, 1);
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
});

it('로그아웃하면 진행 중인 명단 확인을 취소하고 완료 응답도 다시 반영하지 않는다', async (t) => {
  const { status, headers } = rosterStatusFixture();
  const observation = Promise.withResolvers<Response>();
  let observationSignal: AbortSignal | null | undefined;
  let rosterReads = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path, init }) => {
      if (method !== 'GET') return;
      if (path === '/api/status') return Response.json({ ...status, characterSyncRequired: true });
      if (path === '/api/status/roster-observation') {
        observationSignal = init?.signal;
        return observation.promise;
      }
      if (path === '/api/characters') rosterReads += 1;
    },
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
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh', '/api/auth/logout']);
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
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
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
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name: '캐릭' }));
  await user.press(await ui.screen.findByRole('button', { name: '사라짐' }));
  await user.press(await ui.screen.findByRole('button', { name: '새 ID 연결' }));
  await user.press(ui.screen.getByRole('button', { name: '모달 배경 닫기' }));
  assert.equal(ui.screen.queryByText('새 HOF ID 연결'), null);
  await user.press(await ui.screen.findByRole('button', { name: '새 ID 연결' }));
  await user.type(ui.screen.getByLabelText('새 HOF 캐릭터 ID'), '202');
  await user.press(ui.screen.getByRole('button', { name: '연결' }));

  assert.ok(await ui.screen.findByText(detail));
  assert.ok(ui.screen.getByDisplayValue('202'));
  referenced = false;
  await user.press(ui.screen.getByRole('button', { name: '연결' }));

  await ui.waitFor(() => assert.equal(ui.screen.queryByText('새 HOF ID 연결'), null));
  assert.deepEqual(writes.filter(({ path }) => path === '/api/characters/identity/link'), [
    { method: 'POST', path: '/api/characters/identity/link', body: { characterId: 17, newHofCharacterId: '202' } },
    { method: 'POST', path: '/api/characters/identity/link', body: { characterId: 17, newHofCharacterId: '202' } },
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

it('로그인 API가 401로 거절하면 오류를 표시하고 토큰을 저장하지 않은 채 로그인 화면에 머문다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/auth/login') {
        return Response.json(
          { code: 'AUTH_INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' },
          { status: 401 },
        );
      }
    },
  });
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.type(await ui.screen.findByPlaceholderText('HOF ID'), 'wrong-user');
  await user.type(ui.screen.getByPlaceholderText('비밀번호'), 'wrong-password');
  await user.press(ui.screen.getByRole('button', { name: '로그인' }));

  assert.ok(await ui.screen.findByText('아이디 또는 비밀번호가 올바르지 않습니다.'));
  assert.ok(ui.screen.getByRole('button', { name: '로그인' }));
  assert.equal(ui.screen.queryByText('시나리오 계정'), null);
  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(api.getAccessToken(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/login', body: { loginId: 'wrong-user', password: 'wrong-password', clientType: 'NATIVE' } },
  ]);
});

it('저장된 세션 갱신이 401 AUTH_TOKEN_INVALID로 거절되면 로컬 세션을 정리하고 로그인 화면으로 돌아간다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/auth/refresh') {
        return Response.json(
          { code: 'AUTH_TOKEN_INVALID', message: '만료된 세션입니다.' },
          { status: 401 },
        );
      }
    },
  });
  await refreshTokenStorage.save('expired-session');

  await ui.render(React.createElement(App));

  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(ui.screen.queryByText('시나리오 계정'), null);
  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(api.getAccessToken(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/refresh', body: { refreshToken: 'expired-session' } },
  ]);
});

it('세션 갱신이 일시적 503이나 네트워크 오류로 실패하면 복구 대기 오버레이를 표시하고 재시도 시 홈으로 복구한다', async (t) => {
  let refreshAttempts = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method !== 'POST' || path !== '/api/auth/refresh') return;
      refreshAttempts += 1;
      if (refreshAttempts === 1) {
        return Response.json(
          { message: '서버를 점검 중입니다.' },
          { status: 503, headers: { 'Retry-After': '60' } },
        );
      }
      if (refreshAttempts === 2) {
        throw new TypeError('fetch failed');
      }
    },
  });
  await refreshTokenStorage.save('stored-session');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  assert.ok(await ui.screen.findByLabelText('로그인 상태 복구 중'));
  assert.ok(ui.screen.getByText(/서버를 점검 중입니다\./));
  assert.equal(await refreshTokenStorage.load(), 'stored-session');

  await user.press(ui.screen.getByRole('button', { name: '지금 다시 시도' }));
  assert.ok(await ui.screen.findByText(/서비스에 연결할 수 없습니다\. 잠시 후 다시 시도해주세요\./));
  assert.equal(ui.screen.queryByText(/fetch failed/i), null);
  assert.equal(await refreshTokenStorage.load(), 'stored-session');

  await user.press(ui.screen.getByRole('button', { name: '지금 다시 시도' }));
  assert.ok(await ui.screen.findByText('시나리오 계정'));
  assert.equal(ui.screen.queryByLabelText('로그인 상태 복구 중'), null);
  assert.equal(await refreshTokenStorage.load(), 'scenario-refresh');
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh',
    '/api/auth/refresh',
    '/api/auth/refresh',
  ]);
});

it('원격 로그아웃이 실패하면 보류 로그아웃을 유지하고 후속 세션 복구에서 원격 로그아웃을 마무리한다', async (t) => {
  let logoutAttempts = 0;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/auth/logout') {
        logoutAttempts += 1;
        if (logoutAttempts === 1) {
          return Response.json(
            { message: '로그아웃 서버에 연결할 수 없습니다.' },
            { status: 503, headers: { 'Retry-After': '60' } },
          );
        }
      }
    },
  });
  await refreshTokenStorage.save('stored-session');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  assert.ok(await ui.screen.findByText('시나리오 계정'));

  await user.press(ui.screen.getByRole('button', { name: '앱 설정 열기' }));
  await user.press(ui.screen.getByRole('button', { name: '로그아웃' }));

  assert.ok(await ui.screen.findByLabelText('로그인 상태 복구 중'));
  assert.ok(ui.screen.getByText(/로그아웃 서버에 연결할 수 없습니다\./));
  assert.equal(await refreshTokenStorage.load(), null);
  assert.equal(api.getAccessToken(), null);
  assert.equal(await refreshTokenStorage.loadPendingLogout?.(), 'scenario-refresh');

  await ui.screen.unmount();
  await ui.render(React.createElement(App));

  assert.ok(await ui.screen.findByRole('button', { name: '로그인' }));
  assert.equal(await refreshTokenStorage.loadPendingLogout?.(), null);
  assert.equal(await refreshTokenStorage.load(), null);
  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/refresh', body: { refreshToken: 'stored-session' } },
    { method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'scenario-refresh' } },
    { method: 'POST', path: '/api/auth/logout', body: { refreshToken: 'scenario-refresh' } },
  ]);
});

it('자동화 일시정지 요청이 409 충돌로 거절되면 오류를 표시하되 실행 중 상태를 유지한다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/automation/unified/pause') {
        return Response.json(
          { code: 'AUTOMATION_STATE_CONFLICT', message: '다른 요청이 자동화 상태를 변경 중입니다.' },
          { status: 409 },
        );
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('button', { name: '실행' }));
  assert.ok(await ui.screen.findByText('실행 중'));

  await user.press(ui.screen.getByRole('button', { name: '일시정지' }));

  assert.ok(await ui.screen.findByText('다른 요청이 자동화 상태를 변경 중입니다.'));
  assert.ok(ui.screen.getByText('실행 중'));
  assert.ok(ui.screen.getByRole('button', { name: '일시정지', disabled: false }));
  assert.ok(ui.screen.getByRole('button', { name: '정지', disabled: false }));
  assert.equal(ui.screen.queryByRole('button', { name: '실행' }), null);
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh',
    '/api/automation/unified/start',
    '/api/automation/unified/pause',
  ]);
});

it('자동화 정지 요청이 서버 오류로 실패하면 오류를 표시하되 실행 중 상태를 유지한다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'POST' && path === '/api/automation/unified/stop') {
        return Response.json(
          { message: '자동화 정지 처리 중 서버 오류가 발생했습니다.' },
          { status: 500 },
        );
      }
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('button', { name: '실행' }));
  assert.ok(await ui.screen.findByText('실행 중'));

  await user.press(ui.screen.getByRole('button', { name: '정지' }));

  assert.ok(await ui.screen.findByText('자동화 정지 처리 중 서버 오류가 발생했습니다.'));
  assert.ok(ui.screen.getByText('실행 중'));
  assert.equal(ui.screen.queryByText('중지됨'), null);
  assert.ok(ui.screen.getByRole('button', { name: '정지', disabled: false }));
  assert.deepEqual(writes.map(({ path }) => path), [
    '/api/auth/refresh',
    '/api/automation/unified/start',
    '/api/automation/unified/stop',
  ]);
});

it('Android 필수 업데이트 버전 조회가 실패하면 다시 확인 버튼으로 재시도해 업데이트 화면을 연다', async (t) => {
  let versionCheckAttempts = 0;
  const { versionChecks, writes } = serveRequiredUpdate(t, {
    respond: ({ method, path }) => {
      if (method === 'GET' && path === '/api/app-releases/android/latest') {
        versionCheckAttempts += 1;
        if (versionCheckAttempts === 1) {
          return Response.json({ message: '릴리스 정보를 불러올 수 없습니다.' }, { status: 503 });
        }
      }
    },
  });
  const exit = t.mock.method(backHandler, 'exitApp');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  assert.ok(await ui.screen.findByRole('header', { name: '버전 확인 필요' }));
  assert.ok(ui.screen.getByText('최신 버전을 확인하지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.'));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  assert.equal(exit.mock.callCount(), 0);

  await user.press(ui.screen.getByRole('button', { name: '다시 확인' }));

  assert.ok(await ui.screen.findByRole('header', { name: '필수 업데이트' }));
  assert.ok(ui.screen.getByText(/새 버전 1\.0\.47/));
  assert.ok(ui.screen.getByRole('button', { name: '업데이트' }));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  assert.equal(versionCheckAttempts, 2);
  assert.deepEqual(versionChecks, [46]);
  assert.deepEqual(writes, []);
});

it('Android 필수 APK 다운로드가 HTTP 오류로 실패하면 부분 캐시 파일을 삭제하고 앱을 종료하지 않는다', async (t) => {
  serveRequiredUpdate(t);
  const download = t.mock.method(DeviceFile, 'downloadFileAsync', async (_url: string, apk: DeviceFile) => {
    apk.create();
    throw new Error('Unable to download file: HTTP 503');
  });
  const open = t.mock.method(installer, 'startActivityAsync');
  const exit = t.mock.method(backHandler, 'exitApp');

  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('button', { name: '업데이트' }));

  assert.ok(await ui.screen.findByRole('alert'));
  assert.ok(ui.screen.getByText('업데이트 파일을 내려받지 못했습니다.'));
  assert.ok(ui.screen.getByRole('header', { name: '필수 업데이트' }));
  assert.ok(ui.screen.getByText(/새 버전 1\.0\.47/));
  assert.ok(ui.screen.getByRole('button', { name: '다시 시도', disabled: false }));
  assert.equal(ui.screen.queryByRole('button', { name: '로그인' }), null);
  assert.equal(download.mock.calls[0].arguments[1].exists, false);
  assert.equal(open.mock.callCount(), 0);
  assert.equal(exit.mock.callCount(), 0);
});

it('마을 전체 뷰는 카테고리별 그룹과 최근 방문을 표시하고 좁은 폭 칩 스크롤 단서와 필터를 제공한다', async (t) => {
  serveScenarioBackend(t, {
    reads: {
      '/api/town/shops/general': { kind: 'general', title: '일반상점', funds: 1000, categories: [], items: [] },
      '/api/town/shops/sundries': { kind: 'sundries', title: '잡화점', funds: 1000, categories: [], items: [] },
    },
  });
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();

  await user.press(await ui.screen.findByRole('tab', { name: '마을' }));
  assert.ok(ui.screen.getByRole('header', { name: '생활' }));
  assert.ok(ui.screen.getByRole('header', { name: '시장' }));
  assert.ok(ui.screen.getByRole('header', { name: '대장간' }));
  assert.ok(ui.screen.getByRole('header', { name: '특수 시설' }));
  assert.equal(ui.screen.queryByRole('header', { name: '최근 방문' }), null);

  const chipScroller = ui.screen.getByLabelText('마을 메뉴 분류');
  await ui.act(async () => {
    ui.fireEvent(chipScroller, 'layout', { nativeEvent: { layout: { width: 308, height: 44, x: 0, y: 0 } } });
    ui.fireEvent(chipScroller, 'contentSizeChange', 680, 44);
  });
  assert.ok(ui.screen.getByRole('button', { name: '다음 마을 분류 보기' }));

  await user.press(ui.screen.getByRole('button', { name: '일반상점 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '마을 메뉴 목록으로' }));
  assert.ok(ui.screen.getByRole('header', { name: '최근 방문' }));
  assert.ok(ui.screen.getByRole('button', { name: '최근 방문 일반상점 열기' }));

  await user.press(ui.screen.getByRole('button', { name: '잡화점 열기' }));
  await user.press(await ui.screen.findByRole('button', { name: '마을 메뉴 목록으로' }));
  assert.ok(ui.screen.getByRole('button', { name: '최근 방문 잡화점 열기' }));
  assert.ok(ui.screen.getByRole('button', { name: '최근 방문 일반상점 열기' }));

  await user.press(ui.screen.getByRole('tab', { name: '대장간 분류' }));
  assert.equal(ui.screen.queryByRole('header', { name: '최근 방문' }), null);
  assert.equal(ui.screen.queryByRole('header', { name: '생활' }), null);
  assert.ok(ui.screen.getByRole('button', { name: '제련공방 열기' }));

  await user.press(ui.screen.getByRole('tab', { name: '전체 분류' }));
  assert.ok(ui.screen.getByRole('header', { name: '최근 방문' }));

  await user.type(ui.screen.getByLabelText('마을 메뉴 검색'), '재봉');
  assert.equal(ui.screen.queryByRole('header', { name: '최근 방문' }), null);
  assert.ok(ui.screen.getByRole('button', { name: '클라리스의 재봉실 열기' }));
  assert.ok(ui.screen.getByRole('button', { name: '작업장-재봉틀 열기' }));

  await user.press(ui.screen.getByRole('button', { name: '검색어 지우기' }));
  assert.ok(ui.screen.getByRole('header', { name: '최근 방문' }));
  assert.ok(ui.screen.getByRole('header', { name: '상점가' }));
});

function serveRequiredUpdate(t: TestContext, options: ScenarioBackendOptions = {}) {
  const previousEnv = process.env.NODE_ENV;
  t.after(() => {
    if (previousEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else process.env.NODE_ENV = previousEnv;
  });
  process.env.NODE_ENV = 'production';
  return serveScenarioBackend(t, { versionCode: 47, ...options });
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
