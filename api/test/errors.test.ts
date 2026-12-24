import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { buildApp } from '../src/http/index.ts';

// Node answers some requests before Fastify sees them, so these tests need a real connection.
const pool = createPool('postgresql://nobody@127.0.0.1:1/none_test');
const app = buildApp({ pool, log: false });
// An address must never come back in an answer. These letters are not hex digits, so the random
// requestId, which is in every answer, can never look like a part of the address.
const long = (length: number): string => 'x'.repeat(length);
app.get('/test/:name', async () => ({}));
app.post('/test', async () => ({}));
app.get('/test/broken', async () => {
  throw new Error('secret detail');
});
app.get('/test/nothing', async () => {
  throw undefined;
});
beforeAll(async () => {
  await app.listen({ host: '127.0.0.1', port: 0 });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

function send(request: string): Promise<{ status: number; head: string; body: string }> {
  return new Promise((done, fail) => {
    let answer = '';
    const { port } = app.server.address() as AddressInfo;
    const socket = connect(port, '127.0.0.1', () => socket.write(request));
    socket.setEncoding('utf8');
    socket.on('data', (part) => (answer += part));
    socket.on('error', (error) => answer || fail(error));
    socket.on('close', () => {
      const [head = '', body = ''] = answer.split('\r\n\r\n');
      done({ status: Number(head.split(' ')[1]), head, body });
    });
  });
}

const host = 'Host: localhost\r\nConnection: close\r\n';
const json = 'Content-Type: application/json\r\n';

test.each([
  ['a malformed address', `GET /%zz HTTP/1.1\r\n${host}\r\n`, 400, 'invalid_request'],
  [
    'an address that is too long',
    `GET /${long(20_000)} HTTP/1.1\r\n${host}\r\n`,
    431,
    'invalid_request',
  ],
  [
    'a part of the address that is too long',
    `GET /test/${long(200)} HTTP/1.1\r\n${host}\r\n`,
    400,
    'invalid_request',
  ],
  ['something that is not HTTP', 'hello\r\n\r\n', 400, 'invalid_request'],
  ['no Host header', 'GET / HTTP/1.1\r\nConnection: close\r\n\r\n', 400, 'invalid_request'],
  [
    'an unknown Expect header',
    `GET /none HTTP/1.1\r\n${host}Expect: more\r\n\r\n`,
    404,
    'route_not_found',
  ],
  ['an unusual method', `PROPFIND / HTTP/1.1\r\n${host}\r\n`, 404, 'route_not_found'],
  [
    'broken JSON',
    `POST /test HTTP/1.1\r\n${host}${json}Content-Length: 1\r\n\r\n{`,
    400,
    'invalid_request',
  ],
  [
    'a body that is too large',
    `POST /test HTTP/1.1\r\n${host}${json}Content-Length: 9000\r\n\r\n`,
    413,
    'body_too_large',
  ],
  [
    'another type of body',
    `POST /test HTTP/1.1\r\n${host}Content-Type: text/csv\r\nContent-Length: 1\r\n\r\na`,
    415,
    'unsupported_media_type',
  ],
  ['a fault of ours', `GET /test/broken HTTP/1.1\r\n${host}\r\n`, 500, 'internal_error'],
  ['a fault without an error', `GET /test/nothing HTTP/1.1\r\n${host}\r\n`, 500, 'internal_error'],
])('%s gets the error body of the contract', async (_name, request, status, code) => {
  const answer = await send(request);
  expect(answer.status).toBe(status);
  expect(answer.head).toMatch(/^cache-control: no-store$/im);
  const requestId = /^x-request-id: (.+)$/im.exec(answer.head)?.[1];
  expect(requestId).toMatch(/^[0-9a-f]{8}$/);
  expect(JSON.parse(answer.body)).toEqual({
    error: { code, message: expect.any(String), fields: [], requestId },
  });
  expect(answer.body).not.toMatch(/secret|zz|xxx/);
});

test('a request on an open connection while the API stops gets no other body', async () => {
  const stopping = buildApp({ pool, log: false });
  let closed: Promise<void> | undefined;
  stopping.get('/stop', async () => {
    closed = stopping.close();
    // The second request comes while this one is still being answered.
    const second = once(stopping.server, 'request');
    socket.write('GET /none HTTP/1.1\r\nHost: a\r\n\r\n');
    await second;
    return {};
  });
  await stopping.listen({ host: '127.0.0.1', port: 0 });
  const { port } = stopping.server.address() as AddressInfo;
  const socket = connect(port, '127.0.0.1');
  socket.write('GET /stop HTTP/1.1\r\nHost: a\r\n\r\n');
  let answer = '';
  for await (const part of socket) answer += String(part);
  await closed;
  expect(answer).toContain('"code":"route_not_found"');
  // Only the status lines: a random requestId can hold any digits.
  expect(answer.match(/HTTP\/1\.1 \d+/g)).toEqual(['HTTP/1.1 200', 'HTTP/1.1 404']);
});

test('something that is not HTTP does not put a second answer inside one that is being sent', async () => {
  const streaming = buildApp({ pool, log: false });
  const body = new PassThrough();
  streaming.get('/stream', async () => body);
  await streaming.listen({ host: '127.0.0.1', port: 0 });
  const { port } = streaming.server.address() as AddressInfo;
  const socket = connect(port, '127.0.0.1');
  socket.write('GET /stream HTTP/1.1\r\nHost: a\r\n\r\n');
  body.write('first part');
  let answer = '';
  let sent = false;
  for await (const part of socket) {
    answer += String(part);
    if (!sent && answer.includes('first part')) sent = socket.write('hello\r\n\r\n');
  }
  await streaming.close();
  expect(answer).toContain('first part');
  expect(answer.match(/HTTP\/1\.1 \d+/g)).toEqual(['HTTP/1.1 200']);
});
