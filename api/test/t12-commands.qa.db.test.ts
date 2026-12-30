// QA tests of T12, T36 and T40: the maintainer commands. They work with the rights of the server's own database
// role, and look most at refusals. Written from the requirements, not from the program.
import { Readable } from 'node:stream';
import { userInfo } from 'node:os';
import { Command, CommanderError } from 'commander';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { addCommands } from '../src/cli/index.ts';
import { CommandError } from '../src/command.ts';
import { createPool, inTransaction } from '../src/db/pool.ts';
import { resetReference } from '../src/db/reference.ts';
import { addDays, dateInIndia } from '../src/domain/dates.ts';
import { testDatabaseUrl } from '../src/env.ts';
import { buildApp } from '../src/http/index.ts';
import { base, createApiRolePool, searchFrom } from '../src/http/testing.ts';
import { applyImport, checkImport } from '../src/import/run.ts';
import { csvFile, row, type Row } from '../src/import/testing.ts';

const owner = createPool(testDatabaseUrl());
const today = dateInIndia();
const daysAgo = (days: number) => addDays(today, -days);
const account = userInfo().username;
let api: Awaited<ReturnType<typeof createApiRolePool>>;

beforeAll(async () => {
  // It makes both roles of the server when they are not there.
  api = await createApiRolePool(owner, testDatabaseUrl());
});
beforeEach(async () => {
  await resetReference(owner, today);
  await owner.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
  // An old check, for a command to take back. The highway is Partly covered.
  await owner.query(
    `INSERT INTO coverage_check (area_id, checked_on, sample_size, found, network_count,
       largest_network_share, passed)
     SELECT id, '2020-01-31', 20, 14, 3, 8, true FROM area WHERE slug = 'test-highway'`,
  );
  const address = new URL(testDatabaseUrl());
  address.searchParams.set('options', '-c role=evmarg_command');
  vi.stubEnv('DATABASE_URL', address.href);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await owner.query('DROP FUNCTION IF EXISTS qa_fail() CASCADE');
});
afterAll(async () => {
  await api.remove();
  await owner.end();
});

/** Runs a command in this process, with the input of a file. */
async function evmarg(args: string[], input: string | Uint8Array | AsyncIterable<Uint8Array> = '') {
  let out = '';
  let err = '';
  const program = new Command('evmarg').exitOverride().configureOutput({
    writeOut: (text) => (out += text),
    writeErr: (text) => (err += text),
  });
  addCommands(program);
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((
    text: string,
    done?: () => void,
  ) => {
    out += text;
    done?.();
    return true;
  }) as typeof process.stdout.write);
  const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;
  const given = typeof input === 'string' ? Buffer.from(input) : input;
  Object.defineProperty(process, 'stdin', {
    configurable: true,
    value: Readable.from(given instanceof Uint8Array ? (given.length > 0 ? [given] : []) : given),
  });
  let code = 0;
  try {
    await program.parseAsync(args, { from: 'user' });
  } catch (error) {
    if (error instanceof CommandError) {
      code = error.code;
      err += error.message;
    } else if (error instanceof CommanderError) code = error.exitCode === 0 ? 0 : 2;
    else throw error;
  } finally {
    Object.defineProperty(process, 'stdin', stdin);
    write.mockRestore();
  }
  return { code, out, err };
}
const change = (args: string[], input?: string | Uint8Array) =>
  evmarg([...args, '--reason', 'QA'], input);

const tables = [
  ...['station', 'station_record', 'station_check', 'connector', 'area', 'state'],
  ...['coverage_check', 'source', 'network', 'network_alias', 'network_contact', 'staff'],
  ...['app_setting', 'place', 'daily_total', 'import_run'],
];
/** Every row of every table, with the mark that PostgreSQL gives to a row that was written again. */
async function everything(more: string[] = ['audit_log']): Promise<string> {
  const parts: unknown[] = [];
  for (const table of [...tables, ...more]) {
    parts.push((await owner.query(`SELECT t.*, t.xmin FROM ${table} t ORDER BY t::text`)).rows);
  }
  return JSON.stringify(parts);
}
const audit = async () =>
  (
    await owner.query(
      `SELECT staff_id AS staff, entity, entity_id AS id, field, old_value AS old, new_value AS new,
         at BETWEEN now() - interval '1 minute' AND now() AS recent
       FROM audit_log WHERE reason = 'QA' ORDER BY audit_log.id`,
    )
  ).rows;

const box = (south: number, north: number, west = -0.05, east = 0.05) => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});
const feature = (properties: object, geometry: unknown) => ({
  type: 'Feature',
  properties,
  geometry,
});
const newState = feature({ kind: 'state', slug: 'qa-state', name: 'QA State' }, box(4, 6, -1, 1));
const newCity = (changes: object = {}, geometry: unknown = box(5, 5.2)) =>
  feature(
    {
      ...{ kind: 'area', state: 'qa-state', slug: 'qa-city', name: 'QA City', type: 'city' },
      ...{ ref_name: 'Centre', ref_lat: 5.1, ref_lon: 0 },
      ...changes,
    },
    geometry,
  );
const geoFile = (...features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });
const placeHeader = 'id,state,name,context,alt_names,lat,lon,rank\n';
const place = 'qa-1,test-state,QA Village,Test State,Naya|Nava,0.6,0,4\n';

const numbers = (sample: number, found: number, networks: number, largest: number, on = today) => [
  ...['--on', on, '--sample', `${sample}`, '--found', `${found}`],
  ...['--networks', `${networks}`, '--largest', `${largest}`],
];
const seen = ['--source', 'sign', '--seen-on', today, '--evidence', 'folder 7'];

/** Copies of T1, with the network, the age and the area given. */
const addStations = (
  count: number,
  slug: string,
  network: string | null,
  days: number,
  prefix: string,
) =>
  owner.query(
    `WITH net AS (INSERT INTO network (slug, name) SELECT lower($4), $4 WHERE $4 IS NOT NULL
       ON CONFLICT (slug) DO UPDATE SET name = excluded.name RETURNING id
     ), added AS (
       INSERT INTO station (public_id, area_id) SELECT $3 || n, a.id
       FROM generate_series(1, $1::int) n, area a WHERE a.slug = $2 RETURNING id, public_id
     ), record AS (
       INSERT INTO station_record (station_id, source_id, source_ref, name, lat, lon, network_id,
         status, access, confirmed_on)
       SELECT d.id, s.id, d.public_id, 'Copy', a.ref_lat, 0, (SELECT id FROM net), 'operational',
         'open', $5 FROM added d, source s, area a WHERE s.code = 'own' AND a.slug = $2
       RETURNING id
     ), plug AS (INSERT INTO connector (record_id, type_code) SELECT id, 'CCS2' FROM record)
     INSERT INTO station_check (record_id, checked_on, method, collector_id, reviewer_id,
       reviewed_on) SELECT id, $5, 'in_person', 2, 3, $5 FROM record`,
    [count, slug, prefix, network, daysAgo(days)],
  );

/** Each changing command, and what it changes. */
const changing: [name: string, args: string[], input?: string][] = [
  ['station hide', ['station', 'hide', 'T1']],
  ['station recheck', ['station', 'recheck', 'T1']],
  ['area record-check', ['area', 'record-check', 'test-town', ...numbers(50, 35, 5, 15)]],
  ['area withdraw-check', ['area', 'withdraw-check', 'test-highway', '--on', '2020-01-31']],
  ['area set-status', ['area', 'set-status', 'test-town', 'partly-covered']],
  ['area set-status, off', ['area', 'set-status', 'test-city', 'not-covered']],
  ['geo apply', ['geo', 'apply'], geoFile(newState, newCity())],
  ['network add', ['network', 'add', 'Brand new']],
  ['network rename', ['network', 'rename', 'n1', 'Brand new']],
  ['network alias', ['network', 'alias', 'n1', 'N3']],
  ['network contact', ['network', 'contact', 'n3', 'phone', '1800 000 0003', ...seen]],
  ['network contact --remove', ['network', 'contact', 'n1', 'phone', '--remove']],
  ['source add', ['source', 'add', 'f9', '--name', 'F9', '--kind', 'hub', '--credit', 'F9']],
  ['source change', ['source', 'change', 'f1', '--credit', 'New', '--url', 'https://f1.example']],
  ['source hide', ['source', 'hide', 'f1']],
  ['places load', ['places', 'load'], placeHeader + place],
  ['setting contact-email', ['setting', 'contact-email', 'new@evmarg.example']],
  ['staff add', ['staff', 'add', 'EV-C1', '--name', 'New']],
  ['staff disable', ['staff', 'disable', 'TEST-C1']],
];
const reading: string[][] = [
  ['station', 'history', 'T1'],
  ['recheck', 'list'],
  ['recheck', 'list', '--csv'],
  ['geo', 'check'],
  ['leads', 'list'],
  ['totals', '--from', today, '--to', today],
  ['launch-check'],
];

