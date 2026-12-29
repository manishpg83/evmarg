import { expect, test } from 'vitest';
import {
  compareLeads,
  decideAll,
  flagLeads,
  gujarat,
  type Decision,
  type HeldLead,
  type Lead,
  type OwnStation,
} from './index.ts';
import { readFile, readReference } from './record.ts';
import { stateSays } from './region.ts';
import {
  ocmRecord,
  referenceData,
  sixRecords,
  testRegion,
  testState,
  type OcmRecord,
} from './testing.ts';

const names = readReference(Buffer.from(JSON.stringify(referenceData)));

const decideRecords = (records: OcmRecord[], region = testRegion): Decision[] => {
  const files = records.map((record) => readFile(record.ID, Buffer.from(JSON.stringify(record))));
  return decideAll({ files, names }, region);
};
const decideOne = (...of: Parameters<typeof ocmRecord>): Decision =>
  decideRecords([ocmRecord(...of)])[0]!;

function leadOf(decision: Decision): Lead {
  if (decision.result !== 'save') throw new Error(`Not saved: ${JSON.stringify(decision)}`);
  return decision.lead;
}
const leadsOf = (records: OcmRecord[]): Lead[] => decideRecords(records).map(leadOf);
const heldSix = (): HeldLead[] => leadsOf(sixRecords()).map((lead) => ({ lead, goneSince: null }));

const flagsOf = (
  leads: Lead[],
  stations: OwnStation[] = [],
  networks = new Map<string, string>(),
) => flagLeads(leads, { region: testRegion, stations, networks });

test('X1: the first save adds 6, and what is missing is not known (AC-128)', () => {
  const decisions = decideRecords(sixRecords());
  expect(compareLeads(decisions, []).added).toHaveLength(6);
  expect(leadOf(decisions[0]!)).toMatchObject({
    operatorId: null,
    operator: null,
    connectors: [{ typeId: null, title: null, code: null, powerKw: 160, quantity: null }],
  });
  expect(leadOf(decisions[1]!)).toEqual({
    ref: '2',
    title: 'Made-up place X-2',
    address: 'Plot 2, Test Road, Test Town, 000000',
    lat: 0.61,
    lon: 0,
    state: 'Test State',
    operatorId: 9001,
    operator: 'Made-up Network One',
    connectors: [{ typeId: 33, title: 'CCS (Type 2)', code: 'CCS2', powerKw: 60, quantity: 2 }],
    status: 'Operational',
    updatedOn: '2026-12-02',
  });
});

test('X2 and X3: the same export changes nothing, and a moved record gives old and new', () => {
  const again = compareLeads(decideRecords(sixRecords()), heldSix());
  expect(again).toMatchObject({ added: [], changed: [], marked: [], refusals: [] });
  expect(again.unchanged).toHaveLength(6);

  const moved = sixRecords();
  moved[1]!.AddressInfo.Latitude = 0.611;
  const { changed } = compareLeads(decideRecords(moved), heldSix());
  expect(changed).toMatchObject([
    { back: false, changes: [{ field: 'lat', oldValue: '0.61', newValue: '0.611' }] },
  ]);
});

test('X4 and X5: a missing record is marked, and more than 20% is refused', () => {
  const without = (...ids: number[]) =>
    decideRecords(sixRecords().filter(({ ID }) => !ids.includes(ID)));
  const one = compareLeads(without(2), heldSix());
  expect(one.marked).toMatchObject([{ lead: { ref: '2' }, reason: 'It is not in the export' }]);
  expect(one.refusals).toEqual([]);
  expect(compareLeads(without(2, 3), heldSix()).refusals).toEqual([
    '2 of 6 held records would be marked "No longer in the export". That is more than 20%, so nothing is saved.',
  ]);
  // Exactly 20% is allowed. A lead that already has the mark counts on neither side.
  const held = heldSix();
  held[4]!.goneSince = '2026-11-01';
  const fifth = compareLeads(without(2, 5), held);
  expect(fifth.refusals).toEqual([]);
  expect(fifth.stillMarked).toMatchObject([{ ref: '5' }]);
});

