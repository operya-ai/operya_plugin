import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

// Send a finite transcript and close stdin. A missing reply or a server that
// never exits must fail the test without leaking a child or a polling timer.
function exchange(messages) {
  const child = spawnSync(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { OPERYA_AGENT_TOKEN: '' },
    input: messages.map(message => typeof message === 'string' ? message : JSON.stringify(message)).join('\n') + '\n',
    encoding: 'utf8',
    timeout: 3000,
    killSignal: 'SIGKILL',
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0);
  return child.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

test('stdio MCP handshake, tool discovery, and credential error', () => {
  const responses = exchange([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'agents_schema', arguments: {} } },
  ]);
  assert.equal(responses.length, 3);
  assert.equal(responses.find((x) => x.id === 1).result.serverInfo.name, 'operya-agents');
  assert.deepEqual(responses.find((x) => x.id === 2).result.tools.map((x) => x.name), ['agents_schema', 'agents_graphql', 'agents_http']);
  assert.equal(responses.find((x) => x.id === 3).result.isError, true);
  assert.match(responses.find((x) => x.id === 3).result.content[0].text, /Configure the Operya agent key/);
});

test('malformed input does not prevent the next request or cause a notification reply', () => {
  const responses = exchange([
    '{',
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 'still-running', method: 'ping' },
  ]);
  assert.equal(responses.length, 2);
  assert.equal(responses[0].id, null);
  assert.equal(responses[0].error.code, -32700);
  assert.deepEqual(responses[1], { jsonrpc: '2.0', id: 'still-running', result: {} });
});