describe('every command, with the rights of evmarg_command', () => {
  test.each(changing)('%s saves its change with who, when and why', async (_, args, input) => {
    const before = await everything([]);
    const { code, err } = await change(args, input);
    expect([code, err]).toEqual([0, '']);
    expect(await everything([])).not.toBe(before);
    const lines = await audit();
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toMatchObject({ staff: 1, recent: true });
      expect(line.field).not.toBeNull();
      expect(line.old !== line.new || line.field === 'boundary').toBe(true);
    }
  });

  test.each(reading)('%s %s reads', async (...args) => {
    const before = await everything();
    const input = args[0] === 'geo' ? geoFile(newState, newCity()) : '';
    const { code, out } = await evmarg(args, input);
    expect([code, out === '']).toEqual([args[0] === 'launch-check' ? 1 : 0, false]);
    expect(await everything()).toBe(before);
  });

  test('station show and source show too', async () => {
    await change(['station', 'hide', 'T1']);
    expect((await change(['station', 'show', 'T1'])).code).toBe(0);
    await change(['source', 'hide', 'f1']);
    expect((await change(['source', 'show', 'f1', '--agreement', today])).code).toBe(0);
  });
});

describe('an error halfway leaves nothing behind', () => {
  test.each(changing)('%s: the history cannot be written', async (_, args, input) => {
    await owner.query(`
      CREATE FUNCTION qa_fail() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'qa made this fail'; END $$;
      CREATE TRIGGER qa_fail AFTER INSERT ON audit_log
        FOR EACH ROW WHEN (new.reason = 'QA') EXECUTE FUNCTION qa_fail()`);
    const before = await everything();
    const { code, out, err } = await change(args, input);
    expect([code, out]).toEqual([4, '']);
    expect(err).toContain('completely or not at all');
    expect(err).not.toContain('    at ');
    expect(await everything()).toBe(before);
  });

  test.each(changing)('%s: saving itself fails', async (_, args, input) => {
    await owner.query(`
      CREATE FUNCTION qa_fail() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'qa made this fail'; END $$;
      CREATE CONSTRAINT TRIGGER qa_fail AFTER INSERT ON audit_log DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW WHEN (new.reason = 'QA') EXECUTE FUNCTION qa_fail()`);
    const before = await everything();
    expect(await change(args, input)).toMatchObject({ code: 4, out: '' });
    expect(await everything()).toBe(before);
  });
});

describe('a maintainer whose code is disabled (FC-11)', () => {
  beforeEach(() => owner.query("UPDATE staff SET disabled_at = now() WHERE code = 'TEST-M1'"));

  test.each(changing)('%s is refused and recorded, and changes nothing', async (_, args, input) => {
    const before = await everything([]);
    const { code, out } = await change(args, input);
    expect([code, out]).toEqual([3, '']);
    expect(await everything([])).toBe(before);
    expect(await audit()).toMatchObject([
      { staff: 1, field: 'refused', new: 'not a maintainer', recent: true },
    ]);
  });

  test.each(reading)('%s %s is refused', async (...args) => {
    expect(await evmarg(args, geoFile(newState))).toMatchObject({ code: 3, out: '' });
  });
});

describe('other people, and commands without a reason', () => {
  test.each([
    [
      'an account that nobody has',
      "UPDATE staff SET os_user = 'qa-other' WHERE code = 'TEST-M1'",
      0,
    ],
    ['staff who are no maintainer', 'UPDATE staff SET is_maintainer = false WHERE os_user = $1', 1],
  ])('%s: each command is refused', async (_, sql, logged) => {
    await owner.query(sql, sql.includes('$1') ? [account] : []);
    const before = await everything([]);
    for (const [, args, input] of changing) {
      expect(await change(args, input)).toMatchObject({ code: 3, out: '' });
    }
    for (const args of reading) {
      expect(await evmarg(args, geoFile(newState))).toMatchObject({ code: 3, out: '' });
    }
    expect(await everything([])).toBe(before);
    expect(await audit()).toHaveLength(logged * changing.length);
  });

  test.each([
    ['none', []],
    ['an empty one', ['--reason', '  ']],
    ['a hidden character', ['--reason', 'a\u202eb']],
    ['501 characters', ['--reason', 'x'.repeat(501)]],
  ])('reason: %s', async (_, reason) => {
    const before = await everything();
    for (const [, args, input] of changing) {
      expect((await evmarg([...args, ...reason], input)).code).toBe(2);
    }
    expect(await everything()).toBe(before);
  });
});

describe('refusals', () => {
  const tomorrow = addDays(today, 1);
  const contact = ['network', 'contact', 'n3'];
  const check = ['area', 'record-check', 'test-town'];
  const verified = ['area', 'set-status', 'test-town', 'verified'];
  const own = ['--source', 'sign', '--seen-on', today];
  test.each<[string, number, string[]]>([
    ['D9: a phone number without its source', 1, [...contact, 'phone', '1912', '--seen-on', today]],
    ['a phone number without its date', 1, [...contact, 'phone', '1912', '--source', 'sign']],
    ['a website without either', 1, [...contact, 'website', 'https://n3.example']],
    [
      'a contact seen tomorrow',
      2,
      [...contact, 'phone', '1912', '--source', 'sign', '--seen-on', tomorrow],
    ],
    ['a phone number with words', 2, [...contact, 'phone', 'call Ravi', ...own]],
    ['a website that runs a script', 2, [...contact, 'website', 'javascript:alert(1)', ...own]],
    [
      'a contact of a network we do not hold',
      1,
      ['network', 'contact', 'n99', 'phone', '1912', ...own],
    ],
    ['a contact to remove that is not there', 1, [...contact, 'phone', '--remove']],
    ['U3: an outside source without its agreement', 1, ['source', 'show', 'f1']],
    ['an agreement of tomorrow', 2, ['source', 'show', 'f1', '--agreement', tomorrow]],
    [
      'a source that is there already',
      1,
      ['source', 'add', 'f1', '--name', 'F', '--kind', 'hub', '--credit', 'F'],
    ],
    [
      'a second own list',
      2,
      ['source', 'add', 'f9', '--name', 'F', '--kind', 'own', '--credit', 'F'],
    ],
    ['B8: Verified without a check', 1, verified],
    ['an unknown status', 2, ['area', 'set-status', 'test-town', 'open']],
    ['a check of tomorrow', 2, [...check, ...numbers(50, 35, 5, 15, tomorrow)]],
    ['a check that found more than it looked for', 2, [...check, ...numbers(50, 51, 5, 15)]],
    ['a check of 19 stations', 1, [...check, ...numbers(19, 19, 5, 15)]],
    ['a check of 51 stations', 1, [...check, ...numbers(51, 51, 5, 15)]],
    ['a check of 4 networks', 1, [...check, ...numbers(50, 50, 4, 15)]],
    ['a check with 16 of one network', 1, [...check, ...numbers(50, 50, 5, 16)]],
    ['a station that is not there', 1, ['station', 'hide', 'T999']],
    ['no email address', 2, ['setting', 'contact-email', 'contact at evmarg']],
    ['a line break in the email address', 2, ['setting', 'contact-email', 'a@b.in\nBcc: c@d.in']],
    ['the only maintainer', 1, ['staff', 'disable', 'TEST-M1']],
  ])('%s', async (_, code, args) => {
    const before = await everything();
    const answer = await change(args);
    expect([answer.code, answer.out]).toEqual([code, '']);
    expect(await everything()).toBe(before);
  });

  test('Partly covered without a reviewed station of our own (AC-108)', async () => {
    await owner.query("UPDATE station_record SET status = 'removed' WHERE source_ref = 'T10'");
    const before = await everything();
    expect((await change(['area', 'set-status', 'test-town', 'partly-covered'])).code).toBe(1);
    expect(await everything()).toBe(before);
  });

  test('34 of 50 does not pass, 35 does', async () => {
    const pass = async (found: number) =>
      JSON.parse((await change([...check, ...numbers(50, found, 5, 15), '--json'])).out).passed;
    expect([await pass(34), await pass(35)]).toEqual([false, true]);
  });
});