test('AC-124: a record that comes back loses its mark', () => {
  const held = heldSix();
  held[1]!.goneSince = '2026-11-01';
  const { changed } = compareLeads(decideRecords(sixRecords()), held);
  expect(changed).toMatchObject([{ lead: { ref: '2' }, changes: [], back: true }]);
});

test('X6: a record of another provider is left out, and counted when it is in the state', () => {
  const decisions = decideRecords([
    ...sixRecords(),
    ocmRecord(7, { DataProviderID: 2 }),
    ocmRecord(8, { DataProviderID: 2, place: { Longitude: 53 } }),
    ocmRecord(9, { DataProviderID: undefined, place: { StateOrProvince: 'Kerala' } }),
  ]);
  const result = compareLeads(decisions, heldSix());
  expect(result.leftOut).toEqual({ provider: 1, state: 0 });
  expect(result.added).toEqual([]);
});

test('X7: a record of the state with wrong coordinates is listed, and the held one stays', () => {
  const reason = 'has coordinates outside Test State: 0.61, 53';
  const place = { Longitude: 53 };
  expect(decideOne(2, { place })).toEqual({
    result: 'misplaced',
    ref: '2',
    title: 'Made-up place X-2',
    address: 'Plot 2, Test Road, Test Town, 000000',
    reasons: [reason],
  });
  const records = sixRecords();
  Object.assign(records[1]!.AddressInfo, place);
  const result = compareLeads(decideRecords(records), heldSix());
  expect(result).toMatchObject({ marked: [], changed: [], misplaced: [{ ref: '2', held: true }] });

  const reasonFor = (Latitude: unknown) => {
    const decision = decideOne(2, { place: { Latitude } });
    return 'reasons' in decision && [decision.result, ...decision.reasons];
  };
  expect(reasonFor(undefined)).toEqual(['misplaced', 'has no coordinates']);
  for (const wrong of ['0.61', 91, {}]) {
    expect(reasonFor(wrong)).toEqual(['misplaced', 'has coordinates that are not valid']);
  }
});

test('X8 and X9: an unclear state is flagged, and another state is left out and counted', () => {
  for (const StateOrProvince of [undefined, '', 'Test Town', 5]) {
    const lead = leadOf(decideOne(7, { place: { StateOrProvince } }));
    expect(flagsOf([lead]).get('7')!.stateToCheck).toBe(true);
    // Elsewhere, it is not ours to look at.
    expect(decideOne(7, { place: { StateOrProvince, Longitude: 53 } })).toMatchObject({
      result: 'left_out',
      why: 'place',
      counted: false,
    });
  }
  const plain = leadOf(decideOne(7, { place: { StateOrProvince: ' TEST state ' } }));
  expect(flagsOf([plain]).get('7')!.stateToCheck).toBe(false);

  const other = decideRecords([
    ...sixRecords(),
    ocmRecord(7, { place: { StateOrProvince: 'Maharashtra' } }),
  ]);
  expect(compareLeads(other, heldSix()).leftOut).toEqual({ provider: 0, state: 1 });
});

test('the names of states, and what counts as Gujarat until we hold its boundary', () => {
  const region = gujarat([]);
  expect(region.shape.kind).toBe('box');
  for (const name of ['Gujarat', ' gj ', 'GUJARAT']) expect(stateSays(region, name)).toBe('this');
  for (const name of ['Jammu & Kashmir', 'orissa', 'Daman and Diu', 'DELHI']) {
    expect(stateSays(region, name)).toBe('other');
  }
  for (const name of ['Ahmedabad', 'MH', '', null]) expect(stateSays(region, name)).toBe('unclear');

  const at = (Latitude: number, Longitude: number) =>
    decideRecords(
      [ocmRecord(1, { place: { Latitude, Longitude, StateOrProvince: 'GJ' } })],
      region,
    )[0]!.result;
  expect([at(20, 68), at(24.8, 74.6)]).toEqual(['save', 'save']);
  const outside = [at(19.999, 70), at(24.801, 70), at(22, 67.999), at(22, 74.601)];
  expect(new Set(outside)).toEqual(new Set(['misplaced']));

  const held = gujarat([{ slug: 'gujarat', boundary: testState }]);
  expect(held.shape).toEqual({ kind: 'boundary', boundary: testState });
});

