import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/http/index.ts';

// QA, T1: Node looks for slow requests only every 30 seconds, so this reports one to the server itself.
test('a request that takes too long gets the error body of the contract', async () => {
  const pool = createPool('postgresql://nobody@127.0.0.1:1/none_test');
  const app = buildApp({ pool, log: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const accepted = once(app.server, 'connection');
  const client = connect((app.server.address() as AddressInfo).port, '127.0.0.1');
  const [socket] = await accepted;
  const late = Object.assign(new Error('late'), { code: 'ERR_HTTP_REQUEST_TIMEOUT' });
  app.server.emit('clientError', late, socket);
  let answer = '';
  for await (const part of client) answer += String(part);
  await app.close();
  await pool.end();

  const [head = '', body = ''] = answer.split('\r\n\r\n');
  expect(head).toMatch(/^HTTP\/1\.1 408 /);
  const requestId = /^x-request-id: (.+)$/im.exec(head)?.[1];
  expect(requestId).toMatch(/^[0-9a-f]{8}$/);
  expect(JSON.parse(body)).toEqual({
    error: { code: 'invalid_request', message: expect.any(String), fields: [], requestId },
  });
});
