import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  formatReleaseVersionName,
  parseAndroidVersionCode,
} from '../../main/features/update/androidReleaseVersion';

describe('Android release version helpers', () => {
  it('parses positive integer nativeBuildVersion strings into versionCode', () => {
    assert.equal(parseAndroidVersionCode('1'), 1);
    assert.equal(parseAndroidVersionCode('46'), 46);
    assert.equal(parseAndroidVersionCode('00046'), 46);
  });

  it('rejects null, empty, non-numeric, zero, negative, and unsafe versionCode values', () => {
    for (const unavailable of [null, '', '  ', '46a', '1.2.3', '-1', ' 46 ']) {
      assert.throws(() => parseAndroidVersionCode(unavailable), /unavailable/);
    }

    assert.throws(() => parseAndroidVersionCode('0'), /invalid/);
    assert.throws(() => parseAndroidVersionCode('000'), /invalid/);
    assert.throws(() => parseAndroidVersionCode('9007199254740993'), /invalid/);
  });

  it('normalizes legacy major.minor.0+build release names and preserves modern formats', () => {
    assert.equal(formatReleaseVersionName('1.2.0+46'), '1.2.46');
    assert.equal(formatReleaseVersionName(' 2.10.0+105 '), '2.10.105');
    assert.equal(formatReleaseVersionName('1.2.46'), '1.2.46');
    assert.equal(formatReleaseVersionName('1.2.3+46'), '1.2.3+46');
    assert.equal(formatReleaseVersionName('v1.2.0+46'), 'v1.2.0+46');
  });
});
