import assert from 'node:assert/strict';
import { it } from 'node:test';
import { serveScenarioBackend } from './scenarios/backendStub';

it('시나리오 백엔드 대역은 POST·PUT·PATCH·DELETE 요청을 모두 메서드·경로·본문과 함께 기록한다', async (t) => {
  const { writes } = serveScenarioBackend(t, {
    respond: ({ method, path }) => {
      if (method === 'PUT' && path === '/api/automation/unified/entries/order') return Response.json({ ok: true });
      if (method === 'PATCH' && path === '/api/party-presets/1') return Response.json({ ok: true });
      if (method === 'DELETE' && path === '/api/party-presets/1') return new Response(null, { status: 204 });
      return undefined;
    },
  });

  const authHeaders = { Authorization: 'Bearer scenario-access', 'Content-Type': 'application/json' };
  await fetch('https://backend.test/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ loginId: 'user', password: 'pw', clientType: 'NATIVE' }),
  });
  await fetch('https://backend.test/api/status', { headers: authHeaders });
  await fetch('https://backend.test/api/automation/unified/entries/order', {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ entryIds: [2, 1] }),
  });
  await fetch('https://backend.test/api/party-presets/1', {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ name: '수정 파티' }),
  });
  await fetch('https://backend.test/api/party-presets/1', {
    method: 'DELETE',
    headers: authHeaders,
  });

  assert.deepEqual(writes, [
    { method: 'POST', path: '/api/auth/login', body: { loginId: 'user', password: 'pw', clientType: 'NATIVE' } },
    { method: 'PUT', path: '/api/automation/unified/entries/order', body: { entryIds: [2, 1] } },
    { method: 'PATCH', path: '/api/party-presets/1', body: { name: '수정 파티' } },
    { method: 'DELETE', path: '/api/party-presets/1', body: null },
  ]);
});

it('시나리오 백엔드 대역은 명시적으로 처리하지 않은 경로를 404로 넘기지 않고 즉시 실패시킨다', async (t) => {
  const stub = serveScenarioBackend(t, { failOnUnexpectedAtCleanup: false });

  await assert.rejects(
    fetch('https://backend.test/api/unexpected/endpoint?foo=1', {
      headers: { Authorization: 'Bearer scenario-access' },
    }),
    (error: unknown) => {
      assert.ok(error instanceof assert.AssertionError);
      assert.match(error.message, /GET \/api\/unexpected\/endpoint\?foo=1/);
      return true;
    },
  );
  assert.deepEqual(stub.unexpectedRequests, ['GET /api/unexpected/endpoint?foo=1']);
});