describe('input files', () => {
  const nasty = '\u001b[2J\u0007\u009b31m\u202e\u0000';
  // Only a line break may reach the screen.
  const controls = /(?!\n)[\p{Cc}\p{Cf}]/u;

  const geoFiles: [string, string][] = [
    ['kind', geoFile(feature({ kind: nasty, slug: 'x' }, box(1, 2)))],
    ['slug', geoFile(newState, newCity({ slug: nasty }))],
    ['name', geoFile(newState, newCity({ name: nasty }))],
    ['state', geoFile(newState, newCity({ state: nasty }))],
    ['type', geoFile(newState, newCity({ type: nasty }))],
    ['ref_name', geoFile(newState, newCity({ ref_name: nasty }))],
    ['ref_lat', geoFile(newState, newCity({ ref_lat: nasty }))],
    ['the name of a property', geoFile(newState, newCity({ [nasty]: 1 }))],
    ['the type of the shape', geoFile(newState, newCity({}, { ...box(5, 6), type: nasty }))],
    ['text that is no JSON', `{"a": ${nasty}`],
  ];
  test.each(geoFiles)('geo: control characters in %s', async (_, text) => {
    for (const args of [
      ['geo', 'check'],
      ['geo', 'apply', '--reason', 'QA'],
    ]) {
      const before = await everything();
      const { code, out, err } = await evmarg(args, text);
      expect(code).toBe(2);
      expect(out + err).not.toMatch(controls);
      expect(await everything()).toBe(before);
    }
  });

  // Finding Q1 in .agency/reports/T12-r1-qa.md.
  test.each([
    ['the shape', newCity({}, { ...box(5, 5.2), note: 'a\u0000b' })],
    [
      'the road line',
      newCity({
        type: 'highway',
        road_line: {
          type: 'LineString',
          coordinates: [
            [0, 5],
            [0, 5.2],
          ],
          note: '\u0000',
        },
      }),
    ],
  ])('geo: an extra member of %s that cannot be stored is bad input', async (_, area) => {
    const before = await everything();
    const { code, out, err } = await change(['geo', 'apply'], geoFile(newState, area));
    expect(await everything()).toBe(before);
    expect(out + err).not.toMatch(controls);
    expect([code, err]).toEqual([2, expect.stringContaining('Feature 2 (qa-city)')]);
  });

  test('geo: a good area is not saved beside a bad one, or one without its state', async () => {
    const before = await everything();
    const bad = newCity({ slug: 'qa-two', ref_lat: 'north' });
    expect((await change(['geo', 'apply'], geoFile(newState, newCity(), bad))).code).toBe(2);
    const lost = newCity({ slug: 'qa-two', state: 'nowhere' });
    const { code, err } = await change(['geo', 'apply'], geoFile(newState, newCity(), lost));
    expect([code, err]).toEqual([1, expect.stringContaining('nowhere')]);
    expect(await everything()).toBe(before);
  });

  // Finding Q2 in .agency/reports/T12-r1-qa.md.
  const holed = { ...box(5, 5.2) };
  holed.coordinates = [...holed.coordinates, box(5.05, 5.15, -0.02, 0.02).coordinates[0]!];
  const twoParts = {
    type: 'MultiPolygon',
    coordinates: [box(5, 5.2).coordinates, box(5.4, 5.5).coordinates],
  };
  test.each<[string, object, object]>([
    ['the wrong way round', { ref_lat: 0, ref_lon: 5.1 }, box(5, 5.2)],
    ['just outside', { ref_lat: 5.20001 }, box(5, 5.2)],
    ['in a hole', {}, holed],
    ['between two parts', { ref_lat: 5.3 }, twoParts],
  ])('geo: a reference point outside its area, %s, is refused (BR-19)', async (_, at, shape) => {
    const text = geoFile(newState, newCity(at, shape));
    const before = await everything();
    for (const { code, out, err } of [
      await evmarg(['geo', 'check'], text),
      await change(['geo', 'apply'], text),
    ]) {
      expect([code, out, err]).toEqual([2, '', expect.stringContaining('reference point')]);
    }
    expect(await everything()).toBe(before);
  });

  test.each<[string, object, object]>([
    ['on the side', { ref_lat: 5.2 }, box(5, 5.2)],
    ['on a corner', { ref_lat: 5, ref_lon: 0.05 }, box(5, 5.2)],
    ['in the second part', { ref_lat: 5.45 }, twoParts],
  ])('geo: a reference point %s is accepted', async (_, at, shape) => {
    expect(await change(['geo', 'apply'], geoFile(newState, newCity(at, shape)))).toMatchObject({
      code: 0,
      err: '',
    });
  });

  test.each(['id', 'state', 'name', 'context', 'alt_names', 'lat', 'lon', 'rank'])(
    'places: control characters in %s, beside a good row',
    async (column) => {
      const cells = ['qa-2', 'test-state', 'Two', 'Test State', '', '0.6', '0', '4'];
      cells[placeHeader.trim().split(',').indexOf(column)] = nasty;
      const before = await everything();
      const { code, out, err } = await change(
        ['places', 'load'],
        `${placeHeader}${place}${cells.join()}\n`,
      );
      expect(code).toBe(2);
      expect(out + err).not.toMatch(controls);
      expect(await everything()).toBe(before);
    },
  );

  test.each([
    ['an unknown header', `${nasty},b\n1,2\n`],
    ['a wrong quotation mark', `${placeHeader}"${nasty}`],
    ['nothing', ''],
    ['only the header', placeHeader],
  ])('places: %s', async (_, text) => {
    const before = await everything();
    const { code, out, err } = await change(['places', 'load'], text);
    expect(code).toBe(2);
    expect(out + err).not.toMatch(controls);
    expect(await everything()).toBe(before);
  });

  test('a file that is not UTF-8 is refused', async () => {
    const bytes = Buffer.concat([Buffer.from(placeHeader + place), Buffer.from([0xff, 0xfe])]);
    for (const args of [
      ['places', 'load'],
      ['geo', 'apply'],
    ]) {
      expect((await change(args, bytes)).code).toBe(2);
    }
  });

  test('a state that is not held stops the whole place list', async () => {
    const before = await everything();
    const text = placeHeader + place + place.replace('qa-1', 'qa-2').replace('test-state', 'x');
    expect((await change(['places', 'load'], text)).code).toBe(1);
    expect(await everything()).toBe(before);
  });
});

describe('what drivers get from the API', () => {
  const ask = async <T>(work: (app: ReturnType<typeof buildApp>) => Promise<T>): Promise<T> => {
    const app = buildApp({ pool: api.pool, log: false });
    try {
      return await work(app);
    } finally {
      await app.close();
    }
  };
  const status = (id: string) =>
    ask(async (app) => (await app.inject(`${base}/stations/${id}`)).statusCode);
  const found = (radius: 10 | 25 | 50 = 10) =>
    ask(async (app) => {
      const { body } = await app.inject({
        method: 'POST',
        url: `${base}/searches`,
        payload: searchFrom({ kind: 'device', lat: 0, lon: 0 }, radius),
      });
      return body;
    });
  const has = (answer: string, id: string) => answer.includes(`"${id}"`);

  test('a hidden station leaves the page, the search and the numbers, and comes back', async () => {
    const before = await found();
    expect([has(before, 'T1'), await status('T1')]).toEqual([true, 200]);
    await change(['station', 'hide', 'T1']);
    const hidden = await found();
    expect([has(hidden, 'T1'), has(hidden, 'T2'), await status('T1')]).toEqual([false, true, 404]);
    await change(['station', 'show', 'T1']);
    expect([await found(), await status('T1')]).toEqual([before, 200]);
  });

  test('a source that is switched off takes only its own (AC-67)', async () => {
    await change(['source', 'hide', 'f1']);
    const answer = await found();
    expect([has(answer, 'T4'), has(answer, 'T1'), await status('T4')]).toEqual([false, true, 404]);
  });

  /** An import of one row, in the way of the evmarg import command. */
  const load = async (source: string, changes: Row) => {
    const bytes = csvFile([row({ checked_on: today, reviewed_on: today, ...changes })]);
    const { planCode } = await checkImport(owner, { source, bytes });
    await applyImport(owner, { staffId: 1, reason: 'QA' }, { source, bytes, planCode: planCode! });
  };

  test('a hidden station stays hidden after a new import that changes it (AC-87)', async () => {
    // BR-18: a changed fact needs a later review than the one we hold.
    await load('own', { checked_on: daysAgo(1), reviewed_on: daysAgo(1) });
    expect(await status('D1')).toBe(200);
    await change(['station', 'hide', 'D1']);
    await load('own', { name: 'New name' });
    expect(await status('D1')).toBe(404);
    await change(['station', 'show', 'D1']);
    expect(await status('D1')).toBe(200);
    const { out } = await evmarg(['station', 'history', 'D1']);
    for (const text of [
      'TEST-M1',
      'QA',
      'Test station D1',
      'New name',
      '"false" -> "true"',
      '"true" -> "false"',
    ]) {
      expect(out).toContain(text);
    }
  });

  test('U2 and U4: a new source is a lead, until it is Shown (AC-110, AC-112)', async () => {
    const api = (url: string) => ask(async (app) => (await app.inject(`${base}${url}`)).body);
    const before = await found();
    const pages = ['/states/test-state', '/filters', '/site'];
    const first = await Promise.all(pages.map(api));
    const add = ['source', 'add', 'f2', '--name', 'F2', '--kind', 'community', '--credit', 'By F2'];
    await change([...add, '--licence-name', 'L', '--licence-url', 'https://f2.example/l']);
    const facts = { station_id: 'X1', network: 'N4', latitude: '0.0300' };
    await load('f2', { ...facts, source: 'F2', licence: 'L' });
    const leads = JSON.parse((await evmarg(['leads', 'list', '--json'])).out);
    expect(leads).toMatchObject([{ source: 'f2', sourceId: 'X1', network: 'N4' }]);
    const id = leads[0].station as string;
    expect([await found(), await status(id)]).toEqual([before, 404]);
    expect(await Promise.all(pages.map(api))).toEqual(first);
    expect((await change(['source', 'show', 'f2'])).code).toBe(1);
    expect(await status(id)).toBe(404);
    expect((await change(['source', 'show', 'f2', '--agreement', today])).code).toBe(0);
    expect([has(await found(), id), await status(id)]).toEqual([true, 200]);
    const { rows } = await owner.query(
      `SELECT old_value AS old, new_value AS new, staff_id AS staff FROM audit_log
       WHERE entity = 'source' AND entity_id = 'f2' AND field = 'display' ORDER BY id`,
    );
    expect(rows).toEqual([
      { old: null, new: 'not_shown', staff: 1 },
      { old: 'not_shown', new: 'shown', staff: 1 },
    ]);
  });

  test('an area that is closed loses its stations, and gets them back (AC-109)', async () => {
    const count = 'SELECT count(*)::int AS n FROM station_record';
    const held = (await owner.query(count)).rows;
    await change(['area', 'set-status', 'test-city', 'not-covered']);
    expect([await status('T1'), await status('T9')]).toEqual([404, 200]);
    expect((await owner.query(count)).rows).toEqual(held);
    expect((await change(['area', 'set-status', 'test-city', 'partly-covered'])).code).toBe(0);
    expect(await status('T1')).toBe(200);
  });

  test('a contact is on every station of its network (AC-114)', async () => {
    const body = (id: string) =>
      ask(async (app) => (await app.inject(`${base}/stations/${id}`)).body);
    await change(['network', 'contact', 'n1', 'phone', '1800 000 0009', ...seen]);
    for (const id of ['T1', 'T3', 'T9']) expect(await body(id)).toContain('1800 000 0009');
    await change(['network', 'contact', 'n1', 'phone', '--remove']);
    for (const id of ['T1', 'T3', 'T9']) expect(await body(id)).not.toContain('1800');
  });

  test('the contact address changes by the setting alone (AC-118)', async () => {
    await change(['setting', 'contact-email', 'other@evmarg.example']);
    const site = await ask(async (app) => (await app.inject(`${base}/site`)).body);
    expect(site).toContain('other@evmarg.example');
  });
});

