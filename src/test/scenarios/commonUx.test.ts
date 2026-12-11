import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import React from 'react';

import type { BattleMapResponse, HofCharacterSkill, PartyPresetCatalogResponse } from '../../main/types/api';
import { makeHofCharacterDetail } from '../fixtures/api';
import { serveScenarioBackend } from './backendStub';
import { App, backHandler, deviceAlert, refreshTokenStorage, resetNativeAppState, ui } from './nativeApp';

afterEach(resetNativeAppState);

async function openTab(name: string) {
  await refreshTokenStorage.save('stored-session');
  await ui.render(React.createElement(App));
  const user = ui.userEvent.setup();
  await user.press(await ui.screen.findByRole('tab', { name }));
  return user;
}

function map(categoryId: string, mapCode: string, name: string, groupName: string): BattleMapResponse {
  return {
    categoryId, mapCode, name, groupName, groupOrder: 1, mapOrder: 1, recommendedLevel: null,
    availableCount: null, attemptCount: null, winCount: null, cooldownRemainingText: null,
    cooldownRemainingSeconds: null, keyMode: 'NOT_REQUIRED', keyCount: null, requiredTime: 10,
    supportsThreeBattles: false, enabled: true, resolved: true, iconUrl: null, rawHref: '?' + mapCode,
  };
}

it('전투 탭에서 전체 맵의 이름·그룹을 검색하고 검색을 지우면 카테고리 탐색으로 돌아간다', async (t) => {
  const cave = map('battle_map', 'cave', '붉은 동굴', '화산 지대');
  const woods = map('battle_map', 'woods', '너른 숲', '초원');
  const temple = map('adventure_map', 'temple', '고대 신전', '화산 유적');
  const { writes } = serveScenarioBackend(t, {
    reads: {
      '/api/battle/categories': [
        { id: 'battle_map', label: '전투맵', description: '', order: 1, enabled: true },
        { id: 'adventure_map', label: '모험맵', description: '', order: 2, enabled: true },
      ],
      '/api/battle/categories/battle_map/maps/catalog': [cave, woods],
      '/api/battle/categories/adventure_map/maps/catalog': [temple],
      '/api/battle/categories/battle_map/maps/availability': [cave, woods],
    },
  });
  const user = await openTab('전투');
  const input = ui.screen.getByLabelText('전투 맵 검색');
  await user.type(input, '화산');
  assert.ok(await ui.screen.findByText(cave.name));
  assert.ok(await ui.screen.findByText(temple.name));
  assert.equal(ui.screen.queryByText(woods.name), null);
  assert.ok(ui.screen.getByRole('button', { name: /붉은 동굴/, disabled: true }));
  await user.press(ui.screen.getByRole('button', { name: '전투맵 전투 가능 상태 확인' }));
  assert.ok(await ui.screen.findByRole('button', { name: /붉은 동굴/, disabled: false }));

  await user.press(ui.screen.getByRole('button', { name: '검색어 지우기' }));
  await user.type(input, '너른 숲');
  assert.ok(await ui.screen.findByText(woods.name));
  assert.equal(ui.screen.queryByText(cave.name), null);
  await user.press(ui.screen.getByRole('button', { name: '검색어 지우기' }));
  assert.equal(ui.screen.queryByText(woods.name), null);
  assert.ok(ui.screen.getByText('전투맵'));
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh']);
});

