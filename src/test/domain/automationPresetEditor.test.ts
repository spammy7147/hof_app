import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AutomationPresetEditor } from '../../main/domain/automationPresetEditor';
import type { AutomationPresetDetailResponse, TypedAutomationAggregateResponse } from '../../main/types/api';

it('프리셋 전체를 편집·저장·다시 선택해도 다른 프리셋과 실행 중 구성이 바뀌지 않는다', async () => {
  const current: TypedAutomationAggregateResponse = { entries: [], runtime: { lifecycle: 'RUNNING', stopReason: null,
    nextAttemptAt: null, warnings: [], lastError: null, currentAction: null,
    dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } } };
  const records = new Map<number, AutomationPresetDetailResponse>([
    [1, { id: 1, name: '일상', revision: '0', settings: { entries: [{ sourceEntryId: 0, type: 'FISHING' as const, enabled: false,
      quests: [], homeQuests: [], battleMaps: [], adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [] }] } }],
    [2, { id: 2, name: '휴식', revision: '0', settings: { entries: [] } }],
  ]);
  const editor = new AutomationPresetEditor({
    fetchCurrent: async () => structuredClone(current),
    list: async () => [...records.values()].map(p => ({ id: p.id, name: p.name, entryCount: p.settings.entries.length, updatedAt: '' })),
    get: async id => structuredClone(records.get(id)!),
    getApplied: async () => null,
    save: async (request, id) => {
      const result = { id: id ?? 3, name: request.name, revision: '1', settings: structuredClone(request.settings) };
      records.set(result.id, result);
      return result;
    },
    remove: async () => [], apply: async () => ({ automation: current, preset: records.get(1)! }), fetchQuests: async () => [],
  });
  await editor.initialize();
  await editor.select(1);
  await editor.draft.saveFishingSettings({ enabled: true, maps: [] });
  await editor.draft.createEntry('COLOSSEUM');
  assert.equal(editor.getSnapshot().dirty, true);
  assert.equal(await editor.save(), true);
  await editor.select(2);
  assert.deepEqual(editor.draft.getSnapshot().aggregate?.entries, []);
  await editor.select(1);
  assert.deepEqual(editor.draft.getSnapshot().aggregate?.entries.map(({ type, enabled }) => [type, enabled]), [
    ['FISHING', true], ['COLOSSEUM', false],
  ]);
  assert.equal(current.runtime.lifecycle, 'RUNNING');
  assert.deepEqual(current.entries, []);
});

it('초안 저장이 실패하면 적용하지 않고 유지하며 저장 성공 뒤 확인한 버전만 적용한다', async () => {
  let fail = true;
  let applied = 0;
  const saved: AutomationPresetDetailResponse = { id: 1, name: '낚시', revision: '0', settings: { entries: [] } };
  const current: TypedAutomationAggregateResponse = { entries: [], runtime: { lifecycle: 'PAUSED', stopReason: null,
    nextAttemptAt: null, warnings: [], lastError: null, currentAction: null,
    dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } } };
  const editor = new AutomationPresetEditor({
    fetchCurrent: async () => current, list: async () => [], get: async () => structuredClone(saved), getApplied: async () => null,
    save: async request => {
      if (fail) throw new Error('저장 실패');
      return { ...saved, revision: '1', name: request.name, settings: request.settings };
    },
    apply: async (id, revision) => {
      assert.equal(id, 1); assert.equal(revision, '1'); applied++;
      return { automation: current, preset: { ...saved, name: '바뀐 구성', revision: '2' } };
    }, remove: async () => [], fetchQuests: async () => [],
  });
  await editor.initialize();
  await editor.select(1);
  editor.setName('바뀐 구성');
  assert.equal(await editor.apply(), false);
  assert.equal(applied, 0);
  assert.equal(editor.getSnapshot().dirty, true);
  assert.equal(editor.getSnapshot().name, '바뀐 구성');
  fail = false;
  assert.equal(await editor.apply(), true);
  assert.equal(applied, 1);
  assert.equal(editor.getSnapshot().revision, '2');
  assert.equal(editor.getSnapshot().applied?.matchesCurrent, true);
});