describe('area status', () => {
  const months = async (interval: string) =>
    (await owner.query(`SELECT ($1::date - interval '${interval}')::date AS d`, [today])).rows[0].d;
  const verify = async (on: string) => {
    await change(['area', 'record-check', 'test-town', ...numbers(50, 35, 5, 15, on)]);
    return (await change(['area', 'set-status', 'test-town', 'verified'])).code;
  };

  test('a coverage check counts for exactly 6 months', async () => {
    expect(await verify(await months('6 months 1 day'))).toBe(1);
    expect(await verify(await months('6 months'))).toBe(0);
  });

  test('an older pass does not hide a newer failure', async () => {
    await change(['area', 'record-check', 'test-town', ...numbers(50, 34, 5, 15, daysAgo(1))]);
    expect(await verify(daysAgo(5))).toBe(1);
  });

  test('the old and the new status are recorded, and nothing for a repeat', async () => {
    const set = ['area', 'set-status', 'test-city', 'partly-covered'];
    await change(set);
    const lines = await audit();
    expect(lines).toMatchObject([
      { entity: 'area', id: 'test-city', field: 'status', old: 'verified', new: 'partly_covered' },
      { field: 'verifiedOn', old: daysAgo(9), new: null },
    ]);
    expect((await change(set)).out).toContain('still');
    expect(await audit()).toEqual(lines);
  });

  test('Verified loses its date when the area is closed', async () => {
    await change(['area', 'set-status', 'test-city', 'not-covered']);
    const { rows } = await owner.query(
      "SELECT verified_on AS d FROM area WHERE slug = 'test-city'",
    );
    expect(rows).toEqual([{ d: null }]);
  });
});