test('X10: two records in one place are both saved and name each other (AC-127)', () => {
  const twin = (fields: object) => [
    ...sixRecords(),
    ocmRecord(7, { ...fields, place: { Title: 'Made-up place X-3', Latitude: 0.62 } }),
  ];
  const duplicatesOf = (records: OcmRecord[]) => {
    const flags = flagsOf(leadsOf(records));
    return ['3', '7'].map((ref) => flags.get(ref)!.likelyDuplicates);
  };
  expect(duplicatesOf(twin({}))).toEqual([['7'], ['3']]);
  expect(duplicatesOf(twin({ OperatorID: 1 }))).toEqual([['7'], ['3']]);
  expect(duplicatesOf(twin({ OperatorID: 9002 }))).toEqual([[], []]);
  const apart = twin({});
  apart[6]!.AddressInfo.Latitude = 0.6205;
  expect(duplicatesOf(apart)).toEqual([[], []]);
});

test('thousands of records in one place are all flagged, with at most 200 names each', () => {
  const one = leadOf(decideOne(1));
  const many = (count: number) =>
    flagsOf(Array.from({ length: count }, (_, index) => ({ ...one, ref: String(index + 1) })));
  const named = many(201);
  expect(named.get('201')!.likelyDuplicates).toEqual(
    Array.from({ length: 200 }, (_, index) => String(index + 1)),
  );
  expect([...named.values()].every(({ moreDuplicates }) => !moreDuplicates)).toBe(true);

  const crowd = many(3_000);
  expect(crowd.size).toBe(3_000);
  for (const { likelyDuplicates, moreDuplicates } of crowd.values()) {
    expect([likelyDuplicates.length, moreDuplicates]).toEqual([200, true]);
  }
});

test('X11: 200 m from our own station of the same network, 50 m when one is not known', () => {
  const lead = leadOf(decideOne(1, { place: { Latitude: 0 } }));
  const unknown = { ...lead, operatorId: null, operator: null };
  const networks = new Map([['made-up network one', 'n1']]);
  const found = (of: Lead, network: string | null, metres: number, aliases = networks) => {
    const station = { id: 'T1', lat: metres / 111_195, lon: 0, network };
    return flagsOf([of], [station], aliases).get(of.ref)!.ownStations.length === 1;
  };
  expect([found(lead, 'n1', 199), found(lead, 'n1', 201)]).toEqual([true, false]);
  expect([found(lead, 'n2', 0), found(lead, null, 49), found(lead, null, 51)]).toEqual([
    false,
    true,
    false,
  ]);
  expect([found(unknown, 'n1', 0), found(unknown, 'n1', 51)]).toEqual([true, false]);
  // A title that is not one of our spellings counts as a network that is not known.
  expect([found(lead, 'n2', 49, new Map()), found(lead, 'n1', 51, new Map())]).toEqual([
    true,
    false,
  ]);
});

test('names and codes of connectors, operators and statuses', () => {
  const lead = leadOf(
    decideOne(1, {
      OperatorID: 777,
      StatusTypeID: 0,
      DateLastStatusUpdate: 'soon',
      Connections: [33, 25, 1036, 2, 9003, 888, 0].map((ConnectionTypeID) => ({
        ConnectionTypeID,
        Quantity: 0,
      })),
    }),
  );
  expect(lead).toMatchObject({ operatorId: 777, operator: 'ID 777', status: null });
  expect(lead.updatedOn).toBeNull();
  expect(lead.connectors.map(({ code, title }) => [code, title])).toEqual([
    ['CCS2', 'CCS (Type 2)'],
    ['TYPE_2', 'Type 2 (Socket Only)'],
    ['TYPE_2', 'Type 2 (Tethered Connector)'],
    ['CHADEMO', 'CHAdeMO'],
    ['OTHER', 'Made-up plug'],
    ['OTHER', 'ID 888'],
    [null, null],
  ]);
  expect(lead.connectors.every(({ quantity }) => quantity === null)).toBe(true);
  expect(leadOf(decideOne(1, { OperatorID: 1 })).operator).toBeNull();
});

