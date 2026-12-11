import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import {
  createRefreshTokenStorage,
  PENDING_LOGOUT_KEY,
  REFRESH_TOKEN_KEY,
  type SecureStoreAdapter,
} from '../../main/platform/tokenStorageCore';

const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setGlobalLocalStorage(value: Storage): void {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value,
  });
}

afterEach(() => {
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
  } else {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});

describe('refresh token storage', () => {
  it('stores, loads, and removes native refresh tokens only through the secure adapter', async () => {
    const values = new Map<string, string>();
    const secureStore = fakeSecureStore(values);
    const storage = createRefreshTokenStorage('native', secureStore);

    await storage.save('refresh-token');
    assert.equal(values.get(REFRESH_TOKEN_KEY), 'refresh-token');
    assert.equal(await storage.load(), 'refresh-token');
    await storage.remove();
    assert.equal(await storage.load(), null);
  });

  it('never writes web refresh tokens to a JavaScript-accessible store', async () => {
    const values = new Map<string, string>();
    const storage = createRefreshTokenStorage('web', fakeSecureStore(values));

    await storage.save('must-not-be-stored');

    assert.equal(await storage.load(), null);
    assert.equal(values.size, 0);
  });

  it('fails native persistence when secure storage is unavailable', async () => {
    const secureStore = fakeSecureStore(new Map());
    secureStore.isAvailableAsync = async () => false;
    const storage = createRefreshTokenStorage('native', secureStore);

    await assert.rejects(storage.save('refresh-token'), /보안 로그인 저장소/);
    assert.equal(await storage.load(), null);
  });

  it('persists and clears native pending-logout tokens through the secure adapter', async () => {
    const values = new Map<string, string>();
    const storage = createRefreshTokenStorage('native', fakeSecureStore(values));

    await storage.savePendingLogout?.('pending-refresh');
    assert.equal(values.get(PENDING_LOGOUT_KEY), 'pending-refresh');
    assert.equal(await storage.loadPendingLogout?.(), 'pending-refresh');

    await storage.removePendingLogout?.();
    assert.equal(await storage.loadPendingLogout?.(), null);
  });

  it('rejects native pending-logout persistence when token is null or secure store is unavailable', async () => {
    const availableStorage = createRefreshTokenStorage('native', fakeSecureStore(new Map()));
    await assert.rejects(availableStorage.savePendingLogout!(null), /보관할 수 없습니다/);

    const unavailable = fakeSecureStore(new Map());
    unavailable.isAvailableAsync = async () => false;
    const unavailableStorage = createRefreshTokenStorage('native', unavailable);
    await assert.rejects(unavailableStorage.savePendingLogout!('pending-refresh'), /보관할 수 없습니다/);
    assert.equal(await unavailableStorage.loadPendingLogout?.(), null);
  });

  it('stores web pending-logout marker in localStorage without saving raw refresh tokens', async () => {
    const localValues = new Map<string, string>();
    setGlobalLocalStorage(fakeLocalStorage(localValues));
    const secureValues = new Map<string, string>();
    const storage = createRefreshTokenStorage('web', fakeSecureStore(secureValues));

    await storage.savePendingLogout?.('secret-refresh-token');
    assert.equal(localValues.get(PENDING_LOGOUT_KEY), 'WEB_COOKIE');
    assert.equal(await storage.loadPendingLogout?.(), 'WEB_COOKIE');
    assert.equal(secureValues.size, 0);

    await storage.removePendingLogout?.();
    assert.equal(await storage.loadPendingLogout?.(), null);
  });

  it('tolerates localStorage access errors on web pending-logout operations', async () => {
    setGlobalLocalStorage({
      length: 0,
      clear: () => { throw new Error('blocked'); },
      getItem: () => { throw new Error('blocked'); },
      key: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    const storage = createRefreshTokenStorage('web', null);

    await storage.savePendingLogout?.(null);
    assert.equal(await storage.loadPendingLogout?.(), null);
    await storage.removePendingLogout?.();
  });
});

function fakeSecureStore(values: Map<string, string>): SecureStoreAdapter {
  return {
    isAvailableAsync: async () => true,
    getItemAsync: async (key) => values.get(key) ?? null,
    setItemAsync: async (key, value) => {
      values.set(key, value);
    },
    deleteItemAsync: async (key) => {
      values.delete(key);
    },
  };
}

function fakeLocalStorage(values: Map<string, string>): Storage {
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}
