// QA tests of T12: the maintainer commands. They work with the rights of the server's own database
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
async function evmarg(args: string[], input: string | Uint8Array = '') {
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
  const bytes = Buffer.from(input);
  Object.defineProperty(process, 'stdin', {
    configurable: true,
    value: Readable.from(bytes.length > 0 ? [bytes] : []),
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

/** Each changing command, and what it changes. */
const changing: [name: string, args: string[], input?: string][] = [
  ['station hide', ['station', 'hide', 'T1']],
  ['station recheck', ['station', 'recheck', 'T1']],
  ['area record-check', ['area', 'record-check', 'test-town', ...numbers(50, 35, 5, 15)]],
  ['area set-status', ['area', 'set-status', 'test-town', 'partly-covered']],
  ['area set-status, off', ['area', 'set-status', 'test-city', 'not-covered']],
  ['geo apply', ['geo', 'apply'], geoFile(newState, newCity())],
  ['network add', ['network', 'add', 'Brand new']],
  ['network rename', ['network', 'rename', 'n1', 'Brand new']],
  ['network alias', ['network', 'alias', 'n1', 'N3']],
  ['network contact', ['network', 'contact', 'n3', 'phone', '1800 000 0003', ...seen]],
  ['network contact --remove', ['network', 'contact', 'n1', 'phone', '--remove']],
  ['source add', ['source', 'add', 'f9', '--name', 'F9', '--kind', 'hub', '--credit', 'F9']],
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

  // Open, minor: finding Q1 in .agency/reports/T12-r1-qa.md.
  test.fails.each([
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
    expect(code).toBe(2);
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

  // Open, minor: finding Q2 in .agency/reports/T12-r1-qa.md.
  test.fails('geo: a reference point far outside its area is refused (BR-19)', async () => {
    // Latitude and longitude the wrong way round, the usual mistake.
    const city = newCity({ ref_lat: 0, ref_lon: 5.1 });
    expect((await change(['geo', 'apply'], geoFile(newState, city))).code).not.toBe(0);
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
    await load('own', {});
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

  /** Copies of T1, with the network, the age and the area given. */
  const add = (count: number, slug: string, network: string | null, days: number, prefix: string) =>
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
    await add(56, 'test-city', 'N1', 180, 'QA');
    await add(5, 'test-city', 'N1', 181, 'QB');
    await add(5, 'test-town', 'N1', 1, 'QC');
    expect(await find('SM-11', '59 of 60')).toMatchObject({ met: false });
    await add(1, 'test-city', null, 180, 'QD');
    expect(await find('SM-11', '60 of 60')).toMatchObject({ met: true });
    await change(['station', 'hide', 'QD1']);
    expect(await find('SM-11', '59 of 60')).toMatchObject({ met: false });
  });

  test('5 networks with 3 stations across both areas, never "not known" (SM-7)', async () => {
    for (const [index, name] of ['A1', 'A2', 'A3'].entries()) {
      await add(3, 'test-city', name, 1, `Q${index}X`);
    }
    await add(3, 'test-city', null, 1, 'QN');
    await add(2, 'test-city', 'A4', 1, 'QM');
    await add(3, 'test-town', 'A5', 1, 'QT');
    // N1 has T1, T3 and T9 in the two areas.
    expect(await find('SM-7', '4 of 5')).toMatchObject({ met: false });
    await add(1, 'test-highway', 'A4', 1, 'QH');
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

  // Open, minor: finding Q3 in .agency/reports/T12-r1-qa.md.
  test.fails('a maintainer who loses the right while the command waits is refused', async () => {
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
    expect((await waiting)!.code).toBe(3);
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