describe('a coverage check that is taken back (T36, m2 of the T12 review)', () => {
  const record = (slug: string, found: number, on: string) =>
    change(['area', 'record-check', slug, ...numbers(50, found, 5, 15, on)]);
  const withdraw = (slug: string, on: string) =>
    change(['area', 'withdraw-check', slug, '--on', on]);
  const set = (slug: string, status: string) => change(['area', 'set-status', slug, status]);
  const held = async (slug: string) =>
    (
      await owner.query(
        `SELECT a.status, a.verified_on AS "verifiedOn", (SELECT count(*)::int FROM coverage_check c
           WHERE c.area_id = a.id) AS checks FROM area a WHERE slug = $1`,
        [slug],
      )
    ).rows[0];

  test('the wrong date of the review: refused before, Verified after', async () => {
    await record('test-town', 20, today);
    await record('test-town', 40, daysAgo(3));
    expect((await set('test-town', 'verified')).code).toBe(1);
    expect((await withdraw('test-town', today)).code).toBe(0);
    expect((await set('test-town', 'verified')).code).toBe(0);
    expect(await held('test-town')).toEqual({
      ...{ status: 'verified', verifiedOn: daysAgo(3), checks: 1 },
    });
  });

  test('the history has all of the check, who took it back and why', async () => {
    await withdraw('test-highway', '2020-01-31');
    expect(await audit()).toEqual([
      {
        ...{ staff: 1, entity: 'area', id: 'test-highway', field: 'coverageCheck', recent: true },
        old: '2020-01-31: 14 of 20 found, 3 networks, 8 from the largest, passed',
        new: null,
      },
    ]);
  });

  test('without it the area cannot be Verified again (AC-108)', async () => {
    await record('test-town', 35, today);
    await withdraw('test-town', today);
    expect((await set('test-town', 'verified')).code).toBe(1);
    // A pass that is too old does not become usable either.
    await record('test-town', 35, '2020-01-31');
    await record('test-town', 34, today);
    await withdraw('test-town', today);
    expect((await set('test-town', 'verified')).code).toBe(1);
  });

  test('a second time there is nothing to take back', async () => {
    expect((await withdraw('test-highway', '2020-01-31')).code).toBe(0);
    const before = await everything();
    expect(await withdraw('test-highway', '2020-01-31')).toMatchObject({ code: 1, out: '' });
    expect(await everything()).toBe(before);
  });

  test.each([
    ['the check of another area', 1, ['test-town', '--on', '2020-01-31']],
    ['an area that is not there', 1, ['nowhere', '--on', '2020-01-31']],
    ['tomorrow', 1, ['test-highway', '--on', addDays(today, 1)]],
    ['no date', 2, ['test-highway']],
    ['a date that does not exist', 2, ['test-highway', '--on', '2020-02-30']],
    ['a date in another form', 2, ['test-highway', '--on', '31-01-2020']],
    ['SQL', 2, ["test-highway' OR 1=1 --", '--on', '2020-01-31']],
  ])('refused: %s', async (_, code, args) => {
    const before = await everything();
    expect(await change(['area', 'withdraw-check', ...args])).toMatchObject({ code, out: '' });
    expect(await everything()).toBe(before);
  });

  test('two at the same time take back one check only once', async () => {
    const both = [1, 2].map(() => withdraw('test-highway', '2020-01-31'));
    // The commands share the output of this process, so only the data is judged.
    await Promise.all(both);
    expect(await audit()).toHaveLength(1);
  });

  test('a Verified area keeps the check that it stands on', async () => {
    const before = await everything();
    expect(await withdraw('test-city', daysAgo(9))).toMatchObject({ code: 1, out: '' });
    expect(await everything()).toBe(before);
    expect((await set('test-city', 'partly-covered')).code).toBe(0);
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
  });

  test('a failure entered by mistake can be taken back from a Verified area', async () => {
    await record('test-city', 10, today);
    expect((await withdraw('test-city', today)).code).toBe(0);
    expect(await held('test-city')).toEqual({
      ...{ status: 'verified', verifiedOn: daysAgo(9), checks: 1 },
    });
  });

  test('a Verified area never loses its last passed check, one after the other (AC-108)', async () => {
    await record('test-city', 40, daysAgo(2));
    // The newer one takes the place of the check of 9 days ago.
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
    const { code } = await withdraw('test-city', daysAgo(2));
    expect([code, await held('test-city')]).toEqual([1, expect.objectContaining({ checks: 1 })]);
  });

  /** What drivers are told, and whether a passed check of that day, and one that counts, are held. */
  const told = async (slug: string) => {
    const app = buildApp({ pool: api.pool, log: false });
    let shown: { slug: string; status: string; verifiedOn: string | null } | undefined;
    try {
      const { areas } = (await app.inject(`${base}/states/test-state`)).json();
      shown = areas.find((area: { slug: string }) => area.slug === slug);
    } finally {
      await app.close();
    }
    const { rows } = await owner.query(
      `SELECT coalesce(bool_or(c.passed AND c.checked_on = $2), false) AS behind,
         coalesce(bool_or(c.passed AND c.checked_on >= $3::date - interval '6 months'), false) AS counts
       FROM coverage_check c JOIN area a ON a.id = c.area_id WHERE a.slug = $1`,
      [slug, shown!.verifiedOn, today],
    );
    return { status: shown!.status, on: shown!.verifiedOn, ...rows[0] };
  };

  test('drivers read the date of the check that takes over, in the same change (BR-21)', async () => {
    expect(await told('test-city')).toMatchObject({ status: 'verified', on: daysAgo(9) });
    await record('test-city', 40, daysAgo(20));
    await record('test-city', 41, daysAgo(4));
    await record('test-city', 42, daysAgo(2));
    expect(await told('test-city')).toMatchObject({ on: daysAgo(9) });
    const { code, out } = await withdraw('test-city', daysAgo(9));
    expect([code, out]).toEqual([0, expect.stringContaining(`verified on ${daysAgo(2)}`)]);
    expect(await told('test-city')).toEqual({
      ...{ status: 'verified', on: daysAgo(2), behind: true, counts: true },
    });
    const lines = (await audit()).slice(-2);
    expect(lines).toMatchObject([
      { staff: 1, id: 'test-city', field: 'coverageCheck', new: null },
      { staff: 1, id: 'test-city', field: 'verifiedOn', old: daysAgo(9), new: daysAgo(2) },
    ]);
    // Later, only an older one is left: the date goes back.
    await withdraw('test-city', daysAgo(4));
    expect(await told('test-city')).toMatchObject({ on: daysAgo(2) });
    await withdraw('test-city', daysAgo(2));
    expect(await told('test-city')).toMatchObject({ on: daysAgo(20), behind: true });
    expect((await withdraw('test-city', daysAgo(20))).code).toBe(1);
  });

  test('a newer failure or an expired pass does not take the place of the last pass', async () => {
    await record('test-city', 40, '2020-01-31');
    await record('test-city', 34, daysAgo(1));
    const before = await everything();
    expect(await withdraw('test-city', daysAgo(9))).toMatchObject({ code: 1, out: '' });
    expect(await everything()).toBe(before);
    expect((await withdraw('test-city', daysAgo(1))).code).toBe(0);
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(1);
    expect(await told('test-city')).toMatchObject({ on: daysAgo(9), behind: true, counts: true });
  });

  test('a pass and a failure of one day: the area keeps the pass', async () => {
    await record('test-city', 20, daysAgo(9));
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(1);
    expect(await told('test-city')).toMatchObject({ on: daysAgo(9), behind: true, counts: true });
  });

  test('a failure of the same day does not stand in for the pass', async () => {
    await record('test-city', 20, daysAgo(4));
    await record('test-city', 40, daysAgo(4));
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
    expect(await told('test-city')).toMatchObject({ on: daysAgo(4), behind: true });
    const before = await everything();
    expect(await withdraw('test-city', daysAgo(4))).toMatchObject({ code: 1, out: '' });
    expect(await everything()).toBe(before);
    // With a newer pass it can go, and the date moves.
    await record('test-city', 40, daysAgo(2));
    expect((await withdraw('test-city', daysAgo(4))).code).toBe(0);
    expect(await told('test-city')).toMatchObject({ on: daysAgo(2), behind: true, counts: true });
  });

  test('an area that is not Verified gets no date from a check that is left', async () => {
    await set('test-city', 'partly-covered');
    await record('test-city', 40, daysAgo(2));
    expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
    expect(await told('test-city')).toMatchObject({ status: 'partly_covered', on: null });
  });

  test('two last checks taken back at the same time: one stays', async () => {
    await record('test-city', 40, daysAgo(2));
    await Promise.all([withdraw('test-city', daysAgo(9)), withdraw('test-city', daysAgo(2))]);
    expect(await held('test-city')).toMatchObject({ status: 'verified', checks: 1 });
    expect(await told('test-city')).toMatchObject({ behind: true, counts: true });
  });

  test('any order of recording, taking back and Verified (AC-108, BR-21)', async () => {
    // The same numbers on every run, so that a failure can be repeated.
    let seed = 36;
    const pick = <T>(from: T[]): T => {
      seed = (seed * 48271) % 2147483647;
      return from[seed % from.length]!;
    };
    const days = [0, 1, 2, 9, 9, 30, 170, 200, 400].map(daysAgo);
    const done = new Set<string>();
    for (let round = 0; round < 8; round += 1) {
      await resetReference(owner, today);
      await owner.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
      await record('test-town', 40, daysAgo(9));
      // Not the first city, so no 60 stations are needed and "set-status verified" can succeed.
      expect((await set('test-town', 'verified')).code).toBe(0);
      if (round % 2 === 1) {
        // Verified a long time ago: the check behind the date has expired.
        await owner.query('UPDATE coverage_check SET checked_on = $1', [daysAgo(200)]);
        await owner.query("UPDATE area SET verified_on = $1 WHERE slug = 'test-town'", [
          daysAgo(200),
        ]);
      }
      const steps: string[] = [];
      for (let step = 0; step < 30; step += 1) {
        const before = await told('test-town');
        const action = pick(['record', 'withdraw', 'withdraw', 'withdraw', 'verify']);
        const on = pick(days);
        const found = pick([20, 34, 35, 40]);
        const { code } =
          action === 'record'
            ? await record('test-town', found, on)
            : action === 'withdraw'
              ? await withdraw('test-town', on)
              : await set('test-town', 'verified');
        done.add(`${action} ${code}`);
        steps.push(`${action} ${on} ${found}: ${code}`);
        const after = await told('test-town');
        expect([steps, code < 2, after]).toEqual([
          steps,
          true,
          {
            ...{ status: 'verified', on: after.on, behind: true },
            // One that counts is never lost. An expired area has none until one is recorded.
            counts: before.counts || after.counts,
          },
        ]);
      }
    }
    // Each kind of step was both accepted and, where it can be, refused.
    expect([...done].sort()).toEqual([
      ...['record 0', 'verify 0', 'verify 1', 'withdraw 0', 'withdraw 1'],
    ]);
  }, 300_000);

  describe('what may go, and what the maintainer is told (T40)', () => {
    /** An area that was Verified by one check, that many days ago. Commands cannot make it lapse. */
    const lapsed = async (slug: string, on: string) => {
      if (slug !== 'test-city') {
        await record(slug, 40, daysAgo(9));
        expect((await set(slug, 'verified')).code).toBe(0);
      }
      await owner.query(
        `UPDATE coverage_check SET checked_on = $2
         WHERE area_id = (SELECT id FROM area WHERE slug = $1)`,
        [slug, on],
      );
      await owner.query('UPDATE area SET verified_on = $2 WHERE slug = $1', [slug, on]);
    };
    const checks = async (slug: string) =>
      (
        await owner.query<{ on: string; found: number }>(
          `SELECT c.checked_on AS on, c.found FROM coverage_check c JOIN area a ON a.id = c.area_id
           WHERE a.slug = $1 ORDER BY c.checked_on, c.id`,
          [slug],
        )
      ).rows.map(({ on, found }) => `${on} ${found}`);
    const asJson = async (slug: string, on: string) => {
      const { code, out } = await change(['area', 'withdraw-check', slug, '--on', on, '--json']);
      expect(code).toBe(0);
      return JSON.parse(out);
    };
    const refused = async (slug: string, on: string) => {
      const before = await everything();
      const { code, out, err } = await withdraw(slug, on);
      expect([code, out]).toEqual([1, '']);
      expect(await everything()).toBe(before);
      return err;
    };
    const expired = daysAgo(200);

    test('D2: a wrong old date goes from an area whose own check has expired', async () => {
      await lapsed('test-city', expired);
      await record('test-city', 41, daysAgo(400));
      const before = (await audit()).length;
      const { code, out } = await withdraw('test-city', daysAgo(400));
      expect([code, out]).toEqual([0, expect.stringContaining('set-status test-city partly-')]);
      expect(await told('test-city')).toMatchObject({ on: expired, behind: true });
      expect((await audit()).slice(before)).toMatchObject([
        { field: 'coverageCheck', old: expect.stringContaining(daysAgo(400)), new: null },
      ]);
    });

    test('n3: a failure that goes moves no date, and "set-status" then does (SM-9)', async () => {
      await lapsed('test-town', expired);
      await record('test-town', 41, daysAgo(5));
      await record('test-town', 20, today);
      const before = (await audit()).length;
      const answer = await asJson('test-town', today);
      expect(answer).toMatchObject({
        ...{ status: 'verified', verifiedOn: expired, dateMoved: false, unmet: [], usable: true },
        ...{ withdrawn: { on: today, found: 20, passed: false }, newest: { found: 41 } },
      });
      expect(await told('test-town')).toMatchObject({ on: expired, behind: true });
      expect((await audit()).slice(before)).toMatchObject([{ field: 'coverageCheck', new: null }]);
      expect((await set('test-town', 'verified')).code).toBe(0);
      expect(await told('test-town')).toMatchObject({ on: daysAgo(5), behind: true, counts: true });
    });

    test('n3: a failure on the shown date itself moves no date, with a newer pass held', async () => {
      await record('test-city', 41, daysAgo(5));
      await record('test-city', 20, daysAgo(9));
      expect(await asJson('test-city', daysAgo(9))).toMatchObject({ dateMoved: false, unmet: [] });
      expect(await told('test-city')).toMatchObject({ on: daysAgo(9), behind: true });
    });

    test('"unmet" has what the first city lacks (SM-11), and is empty with 60 stations', async () => {
      await record('test-city', 41, daysAgo(5));
      expect(await asJson('test-city', daysAgo(9))).toMatchObject({
        ...{ verifiedOn: daysAgo(5), dateMoved: true },
        unmet: [{ id: 'SM-11', met: false, detail: expect.stringContaining('3 of 60') }],
      });
      await addStations(57, 'test-city', 'N1', 1, 'QU');
      await record('test-city', 42, daysAgo(3));
      expect(await asJson('test-city', daysAgo(5))).toMatchObject({ dateMoved: true, unmet: [] });
      expect(await told('test-city')).toMatchObject({ on: daysAgo(3), behind: true });
    });

    test('"unmet" of a highway has both numbers (SM-12), and of a second city nothing', async () => {
      const pass = (days: number) =>
        change(['area', 'record-check', 'test-highway', ...numbers(20, 14, 3, 8, daysAgo(days))]);
      await pass(4);
      await pass(2);
      await owner.query(
        "UPDATE area SET status = 'verified', verified_on = $1 WHERE slug = 'test-highway'",
        [daysAgo(4)],
      );
      const { unmet } = await asJson('test-highway', daysAgo(4));
      expect(unmet).toMatchObject([
        { id: 'SM-12', met: false, detail: expect.stringContaining('of 8 visible') },
        { id: 'SM-12', met: false, detail: expect.stringContaining('of 3 networks') },
      ]);
      await record('test-town', 40, daysAgo(9));
      await set('test-town', 'verified');
      await record('test-town', 41, daysAgo(5));
      expect(await asJson('test-town', daysAgo(9))).toMatchObject({ dateMoved: true, unmet: [] });
    });

    test.each(['test-town', 'test-city'])(
      'n4: the steps of the refusal, from start to end, for a wrong number: %s',
      async (slug) => {
        if (slug === 'test-city') await addStations(57, slug, 'N1', 1, 'QU');
        else {
          await record(slug, 40, daysAgo(9));
          expect((await set(slug, 'verified')).code).toBe(0);
        }
        const err = await refused(slug, daysAgo(9));
        expect(err).toContain('Nothing was changed');
        const command = /evmarg (area set-status \S+ \S+)$/m.exec(err)![1]!.split(' ');
        const next = ['withdraw this check', 'record the right one', 'to verified again'].map(
          (step) => err.indexOf(step),
        );
        expect(next[0]).toBeGreaterThan(err.indexOf('partly-covered'));
        expect(next).toEqual([...next].sort((a, b) => a - b));

        const before = (await audit()).length;
        expect((await change(command)).code).toBe(0);
        expect(await told(slug)).toMatchObject({ status: 'partly_covered', on: null });
        expect((await withdraw(slug, daysAgo(9))).code).toBe(0);
        expect((await record(slug, 36, daysAgo(9))).code).toBe(0);
        expect((await set(slug, 'verified')).code).toBe(0);
        expect(await told(slug)).toEqual({
          ...{ status: 'verified', on: daysAgo(9), behind: true, counts: true },
        });
        expect(await checks(slug)).toEqual([`${daysAgo(9)} 36`]);
        expect((await audit()).slice(before)).toMatchObject([
          { field: 'status', old: 'verified', new: 'partly_covered' },
          { field: 'verifiedOn', old: daysAgo(9), new: null },
          { field: 'coverageCheck', old: expect.stringContaining('40 of 50'), new: null },
          { field: 'coverageCheck', old: null, new: expect.stringContaining('36 of 50') },
          { field: 'status', old: 'partly_covered', new: 'verified' },
          { field: 'verifiedOn', old: null, new: daysAgo(9) },
        ]);
      },
    );

    test.each([3, 15])(
      'n4: a wrong date, when the right one of %i days ago is recorded first',
      async (right) => {
        await refused('test-city', daysAgo(9));
        expect((await record('test-city', 40, daysAgo(right))).code).toBe(0);
        expect(await told('test-city')).toMatchObject({ on: daysAgo(9), behind: true });
        expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
        expect(await told('test-city')).toEqual({
          ...{ status: 'verified', on: daysAgo(right), behind: true, counts: true },
        });
        expect(await checks('test-city')).toEqual([`${daysAgo(right)} 40`]);
      },
    );

    test('n5: each refusal gives the reason that is true', async () => {
      await lapsed('test-city', expired);
      await record('test-city', 41, daysAgo(400));
      const shownDate = await refused('test-city', expired);
      expect(shownDate).toContain('with the date of this check');
      expect(shownDate).toContain(`${daysAgo(400)}: 41 of 50 found, passed, but it is older than`);
      expect(shownDate).not.toContain('its last passed check that is not older');
      await record('test-city', 42, daysAgo(5));
      // Accepted by the project manager: the wrong check stays until the area is Partly covered.
      const lastCurrent = await refused('test-city', daysAgo(5));
      expect(lastCurrent).toContain('its last passed check that is not older than 6 months');
      expect(lastCurrent).not.toContain('with the date of this check');
      expect(await told('test-city')).toMatchObject({ on: expired, behind: true });
      expect((await set('test-city', 'partly-covered')).code).toBe(0);
      expect((await withdraw('test-city', daysAgo(5))).code).toBe(0);
      expect(await told('test-city')).toMatchObject({ status: 'partly_covered', on: null });
    });

    test('a check with nothing left at all is refused, and says so', async () => {
      expect(await refused('test-city', daysAgo(9))).toContain('no coverage check is recorded');
    });

    test('exactly 6 months still takes over, one day more does not (BR-21)', async () => {
      const { rows } = await owner.query<{ last: string; over: string }>(
        `SELECT ($1::date - interval '6 months')::date AS last,
           ($1::date - interval '6 months')::date - 1 AS over`,
        [today],
      );
      const { last, over } = rows[0]!;
      await record('test-city', 41, over);
      await refused('test-city', daysAgo(9));
      await record('test-city', 42, last);
      expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
      expect(await told('test-city')).toMatchObject({ on: last, behind: true, counts: true });
      expect((await withdraw('test-city', over)).code).toBe(0);
      await refused('test-city', last);
    });

    test('n6: a failure and a pass of the shown date, in both orders', async () => {
      await set('test-city', 'partly-covered');
      await withdraw('test-city', daysAgo(9));
      await addStations(57, 'test-city', 'N1', 1, 'QU');
      await record('test-city', 20, daysAgo(9));
      await record('test-city', 40, daysAgo(9));
      expect((await set('test-city', 'verified')).code).toBe(0);
      expect(await refused('test-city', daysAgo(9))).toContain('20 of 50 found, not passed');
      await record('test-city', 21, daysAgo(9));
      expect((await withdraw('test-city', daysAgo(9))).code).toBe(0);
      expect(await checks('test-city')).toEqual([`${daysAgo(9)} 20`, `${daysAgo(9)} 40`]);
      expect(await told('test-city')).toMatchObject({ on: daysAgo(9), behind: true });
    });

    test('when the date cannot be written, the check is not gone either', async () => {
      await record('test-city', 41, daysAgo(5));
      await owner.query(`
        CREATE FUNCTION qa_fail() RETURNS trigger LANGUAGE plpgsql AS
          $$ BEGIN RAISE EXCEPTION 'qa made this fail'; END $$;
        CREATE TRIGGER qa_fail BEFORE UPDATE ON area
          FOR EACH ROW WHEN (new.verified_on IS DISTINCT FROM old.verified_on)
          EXECUTE FUNCTION qa_fail()`);
      const before = await everything();
      expect((await withdraw('test-city', daysAgo(9))).code).toBe(4);
      expect(await everything()).toBe(before);
      expect(await told('test-city')).toMatchObject({ on: daysAgo(9), behind: true });
    });

    test('every withdrawal gives the code and the date that the rule in words gives', async () => {
      let seed = 40;
      const pick = <T>(from: T[]): T => {
        seed = (seed * 48271) % 2147483647;
        return from[seed % from.length]!;
      };
      const days = [0, 2, 2, 9, 9, 170, 200, 200, 400];
      const results = new Set<string>();
      for (let round = 0; round < 8; round += 1) {
        await resetReference(owner, today);
        await owner.query("UPDATE staff SET os_user = $1 WHERE code = 'TEST-M1'", [account]);
        let shown = round % 2 === 0 ? 9 : 200;
        await lapsed('test-town', daysAgo(shown));
        /** In the order of entry. */
        let model = [{ day: shown, found: 40 }];
        const steps: string[] = [];
        for (let step = 0; step < 25; step += 1) {
          const day = pick(days);
          if (pick([true, false, false])) {
            const found = pick([20, 34, 35, 40]);
            expect((await record('test-town', found, daysAgo(day))).code).toBe(0);
            model.push({ day, found });
            steps.push(`record ${day} ${found}`);
            continue;
          }
          const gone = model.findLast((check) => check.day === day);
          const rest = model.filter((check) => check !== gone);
          const passes = rest.filter(({ found }) => found >= 35);
          const nearest = Math.min(...rest.map((check) => check.day));
          const newest = rest.findLast((check) => check.day === nearest);
          const moves = gone !== undefined && gone.found >= 35 && gone.day === shown &&
            !passes.some((check) => check.day === shown); // prettier-ignore
          let expected = gone ? 0 : 1;
          if (moves && !(newest && newest.found >= 35 && newest.day < 180)) expected = 1;
          if (gone && gone.found >= 35 && day < 180 && !passes.some((c) => c.day < 180)) {
            expected = 1;
          }
          const before = await everything();
          const { code } = await withdraw('test-town', daysAgo(day));
          steps.push(`withdraw ${day}: ${code}`);
          expect([steps, code]).toEqual([steps, expected]);
          if (code === 0) {
            model = rest;
            if (moves) shown = nearest;
          } else expect(await everything()).toBe(before);
          results.add(`${code} ${moves ? 'shown' : 'other'}`);
          expect([steps, await told('test-town')]).toMatchObject([
            steps,
            { status: 'verified', on: daysAgo(shown), behind: true },
          ]);
          const inOrder = model.map((check, index) => ({ ...check, index }));
          inOrder.sort((a, b) => b.day - a.day || a.index - b.index);
          expect(await checks('test-town')).toEqual(
            inOrder.map((check) => `${daysAgo(check.day)} ${check.found}`),
          );
        }
      }
      expect([...results].sort()).toEqual(['0 other', '0 shown', '1 other', '1 shown']);
    }, 300_000);
  });
});