it('같은 초안의 맵 묶음 사이 이동은 원본을 비우고 대상의 실행 순서에 넣는다', async () => {
  const current: TypedAutomationAggregateResponse = { entries: [], runtime: { lifecycle: 'STOPPED', stopReason: null,
    nextAttemptAt: null, warnings: [], lastError: null, currentAction: null,
    dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } } };
  const editor = new AutomationPresetEditor({ fetchCurrent: async () => current, list: async () => [],
    getApplied: async () => null, fetchQuests: async () => [], remove: async () => [],
    get: async () => { throw new Error('없음'); }, save: async () => { throw new Error('저장하지 않음'); },
    apply: async () => { throw new Error('적용하지 않음'); } });
  await editor.initialize();
  await editor.draft.createEntry('BATTLE_MAP');
  await editor.draft.createEntry('BATTLE_MAP');
  const [source, target] = editor.draft.getSnapshot().aggregate!.entries;
  await editor.draft.saveBattleMapGroup(source!.id, { settingsRevision: '0', displayName: '상위', enabled: true,
    maps: [{ categoryId: 'battle_map', mapCode: 'map-a', dailyTargetCount: 3, executionOrder: 0, presetMode: 'PRIMARY', partyPresetId: null }] });
  assert.equal(await editor.draft.moveMapBetweenGroups(target!.id, { sourceEntryId: source!.id, sourceSettingsRevision: '0',
    targetSettingsRevision: '0', categoryId: 'battle_map', mapCode: 'map-a', targetExecutionOrder: 0 }), true);
  const entries = editor.draft.getSnapshot().aggregate!.entries;
  assert.deepEqual(entries[0]!.battleMaps, []);
  assert.equal(entries[0]!.enabled, false);
  assert.equal(entries[1]!.battleMaps[0]!.mapCode, 'map-a');
  assert.deepEqual(current.entries, []);
});

it('계정 전환 뒤 도착한 이전 프리셋 응답이 새 초안을 만들지 않는다', async () => {
  let finish!: (detail: AutomationPresetDetailResponse) => void;
  const response = new Promise<AutomationPresetDetailResponse>(resolve => { finish = resolve; });
  const current: TypedAutomationAggregateResponse = { entries: [], runtime: { lifecycle: 'STOPPED', stopReason: null,
    nextAttemptAt: null, warnings: [], lastError: null, currentAction: null,
    dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } } };
  const editor = new AutomationPresetEditor({ fetchCurrent: async () => current, list: async () => [], get: () => response,
    getApplied: async () => null, fetchQuests: async () => [], remove: async () => [],
    save: async () => { throw new Error('저장하지 않음'); }, apply: async () => { throw new Error('적용하지 않음'); } });
  await editor.initialize();
  const selecting = editor.select(1);
  editor.reset();
  finish({ id: 1, name: '이전 계정', revision: '0', settings: { entries: [] } });
  assert.equal(await selecting, false);
  assert.equal(editor.getSnapshot().loaded, false);
  assert.equal(editor.getSnapshot().selectedId, null);
  assert.equal(editor.draft.getSnapshot().aggregate, null);
});

it('같은 최초 편집 진입은 현재 구성을 한 번만 읽고 다음 편집은 다시 확인한다', async () => {
  let reads = 0;
  const current: TypedAutomationAggregateResponse = { entries: [], runtime: { lifecycle: 'STOPPED', stopReason: null,
    nextAttemptAt: null, warnings: [], lastError: null, currentAction: null,
    dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } } };
  const editor = new AutomationPresetEditor({ fetchCurrent: async () => { reads++; return current; },
    list: async () => [], getApplied: async () => null, fetchQuests: async () => [], remove: async () => [],
    get: async () => { throw new Error('unused'); }, save: async () => { throw new Error('unused'); },
    apply: async () => { throw new Error('unused'); } });
  assert.equal(await editor.beginCurrentEdit(), true);
  assert.equal(reads, 1);
  assert.equal(await editor.beginCurrentEdit(), true);
  assert.equal(reads, 2);
});

