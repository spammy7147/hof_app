import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isBattleLogPage,
  isConfirmedBattleResult,
} from '../../main/services/battleResponses';

function makeSide(overrides: Record<string, unknown> = {}) {
  return {
    hpCurrent: 120,
    hpMax: 200,
    survivorsAlive: 3,
    survivorsMax: 4,
    totalDamage: 450,
    turnCurrent: 5,
    turnMax: 10,
    ...overrides,
  };
}

function makeRound(overrides: Record<string, unknown> = {}) {
  return {
    outcome: 'VICTORY',
    title: '숲의 전투',
    turns: 5,
    funds: 100,
    experience: 250,
    quest: null,
    rawLogUrl: null,
    ally: makeSide(),
    enemy: makeSide({ hpCurrent: 0, survivorsAlive: 0 }),
    loots: [{ name: '가죽' }],
    ...overrides,
  };
}

function makeBattleLog(overrides: Record<string, unknown> = {}) {
  return {
    ...makeRound(),
    id: 42,
    accountId: 7,
    categoryId: 'battle_map',
    mapCode: '1',
    mapName: '초원',
    characterIds: ['char-1'],
    characterNames: ['전사'],
    createdAt: '2026-12-11T00:00:00Z',
    ...overrides,
  };
}

describe('battleResponses contract guards', () => {
  it('accepts confirmed battle results with optional rounds omitted and extra unknown fields present', () => {
    assert.equal(isConfirmedBattleResult({ ...makeRound({ outcome: 'VICTORY' }), futureField: 'ignored' }), true);
    assert.equal(isConfirmedBattleResult(makeRound({ outcome: 'DEFEAT', turns: null, funds: null, experience: null })), true);
    assert.equal(isConfirmedBattleResult(makeRound({
      outcome: 'DRAW',
      rounds: [makeRound({ outcome: 'VICTORY', extraRoundFlag: true })],
    })), true);
  });

  it('rejects unconfirmed battle outcomes, malformed rounds, and non-finite numeric fields', () => {
    assert.equal(isConfirmedBattleResult(null), false);
    assert.equal(isConfirmedBattleResult(makeRound({ outcome: 'UNKNOWN' })), false);
    assert.equal(isConfirmedBattleResult(makeRound({ turns: Number.NaN })), false);
    assert.equal(isConfirmedBattleResult(makeRound({ ally: makeSide({ hpMax: Number.POSITIVE_INFINITY }) })), false);
    assert.equal(isConfirmedBattleResult(makeRound({ loots: [{ count: 1 }] })), false);
    assert.equal(isConfirmedBattleResult(makeRound({ rounds: 'not-array' })), false);
    assert.equal(isConfirmedBattleResult(makeRound({ rounds: [makeRound({ outcome: 'PENDING' })] })), false);
  });

  it('accepts battle log pages with omitted optional archive fields and extra unknown fields', () => {
    assert.equal(isBattleLogPage({
      logs: [{ ...makeBattleLog(), futureMetric: 123 }],
      nextCursor: null,
      extraPageMeta: { version: 2 },
    }), true);

    assert.equal(isBattleLogPage({
      logs: [makeBattleLog({ hasArchivedHtml: true, detailArchiveStatus: 'READY' })],
      nextCursor: 'cursor-1',
    }), true);
  });

  it('rejects battle log pages with empty cursor, invalid id/timestamp, or unknown archive status', () => {
    assert.equal(isBattleLogPage({ logs: [], nextCursor: '' }), false);
    assert.equal(isBattleLogPage({ logs: [makeBattleLog({ id: 0 })], nextCursor: null }), false);
    assert.equal(isBattleLogPage({ logs: [makeBattleLog({ createdAt: 'not-a-date' })], nextCursor: null }), false);
    assert.equal(isBattleLogPage({ logs: [makeBattleLog({ hasArchivedHtml: 'yes' })], nextCursor: null }), false);
    assert.equal(isBattleLogPage({ logs: [makeBattleLog({ detailArchiveStatus: 'ARCHIVED' })], nextCursor: null }), false);
    assert.equal(isBattleLogPage({ logs: [makeBattleLog({ characterIds: [1] })], nextCursor: null }), false);
  });
});