describe('an area changes its type (found with T36, not caused by it)', () => {
  // The sample of a city is not a valid sample of a highway, or the other way round (section 8.5).
  test.fails('it is not Verified by a check of the other type (AC-108, BR-21)', async () => {
    const line = { type: 'LineString', coordinates: [[0, 0], [0, 0.2]] }; // prettier-ignore
    const { code } = await change(
      ['geo', 'apply'],
      geoFile(
        feature(
          {
            ...{ kind: 'area', state: 'test-state', slug: 'test-city', name: 'Test City' },
            ...{
              type: 'highway',
              ref_name: 'City centre',
              ref_lat: 0,
              ref_lon: 0,
              road_line: line,
            },
          },
          box(-0.05, 0.25),
        ),
      ),
    );
    const { rows } = await owner.query(
      `SELECT a.type, a.status, c.sample_size AS sample FROM area a
       JOIN coverage_check c ON c.area_id = a.id WHERE a.slug = 'test-city'`,
    );
    expect([code, rows]).not.toEqual([0, [{ type: 'highway', status: 'verified', sample: 50 }]]);
  });

  test.fails('nor can it become Verified by one (AC-108)', async () => {
    // Enough for a highway. A city needs 20 stations from 5 networks.
    const recorded = await change(['area', 'record-check', 'test-highway', ...numbers(8, 6, 3, 4)]);
    const applied = await change(
      ['geo', 'apply'],
      geoFile(
        feature(
          {
            ...{ kind: 'area', state: 'test-state', slug: 'test-highway', name: 'Test Highway' },
            ...{ type: 'city', ref_name: 'Centre', ref_lat: 0.3, ref_lon: 0 },
          },
          box(0.25, 0.45),
        ),
      ),
    );
    const { code } = await change(['area', 'set-status', 'test-highway', 'verified']);
    expect([recorded.code, applied.code, code]).not.toEqual([0, 0, 0]);
  });
});

