import { UnifiedAutomationReorderQueue } from './unifiedAutomationReorder';
import { toUserFacingErrorMessage } from './userFacingErrors';
import type { AutomationPresetEditor } from './automationPresetEditor';
import type {
  AutomationType,
  CreateAutomationEntryRequest,
  MoveMapBetweenGroupsRequest,
  QuestSnapshot,
  TypedAutomationAggregateResponse,
  TypedAutomationEntryResponse,
  UnifiedAutomationAction,
  UpdateAdventureMapAutomationRequest,
  UpdateAdventureMapGroupRequest,
  UpdateBattleMapAutomationRequest,
  UpdateBattleMapGroupRequest,
  UpdateQuestAutomationRequest,
  UpdateFishingAutomationRequest,
  UpdateRaidAutomationRequest,
  UpdateUnionAutomationRequest,
  UpdateHomeQuestAutomationRequest,
  UpdateColosseumAutomationRequest,
  AutomationHistoryPage,
  AutomationConvergenceStatus,
} from '../types/api';

export type UnifiedAutomationControllerApi = {
  fetch: () => Promise<TypedAutomationAggregateResponse>;
  create: (request: CreateAutomationEntryRequest) => Promise<TypedAutomationAggregateResponse>;
  delete: (entryId: number, settingsRevision?: string) => Promise<TypedAutomationAggregateResponse>;
  reorder: (entryIds: number[]) => Promise<TypedAutomationAggregateResponse>;
  moveMap?: (targetEntryId: number, request: MoveMapBetweenGroupsRequest) => Promise<TypedAutomationAggregateResponse>;
  updateQuest: (request: UpdateQuestAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateColosseum?: (request: UpdateColosseumAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateHomeQuest?: (request: UpdateHomeQuestAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateBattle: (request: UpdateBattleMapAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateAdventure: (request: UpdateAdventureMapAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateBattleGroup?: (entryId: number, request: UpdateBattleMapGroupRequest) => Promise<TypedAutomationAggregateResponse>;
  updateAdventureGroup?: (entryId: number, request: UpdateAdventureMapGroupRequest) => Promise<TypedAutomationAggregateResponse>;
  updateFishing?: (request: UpdateFishingAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateUnion?: (request: UpdateUnionAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  updateRaid?: (request: UpdateRaidAutomationRequest) => Promise<TypedAutomationAggregateResponse>;
  fetchHistory?: (cursor?: number) => Promise<AutomationHistoryPage>;
  fetchConvergence?: () => Promise<AutomationConvergenceStatus>;
  allowFreshDecision?: (attemptId: number) => Promise<AutomationConvergenceStatus>;
  allowLocalFreshDecision?: (actionId: number) => Promise<AutomationConvergenceStatus>;
  fetchQuests: () => Promise<QuestSnapshot[]>;
  changeState: (action: UnifiedAutomationAction) => Promise<TypedAutomationAggregateResponse>;
};

export type UnifiedAutomationControllerSnapshot = {
  aggregate: TypedAutomationAggregateResponse | null;
  loading: boolean;
  actionSaving: UnifiedAutomationAction | null;
  loadError: string | null;
  controlError: string | null;
  savingEntryIds: number[];
  savingTypes: AutomationType[];
  reordering: boolean;
  error: string | null;
  message: string | null;
};

type ReorderResult = { aggregate: TypedAutomationAggregateResponse; sequence: number };

function initialSnapshot(): UnifiedAutomationControllerSnapshot {
  return {
    aggregate: null,
    loading: false,
    actionSaving: null,
    loadError: null,
    controlError: null,
    savingEntryIds: [],
    savingTypes: [],
    reordering: false,
    error: null,
    message: null,
  };
}

/** App-owned typed automation store. Async completions are fenced by account generation and revision. */
export class UnifiedAutomationController {
  presetEditor?: AutomationPresetEditor;
  private snapshot = initialSnapshot();
  private readonly listeners = new Set<() => void>();
  private generation = 0;
  private loadSequence = 0;
  private loadingCount = 0;
  private operationSequence = 0;
  private entriesRevision = 0;
  private runtimeRevision = 0;
  private orderRevision = 0;
  private battleProgressRevision = 0;
  private battleProgressSnapshot: {
    sourceEntryIds: ReadonlySet<number>;
    progress: TypedAutomationEntryResponse['battleMapProgress'];
  } | null = null;
  private queuedReorderSequence = 0;
  private readonly typeRevisions = new Map<AutomationType, number>();
  private readonly typeTails = new Map<AutomationType, Promise<void>>();
  private readonly entryRevisions = new Map<number, number>();
  private readonly entryTails = new Map<number, Promise<void>>();
  private structuralTail: Promise<void> | null = null;
  private readonly savingEntryIds = new Set<number>();
  private readonly pendingTypeCounts = new Map<AutomationType, number>();
  private reorderQueue: UnifiedAutomationReorderQueue<ReorderResult>;
  private confirmedOrder: number[] = [];

  constructor(private readonly api: UnifiedAutomationControllerApi) {
    this.reorderQueue = this.createReorderQueue(this.generation);
  }

  getSnapshot = (): UnifiedAutomationControllerSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  reset(): void {
    this.presetEditor?.reset();
    this.reorderQueue.dispose();
    this.generation += 1;
    this.loadSequence = 0;
    this.loadingCount = 0;
    this.operationSequence = 0;
    this.entriesRevision = 0;
    this.runtimeRevision = 0;
    this.orderRevision = 0;
    this.battleProgressRevision = 0;
    this.battleProgressSnapshot = null;
    this.queuedReorderSequence = 0;
    this.typeRevisions.clear();
    this.typeTails.clear();
    this.entryRevisions.clear();
    this.entryTails.clear();
    this.structuralTail = null;
    this.savingEntryIds.clear();
    this.pendingTypeCounts.clear();
    this.confirmedOrder = [];
    this.reorderQueue = this.createReorderQueue(this.generation);
    this.replaceSnapshot(initialSnapshot());
  }

  clearMessage(): void {
    if (this.snapshot.message || this.snapshot.error) this.patchSnapshot({ message: null, error: null });
  }

  showMessage(message: string): void {
    this.patchSnapshot({ message, error: message });
  }

  isEntryBusy(entryId: number): boolean {
    if (this.savingEntryIds.has(entryId)) return true;
    const type = this.snapshot.aggregate?.entries.find((entry) => entry.id === entryId)?.type;
    return type != null && (this.pendingTypeCounts.get(type) ?? 0) > 0;
  }

  whenReorderIdle(): Promise<void> {
    return this.reorderQueue.whenIdle();
  }

  async load(options?: { silent?: boolean }): Promise<void> {
    const silent = options?.silent === true;
    const generation = this.generation;
    const sequence = ++this.loadSequence;
    const aggregateSequence = ++this.operationSequence;
    const entriesAtStart = this.entriesRevision;
    const runtimeAtStart = this.runtimeRevision;
    if (!silent) {
      this.loadingCount += 1;
      this.patchSnapshot({ loading: true });
    }
    try {
      const loaded = await this.api.fetch();
      if (!this.isLatestLoad(generation, sequence)) return;
      const current = this.snapshot.aggregate;
      const next: TypedAutomationAggregateResponse = {
        entries: this.entriesRevision === entriesAtStart || !current ? loaded.entries : current.entries,
        runtime: this.runtimeRevision === runtimeAtStart || !current ? loaded.runtime : current.runtime,
        hofStatus: loaded.hofStatus,
      };
      if (this.entriesRevision === entriesAtStart) this.confirmedOrder = loaded.entries.map(({ id }) => id);
      const resolved = this.resolveAggregate({
        ...next,
        entries: this.mergeBattleProgress(loaded, aggregateSequence, next.entries),
      });
      if (!silent || JSON.stringify(resolved) !== JSON.stringify(current)) {
        this.applyResolvedAggregate(resolved);
      }
      if (this.snapshot.loadError != null) this.patchSnapshot({ loadError: null });
    } catch (error) {
      if (this.isLatestLoad(generation, sequence)) {
        const loadError = toUserFacingErrorMessage(error);
        if (this.snapshot.loadError !== loadError) this.patchSnapshot({ loadError });
      }
    } finally {
      if (!silent && this.generation === generation) {
        this.loadingCount = Math.max(0, this.loadingCount - 1);
        this.patchSnapshot({ loading: this.loadingCount > 0 });
      }
    }
  }

  createEntry(type: AutomationType): Promise<boolean> {
    return this.runStructuralMutation(type, null, async (sequence, generation) => {
      const response = await this.api.create({ type });
      if (this.generation === generation) this.mergeStructuralResponse(response, sequence, type);
    });
  }

  deleteEntry(entryId: number): Promise<boolean> {
    const entry = this.snapshot.aggregate?.entries.find(({ id }) => id === entryId);
    const type = entry?.type;
    return this.runStructuralMutation(
      type ?? null,
      entryId,
      async (sequence, generation) => {
        const response = await this.api.delete(entryId, entry?.settingsRevision);
        if (this.generation === generation) {
          this.mergeStructuralResponse(response, sequence, type ?? null);
        }
      },
    );
  }

  saveQuestSettings(request: UpdateQuestAutomationRequest): Promise<boolean> {
    return this.saveSettings('QUEST', request, (body) => this.api.updateQuest(body));
  }

  saveColosseumSettings(request: UpdateColosseumAutomationRequest): Promise<boolean> {
    return this.saveSettings('COLOSSEUM', request, (body) => this.requireApi(this.api.updateColosseum, '콜로세움 전투')(body));
  }

  saveHomeQuestSettings(request: UpdateHomeQuestAutomationRequest): Promise<boolean> {
    return this.saveSettings('HOME_QUEST', request, (body) => this.requireApi(this.api.updateHomeQuest, '자택 관리')(body));
  }

  fetchQuests(): Promise<QuestSnapshot[]> {
    return this.api.fetchQuests();
  }

  saveBattleMapSettings(request: UpdateBattleMapAutomationRequest): Promise<boolean> {
    return this.saveSettings('BATTLE_MAP', request, (body) => this.api.updateBattle(body));
  }

  saveAdventureMapSettings(request: UpdateAdventureMapAutomationRequest): Promise<boolean> {
    return this.saveSettings('ADVENTURE_MAP', request, (body) => this.api.updateAdventure(body));
  }
  saveBattleMapGroup(entryId: number, request: UpdateBattleMapGroupRequest): Promise<boolean> {
    return this.saveEntrySettings(
      'BATTLE_MAP',
      entryId,
      request,
      (body) => this.requireApi(this.api.updateBattleGroup, '전투 맵 묶음')(entryId, body),
    );
  }
  saveAdventureMapGroup(entryId: number, request: UpdateAdventureMapGroupRequest): Promise<boolean> {
    return this.saveEntrySettings(
      'ADVENTURE_MAP',
      entryId,
      request,
      (body) => this.requireApi(this.api.updateAdventureGroup, '모험 맵 묶음')(entryId, body),
    );
  }
  moveMapBetweenGroups(targetEntryId: number, request: MoveMapBetweenGroupsRequest): Promise<boolean> {
    const entries = this.snapshot.aggregate?.entries ?? [];
    const source = entries.find(({ id }) => id === request.sourceEntryId);
    const target = entries.find(({ id }) => id === targetEntryId);
    if (!source || !target || source.type !== target.type
      || (target.type !== 'BATTLE_MAP' && target.type !== 'ADVENTURE_MAP')) {
      this.showMessage('같은 유형의 맵 묶음 사이에서만 이동할 수 있어요.');
      return Promise.resolve(false);
    }
    return this.runMapMove(source.type, [source.id, target.id], async (sequence, generation) => {
      const response = await this.requireApi(this.api.moveMap, '맵 묶음 이동')(targetEntryId, request);
      if (this.generation === generation) {
        this.mergeEntriesByIdResponse(response, sequence, [source.id, target.id]);
      }
    });
  }
  saveFishingSettings(request: UpdateFishingAutomationRequest): Promise<boolean> {
    return this.saveSettings('FISHING', request, (body) => this.requireApi(this.api.updateFishing, '낚시')(body));
  }
  saveUnionSettings(request: UpdateUnionAutomationRequest): Promise<boolean> {
    return this.saveSettings('UNION', request, (body) => this.requireApi(this.api.updateUnion, '유니온')(body));
  }
  saveRaidSettings(request: UpdateRaidAutomationRequest): Promise<boolean> {
    return this.saveSettings('RAID', request, (body) => this.requireApi(this.api.updateRaid, '레이드')(body));
  }
  fetchHistory(cursor?: number): Promise<AutomationHistoryPage> { return this.requireApi(this.api.fetchHistory, '자동화 기록')(cursor); }
  async fetchConvergence(): Promise<AutomationConvergenceStatus> { return this.requireApi(this.api.fetchConvergence, '자동화 결과 확인')(); }
  allowFreshDecision(attemptId: number): Promise<AutomationConvergenceStatus> { return this.requireApi(this.api.allowFreshDecision, '새 행동 판단')(attemptId); }

  allowLocalFreshDecision(actionId: number): Promise<AutomationConvergenceStatus> { return this.requireApi(this.api.allowLocalFreshDecision, '후처리 보류 해제')(actionId); }

  private requireApi<A extends unknown[], R>(api: ((...args: A) => R) | undefined, label: string): (...args: A) => R {
    if (!api) throw new Error(`${label} API가 연결되지 않았습니다.`);
    return api;
  }

  reorderEntries(entries: readonly TypedAutomationEntryResponse[]): void {
    const normalized = entries.map((entry, priority) => ({ ...entry, priority }));
    const current = this.snapshot.aggregate;
    if (!current) return;
    const sequence = ++this.operationSequence;
    this.queuedReorderSequence = sequence;
    this.orderRevision = sequence;
    this.entriesRevision = Math.max(this.entriesRevision, sequence);
    this.applyAggregate({ ...current, entries: normalized });
    this.patchSnapshot({ reordering: true, error: null, message: null });
    this.reorderQueue.enqueue(normalized.map(({ id }) => id));
  }

  async changeState(action: UnifiedAutomationAction): Promise<void> {
    if (this.snapshot.actionSaving != null) return;
    const generation = this.generation;
    const sequence = ++this.operationSequence;
    this.patchSnapshot({ actionSaving: action, controlError: null });
    try {
      const response = await this.api.changeState(action);
      if (this.generation !== generation) return;
      const current = this.snapshot.aggregate;
      this.runtimeRevision = Math.max(this.runtimeRevision, sequence);
      const entries = this.mergeBattleProgress(
        response,
        sequence,
        current?.entries ?? response.entries,
      );
      this.applyAggregate({ entries, runtime: response.runtime, hofStatus: response.hofStatus });
    } catch (error) {
      if (this.generation === generation) this.patchSnapshot({ controlError: toUserFacingErrorMessage(error) });
    } finally {
      if (this.generation === generation) this.patchSnapshot({ actionSaving: null });
    }
  }

  private saveSettings<T>(
    type: AutomationType,
    request: T,
    persist: (request: T) => Promise<TypedAutomationAggregateResponse>,
  ): Promise<boolean> {
    const entryId = this.snapshot.aggregate?.entries.find((entry) => entry.type === type)?.id ?? null;
    return this.runTypedMutation(type, entryId, async (sequence, generation) => {
      const response = await persist(request);
      if (this.generation === generation) this.mergeSettingsResponse(response, sequence, type);
    });
  }

  private saveEntrySettings<T>(
    type: AutomationType,
    entryId: number,
    request: T,
    persist: (request: T) => Promise<TypedAutomationAggregateResponse>,
  ): Promise<boolean> {
    return this.runEntryMutation(entryId, async (sequence, generation) => {
      const response = await persist(request);
      if (this.generation === generation) this.mergeEntrySettingsResponse(response, sequence, entryId, type);
    });
  }

  private runEntryMutation(
    entryId: number,
    operation: (sequence: number, generation: number) => Promise<void>,
  ): Promise<boolean> {
    const generation = this.generation;
    const sequence = ++this.operationSequence;
    const previous = this.entryTails.get(entryId);
    const execute = () => this.executeMutation(generation, sequence, entryId, operation);
    const result = previous ? previous.catch(() => undefined).then(execute) : execute();
    const tail = result.then(() => undefined);
    this.entryTails.set(entryId, tail);
    void tail.finally(() => {
      if (this.entryTails.get(entryId) === tail) this.entryTails.delete(entryId);
    });
    return result;
  }

  private runMapMove(
    type: AutomationType,
    entryIds: readonly number[],
    operation: (sequence: number, generation: number) => Promise<void>,
  ): Promise<boolean> {
    const generation = this.generation;
    const sequence = ++this.operationSequence;
    const predecessors = new Set<Promise<void>>();
    if (this.structuralTail) predecessors.add(this.structuralTail);
    const typeTail = this.typeTails.get(type);
    if (typeTail) predecessors.add(typeTail);
    for (const entryId of entryIds) {
      const entryTail = this.entryTails.get(entryId);
      if (entryTail) predecessors.add(entryTail);
    }
    const execute = async (): Promise<boolean> => {
      if (this.generation !== generation) return false;
      entryIds.forEach((entryId) => this.beginSaving(entryId));
      try {
        await operation(sequence, generation);
        return this.generation === generation;
      } catch (error) {
        if (this.generation === generation && isAutomationSettingsConflict(error)) {
          await this.reloadAfterSettingsConflict(generation);
        } else if (this.generation === generation) {
          this.setError(error);
        }
        return false;
      } finally {
        if (this.generation === generation) entryIds.forEach((entryId) => this.endSaving(entryId));
      }
    };
    const result = predecessors.size === 0
      ? execute()
      : Promise.all([...predecessors].map((tail) => tail.catch(() => undefined))).then(execute);
    const tail = result.then(() => undefined);
    this.structuralTail = tail;
    for (const entryId of entryIds) this.entryTails.set(entryId, tail);
    void tail.finally(() => {
      if (this.structuralTail === tail) this.structuralTail = null;
      for (const entryId of entryIds) {
        if (this.entryTails.get(entryId) === tail) this.entryTails.delete(entryId);
      }
    });
    return result;
  }

  private runTypedMutation(
    type: AutomationType,
    entryId: number | null,
    operation: (sequence: number, generation: number) => Promise<void>,
  ): Promise<boolean> {
    const generation = this.generation;
    const sequence = ++this.operationSequence;
    this.incrementTypePending(type);
    const previous = this.typeTails.get(type);
    const execute = () => this.executeMutation(generation, sequence, entryId, operation);
    const result = previous ? previous.catch(() => undefined).then(execute) : execute();
    const completed = result.then((value) => {
      if (this.generation === generation) this.decrementTypePending(type);
      return value;
    });
    const tail = completed.then(() => undefined);
    this.typeTails.set(type, tail);
    void tail.finally(() => {
      if (this.typeTails.get(type) === tail) this.typeTails.delete(type);
    });
    return completed;
  }

  private runStructuralMutation(
    type: AutomationType | null,
    entryId: number | null,
    operation: (sequence: number, generation: number) => Promise<void>,
  ): Promise<boolean> {
    const generation = this.generation;
    const sequence = ++this.operationSequence;
    if (type) this.incrementTypePending(type);
    const predecessors = new Set<Promise<void>>();
    if (this.structuralTail) predecessors.add(this.structuralTail);
    const previousType = type ? this.typeTails.get(type) : null;
    if (previousType) predecessors.add(previousType);
    const previousEntry = entryId == null ? null : this.entryTails.get(entryId);
    if (previousEntry) predecessors.add(previousEntry);
    const execute = () => this.executeMutation(generation, sequence, entryId, operation);
    const result = predecessors.size === 0
      ? execute()
      : Promise.all([...predecessors].map((tail) => tail.catch(() => undefined))).then(execute);
    const completed = result.then((value) => {
      if (type && this.generation === generation) this.decrementTypePending(type);
      return value;
    });
    const tail = completed.then(() => undefined);
    this.structuralTail = tail;
    if (type) this.typeTails.set(type, tail);
    if (entryId != null) this.entryTails.set(entryId, tail);
    void tail.finally(() => {
      if (this.structuralTail === tail) this.structuralTail = null;
      if (type && this.typeTails.get(type) === tail) this.typeTails.delete(type);
      if (entryId != null && this.entryTails.get(entryId) === tail) this.entryTails.delete(entryId);
    });
    return completed;
  }

  private async executeMutation(
    generation: number,
    sequence: number,
    entryId: number | null,
    operation: (sequence: number, generation: number) => Promise<void>,
  ): Promise<boolean> {
    if (this.generation !== generation) return false;
    this.beginSaving(entryId);
    try {
      await operation(sequence, generation);
      return this.generation === generation;
    } catch (error) {
      if (this.generation === generation && isAutomationSettingsConflict(error)) {
        await this.reloadAfterSettingsConflict(generation);
      } else if (this.generation === generation) {
        this.setError(error);
      }
      return false;
    } finally {
      if (this.generation === generation) this.endSaving(entryId);
    }
  }

  private mergeSettingsResponse(
    response: TypedAutomationAggregateResponse,
    sequence: number,
    targetType: AutomationType,
  ): void {
    const current = this.snapshot.aggregate;
    if (!current) return;
    let entries = current.entries;
    let settingsMerged = false;
    if ((this.typeRevisions.get(targetType) ?? 0) <= sequence) {
      const serverEntry = response.entries.find((entry) => entry.type === targetType);
      const currentIndex = current.entries.findIndex((entry) => entry.type === targetType);
      const currentEntry = current.entries[currentIndex];
      if (serverEntry && currentIndex >= 0 && currentEntry) {
        entries = [...current.entries];
        entries[currentIndex] = {
          ...serverEntry,
          id: currentEntry.id,
          type: currentEntry.type,
          priority: currentEntry.priority,
        };
        this.entriesRevision = Math.max(this.entriesRevision, sequence);
        this.typeRevisions.set(targetType, sequence);
        settingsMerged = true;
      }
    }
    const withProgress = this.mergeBattleProgress(response, sequence, entries);
    if (settingsMerged || withProgress !== entries || response.hofStatus != null) {
      this.applyAggregate({ entries: withProgress, runtime: current.runtime, hofStatus: response.hofStatus });
    }
  }

  private mergeEntriesByIdResponse(
    response: TypedAutomationAggregateResponse,
    sequence: number,
    entryIds: readonly number[],
  ): void {
    const current = this.snapshot.aggregate;
    if (!current) return;
    const affected = new Set(entryIds);
    const serverById = new Map(response.entries.filter(({ id }) => affected.has(id)).map((entry) => [entry.id, entry]));
    let changed = false;
    const entries = current.entries.map((currentEntry) => {
      if (!affected.has(currentEntry.id) || (this.entryRevisions.get(currentEntry.id) ?? 0) > sequence) {
        return currentEntry;
      }
      const serverEntry = serverById.get(currentEntry.id);
      if (!serverEntry) return currentEntry;
      changed = true;
      this.entryRevisions.set(currentEntry.id, sequence);
      return { ...serverEntry, priority: currentEntry.priority };
    });
    if (!changed) return;
    this.entriesRevision = Math.max(this.entriesRevision, sequence);
    this.applyAggregate({
      entries: this.mergeBattleProgress(response, sequence, entries),
      runtime: current.runtime,
      hofStatus: response.hofStatus,
    });
  }

  private mergeEntrySettingsResponse(
    response: TypedAutomationAggregateResponse,
    sequence: number,
    entryId: number,
    expectedType: AutomationType,
  ): void {
    const current = this.snapshot.aggregate;
    if (!current || (this.entryRevisions.get(entryId) ?? 0) > sequence) return;
    const serverEntry = response.entries.find((entry) => entry.id === entryId && entry.type === expectedType);
    const currentIndex = current.entries.findIndex((entry) => entry.id === entryId && entry.type === expectedType);
    const currentEntry = current.entries[currentIndex];
    if (!serverEntry || currentIndex < 0 || !currentEntry) return;
    const entries = [...current.entries];
    entries[currentIndex] = { ...serverEntry, priority: currentEntry.priority };
    this.entryRevisions.set(entryId, sequence);
    this.entriesRevision = Math.max(this.entriesRevision, sequence);
    this.applyAggregate({
      entries: this.mergeBattleProgress(response, sequence, entries),
      runtime: current.runtime,
      hofStatus: response.hofStatus,
    });
  }

  private mergeStructuralResponse(
    response: TypedAutomationAggregateResponse,
    sequence: number,
    targetType: AutomationType | null,
  ): void {
    const current = this.snapshot.aggregate;
    if (!current) {
      this.entriesRevision = Math.max(this.entriesRevision, sequence);
      if (targetType) this.typeRevisions.set(targetType, sequence);
      this.confirmedOrder = response.entries.map(({ id }) => id);
      this.applyAggregate({
        ...response,
        entries: this.mergeBattleProgress(response, sequence, response.entries),
      });
      return;
    }
    let entries = current.entries;
    let structureMerged = false;
    if (!targetType || (this.typeRevisions.get(targetType) ?? 0) <= sequence) {
      const repeatableMapType = targetType === 'BATTLE_MAP' || targetType === 'ADVENTURE_MAP';
      const serverTarget = targetType
        ? response.entries.find((entry) => entry.type === targetType)
        : undefined;
      const currentTargetIndex = targetType
        ? current.entries.findIndex((entry) => entry.type === targetType)
        : -1;
      if (targetType && repeatableMapType) {
        const serverTargets = response.entries.filter((entry) => entry.type === targetType);
        const serverIds = new Set(serverTargets.map(({ id }) => id));
        const currentIds = new Set(current.entries.map(({ id }) => id));
        entries = current.entries.filter((entry) => entry.type !== targetType || serverIds.has(entry.id));
        for (const newEntry of serverTargets.filter(({ id }) => !currentIds.has(id))) {
          entries.splice(Math.min(newEntry.priority, entries.length), 0, newEntry);
          this.entryRevisions.set(newEntry.id, sequence);
        }
      } else {
        entries = targetType
          ? current.entries.filter((entry) => entry.type !== targetType)
          : [...current.entries];
        if (serverTarget) {
          const insertionIndex = currentTargetIndex < 0
            ? entries.length
            : Math.min(currentTargetIndex, entries.length);
          entries.splice(insertionIndex, 0, serverTarget);
        }
      }

      entries = entries.map((entry, priority) => ({ ...entry, priority }));
      this.entriesRevision = Math.max(this.entriesRevision, sequence);
      if (targetType) this.typeRevisions.set(targetType, sequence);
      this.recordConfirmedMembership(entries);
      structureMerged = true;
    }
    const withProgress = this.mergeBattleProgress(response, sequence, entries);
    if (structureMerged || withProgress !== entries || response.hofStatus != null) {
      this.applyAggregate({ entries: withProgress, runtime: current.runtime, hofStatus: response.hofStatus });
    }
  }

  private createReorderQueue(generation: number): UnifiedAutomationReorderQueue<ReorderResult> {
    return new UnifiedAutomationReorderQueue(
      async (entryIds) => {
        const sequence = this.queuedReorderSequence || ++this.operationSequence;
        this.queuedReorderSequence = 0;
        return { aggregate: await this.api.reorder(entryIds), sequence };
      },
      ({ aggregate, sequence }) => {
        if (this.generation !== generation) return;
        this.applyReorderResponse(aggregate, sequence);
        this.patchSnapshot({ reordering: false });
      },
      async (error) => {
        if (this.generation !== generation) return;
        this.rollbackOrder();
        this.patchSnapshot({
          reordering: false,
          error: toUserFacingErrorMessage(error),
          message: '순서를 저장하지 못해 저장된 순서로 되돌렸어요.',
        });
        await this.reloadAfterReorderFailure(generation);
      },
      ({ sequence }, entryIds) => {
        if (this.generation !== generation) return;
        this.confirmedOrder = [...entryIds];
        this.entriesRevision = Math.max(this.entriesRevision, sequence);
        this.orderRevision = Math.max(this.orderRevision, sequence);
      },
    );
  }

  private applyReorderResponse(response: TypedAutomationAggregateResponse, sequence: number): void {
    const current = this.snapshot.aggregate;
    if (!current) {
      return this.applyAggregate({
        ...response,
        entries: this.mergeBattleProgress(response, sequence, response.entries),
      });
    }
    const withProgress = this.mergeBattleProgress(response, sequence, current.entries);
    if (sequence < this.orderRevision) {
      if (withProgress !== current.entries || response.hofStatus != null) {
        this.applyAggregate({ ...current, entries: withProgress, hofStatus: response.hofStatus });
      }
      return;
    }
    const currentById = new Map(current.entries.map((entry) => [entry.id, entry]));
    const serverIds = new Set(response.entries.map(({ id }) => id));
    const result = [
      ...response.entries.flatMap(({ id }) => {
        const currentEntry = currentById.get(id);
        return currentEntry ? [currentEntry] : [];
      }),
      ...current.entries.filter(({ id }) => !serverIds.has(id)),
    ];
    this.applyAggregate({
      entries: this.mergeBattleProgress(
        response,
        sequence,
        result.map((entry, priority) => ({ ...entry, priority })),
      ),
      runtime: current.runtime,
      hofStatus: response.hofStatus,
    });
  }

  private recordConfirmedMembership(
    entries: readonly TypedAutomationEntryResponse[],
  ): void {
    const ids = entries.map(({ id }) => id);
    const liveIds = new Set(ids);
    const next = this.confirmedOrder.filter((id) => liveIds.has(id));
    for (const id of ids) if (!next.includes(id)) next.push(id);
    this.confirmedOrder = next;
  }

  private rollbackOrder(): void {
    const current = this.snapshot.aggregate;
    if (!current) return;
    const rank = new Map(this.confirmedOrder.map((id, index) => [id, index]));
    const entries = [...current.entries].sort((a, b) => (
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    )).map((entry, priority) => ({ ...entry, priority }));
    this.applyAggregate({ ...current, entries });
  }

  private async reloadAfterReorderFailure(generation: number): Promise<void> {
    const sequence = ++this.operationSequence;
    const entriesAtStart = this.entriesRevision;
    const runtimeAtStart = this.runtimeRevision;
    try {
      const loaded = await this.api.fetch();
      if (this.generation !== generation) return;
      const current = this.snapshot.aggregate;
      const entries = this.entriesRevision === entriesAtStart || !current ? loaded.entries : current.entries;
      this.applyAggregate({
        entries: this.mergeBattleProgress(loaded, sequence, entries),
        runtime: this.runtimeRevision === runtimeAtStart || !current ? loaded.runtime : current.runtime,
        hofStatus: loaded.hofStatus,
      });
      if (this.entriesRevision === entriesAtStart) this.confirmedOrder = loaded.entries.map(({ id }) => id);
    } catch {
      // The confirmed local rollback remains visible; the next normal load can retry.
    }
  }

  private beginSaving(entryId: number | null): void {
    if (entryId != null) this.savingEntryIds.add(entryId);
    this.publishSavingState();
    this.patchSnapshot({ error: null, message: null });
  }

  private endSaving(entryId: number | null): void {
    if (entryId != null) this.savingEntryIds.delete(entryId);
    this.publishSavingState();
  }

  private incrementTypePending(type: AutomationType): void {
    this.pendingTypeCounts.set(type, (this.pendingTypeCounts.get(type) ?? 0) + 1);
    this.publishSavingState();
  }

  private decrementTypePending(type: AutomationType): void {
    const next = (this.pendingTypeCounts.get(type) ?? 0) - 1;
    if (next > 0) this.pendingTypeCounts.set(type, next);
    else this.pendingTypeCounts.delete(type);
    this.publishSavingState();
  }

  private publishSavingState(): void {
    this.patchSnapshot(this.buildSavingState(this.snapshot.aggregate));
  }

  private buildSavingState(
    aggregate: TypedAutomationAggregateResponse | null,
  ): Pick<UnifiedAutomationControllerSnapshot, 'savingEntryIds' | 'savingTypes'> {
    const busyEntryIds = new Set(this.savingEntryIds);
    for (const entry of aggregate?.entries ?? []) {
      if ((this.pendingTypeCounts.get(entry.type) ?? 0) > 0) busyEntryIds.add(entry.id);
    }
    const savingEntryIds = [...busyEntryIds];
    const savingTypes = [...this.pendingTypeCounts.keys()];
    return {
      savingEntryIds,
      savingTypes,
    };
  }

  private setError(error: unknown): void {
    const message = toUserFacingErrorMessage(error);
    this.patchSnapshot({ error: message, message });
  }

  private async reloadAfterSettingsConflict(generation: number): Promise<void> {
    await this.load();
    if (this.generation === generation && this.snapshot.error == null) {
      const error = this.snapshot.loadError;
      this.patchSnapshot({
        error,
        message: error ?? '다른 곳에서 설정이 변경되어 최신 맵 묶음 설정을 다시 불러왔어요.',
      });
    }
  }

  private isLatestLoad(generation: number, sequence: number): boolean {
    return this.generation === generation && this.loadSequence === sequence;
  }

  private mergeBattleProgress(
    response: TypedAutomationAggregateResponse,
    sequence: number,
    entries: TypedAutomationEntryResponse[],
  ): TypedAutomationEntryResponse[] {
    const serverBattles = response.entries.filter(({ type }) => type === 'BATTLE_MAP');
    const serverBattle = serverBattles[0];
    if (serverBattle && sequence >= this.battleProgressRevision) {
      this.battleProgressRevision = sequence;
      this.battleProgressSnapshot = {
        sourceEntryIds: new Set(serverBattles.map(({ id }) => id)),
        progress: serverBattle.battleMapProgress,
      };
    }

    const currentBattleIds = entries
      .filter(({ type }) => type === 'BATTLE_MAP')
      .map(({ id }) => id);
    const progressSnapshot = this.battleProgressSnapshot;
    if (
      currentBattleIds.length === 0
      || !progressSnapshot
      || !currentBattleIds.some((id) => progressSnapshot.sourceEntryIds.has(id))
    ) {
      return entries;
    }

    return entries.map((entry) => entry.type === 'BATTLE_MAP'
      ? { ...entry, battleMapProgress: progressSnapshot.progress }
      : entry);
  }

  private resolveAggregate(aggregate: TypedAutomationAggregateResponse): TypedAutomationAggregateResponse {
    const currentStatus = this.snapshot.aggregate?.hofStatus;
    const incomingStatus = aggregate.hofStatus;
    const currentObservedAt = currentStatus ? Date.parse(currentStatus.observedAt) : Number.NaN;
    const incomingObservedAt = incomingStatus ? Date.parse(incomingStatus.observedAt) : Number.NaN;
    const hofStatus = incomingStatus != null
      && !Number.isNaN(incomingObservedAt)
      && (Number.isNaN(currentObservedAt) || incomingObservedAt > currentObservedAt)
      ? incomingStatus
      : currentStatus;
    return { ...aggregate, hofStatus };
  }

  private applyAggregate(aggregate: TypedAutomationAggregateResponse): void {
    this.applyResolvedAggregate(this.resolveAggregate(aggregate));
  }

  private applyResolvedAggregate(nextAggregate: TypedAutomationAggregateResponse): void {
    this.patchSnapshot({
      aggregate: nextAggregate,
      ...this.buildSavingState(nextAggregate),
    });
  }

  private patchSnapshot(patch: Partial<UnifiedAutomationControllerSnapshot>): void {
    this.replaceSnapshot({ ...this.snapshot, ...patch });
  }

  private replaceSnapshot(snapshot: UnifiedAutomationControllerSnapshot): void {
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }
}

function isAutomationSettingsConflict(error: unknown): boolean {
  return typeof error === 'object'
    && error != null
    && 'code' in error
    && error.code === 'AUTOMATION_SETTINGS_CONFLICT';
}