it('대시보드에서 항목 편집 진입 시 적용 중인 프리셋이 현재 구성과 일치하면 해당 프리셋을 기준으로 연다', async () => {
  const current: TypedAutomationAggregateResponse = {
    entries: [{
      id: 40, type: 'FISHING', priority: 0, enabled: true, ready: true, warnings: [],
      quests: [], battleMaps: [], adventureMaps: [], battleMapProgress: [], fishingMaps: [],
    }],
    runtime: { lifecycle: 'STOPPED', stopReason: null, nextAttemptAt: null, warnings: [], lastError: null,
      currentAction: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } },
  };
  let matchesCurrent = true;
  const presetDetail: AutomationPresetDetailResponse = {
    id: 8,
    name: '저녁 순환',
    revision: 'r8',
    settings: {
      entries: [{
        sourceEntryId: 40, type: 'FISHING', enabled: true, displayName: null, minimumRemainingTime: null,
        quests: [], homeQuests: [], battleMaps: [], adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [],
      }],
    },
  };
  const editor = new AutomationPresetEditor({
    fetchCurrent: async () => structuredClone(current),
    list: async () => [{ id: 8, name: '저녁 순환', entryCount: 1, updatedAt: '' }],
    getApplied: async () => ({ id: 8, name: '저녁 순환', revision: 'r8', matchesCurrent }),
    get: async (id) => { assert.equal(id, 8); return structuredClone(presetDetail); },
    save: async () => { throw new Error('unused'); },
    remove: async () => [],
    apply: async () => { throw new Error('unused'); },
    fetchQuests: async () => [],
  });

  assert.equal(await editor.beginCurrentEdit(), true);
  assert.equal(editor.getSnapshot().selectedId, 8);
  assert.equal(editor.getSnapshot().name, '저녁 순환');
  assert.equal(editor.getSnapshot().revision, 'r8');
  assert.equal(editor.getSnapshot().dirty, false);

  matchesCurrent = false;
  assert.equal(await editor.beginCurrentEdit(), true);
  assert.equal(editor.getSnapshot().selectedId, null);
  assert.equal(editor.getSnapshot().name, '');
});

it('canApplyWhileRunning은 sourceEntryId를 정규화해 활성화 변경만 있을 때 실행 중 적용을 허용한다', async () => {
  const current: TypedAutomationAggregateResponse = {
    entries: [{
      id: 101, type: 'FISHING', priority: 0, enabled: false, ready: true, warnings: [],
      quests: [], battleMaps: [], adventureMaps: [], battleMapProgress: [], fishingMaps: [],
    }],
    runtime: { lifecycle: 'RUNNING', stopReason: null, nextAttemptAt: null, warnings: [], lastError: null,
      currentAction: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } },
  };
  const saved: AutomationPresetDetailResponse = {
    id: 3,
    name: '낚시만',
    revision: '0',
    settings: {
      entries: [{
        sourceEntryId: 0, type: 'FISHING', enabled: true, displayName: null, minimumRemainingTime: null,
        quests: [], homeQuests: [], battleMaps: [], adventureMaps: [], fishingMaps: [], unionMaps: [], raidTargets: [],
      }],
    },
  };
  const editor = new AutomationPresetEditor({
    fetchCurrent: async () => structuredClone(current),
    list: async () => [{ id: 3, name: '낚시만', entryCount: 1, updatedAt: '' }],
    getApplied: async () => null,
    get: async () => structuredClone(saved),
    save: async () => saved,
    remove: async () => [],
    apply: async () => ({ automation: current, preset: saved }),
    fetchQuests: async () => [],
  });
  await editor.initialize();
  await editor.select(3);
  assert.equal(editor.canApplyWhileRunning(), true);
  await editor.draft.createEntry('COLOSSEUM');
  assert.equal(editor.canApplyWhileRunning(), false);
});