describe('a source is corrected (T36, m5 and m6 of the T12 review)', () => {
  const edit = (...args: string[]) => change(['source', 'change', ...args]);

  test('drivers read the new credit and website, and nothing else changes', async () => {
    const rest = async () =>
      (
        await owner.query(
          `SELECT to_jsonb(s) - 'credit_text' - 'url' AS s FROM source s ORDER BY id`,
        )
      ).rows;
    const before = await rest();
    expect(
      (await edit('f1', '--credit', 'Right & “good”', '--url', 'https://f1.example/a')).code,
    ).toBe(0);
    expect(await rest()).toEqual(before);
    const app = buildApp({ pool: api.pool, log: false });
    try {
      const { sources } = (await app.inject(`${base}/about-data`)).json();
      expect(sources).toContainEqual(
        expect.objectContaining({ creditText: 'Right & “good”', url: 'https://f1.example/a' }),
      );
    } finally {
      await app.close();
    }
    expect(await audit()).toMatchObject([
      { staff: 1, entity: 'source', id: 'f1', field: 'creditText', new: 'Right & “good”' },
      {
        staff: 1,
        entity: 'source',
        id: 'f1',
        field: 'url',
        old: null,
        new: 'https://f1.example/a',
      },
    ]);
  });

  test('only what is different is recorded, and nothing for a repeat', async () => {
    await edit('f1', '--url', 'https://f1.example');
    await edit('f1', '--url', 'https://f1.example', '--credit', 'New');
    expect((await audit()).map(({ field }) => field)).toEqual(['url', 'creditText']);
    const before = await everything();
    expect(await edit('f1', '--credit', 'New')).toMatchObject({
      ...{ code: 0, out: expect.stringContaining('Nothing was changed') },
    });
    expect(await everything()).toBe(before);
  });

  test.each([
    ['nothing to change', 2, ['f1']],
    ['an unknown source', 1, ['f99', '--credit', 'X']],
    ['an empty credit', 2, ['f1', '--credit', ' ']],
    ['a credit of 301 characters', 2, ['f1', '--credit', 'x'.repeat(301)]],
    ['a hidden character', 2, ['f1', '--credit', 'a\u202eb']],
    ['a formula', 2, ['f1', '--credit', '=1+1']],
    ['an empty website', 2, ['f1', '--url', '']],
    ['a website that runs a script', 2, ['f1', '--url', 'javascript:alert(1)']],
    ['a website with a password', 2, ['f1', '--url', 'https://a:b@f1.example']],
    ['a good credit with a bad website', 2, ['f1', '--credit', 'Good', '--url', 'f1']],
    ['another setting', 2, ['f1', '--credit', 'Good', '--agreement', today]],
  ])('refused: %s', async (_, code, args) => {
    const before = await everything();
    expect(await edit(...args)).toMatchObject({ code, out: '' });
    expect(await everything()).toBe(before);
  });

  test('a new source has its credit and website in the history', async () => {
    const site = 'https://f9.example';
    const about = ['--name', 'F9', '--kind', 'hub', '--credit', 'By F9', '--url', site];
    await change(['source', 'add', 'f9', ...about]);
    expect(await audit()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'creditText', old: null, new: 'By F9' }),
        expect.objectContaining({ field: 'url', old: null, new: site }),
      ]),
    );
  });

  test('and its licence, which "source show" then has no need to record (T36, n2)', async () => {
    const licence = ['--licence-name', 'CC BY 4.0', '--licence-url', 'https://f9.example/l'];
    await change([
      'source',
      'add',
      'f9',
      '--name',
      'F9',
      '--kind',
      'hub',
      '--credit',
      'F9',
      ...licence,
    ]);
    await change(['source', 'show', 'f9', '--agreement', today]);
    const lines = (await audit()).filter(({ field }) => field.startsWith('licence'));
    expect(lines).toMatchObject([
      { staff: 1, id: 'f9', field: 'licenceName', old: null, new: 'CC BY 4.0', recent: true },
      { staff: 1, id: 'f9', field: 'licenceUrl', old: null, new: 'https://f9.example/l' },
    ]);
    const app = buildApp({ pool: api.pool, log: false });
    try {
      const { sources } = (await app.inject(`${base}/about-data`)).json();
      expect(sources).toContainEqual(
        expect.objectContaining({ licenceName: 'CC BY 4.0', licenceUrl: 'https://f9.example/l' }),
      );
    } finally {
      await app.close();
    }
  });

  test('a source without a licence or a website has no empty lines for them', async () => {
    await change(['source', 'add', 'f9', '--name', 'F9', '--kind', 'hub', '--credit', 'F9']);
    expect((await audit()).map(({ field }) => field)).toEqual(['added', 'display', 'creditText']);
  });

  test.each([
    ['--agreement', today],
    ['--licence-name', 'CC BY 4.0'],
    ['--licence-url', 'https://l.example'],
  ])('our own list takes no %s', async (...option) => {
    await change(['source', 'hide', 'own']);
    const before = await everything();
    expect((await change(['source', 'show', 'own', ...option])).code).toBe(2);
    expect(await everything()).toBe(before);
    expect((await change(['source', 'show', 'own'])).code).toBe(0);
  });
});

describe('names with control characters, put straight into the database (T36, m4)', () => {
  test('no answer sends them to the screen or adds a line', async () => {
    const nasty = 'X\u001b[2J\u009b31m\u202e\nok       BR-16  false';
    await owner.query('UPDATE network SET name = $1 || slug', [nasty]);
    await owner.query("UPDATE area SET name = $1 || slug WHERE slug <> 'test-town'", [nasty]);
    await owner.query("UPDATE source SET name = $1 WHERE code = 'f1'", [nasty]);
    await change(['station', 'recheck', 'T9']);
    const answers = [
      await evmarg(['launch-check']),
      await evmarg(['recheck', 'list']),
      await change(['network', 'alias', 'n1', 'Again']),
      await change(['network', 'rename', 'n1', 'Again 2']),
      await change(['network', 'contact', 'n3', 'phone', '1912', ...seen]),
      await change(['area', 'withdraw-check', 'test-highway', '--on', '2020-01-31']),
      await change(['area', 'withdraw-check', 'test-highway', '--on', '2020-01-31']),
      await change(['area', 'set-status', 'test-city', 'not-covered']),
      await change(['source', 'change', 'f1', '--credit', 'New']),
      await change(['source', 'hide', 'f1']),
      await evmarg(['leads', 'list']),
    ];
    expect(answers.map(({ code }) => code)).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
    for (const { out, err } of answers) {
      expect(out + err).not.toMatch(/(?!\n)[\p{Cc}\p{Cf}]|^ok {7}BR-16 {2}false/mu);
    }
  });
});

