// QA for T50: the Open Charge Map sync without a database (BR-25, AC-122, AC-125 to AC-129, X6 to
// X12). Every record is invented. It has an export and a server of its own, apart from the ones in
// api/src/ocm/testing.ts.
import { createHash } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, test } from 'vitest';
import {
  compareLeads,
  decideAll,
  ExportProblem,
  fetchExport,
  flagLeads,
  gujarat,
  type HeldLead,
  type Lead,
  type OwnStation,
  type Settings,
} from '../src/ocm/index.ts';

const commit = 'ab'.repeat(20);
const base = '/openchargemap/ocm-export';
const box = gujarat([]);

type Json = Record<string, unknown>;
const record = (id: number, place: Json = {}, more: Json = {}): Json => ({
  ID: id,
  DataProviderID: 1,
  OperatorID: 7,
  StatusTypeID: 50,
  DateLastStatusUpdate: '2026-11-30T18:29:00Z',
  Connections: [{ ID: 1, ConnectionTypeID: 33, PowerKW: 50, Quantity: 1 }],
  ...more,
  AddressInfo: {
    Title: `Invented ${id}`,
    AddressLine1: `Road ${id}`,
    StateOrProvince: 'Gujarat',
    Latitude: 21 + id / 100,
    Longitude: 72,
    ...place,
  },
});
const reference = {
  DataProviders: [{ ID: 1, License: 'Licensed under CC BY 4.0' }],
  Operators: [
    { ID: 1, Title: '(Unknown Operator)' },
    { ID: 7, Title: 'Net Seven' },
    { ID: 8, Title: 'Net Eight' },
  ],
  ConnectionTypes: [
    { ID: 0, Title: 'Unknown' },
    { ID: 33, Title: 'CCS (Type 2)' },
  ],
  StatusTypes: [{ ID: 50, Title: 'Operational' }],
};

const sha = (kind: string, bytes: Buffer): string =>
  createHash('sha1').update(`${kind} ${bytes.length}\0`).update(bytes).digest('hex');

interface Item {
  path: string;
  mode: string;
  sha: string;
}
/** Answers by address, as GitHub would give them. */
function site(files: Record<string, string>, mode = '100644') {
  const answers = new Map<string, Buffer>();
  const blob = (path: string, text: string, as = '100644'): Item => {
    const bytes = Buffer.from(text);
    answers.set(`${base}/${commit}/${path}`, bytes);
    return { path: path.split('/').at(-1)!, mode: as, sha: sha('blob', bytes) };
  };
  const folder = (path: string, items: Item[]): Item => {
    const parts = items.flatMap((item) => [
      Buffer.from(`${item.mode.replace(/^0/, '')} ${item.path}\0`),
      Buffer.from(item.sha, 'hex'),
    ]);
    const name = sha('tree', Buffer.concat(parts));
    const list = JSON.stringify({ sha: name, tree: items, truncated: false });
    answers.set(`/repos${base}/git/trees/${name}`, Buffer.from(list));
    return { path, mode: '040000', sha: name };
  };
  const india = folder(
    'IN',
    Object.entries(files).map(([name, text]) => blob(`data/IN/${name}`, text, mode)),
  );
  const names = blob('data/referencedata.json', JSON.stringify(reference));
  const root = folder('', [folder('data', [india, names])]);
  const version = [
    {
      sha: commit,
      commit: { committer: { date: '2026-12-01T00:00:00Z' }, tree: { sha: root.sha } },
    },
  ];
  for (const name of ['main', commit]) {
    const address = `/repos${base}/commits?sha=${name}&per_page=1`;
    answers.set(address, Buffer.from(JSON.stringify(version)));
  }
  return { answers, indiaList: `/repos${base}/git/trees/${india.sha}` };
}
const named = (records: Json[]): Record<string, string> =>
  Object.fromEntries(records.map((one) => [`OCM-${String(one.ID)}.json`, JSON.stringify(one)]));

const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((close) => close()));