test('a record that is not valid is rejected with its reasons, and the held one stays', () => {
  const reasonsFor = (...of: Parameters<typeof ocmRecord>) => {
    const decision = decideOne(...of);
    return decision.result === 'rejected' ? decision.reasons : decision.result;
  };
  const powerReason = ['connector 1 power is not above 0 and at most 1,000 kW'];
  for (const PowerKW of [0, -1, 1000.1, 1_000_000, '60']) {
    expect(reasonsFor(1, { Connections: [{ PowerKW }] })).toEqual(powerReason);
  }
  expect(reasonsFor(1, { Connections: [{ PowerKW: 1000 }, {}] })).toBe('save');
  for (const Connections of [[], undefined, 'none']) {
    expect(reasonsFor(1, { Connections })).toEqual(['has no connector entry']);
  }
  expect(reasonsFor(1, { OperatorID: '9001' })).toEqual(['operator is not a valid ID']);
  expect(reasonsFor(1, { place: { Title: ' ' } })).toEqual(['title is missing']);
  expect(reasonsFor(1, { place: { Title: 'x'.repeat(301) } })).toEqual([
    'title is longer than 300 characters',
  ]);
  expect(reasonsFor(1, { place: { Title: 'x'.repeat(300) } })).toBe('save');
  expect(reasonsFor(1, { place: { AddressLine2: 'a\u202eb' } })).toEqual([
    'address has a hidden or damaged character',
  ]);

  const records = sixRecords();
  records[1]!.Connections = [];
  const files = records.map((record) => readFile(record.ID, Buffer.from(JSON.stringify(record))));
  files[2] = readFile(3, Buffer.from('{'));
  const result = compareLeads(decideAll({ files, names }, testRegion), heldSix());
  expect(result.marked).toEqual([]);
  expect(result.rejected).toMatchObject([
    { ref: '2', held: true },
    { ref: '3', title: null, address: null, held: true },
  ]);
});

test('more than 100 connector entries reject the record, with one reason', () => {
  const withEntries = (count: number, PowerKW: number) =>
    decideOne(1, { Connections: Array.from({ length: count }, () => ({ PowerKW })) });
  expect(withEntries(100, 60).result).toBe('save');
  expect(withEntries(101, -1)).toMatchObject({
    result: 'rejected',
    reasons: ['has more than 100 connector entries'],
  });
});

test('a quantity that is no count, or above 10,000, is not known', () => {
  const quantities = [1, 10_000, 10_001, 1e300, 0, -1, 1.5, '2', null];
  const Connections = quantities.map((Quantity) => ({ Quantity }));
  const { connectors } = leadOf(decideOne(1, { Connections }));
  const unknown = Array<null>(7).fill(null);
  expect(connectors.map(({ quantity }) => quantity)).toEqual([1, 10_000, ...unknown]);
});

test('the order of the rules: provider, coordinates, state, then the content', () => {
  const broken = { Connections: [] };
  const elsewhere = { Longitude: 53 };
  expect(decideOne(1, { ...broken, DataProviderID: 2, place: elsewhere }).result).toBe('left_out');
  expect(decideOne(1, { ...broken, place: elsewhere }).result).toBe('misplaced');
  const other = decideOne(1, { ...broken, place: { StateOrProvince: 'Goa' } });
  expect(other).toMatchObject({ result: 'left_out', why: 'state' });
});

test('a held record that no longer fits is marked, with the reason', () => {
  const reasonFor = (...of: Parameters<typeof ocmRecord>) => {
    const { marked } = compareLeads(
      decideRecords([...sixRecords().filter(({ ID }) => ID !== of[0]), ocmRecord(...of)]),
      heldSix(),
    );
    return marked.map(({ reason }) => reason);
  };
  expect(reasonFor(2, { DataProviderID: 2 })).toEqual([
    'Its provider is no longer Open Charge Map itself',
  ]);
  expect(reasonFor(2, { place: { StateOrProvince: 'Goa' } })).toEqual([
    'It now names another state',
  ]);
  expect(reasonFor(2, { place: { StateOrProvince: '', Longitude: 53 } })).toEqual([
    'Its coordinates are no longer in the state',
  ]);
});

