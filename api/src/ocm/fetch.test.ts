import { afterEach, expect, test } from 'vitest';
import { ExportProblem, fetchExport, type Settings } from './index.ts';
import {
  filesOf,
  makeExport,
  ocmRecord,
  referenceData,
  serveExport,
  sixRecords,
  type MadeUpExport,
  type TestServer,
} from './testing.ts';

const servers: TestServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

const six = (): MadeUpExport => makeExport(filesOf(sixRecords()));
const third = `/openchargemap/ocm-export/${'c'.repeat(40)}/data/IN/OCM-3.json`;

async function serve(...of: Parameters<typeof serveExport>): Promise<TestServer> {
  const server = await serveExport(...of);
  servers.push(server);
  return server;
}

/** The message of the ExportProblem that ends the download. */
async function problem(server: TestServer, more: Partial<Settings> = {}): Promise<string> {
  const error: unknown = await fetchExport(null, { ...server.settings, ...more }).catch(
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(ExportProblem);
  return (error as ExportProblem).message;
}

test('reads the newest version with 4 lists, and a given commit by its name', async () => {
  const server = await serve(six());
  const newest = await fetchExport(null, server.settings);
  expect(newest).toMatchObject({
    commit: 'c'.repeat(40),
    committedAt: '2026-12-20T06:00:00.000Z',
  });
  expect(newest.files.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(newest.names.operators.get(9001)).toBe('Made-up Network One');
  expect(newest.names.connectorTypes.get(1036)).toBe('Type 2 (Tethered Connector)');
  expect(server.asked.filter((url) => url.startsWith('/repos/'))).toHaveLength(4);
  expect(server.asked[0]).toContain('sha=main');

  server.asked.length = 0;
  expect(await fetchExport('c'.repeat(40), server.settings)).toEqual(newest);
  expect(server.asked[0]).toContain(`sha=${'c'.repeat(40)}`);
});

test('refuses another commit than the one asked for, and a text that is no commit', async () => {
  const made = six();
  const other = 'd'.repeat(40);
  made.answers.set(
    `/repos/openchargemap/ocm-export/commits?sha=${other}&per_page=1`,
    made.answers.get('/repos/openchargemap/ocm-export/commits?sha=main&per_page=1')!,
  );
  const server = await serve(made);
  await expect(fetchExport(other, server.settings)).rejects.toThrow('another version');
  server.asked.length = 0;
  await expect(fetchExport('main&x=../..', server.settings)).rejects.toThrow('not a commit');
  expect(server.asked).toEqual([]);
});

test('keeps only the fields we use', async () => {
  const secret = 'Private Person';
  const record = ocmRecord(1, {
    UserComments: [{ UserName: secret }],
    MediaItems: [{ Comment: secret }],
    GeneralComments: secret,
    place: { ContactTelephone1: secret, ContactEmail: secret, AccessComments: secret },
    Connections: [{ ConnectionTypeID: 33, Comments: secret }],
  });
  const server = await serve(makeExport(filesOf([record])));
  const { files } = await fetchExport(null, server.settings);
  expect(files[0]!.record!.title).toBe('Made-up place X-1');
  expect(JSON.stringify(files)).not.toContain(secret);
});

test('a list that is cut short or marked as truncated is refused', async () => {
  const cut = six();
  const list = JSON.parse(cut.answers.get(cut.indiaList)!.toString()) as {
    tree: unknown[];
    truncated: boolean;
  };
  list.tree.pop();
  cut.answers.set(cut.indiaList, Buffer.from(JSON.stringify(list)));
  expect(await problem(await serve(cut))).toBe(
    'Something is missing or changed in the list of data/IN.',
  );

  const marked = six();
  const whole = marked.answers.get(marked.indiaList)!.toString();
  marked.answers.set(marked.indiaList, Buffer.from(whole.replace('d":false', 'd":true')));
  expect(await problem(await serve(marked))).toBe('GitHub cut the list of data/IN short.');
});

test('a list that names a record twice is refused', async () => {
  const files = Object.entries(filesOf(sixRecords()));
  const server = await serve(makeExport([...files, files[2]!]));
  expect(await problem(server)).toBe('data/IN names a record twice.');
});

test('one changed byte or a missing file is refused', async () => {
  const changed = six();
  const content = changed.answers.get(third)!;
  content[content.indexOf('Made-up')]! ^= 1;
  expect(await problem(await serve(changed))).toBe('data/IN/OCM-3.json is damaged or incomplete.');

  const missing = six();
  missing.answers.delete(third);
  expect(await problem(await serve(missing))).toBe('GitHub answered 404 for data/IN/OCM-3.json.');
});

test('a redirect is not followed', async () => {
  const server = await serve(six(), ({ url }, response) => {
    if (url !== third) return false;
    response.writeHead(302, { location: '/elsewhere' }).end();
    return true;
  });
  expect(await problem(server)).toBe('GitHub answered 302 for data/IN/OCM-3.json.');
  expect(server.asked).not.toContain('/elsewhere');
});

test('tries again after a 429, a 5xx and a lost connection, 3 times in all', async () => {
  let tries = 0;
  const twice = await serve(six(), ({ url, socket }, response) => {
    if (url !== third) return false;
    tries += 1;
    if (tries === 1) response.writeHead(429, { 'retry-after': '0' }).end();
    else if (tries === 2) socket.destroy();
    return tries < 3;
  });
  expect((await fetchExport(null, twice.settings)).files).toHaveLength(6);

  const always = await serve(six(), ({ url }, response) => {
    if (url === third) response.writeHead(503).end();
    return url === third;
  });
  expect(await problem(always)).toBe('GitHub answered 503 for data/IN/OCM-3.json, 3 times.');
  expect(always.asked.filter((url) => url === third)).toHaveLength(3);
});

test('waits as Retry-After says, but not longer than the limit', async () => {
  const timed = async (retryAfter: string, longestWaitMs: number): Promise<number> => {
    let refused = false;
    const server = await serve(six(), ({ url }, response) => {
      if (url !== third || refused) return false;
      refused = true;
      response.writeHead(429, { 'retry-after': retryAfter }).end();
      return true;
    });
    const start = performance.now();
    await fetchExport(null, { ...server.settings, longestWaitMs });
    return performance.now() - start;
  };
  expect(await timed('1', 30_000)).toBeGreaterThan(950);
  expect(await timed(new Date(Date.now() + 3_600_000).toUTCString(), 50)).toBeLessThan(20_000);
});

test('a download that stops half way is refused', async () => {
  const server = await serve(six(), ({ url, socket }, response) => {
    if (url !== third) return false;
    response.writeHead(200, { 'content-length': 500 });
    response.write('{"ID": 3', () => socket.destroy());
    return true;
  });
  expect(await problem(server)).toBe('The connection was lost at data/IN/OCM-3.json, 3 times.');
});

test('a request that is too slow, and a download that is too slow', async () => {
  const silent = await serve(six(), ({ url }) => url === third);
  expect(await problem(silent, { requestMs: 300 })).toBe(
    'GitHub took longer than 0.3 seconds for data/IN/OCM-3.json, 3 times.',
  );
  expect(await problem(silent, { wholeMs: 600 })).toBe(
    'The download took longer than 0.01 minutes.',
  );
  // Also while it waits between two tries.
  const busy = await serve(six(), ({ url }, response) => {
    if (url === third) response.writeHead(429, { 'retry-after': '30' }).end();
    return url === third;
  });
  expect(await problem(busy, { wholeMs: 600 })).toContain('took longer than');
});

test('every size has a limit', async () => {
  const server = await serve(six());
  expect(await problem(server, { files: 5 })).toBe('data/IN holds more than 5 files.');
  expect(await problem(server, { allRecordsBytes: 1024 })).toContain('larger than 1 KB together');
  expect(await problem(server, { referenceBytes: 512 })).toContain('data/referencedata.json is');
  expect(await problem(server, { listBytes: 512 })).toContain('the list of data/IN is larger');
  const large = makeExport(filesOf([ocmRecord(1, { GeneralComments: 'x'.repeat(64 * 1024) })]));
  expect(await problem(await serve(large))).toBe(
    'data/IN/OCM-1.json is larger than 64 KB, the most we accept.',
  );
});

test('stops reading an answer without an end at the limit', async () => {
  const server = await serve(six(), ({ url }, response) => {
    if (url !== third) return false;
    const more = (): void => {
      while (!response.destroyed && response.write('x'.repeat(10_000)));
    };
    response.on('drain', more);
    more();
    return true;
  });
  expect(await problem(server)).toContain('data/IN/OCM-3.json is larger than 64 KB');
});

test.each([
  '../../../etc/passwd',
  '..',
  'OCM-1.json?x=1',
  'OCM-01.json',
  'OCM-1.json\n',
  'ocm-1.json',
  'OCM-\u202e1.json',
  'README.md',
])('the file name %j stops the sync and is never asked for', async (name) => {
  const server = await serve(makeExport({ [name]: '{}', 'OCM-2.json': '{}' }));
  const message = await problem(server);
  expect(message).toMatch(/is not the name of a record|has another form than usual/);
  expect(message).not.toMatch(/[\n\u202e]/);
  expect(server.asked.filter((url) => !url.startsWith('/repos/'))).toEqual([]);
});

test('harmful or broken content rejects only its own record', async () => {
  const server = await serve(
    makeExport({
      ...filesOf([ocmRecord(1)]),
      'OCM-2.json': 'process.exit(1)',
      'OCM-3.json': JSON.stringify(ocmRecord(4)),
      'OCM-5.json': 'null',
      'OCM-6.json': '{"ID":6,"__proto__":{"polluted":1},"AddressInfo":7,"Connections":[null]}',
      'OCM-7.json': '['.repeat(60_000),
    }),
  );
  const { files } = await fetchExport(null, server.settings);
  expect(files.map(({ id, record }) => [id, record !== null])).toEqual([
    [1, true],
    [2, false],
    [3, false],
    [5, false],
    [6, true],
    [7, false],
  ]);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});

test('stops when the licence of the records is no longer CC BY 4.0, before reading them', async () => {
  for (const License of [undefined, 'CC BY-NC 4.0', 'CC BY-SA 4.0', 'All rights reserved']) {
    const reference = JSON.stringify({ ...referenceData, DataProviders: [{ ID: 1, License }] });
    const server = await serve(makeExport(filesOf(sixRecords()), { reference }));
    expect(await problem(server)).toContain('CC BY 4.0');
    expect(server.asked.some((url) => url.includes('/data/IN/'))).toBe(false);
  }
});

test('stops when the layout has changed', async () => {
  const noReference = makeExport(filesOf(sixRecords()), { reference: 'not JSON' });
  expect(await problem(await serve(noReference))).toContain('CC BY 4.0');
  const answers = new Map([
    ['/repos/openchargemap/ocm-export/commits?sha=main&per_page=1', Buffer.from('{"a":1}')],
  ]);
  expect(await problem(await serve({ answers }))).toContain('another form than usual');
});