async function serve(
  answers: Map<string, Buffer>,
  special: (...of: Parameters<RequestListener>) => boolean = () => false,
) {
  const asked: string[] = [];
  let open = 0;
  let mostOpen = 0;
  const server = createServer((request, response) => {
    asked.push(request.url!);
    mostOpen = Math.max(mostOpen, (open += 1));
    response.on('close', () => (open -= 1));
    if (special(request, response)) return;
    const answer = answers.get(request.url!);
    setTimeout(() => response.writeHead(answer ? 200 : 404).end(answer), 2);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const settings: Partial<Settings> = { api: address, raw: address, firstWaitMs: 1 };
  return { asked, settings, mostOpen: () => mostOpen };
}
const failure = async (settings: Partial<Settings>): Promise<string> => {
  const error: unknown = await fetchExport(null, settings).catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(ExportProblem);
  return (error as Error).message;
};
const fileOf = (id: number): string => `${base}/${commit}/data/IN/OCM-${id}.json`;

/** The whole way from the server to the decisions. */
async function decided(records: Json[]) {
  const { settings } = await serve(site(named(records)).answers);
  return decideAll(await fetchExport(null, settings), box);
}
const one = async (...of: Parameters<typeof record>) => (await decided([record(...of)]))[0]!;
async function leadOf(...of: Parameters<typeof record>): Promise<Lead> {
  const decision = await one(...of);
  if (decision.result !== 'save') throw new Error(JSON.stringify(decision));
  return decision.lead;
}
const held = (leads: Lead[], goneSince: string | null = null): HeldLead[] =>
  leads.map((lead) => ({ lead, goneSince }));
async function leads(count: number): Promise<Lead[]> {
  const all = await decided(Array.from({ length: count }, (_, index) => record(index + 1)));
  return compareLeads(all, []).added;
}

describe('the download (AC-129, X12)', () => {
  test('asks for 8 files at a time, each of them once', async () => {
    const records = Array.from({ length: 40 }, (_, index) => record(index + 1));
    const { settings, asked, mostOpen } = await serve(site(named(records)).answers);
    expect((await fetchExport(null, settings)).files).toHaveLength(40);
    expect(new Set(asked).size).toBe(45);
    expect(asked).toHaveLength(45);
    expect(mostOpen()).toBeGreaterThan(1);
    expect(mostOpen()).toBeLessThanOrEqual(8);
  });

  test('a file swapped for another valid record is refused', async () => {
    const { answers } = site(named([record(1), record(2)]));
    answers.set(fileOf(2), Buffer.from(JSON.stringify(record(2, { Title: 'Swapped' }))));
    expect(await failure((await serve(answers)).settings)).toContain('OCM-2.json is damaged');
  });

  test('an extra, a renamed and an empty list of files are refused', async () => {
    for (const change of [
      (tree: Item[]) => [...tree, { ...tree[0]!, path: 'OCM-9.json' }],
      (tree: Item[]) => tree.map((item, at) => (at ? item : { ...item, path: 'OCM-9.json' })),
      () => [],
    ]) {
      const { answers, indiaList } = site(named([record(1), record(2)]));
      const list = JSON.parse(answers.get(indiaList)!.toString()) as { tree: Item[] };
      answers.set(indiaList, Buffer.from(JSON.stringify({ ...list, tree: change(list.tree) })));
      expect(await failure((await serve(answers)).settings)).toContain('missing or changed');
    }
  });

  test('a body that ends early without a length is refused', async () => {
    const { answers } = site(named([record(1)]));
    const { settings } = await serve(answers, ({ url }, response) => {
      if (url !== fileOf(1)) return false;
      response.shouldKeepAlive = false;
      response.removeHeader('transfer-encoding');
      response.useChunkedEncodingByDefault = false;
      response.end(answers.get(url)!.subarray(0, 40));
      return true;
    });
    expect(await failure(settings)).toContain('damaged or incomplete');
  });

  test.each([201, 204, 206, 301, 307, 400, 401, 403, 404, 410])(
    'the answer %i stops the sync after one try',
    async (status) => {
      const { answers } = site(named([record(1)]));
      const { settings, asked } = await serve(answers, ({ url }, response) => {
        if (url !== fileOf(1)) return false;
        response.writeHead(status, { location: '/other' }).end();
        return true;
      });
      expect(await failure(settings)).toContain(String(status));
      expect(asked.filter((url) => url === fileOf(1))).toHaveLength(1);
      expect(asked).not.toContain('/other');
    },
  );

  test('a small answer that unpacks to a large one stops at the limit', async () => {
    const { answers } = site(named([record(1)]));
    const { settings } = await serve(answers, ({ url }, response) => {
      if (url !== fileOf(1)) return false;
      response.writeHead(200, { 'content-encoding': 'gzip' });
      response.end(gzipSync(Buffer.alloc(20_000_000, 'x')));
      return true;
    });
    expect(await failure(settings)).toContain('larger than 64 KB');
  });

  test('exactly the limit is accepted, one byte or file more is not', async () => {
    const text = JSON.stringify(record(1));
    const files = { 'OCM-1.json': text.padEnd(64 * 1024), 'OCM-2.json': JSON.stringify(record(2)) };
    const { settings } = await serve(site(files).answers);
    expect((await fetchExport(null, { ...settings, files: 2 })).files).toHaveLength(2);
    const over = await serve(site({ 'OCM-1.json': text.padEnd(64 * 1024 + 1) }).answers);
    expect(await failure(over.settings)).toContain('larger than 64 KB');
  });

  test('a link or a program in the place of a record', async () => {
    const link = await serve(site(named([record(1)]), '120000').answers);
    expect(await failure(link.settings)).toContain('not the name of a record');
  });

  test('one record that cannot be read leaves the others, and its held version stays', async () => {
    const files = { ...named([record(1), record(2)]), 'OCM-3.json': '{"ID":3,' };
    const { settings } = await serve(site(files).answers);
    const result = compareLeads(
      decideAll(await fetchExport(null, settings), box),
      held(await leads(3)),
    );
    expect(result.unchanged).toHaveLength(2);
    expect(result.rejected).toMatchObject([{ ref: '3', held: true }]);
    expect(result.marked).toEqual([]);
    expect(result.refusals).toEqual([]);
  });
});

describe('what counts as Gujarat (BR-25)', () => {
  test.each([
    [20, 68, true],
    [24.8, 74.6, true],
    [19.999999, 72, false],
    [24.800001, 72, false],
    [22, 67.999999, false],
    [22, 74.600001, false],
  ])('the box at %f, %f', async (Latitude, Longitude, inside) => {
    const decision = await one(1, { Latitude, Longitude });
    expect(decision.result).toBe(inside ? 'save' : 'misplaced');
    const unclear = await one(1, { Latitude, Longitude, StateOrProvince: '' });
    expect(unclear.result).toBe(inside ? 'save' : 'left_out');
  });

  test.each([null, undefined, '22.1', '', Number.MAX_VALUE, true, [22]])(
    'the latitude %j is listed with ID, title, address and reason, and never corrected (X7)',
    async (Latitude) => {
      const decision = await one(1, { Latitude });
      expect(decision).toMatchObject({
        result: 'misplaced',
        ref: '1',
        title: 'Invented 1',
        address: 'Road 1',
      });
      expect(decision).toHaveProperty('reasons.0', expect.stringMatching(/coordinates/));
    },
  );

  test('swapped coordinates are not put right', async () => {
    expect((await one(1, { Latitude: 72, Longitude: 22 })).result).toBe('misplaced');
  });

  test('every cell of the table, and its count (X6, X8, X9)', async () => {
    const away = { Latitude: 10 };
    const decisions = await decided([
      record(1, { StateOrProvince: ' gUJARAT ' }),
      record(2, { StateOrProvince: 'gj' }),
      record(3, { StateOrProvince: null }),
      record(4, { StateOrProvince: 'Gujrat' }),
      record(5, { StateOrProvince: 'MAHARASHTRA ' }),
      record(6, { StateOrProvince: 'Dadra & Nagar Haveli' }),
      record(7, { ...away, StateOrProvince: 'Kerala' }),
      record(8, { ...away, StateOrProvince: 'nowhere' }),
      record(9, away),
      record(10, {}, { DataProviderID: 2 }),
      record(11, away, { DataProviderID: 2 }),
      record(12, {}, { DataProviderID: undefined }),
      record(13, {}, { DataProviderID: '1' }),
    ]);
    const result = compareLeads(decisions, []);
    expect(result.added.map(({ ref }) => ref)).toEqual(['1', '2', '3', '4']);
    expect(result.misplaced.map(({ ref }) => ref)).toEqual(['9']);
    expect(result.rejected).toEqual([]);
    expect(result.leftOut).toEqual({ provider: 3, state: 2 });
    const flags = flagLeads(result.added, { region: box, stations: [], networks: new Map() });
    expect([...flags].map(([, { stateToCheck }]) => stateToCheck)).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  test('all 36 states and union territories but Gujarat are left out', async () => {
    const others =
      'Andhra Pradesh,Arunachal Pradesh,Assam,Bihar,Chhattisgarh,Goa,Haryana,Himachal Pradesh,' +
      'Jharkhand,Karnataka,Kerala,Madhya Pradesh,Maharashtra,Manipur,Meghalaya,Mizoram,Nagaland,' +
      'Odisha,Punjab,Rajasthan,Sikkim,Tamil Nadu,Telangana,Tripura,Uttar Pradesh,Uttarakhand,' +
      'West Bengal,Andaman and Nicobar Islands,Chandigarh,Dadra and Nagar Haveli and Daman and Diu,' +
      'Delhi,Jammu and Kashmir,Ladakh,Lakshadweep,Puducherry';
    const names = others.split(',');
    expect(names).toHaveLength(35);
    const all = await decided(names.map((name, at) => record(at + 1, { StateOrProvince: name })));
    expect(new Set(all.map(({ result }) => result))).toEqual(new Set(['left_out']));
  });
});

describe('what is read and kept', () => {
  test('nothing about people comes through, wherever it stands (AC-132)', async () => {
    const secret = 'Zzprivate';
    const person = { Username: secret, EmailAddress: `${secret}@mail.example` };
    const lead = await leadOf(
      1,
      {
        Title: `Stop\n${secret}@mail.example, +91 98765 43210`,
        AddressLine1: `Ask ${secret} @ mail.example`,
        AddressLine2: '९८७६५४३२१० ９８７６５４３２１０',
        Town: '98765-43210',
        StateOrProvince: `${secret}@mail.example 9876543210`,
        ContactTelephone1: secret,
        ContactEmail: secret,
        RelatedURL: secret,
      },
      {
        UserComments: [{ User: person, Comment: secret }],
        MediaItems: [{ User: person }],
        OperatorInfo: { Title: secret, ContactEmail: secret },
        SubmissionStatus: person,
        Connections: [{ ConnectionTypeID: 33, Comments: secret, Reference: secret }],
      },
    );
    const text = JSON.stringify(lead);
    expect(text).not.toContain(secret);
    expect(text).not.toMatch(/\p{Nd}{7}|98765|43210/u);
    expect(lead.title).toBe('Stop [removed], [removed]');
  });

  test.each(['+91 (98765) 43210', '+91 98765.43210', '(98765)43210'])(
    'the phone number %s is not kept (AC-132)',
    async (phone) => {
      const lead = await leadOf(1, { Title: `Invented, call ${phone}` });
      expect(lead.title).not.toMatch(/43210/);
    },
  );

  // Round 2. Every number is invented.
  test.each([
    '98765 43210',
    '+91-98765-43210',
    '(+91)98765.43210',
    '98765 – 43210',
    '[98765] 43210',
    '98 76 54 32 10',
    '(0) 98765_43210',
    '+91-(0)79-2658 1234',
    '(0261) 265.8123',
    '1800-380-015',
    '9876 380015',
    '079 26 380015',
    '+98 380015',
    '98765 43210, 98765.43211 / (98765)43212',
    '９８７６５ (４３２１０)',
    '૯૮૭૬૫.૪૩૨૧૦',
  ])('no digit of the phone number %s is kept, also after a plot (AC-132)', async (phone) => {
    const lead = await leadOf(1, { Title: `Ask ${phone}`, AddressLine1: `Plot ${phone}` });
    for (const text of [lead.title, lead.address]) {
      expect(text).toContain('[removed]');
      expect(text).not.toMatch(/\p{Nd}/u);
    }
  });

  test.each([
    'Plot 12 380015',
    'Plot No. 123 - 396445',
    'Survey No 45, Invented Village 382213',
    'Sector-11 (382011)',
    'NH-48 396445',
    '132 Feet Ring Road, Invented 380013',
    'Invented Nagar - 380 015',
    'F.P. 123, T.P. 45',
    'Survey No. 123/4',
    'Shop 101-104, 1st Floor',
    '2 x 60 kW + 2 x 22 kW, 24x7',
  ])('the address %s stays whole', async (AddressLine1) => {
    expect((await leadOf(1, { AddressLine1 })).address).toBe(AddressLine1);
  });

  test('a removed number takes nothing from the other parts of the address', async () => {
    const parts = { AddressLine1: 'Shop 12 380015', AddressLine2: 'Ring Road', Town: 'Invented' };
    const { address } = await leadOf(1, { ...parts, Postcode: '380015' });
    expect(address).toBe('Shop [removed], Ring Road, Invented, 380015');
  });

  test('100 connector entries are saved, 101 reject the record and keep the held one', async () => {
    const entries = (count: number, PowerKW: unknown) => ({
      Connections: Array.from({ length: count }, () => ({ ConnectionTypeID: 33, PowerKW })),
    });
    expect((await leadOf(1, {}, entries(100, 50))).connectors).toHaveLength(100);
    const all = await decided([record(1, {}, entries(101, -1)), record(2)]);
    const result = compareLeads(all, held(await leads(2)));
    expect(result.rejected).toMatchObject([{ ref: '1', held: true }]);
    expect(result.rejected[0]!.reasons).toHaveLength(1);
    expect(result).toMatchObject({ marked: [], refusals: [] });
  });

  test.each([
    [1, 1],
    [10_000, 10_000],
    [10_001, null],
    [1e300, null],
    [0, null],
    [2.5, null],
  ])('the quantity %d is saved as %j', async (Quantity, expected) => {
    const lead = await leadOf(1, {}, { Connections: [{ ConnectionTypeID: 33, Quantity }] });
    expect(lead.connectors).toMatchObject([{ code: 'CCS2', quantity: expected }]);
  });

  test('plot numbers with slashes, which real addresses have, stay', async () => {
    const AddressLine1 = 'Plot 123/4567/8901, Invented Road';
    expect((await leadOf(1, { AddressLine1 })).address).toBe(AddressLine1);
  });

  test('a rejected record is listed without the text that was refused', async () => {
    const decision = await one(1, { Title: 'Call 9876543210\u202e', AddressLine1: 'a@b.example' });
    expect(decision).toMatchObject({ result: 'rejected', title: null, address: '[removed]' });
    expect(JSON.stringify(decision)).not.toContain('9876543210');
  });

  test('300 characters are accepted, 301 are not', async () => {
    expect((await leadOf(1, { Title: 'x'.repeat(300) })).title).toHaveLength(300);
    expect((await one(1, { Title: 'x'.repeat(301) })).result).toBe('rejected');
  });

  test.each([
    [0.1, true],
    [1000, true],
    [null, true],
    [undefined, true],
    [0, false],
    [-1, false],
    [1000.1, false],
    ['50', false],
  ])('the power %j (BR-7)', async (PowerKW, valid) => {
    const Connections = [{ ConnectionTypeID: 33, PowerKW }];
    expect((await one(1, {}, { Connections })).result).toBe(valid ? 'save' : 'rejected');
  });

  test('"Not known" is never worked out (AC-128)', async () => {
    const Title = 'Net Seven CCS2 160 kW Type 2 CHAdeMO';
    for (const id of [undefined, null, 0]) {
      const Connections = [
        { ConnectionTypeID: id, PowerKW: 160, Quantity: 2 },
        { ConnectionTypeID: 33, PowerKW: 160 },
      ];
      for (const OperatorID of [undefined, null, 1]) {
        const lead = await leadOf(1, { Title }, { OperatorID, Connections, StatusTypeID: id });
        expect(lead).toMatchObject({ operator: null, operatorId: null, status: null });
        const known = { typeId: null, title: null, code: null, powerKw: 160, quantity: 2 };
        expect(lead.connectors[0]).toEqual(known);
        expect(lead.connectors[1]).toMatchObject({ code: 'CCS2', quantity: null });
      }
    }
    const strange = await leadOf(1, {}, { OperatorID: 4242 });
    expect(strange.operator).toBe('ID 4242');
  });

  test('the update day is a day in India', async () => {
    expect((await leadOf(1)).updatedOn).toBe('2026-11-30');
    const next = await leadOf(1, {}, { DateLastStatusUpdate: '2026-11-30T18:30:00Z' });
    expect(next.updatedOn).toBe('2026-12-01');
  });
});

describe('duplicates (AC-127, X10, X11)', () => {
  // Metres of latitude, on a sphere with a radius of 6,371 km.
  const north = (metres: number): number => 22 + (metres / 6_371_000) * (180 / Math.PI);
  async function pair(metres: number, a: unknown, b: unknown): Promise<boolean> {
    const all = await decided([
      record(9, { Latitude: 22 }, { OperatorID: a }),
      record(10, { Latitude: north(metres) }, { OperatorID: b }),
    ]);
    const { added } = compareLeads(all, []);
    expect(added).toHaveLength(2);
    const flags = flagLeads(added, { region: box, stations: [], networks: new Map() });
    const [first, second] = ['9', '10'].map((ref) => flags.get(ref)!.likelyDuplicates);
    expect(second!.length).toBe(first!.length);
    if (first!.length > 0) expect([first, second]).toEqual([['10'], ['9']]);
    return first!.length > 0;
  }
  test.each([
    [0, 7, 7, true],
    [49.99, 7, 7, true],
    [50.01, 7, 7, false],
    [49.99, 7, 8, false],
    [0, 7, 8, false],
    [49.99, 7, 1, true],
    [49.99, undefined, undefined, true],
  ])('%f m apart, operators %j and %j', async (metres, a, b, expected) => {
    expect(await pair(metres, a, b)).toBe(expected);
  });

  test.each([
    [199.9, 'seven', 7, true],
    [200.1, 'seven', 7, false],
    [10, 'other', 7, false],
    [49.9, null, 7, true],
    [50.1, null, 7, false],
    [49.9, 'seven', 1, true],
    [50.1, 'seven', 1, false],
    // Net Eight is not a spelling that we hold.
    [49.9, 'seven', 8, true],
    [50.1, 'seven', 8, false],
  ])('%f m from our own station of %j, operator %j', async (metres, network, OperatorID, near) => {
    const lead = await leadOf(1, { Latitude: 22 }, { OperatorID });
    const stations: OwnStation[] = [{ id: 'T1', lat: north(metres), lon: 72, network }];
    const networks = new Map([['net seven', 'seven']]);
    const flags = flagLeads([lead], { region: box, stations, networks });
    expect(flags.get('1')!.ownStations).toEqual(near ? ['T1'] : []);
  });

  test('120 records in one place are all flagged, and the list can still be made', async () => {
    const place = { Latitude: 22, Longitude: 72 };
    const all = await decided(Array.from({ length: 120 }, (_, at) => record(at + 1, place)));
    const { added } = compareLeads(all, []);
    expect(added).toHaveLength(120);
    const flags = flagLeads(added, { region: box, stations: [], networks: new Map() });
    expect(flags.get('1')!.likelyDuplicates).toHaveLength(119);
  });
});

describe('many records in one place (AC-127, round 2)', () => {
  const lead = (id: number, more: Partial<Lead> = {}): Lead => ({
    ref: String(id),
    title: `Invented ${id}`,
    address: null,
    lat: 22,
    lon: 72,
    state: 'Gujarat',
    operatorId: 7,
    operator: 'Net Seven',
    connectors: [],
    status: null,
    updatedOn: null,
    ...more,
  });
  const flagsOf = (all: Lead[]) =>
    flagLeads(all, { region: box, stations: [], networks: new Map() });
  const crowd = (count: number) => Array.from({ length: count }, (_, at) => lead(at + 1));

  test.each([
    [101, 100, false],
    [201, 200, false],
    [202, 200, true],
  ])('%i records name %i others each, and more: %j', (count, names, more) => {
    const all = flagsOf(crowd(count));
    expect(all.size).toBe(count);
    for (const [ref, { likelyDuplicates, moreDuplicates }] of all) {
      expect(new Set(likelyDuplicates).size).toBe(names);
      expect(likelyDuplicates).not.toContain(ref);
      expect(moreDuplicates).toBe(more);
    }
  });

  test('the order of the leads does not change the names', () => {
    const all = crowd(450);
    const mixed = all.toSorted((a, b) => ((Number(a.ref) * 7) % 451) - ((Number(b.ref) * 7) % 451));
    const sorted = (flags: ReturnType<typeof flagsOf>) =>
      [...flags].sort(([a], [b]) => Number(a) - Number(b));
    expect(sorted(flagsOf(mixed))).toEqual(sorted(flagsOf(all)));
  });

  test('a crowd does not hide or touch the duplicates of others', () => {
    const all = [
      ...crowd(300),
      // The same place with another operator: no duplicate of the crowd, but of each other.
      lead(1001, { operatorId: 8 }),
      lead(1002, { operatorId: 8 }),
      lead(1003, { lat: 23 }),
      lead(1004, { lat: 23 }),
    ];
    const flags = flagsOf(all);
    for (const [ref, other] of [
      ['1001', '1002'],
      ['1002', '1001'],
      ['1003', '1004'],
      ['1004', '1003'],
    ]) {
      expect(flags.get(ref!)).toMatchObject({ likelyDuplicates: [other], moreDuplicates: false });
    }
  });

  test('the names are the same as from comparing every pair', () => {
    // Fixed numbers that look random, within about 220 m.
    let seed = 50;
    const next = (): number => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const all = Array.from({ length: 400 }, (_, at) =>
      lead(at + 1, {
        lat: 22 + next() * 0.002,
        lon: 72 + next() * 0.002,
        operatorId: [7, 8, null][Math.floor(next() * 3)]!,
      }),
    );
    const metres = (a: Lead, b: Lead): number => {
      const rad = Math.PI / 180;
      const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
      return 6_371_000 * Math.hypot(x, (b.lat - a.lat) * rad);
    };
    const flags = flagsOf(all);
    let pairs = 0;
    for (const a of all) {
      const expected = all.filter((b) => {
        const differ = a.operatorId !== null && b.operatorId !== null;
        return b !== a && !(differ && a.operatorId !== b.operatorId) && metres(a, b) <= 50;
      });
      pairs += expected.length;
      expect(flags.get(a.ref)!.likelyDuplicates).toEqual(expected.map(({ ref }) => ref));
    }
    expect(pairs).toBeGreaterThan(1_000);
  });

  test('5,000 records in one place, half of them with other operators, take seconds', () => {
    const start = performance.now();
    // Every second one has another operator, so that many are passed over.
    const all = crowd(5_000).map((one, at) => ({ ...one, operatorId: at % 2 ? 7 : at + 100 }));
    const flags = flagsOf(all);
    expect(flags.get('2')!.moreDuplicates).toBe(true);
    expect(flags.get('1')).toMatchObject({ likelyDuplicates: [], moreDuplicates: false });
    expect(performance.now() - start).toBeLessThan(25_000);
  }, 30_000);
});

describe('the 20% rule (BR-9, X4, X5)', () => {
  test.each([
    [5, 1, 0],
    [5, 2, 1],
    [6, 1, 0],
    [6, 2, 1],
    [10, 2, 0],
    [4, 1, 1],
  ])('of %i held, %i missing gives %i refusals', async (count, missing, refusals) => {
    const all = await decided(
      Array.from({ length: count - missing }, (_, index) => record(index + 1)),
    );
    const result = compareLeads(all, held(await leads(count)));
    expect(result.marked).toHaveLength(missing);
    expect(result.refusals).toHaveLength(refusals);
  });

  test('marks that were there before count on neither side', async () => {
    const [first, ...rest] = await leads(10);
    const all = await decided([2, 3, 4, 5, 6, 7, 8].map((id) => record(id)));
    // 9 without a mark, 2 of them newly gone: more than 20%.
    const result = compareLeads(all, [...held([first!], '2026-01-01'), ...held(rest)]);
    expect(result.stillMarked.map(({ ref }) => ref)).toEqual(['1']);
    expect(result.marked).toHaveLength(2);
    expect(result.refusals).toHaveLength(1);
  });

  test('records left out for provider, state or place are marked and count', async () => {
    const all = await decided([
      record(1, {}, { DataProviderID: 2 }),
      record(2, { StateOrProvince: 'Goa' }),
      record(3, { StateOrProvince: '', Latitude: 10 }),
      record(4),
    ]);
    const result = compareLeads(all, held(await leads(4)));
    expect(result.marked.map(({ lead }) => lead.ref)).toEqual(['1', '2', '3']);
    expect(result.refusals).toHaveLength(1);
  });

  test('misplaced and rejected records are not marked and do not count', async () => {
    const all = await decided([
      record(1, { Longitude: 53 }),
      record(2, { Title: '' }),
      record(3, {}, { Connections: [] }),
      record(4),
    ]);
    const result = compareLeads(all, held(await leads(4)));
    expect(result).toMatchObject({ marked: [], refusals: [] });
    expect([...result.misplaced, ...result.rejected].every((listed) => listed.held)).toBe(true);
  });

  test('an export without a record to save is refused', async () => {
    const all = await decided([record(1, {}, { DataProviderID: 2 })]);
    expect(compareLeads(all, []).refusals).toHaveLength(1);
    expect(compareLeads(await decided([]), []).refusals).toHaveLength(1);
  });
});
