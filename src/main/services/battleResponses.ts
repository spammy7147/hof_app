import type { BattleLogPageResponse, BattleLogResponse, BattleResultResponse, BattleRoundResultResponse, BattleSideResponse } from '../types/api';

export function isConfirmedBattleResult(value: unknown): value is BattleResultResponse {
  return isBattleRound(value) && isConfirmedOutcome(value.outcome)
    && (!('rounds' in value) || (Array.isArray(value.rounds)
      && value.rounds.every((round: unknown) => isBattleRound(round) && isConfirmedOutcome(round.outcome))));
}

export function isBattleLogPage(value: unknown): value is BattleLogPageResponse {
  return isRecord(value) && Array.isArray(value.logs) && value.logs.every(isBattleLog)
    && (value.nextCursor === null || (typeof value.nextCursor === 'string' && value.nextCursor.length > 0));
}

function isBattleLog(value: unknown): value is BattleLogResponse {
  return isBattleRound(value)
    && typeof value.id === 'number' && Number.isSafeInteger(value.id) && value.id > 0
    && typeof value.accountId === 'number' && Number.isSafeInteger(value.accountId)
    && typeof value.categoryId === 'string' && typeof value.mapCode === 'string' && typeof value.mapName === 'string'
    && isStringArray(value.characterIds) && isStringArray(value.characterNames)
    && typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))
    && (!('hasArchivedHtml' in value) || typeof value.hasArchivedHtml === 'boolean')
    && (!('detailArchiveStatus' in value)
      || ['NONE', 'SUMMARY', 'PENDING', 'READY', 'FAILED'].some((status) => status === value.detailArchiveStatus));
}

function isBattleRound(value: unknown): value is BattleRoundResultResponse & Record<string, unknown> {
  return isRecord(value)
    && typeof value.outcome === 'string' && typeof value.title === 'string'
    && [value.turns, value.funds, value.experience].every(isNullableNumber)
    && [value.quest, value.rawLogUrl].every((field) => field === null || typeof field === 'string')
    && isBattleSide(value.ally) && isBattleSide(value.enemy)
    && Array.isArray(value.loots)
    && value.loots.every((loot: unknown) => isRecord(loot) && typeof loot.name === 'string');
}

function isBattleSide(value: unknown): value is BattleSideResponse {
  return isRecord(value) && [
    value.hpCurrent, value.hpMax, value.survivorsAlive, value.survivorsMax,
    value.totalDamage, value.turnCurrent, value.turnMax,
  ].every(isNullableNumber);
}

function isNullableNumber(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isConfirmedOutcome(value: string): boolean {
  return value === 'VICTORY' || value === 'DEFEAT' || value === 'DRAW';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}
