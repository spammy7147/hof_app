import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { toUserFacingErrorMessage } from '../../main/domain/userFacingErrors';

describe('user-facing error messages', () => {
  it('hides raw fetch and native connection error details', () => {
    const connectionErrors = [
      new Error('fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:8080'),
      new Error('Failed to fetch'),
      new Error('Network request failed'),
      new Error('connect ECONNREFUSED 127.0.0.1:8080'),
      'http://10.0.2.2:8080/api/status unreachable',
    ];

    for (const error of connectionErrors) {
      assert.equal(
        toUserFacingErrorMessage(error),
        '서비스에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.',
      );
    }
  });

  it('keeps trimmed backend validation messages readable', () => {
    assert.equal(
      toUserFacingErrorMessage(new Error('  HOF 계정을 찾지 못했습니다.  ')),
      'HOF 계정을 찾지 못했습니다.',
    );
    assert.equal(
      toUserFacingErrorMessage('입력한 비밀번호가 올바르지 않습니다.'),
      '입력한 비밀번호가 올바르지 않습니다.',
    );
  });

  it('falls back to a generic message for blank strings and non-error values', () => {
    assert.equal(toUserFacingErrorMessage(new Error('   ')), '알 수 없는 오류가 발생했습니다.');
    assert.equal(toUserFacingErrorMessage(''), '알 수 없는 오류가 발생했습니다.');
    assert.equal(toUserFacingErrorMessage(null), '알 수 없는 오류가 발생했습니다.');
    assert.equal(toUserFacingErrorMessage({ message: 'raw' }), '알 수 없는 오류가 발생했습니다.');
  });
});