it('스탯·스킬 투자와 장비·패턴 삭제는 확인을 요구하고 실패한 스탯 초안은 유지한다', async (t) => {
  const skill: HofCharacterSkill = {
    value: 'attack', name: '강타', iconUrl: '', category: '공격',
    targetText: '8sp', scopeText: 'individual · invalid', spCost: 8, multiplierText: 'invalid',
  };
  const detail = makeHofCharacterDetail(10, { name: '원정 캐릭터', detailSyncedAt: '2060-01-01T00:00:00Z' });
  detail.stats = { ...detail.stats, statusPoints: 10, skillPoints: 5 };
  detail.learnedSkills = [skill];
  detail.learnableSkills = [{ ...skill, value: 'defense', name: '방어', spCost: undefined }];
  detail.patternSlots = [{ slot: '0', label: '기본패턴', canLoad: true }];
  const request = Promise.withResolvers<Response>();
  t.after(() => { request.resolve(new Response(null, { status: 503 })); });
  let commandCount = 0;
  const { writes } = serveScenarioBackend(t, {
    reads: {
      '/api/characters': [detail],
      '/api/characters/records/10': detail,
    },
    respond: ({ method, path }) => {
      if (method !== 'POST') return;
      if (path === '/api/characters/commands') {
        return ++commandCount === 1 ? request.promise : Response.json({ type: 'Completed', characterId: 10 });
      }
    },
  });
  const alert = t.mock.method(deviceAlert, 'alert');
  const user = await openTab('캐릭');
  await user.press(await ui.screen.findByRole('button', { name: /원정 캐릭터/ }));
  assert.ok(await ui.screen.findByRole('header', { name: '원정 캐릭터' }));
  assert.ok(ui.screen.getAllByText(/Lv\.?\s*60/).length > 0);

  const str = ui.screen.getByLabelText('STR 추가 포인트');
  await user.type(str, '3');
  await user.press(ui.screen.getByRole('button', { name: /스탯 올리기/ }));
  assert.equal(commandCount, 0);
  const apply = alert.mock.calls.at(-1)?.arguments[2]?.find(({ text }) => text === '배분')?.onPress;
  assert.ok(apply);
  await ui.act(() => { apply(); apply(); });
  assert.equal(commandCount, 1);
  assert.ok(ui.screen.getByRole('button', { name: /스탯 올리기/, busy: true, disabled: true }));
  await ui.act(async () => {
    request.resolve(Response.json({ type: 'Rejected', message: '배분 거절' }));
  });
  await ui.waitFor(() => assert.equal(alert.mock.calls.at(-1)?.arguments[1], '배분 거절'));
  assert.equal(ui.screen.getByLabelText('STR 추가 포인트').props.value, '3');

  await user.press(ui.screen.getByRole('tab', { name: '스킬' }));
  assert.ok(ui.screen.getByText('individual · 8 SP'));
  assert.equal(ui.screen.queryByText(/invalid/i), null);
  await user.press(ui.screen.getByRole('tab', { name: '배우기' }));
  await user.press(ui.screen.getByRole('button', { name: /방어/ }));
  await user.press(ui.screen.getByRole('button', { name: '배우기' }));
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '스킬 배우기');
  await ui.act(() => alert.mock.calls.at(-1)?.arguments[2]?.[0].onPress?.());

  await user.press(ui.screen.getByRole('tab', { name: '장비' }));
  await user.press(ui.screen.getByRole('button', { name: '전체 장비 해제' }));
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '전체 장비 해제');
  await ui.act(() => alert.mock.calls.at(-1)?.arguments[2]?.[0].onPress?.());

  await user.press(ui.screen.getByRole('tab', { name: '패턴' }));
  await user.press(ui.screen.getByRole('button', { name: /저장 패턴/ }));
  const deletes = ui.screen.getAllByRole('button', { name: '삭제' });
  await user.press(deletes.at(-1)!);
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '저장 패턴 삭제');
  assert.deepEqual(writes.map(({ path }) => path), ['/api/auth/refresh', '/api/characters/commands']);
});

it('폴더 편집에서 Android 뒤로가기로 돌아가며 폴더와 프리셋은 확인 후에만 삭제한다', async (t) => {
  const timestamp = { createdAt: '2026-12-11T00:00:00Z', updatedAt: '2026-12-11T00:00:00Z' };
  const catalog: PartyPresetCatalogResponse = {
    folders: [{ id: 1, name: '원정 폴더', parentFolderId: null, displayOrder: 0, ...timestamp }],
    presets: [{ id: 2, accountId: 1, name: '원정대', folderId: null, displayOrder: 0, isPrimary: false, members: [], ...timestamp }],
  };
  let presets = catalog.presets;
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'GET' && path === '/api/party-presets/catalog') return Response.json({ ...catalog, presets });
      if (method === 'DELETE' && path === '/api/party-presets/2') {
        presets = [];
        return new Response(null, { status: 204 });
      }
    },
  });
  const back = t.mock.method(backHandler, 'addEventListener', (_event: string, _listener: () => boolean) => ({ remove() {} }));
  const alert = t.mock.method(deviceAlert, 'alert');
  const user = await openTab('캐릭');
  await user.press(ui.screen.getByRole('button', { name: '프리셋' }));
  await user.press(await ui.screen.findByRole('button', { name: '폴더 편집 시작' }));
  await user.press(await ui.screen.findByRole('button', { name: '원정 폴더 폴더 삭제' }));
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '폴더 삭제');
  await ui.act(() => alert.mock.calls.at(-1)?.arguments[2]?.[0].onPress?.());
  const closeFolders = back.mock.calls.at(-1)?.arguments[1];
  assert.ok(closeFolders);
  await ui.act(() => { assert.equal(closeFolders(), true); });
  assert.ok(ui.screen.getByRole('button', { name: '폴더 편집 시작' }));

  await user.press(ui.screen.getByRole('button', { name: /미지정 폴더, 프리셋 1개/ }));
  await user.press(await ui.screen.findByText('원정대'));
  await user.press(ui.screen.getByRole('button', { name: '삭제' }));
  assert.equal(alert.mock.calls.at(-1)?.arguments[0], '프리셋 삭제');
  assert.equal(writes.filter(({ method }) => method === 'DELETE').length, 0);
  const remove = alert.mock.calls.at(-1)?.arguments[2]?.find(({ text }) => text === '삭제')?.onPress;
  assert.ok(remove);
  await ui.act(() => { remove(); remove(); });
  await ui.waitFor(() => assert.equal(ui.screen.queryByText('원정대'), null));
  assert.deepEqual(writes.filter(({ method }) => method === 'DELETE').map(({ path }) => path), ['/api/party-presets/2']);
});