test('an export without a record to save is refused (AC-129)', () => {
  const none = decideRecords([ocmRecord(1, { DataProviderID: 2 })]);
  expect(compareLeads(none, []).refusals).toEqual([
    'The export holds no record that can be saved.',
  ]);
});

test('email addresses and long numbers are taken out of every text, also in the lists', () => {
  const place = {
    Title: 'Shop\r\nCall 98765 43210 or a.person@example.com, Test Road',
    AddressLine1: 'Plot 12-13, ask +91-98765-43210',
    AddressLine2: 'mail b＠example.com',
    Town: '9876543210',
    StateOrProvince: 'c@example.com',
  };
  const lead = leadOf(decideOne(1, { place }));
  expect(lead).toMatchObject({
    title: 'Shop Call [removed] or [removed], Test Road',
    address: 'Plot 12-13, ask [removed], mail [removed], [removed], 000000',
    state: '[removed]',
  });
  const personal = /\d{5}|example/;
  const listed = [
    decideOne(1, { place: { ...place, StateOrProvince: 'Test State', Longitude: 53 } }),
    decideOne(1, { place, Connections: [] }),
    // A refused text is not repeated at all.
    decideOne(1, { place: { ...place, Title: 'Call 98765\u200b43210' } }),
  ];
  expect(listed.map(({ result }) => result)).toEqual(['misplaced', 'rejected', 'rejected']);
  for (const decision of [lead, ...listed]) {
    expect(JSON.stringify(decision).replaceAll('000000', '')).not.toMatch(personal);
  }
});

test.each([
  '+91 (98765) 43210',
  '(98765)43210',
  '(+91) 98765-43210',
  '+91 98765.43210',
  '98765 . 43210',
  '98.76.54.32.10',
  '98765_43210',
  '98765 - (43210)',
  '9\ufe0f\u20e38\ufe0f\u20e37\ufe0f\u20e36\ufe0f\u20e35\ufe0f\u20e343210',
  '(079) 2658.1234',
  '9876 380015',
  '26 381234',
  '98765 43210 / 98765 43211',
])('the phone number %j is taken out', (phone) => {
  const place = { Title: `Shop, call ${phone}`, AddressLine1: `Road ${phone}` };
  const { title, address } = leadOf(decideOne(1, { place }));
  for (const text of [title, address!.replace(', Test Town, 000000', '')]) {
    expect(text).toContain('[removed]');
    expect(text).not.toMatch(/\d/);
  }
});

test.each([
  'Plot 12 380015',
  'Plot No. 12 - 380015',
  'NH48 396521',
  'Sector-21 (382021)',
  'Plot 123/4567/8901',
  '101,102,103,104',
  'Plot 12, 380015',
  'Survey No. 612, 08:00 - 22:00',
])('the address %j stays', (AddressLine1) => {
  const { address } = leadOf(decideOne(1, { place: { AddressLine1 } }));
  expect(address).toBe(`${AddressLine1}, Test Town, 000000`);
});

test('a short number and a postcode are taken out when they may be a phone number', () => {
  for (const [AddressLine1, kept] of [
    ['Plot 9876 380015', 'Plot [removed]'],
    ['Plot 26 581234', 'Plot [removed]'],
    ['Plot 12 380015 98765', 'Plot [removed]'],
    ['Phone no 26 381234', 'Phone no [removed]'],
  ]) {
    const { address } = leadOf(decideOne(1, { place: { AddressLine1 } }));
    expect(address).toBe(`${kept}, Test Town, 000000`);
  }
});

test('an endless text does not hold up the sync', () => {
  const start = performance.now();
  for (const text of ['a', '1-', '@', '\u200d', ' .', '1.(', '(1']) {
    decideOne(1, { place: { Title: text.repeat(30_000), AddressLine1: text.repeat(990) } });
  }
  expect(performance.now() - start).toBeLessThan(5_000);
});