describe('recheck list (AC-83)', () => {
  const ids = async (...args: string[]) =>
    (
      JSON.parse((await evmarg(['recheck', 'list', '--json', ...args])).out) as { id: string }[]
    ).map(({ id }) => id);
  const check = (id: string, days: number) =>
    owner.query('UPDATE station_record SET confirmed_on = $2 WHERE source_ref = $1', [
      id,
      daysAgo(days),
    ]);

  test('149 days is not due, 150 is, and one that drivers lost after 365 days still is', async () => {
    await check('T1', 149);
    await check('T3', 150);
    await check('T5', 400);
    expect(await ids()).toEqual(['T5', 'T2', 'T3']);
  });

  test('a reported station stands by the date of its check', async () => {
    await change(['station', 'recheck', 'T8']);
    await change(['station', 'recheck', 'T10']);
    expect(await ids()).toEqual(['T2', 'T8', 'T10']);
    expect(await ids('--area', 'test-town')).toEqual(['T10']);
  });

  test('a hidden station stays on it, and one without a network is named so', async () => {
    await change(['station', 'hide', 'T2']);
    await owner.query("UPDATE station_record SET network_id = NULL WHERE source_ref = 'T2'");
    expect((await evmarg(['recheck', 'list'])).out).toContain('Network not known');
  });

  test('a new check takes a reported station from the list', async () => {
    const load = async (changes: Row) => {
      const cells = row({ checked_on: today, reviewed_on: today, ...changes });
      const bytes = csvFile([cells]);
      const { planCode } = await checkImport(owner, { source: 'own', bytes });
      await applyImport(
        owner,
        { staffId: 1, reason: 'QA' },
        { source: 'own', bytes, planCode: planCode! },
      );
    };
    await load({ checked_on: daysAgo(3), reviewed_on: daysAgo(3) });
    await change(['station', 'recheck', 'D1']);
    expect(await ids()).toContain('D1');
    await load({});
    expect(await ids()).not.toContain('D1');
  });

  test('what "station recheck" promises about the next check is true (T36, m3)', async () => {
    const load = async (changes: Row, day = today) => {
      const bytes = csvFile([row({ checked_on: today, reviewed_on: day, ...changes })]);
      const { planCode } = await checkImport(owner, { source: 'own', bytes, today: day });
      const input = { source: 'own', bytes, planCode: planCode!, today: day };
      await applyImport(owner, { staffId: 1, reason: 'QA' }, input);
    };
    await load({ checked_on: daysAgo(1), reviewed_on: daysAgo(1) });
    expect((await change(['station', 'recheck', 'D1'])).out).toContain('made today or later');
    await load({});
    expect(await ids()).not.toContain('D1');

    expect((await change(['station', 'recheck', 'D1'])).out).toContain('later date');
    // Changed facts need a later review (BR-18), so this is imported tomorrow. The check is of today.
    await load({ name: 'Second check of today' }, addDays(today, 1));
    const { rows } = await owner.query("SELECT name FROM station_record WHERE source_ref = 'D1'");
    expect(rows).toEqual([{ name: 'Second check of today' }]);
    expect(await ids()).toContain('D1');
  });
});

describe('launch check (BR-16)', () => {
  interface Condition {
    id: string;
    met: boolean;
    detail: string;
  }
  const conditions = async () =>
    JSON.parse((await evmarg(['launch-check', '--json'])).out).conditions as Condition[];
  const find = async (id: string, words: string) =>
    (await conditions()).find((c) => c.id === id && c.detail.includes(words))!;

  test('it takes the oldest city and the oldest highway, not the first name', async () => {
    const early = [
      newCity({ slug: 'aa-city', name: 'AA City' }),
      newCity({
        ...{ slug: 'aa-road', name: 'AA Road', type: 'highway' },
        road_line: {
          type: 'LineString',
          coordinates: [
            [0, 5],
            [0, 5.2],
          ],
        },
      }),
    ];
    expect((await change(['geo', 'apply'], geoFile(newState, ...early))).code).toBe(0);
    const areas = (await conditions()).filter(({ id }) => id === 'BR-16');
    expect(areas.map(({ detail }) => detail)).toEqual([
      expect.stringContaining('First city area, Test City: Verified'),
      expect.stringContaining('First highway stretch, Test Highway: Partly covered'),
    ]);
  });

  test('60 stations of the first city, checked at most 180 days ago (SM-11)', async () => {
    // T1, T3 and T5 count already.
    await addStations(56, 'test-city', 'N1', 180, 'QA');
    await addStations(5, 'test-city', 'N1', 181, 'QB');
    await addStations(5, 'test-town', 'N1', 1, 'QC');
    expect(await find('SM-11', '59 of 60')).toMatchObject({ met: false });
    await addStations(1, 'test-city', null, 180, 'QD');
    expect(await find('SM-11', '60 of 60')).toMatchObject({ met: true });
    await change(['station', 'hide', 'QD1']);
    expect(await find('SM-11', '59 of 60')).toMatchObject({ met: false });
  });

  test('5 networks with 3 stations across both areas, never "not known" (SM-7)', async () => {
    for (const [index, name] of ['A1', 'A2', 'A3'].entries()) {
      await addStations(3, 'test-city', name, 1, `Q${index}X`);
    }
    await addStations(3, 'test-city', null, 1, 'QN');
    await addStations(2, 'test-city', 'A4', 1, 'QM');
    await addStations(3, 'test-town', 'A5', 1, 'QT');
    // N1 has T1, T3 and T9 in the two areas.
    expect(await find('SM-7', '4 of 5')).toMatchObject({ met: false });
    await addStations(1, 'test-highway', 'A4', 1, 'QH');
    expect(await find('SM-7', '5 of 5')).toMatchObject({ met: true });
  });

  test.each([
    'contact@evmarg.example',
    'a@example.com',
    'a@mail.example.org',
    'a@site.test',
    'A@SITE.INVALID',
  ])('%s is no real address (D11)', async (address) => {
    await change(['setting', 'contact-email', address]);
    expect(await find('AC-118', 'Contact')).toMatchObject({ met: false });
  });

  test('an outside source that is Shown is named', async () => {
    expect(await find('BR-22', 'f1')).toMatchObject({ met: false });
    await change(['source', 'hide', 'f1']);
    expect(await find('BR-22', 'No outside')).toMatchObject({ met: true });
  });
});

describe('two at once', () => {
  test('the same command again changes nothing', async () => {
    const add = ['network', 'add', 'Twice'];
    expect((await change(add)).code).toBe(0);
    expect((await change(add)).code).toBe(1);
    await change(['station', 'hide', 'T1']);
    const before = await everything();
    expect((await change(['station', 'hide', 'T1'])).out).toContain('Nothing was changed');
    expect(await everything()).toBe(before);
  });

  // Finding Q3 in .agency/reports/T12-r1-qa.md, and m1 in T12-r1-review.md.
  test('a maintainer who loses the right while the command waits is refused', async () => {
    let waiting: ReturnType<typeof change> | undefined;
    await inTransaction(owner, async (client) => {
      waiting = change(['station', 'hide', 'T1']);
      await vi.waitFor(
        async () => {
          const { rows } = await owner.query(
            "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
          );
          expect(rows).toHaveLength(1);
        },
        { timeout: 10_000 },
      );
      await client.query("UPDATE staff SET disabled_at = now() WHERE code = 'TEST-M1'");
    });
    expect(await waiting).toMatchObject({ code: 3, out: '' });
    expect(
      (await owner.query('SELECT 1 FROM station WHERE hidden_reason IS NOT NULL')).rows,
    ).toEqual([]);
    expect(await audit()).toMatchObject([{ staff: 1, id: 'T1', field: 'refused' }]);
  });

  test.each([
    ['geo apply', ['geo', 'apply', '--reason', 'QA'], geoFile(newState, newCity())],
    ['geo check', ['geo', 'check'], geoFile(newState, newCity())],
    ['places load', ['places', 'load', '--reason', 'QA'], placeHeader + place],
  ])('%s: the right is lost while it reads the file', async (_, args, text) => {
    const kept = async () => {
      const found = ['state', 'area', 'place'].map((t) => owner.query(`SELECT * FROM ${t}`));
      return JSON.stringify((await Promise.all(found)).map(({ rows }) => rows));
    };
    const before = await kept();
    const slow = (async function* () {
      yield Buffer.from(text.slice(0, 40));
      await owner.query("UPDATE staff SET is_maintainer = false WHERE code = 'TEST-M1'");
      yield Buffer.from(text.slice(40));
    })();
    expect(await evmarg(args, slow)).toMatchObject({ code: 3, out: '' });
    expect(await kept()).toBe(before);
    expect(await audit()).toHaveLength(args.includes('QA') ? 1 : 0);
  });

  test('a change that waits too long is refused, and changes nothing', async () => {
    const before = await everything();
    await inTransaction(owner, async () => {
      const { code, err } = await change(['station', 'hide', 'T1']);
      expect([code, err]).toEqual([1, expect.stringContaining('Another change')]);
    });
    expect(await everything()).toBe(before);
  }, 60_000);
});