it('이름 입력은 설정 재직렬화 없이 dirty를 갱신하고, 초안 설정 경고와 clearError를 정확히 반영한다', async (t) => {
  const current: TypedAutomationAggregateResponse = {
    entries: [{
      id: 1, type: 'RAID', priority: 0, enabled: false, ready: true, warnings: [],
      quests: [], battleMaps: [], adventureMaps: [], battleMapProgress: [], raidTargets: [],
    }],
    runtime: { lifecycle: 'STOPPED', stopReason: null, nextAttemptAt: null, warnings: [], lastError: null,
      currentAction: null, dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } },
  };
  const editor = new AutomationPresetEditor({
    fetchCurrent: async () => structuredClone(current),
    list: async () => [{ id: 2, name: '중복이름', entryCount: 0, updatedAt: '' }],
    getApplied: async () => null,
    get: async () => { throw new Error('unused'); },
    save: async () => { throw new Error('unused'); },
    remove: async () => [],
    apply: async () => { throw new Error('unused'); },
    fetchQuests: async () => [],
  });
  await editor.initialize();

  // 빈 레이드 항목을 활성화하면 초안 경고가 즉시 계산되어야 한다
  await editor.draft.saveRaidSettings({ enabled: true, targets: [] });
  const raidEntry = editor.draft.getSnapshot().aggregate!.entries[0]!;
  assert.deepEqual(raidEntry.warnings, ['레이드 설정이 없습니다.']);
  assert.equal(raidEntry.ready, false);

  // 중복 이름 오류 발생 후 clearError로 정리된다
  assert.equal(await editor.save(true, '중복이름'), false);
  assert.match(editor.getSnapshot().error ?? '', /같은 이름/);
  editor.clearError();
  assert.equal(editor.getSnapshot().error, null);

  // setName은 JSON.stringify / JSON.parse를 호출하지 않고 dirty를 계산한다
  const stringifySpy = t.mock.method(JSON, 'stringify');
  const parseSpy = t.mock.method(JSON, 'parse');
  editor.setName('새 이름');
  assert.equal(editor.getSnapshot().name, '새 이름');
  assert.equal(editor.getSnapshot().dirty, true);
  assert.equal(stringifySpy.mock.callCount(), 0);
  assert.equal(parseSpy.mock.callCount(), 0);
});

it('저장 후 적용 흐름은 중간 getApplied 호출 없이 단일 작업으로 저장 뒤 적용하고, 적용 실패 시 저장본을 유지한다', async () => {
  let getAppliedCalls = 0;
  let applyShouldFail = true;
  const current: TypedAutomationAggregateResponse = { entries: [], runtime: { lifecycle: 'STOPPED', stopReason: null,
    nextAttemptAt: null, warnings: [], lastError: null, currentAction: null,
    dailyRefresh: { status: 'PENDING', refreshDate: null, refreshedAt: null } } };
  const editor = new AutomationPresetEditor({
    fetchCurrent: async () => structuredClone(current),
    list: async () => [],
    getApplied: async () => { getAppliedCalls++; return null; },
    get: async () => { throw new Error('unused'); },
    save: async (request) => ({ id: 9, name: request.name, revision: 'r1', settings: structuredClone(request.settings) }),
    remove: async () => [],
    apply: async (id, revision) => {
      assert.equal(id, 9);
      assert.equal(revision, 'r1');
      if (applyShouldFail) throw new Error('적용 중 오류');
      return { automation: current, preset: { id: 9, name: '신규', revision: 'r2', settings: { entries: [] } } };
    },
    fetchQuests: async () => [],
  });
  await editor.initialize();
  assert.equal(getAppliedCalls, 1);
  editor.setName('신규');

  assert.equal(await editor.apply(), false);
  assert.equal(getAppliedCalls, 1);
  assert.equal(editor.getSnapshot().selectedId, 9);
  assert.equal(editor.getSnapshot().revision, 'r1');
  assert.equal(editor.getSnapshot().dirty, false);
  assert.match(editor.getSnapshot().error ?? '', /적용 중 오류/);

  applyShouldFail = false;
  assert.equal(await editor.apply(), true);
  assert.equal(getAppliedCalls, 1);
  assert.equal(editor.getSnapshot().revision, 'r2');
  assert.equal(editor.getSnapshot().applied?.id, 9);
});
