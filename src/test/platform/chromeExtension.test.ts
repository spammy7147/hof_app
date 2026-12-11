import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import {
  createChromeExtensionRefreshTokenStorage,
  getChromeExtensionStorageArea,
  isChromeExtensionRuntime,
  type ChromeStorageArea,
} from '../../main/platform/chromeExtension';

const extensionGlobal = globalThis as typeof globalThis & { chrome?: unknown };
const originalChrome = extensionGlobal.chrome;

afterEach(() => {
  extensionGlobal.chrome = originalChrome;
});

describe('Chrome extension runtime', () => {
  it('detects only an extension page with a string runtime id', () => {
    extensionGlobal.chrome = { runtime: { id: 'extension-id' } };
    assert.equal(isChromeExtensionRuntime(), true);

    extensionGlobal.chrome = { runtime: {} };
    assert.equal(isChromeExtensionRuntime(), false);

    extensionGlobal.chrome = { runtime: { id: 123 } };
    assert.equal(isChromeExtensionRuntime(), false);

    extensionGlobal.chrome = undefined;
    assert.equal(isChromeExtensionRuntime(), false);
  });

  it('exposes chrome.storage.local only when running inside an extension runtime', () => {
    const localArea = fakeStorageArea(new Map());

    extensionGlobal.chrome = { storage: { local: localArea } };
    assert.equal(getChromeExtensionStorageArea(), null);

    extensionGlobal.chrome = { runtime: { id: 'extension-id' }, storage: { local: localArea } };
    assert.equal(getChromeExtensionStorageArea(), localArea);

    extensionGlobal.chrome = { runtime: { id: 'extension-id' } };
    assert.equal(getChromeExtensionStorageArea(), null);
  });

  it('persists refresh and pending logout tokens in extension storage', async () => {
    const values = new Map<string, unknown>();
    const storage = createChromeExtensionRefreshTokenStorage(fakeStorageArea(values));

    await storage.save('refresh-token');
    assert.equal(await storage.load(), 'refresh-token');

    await storage.savePendingLogout?.('refresh-token');
    assert.equal(await storage.loadPendingLogout?.(), 'refresh-token');

    await storage.remove();
    await storage.removePendingLogout?.();
    assert.equal(await storage.load(), null);
    assert.equal(await storage.loadPendingLogout?.(), null);
  });

  it('treats empty or non-string extension storage values as absent and rejects null pending logout', async () => {
    const values = new Map<string, unknown>([
      ['hof.refresh-token.v1', ''],
      ['hof.pending-logout.v1', 42],
    ]);
    const storage = createChromeExtensionRefreshTokenStorage(fakeStorageArea(values));

    assert.equal(await storage.load(), null);
    assert.equal(await storage.loadPendingLogout?.(), null);
    await assert.rejects(storage.savePendingLogout!(null), /확장 저장소에 보관할 수 없습니다/);
  });
});

function fakeStorageArea(values: Map<string, unknown>): ChromeStorageArea {
  return {
    async get(key) {
      return values.has(key) ? { [key]: values.get(key) } : {};
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) values.set(key, value);
    },
    async remove(key) {
      values.delete(key);
    },
  };
}
