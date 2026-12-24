import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import { afterAll, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/http/index.ts';

// QA, T1: whatever code throws, the visitor gets the Error body and none of what was thrown.
const pool = createPool('postgresql://nobody@127.0.0.1:1/none_test');
const app = buildApp({ pool, log: false });
const thrown: Record<string, unknown> = {
  null: null,
  text: 'secret',
  number: 5,
  gateway: Object.assign(new Error('secret'), { statusCode: 502 }),
  'wrong-status': Object.assign(new Error('secret'), { statusCode: 'secret' }),
};
for (const [name, value] of Object.entries(thrown)) {
  app.get(`/test/${name}`, async () => {
    throw value;
  });
}
const large = 'y'.repeat(2_000_000);
app.get('/test/large', async () => large);
afterAll(async () => {
  await app.close();
  await pool.end();
});

test.each(Object.keys(thrown))('a thrown %s gets the error body of the contract', async (name) => {
  const answer = await app.inject(`/test/${name}`);
  expect(answer.statusCode).toBe(500);
  expect(answer.json()).toEqual({
    error: {
      code: 'internal_error',
      message: expect.any(String),
      fields: [],
      requestId: answer.headers['x-request-id'],
    },
  });
  expect(answer.body).not.toContain('secret');
});

test('something that is not HTTP leaves the answer before it whole', async () => {
  await app.listen({ host: '127.0.0.1', port: 0 });
  const socket = connect((app.server.address() as AddressInfo).port, '127.0.0.1');
  const answered = once(app.server, 'request').then(([, response]) => once(response, 'finish'));
  socket.write('GET /test/large HTTP/1.1\r\nHost: a\r\n\r\n');
  let answer = '';
  let sent = false;
  for await (const part of socket) {
    answer += String(part);
    if (!sent) {
      sent = true;
      await answered;
      socket.write('hello\r\n\r\n');
    }
  }
  const body = answer.slice(answer.indexOf('\r\n\r\n') + 4);
  // A second answer may follow the first, but never land inside it.
  expect(body.slice(0, large.length) === large).toBe(true);
});
