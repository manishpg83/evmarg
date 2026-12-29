// A small made-up export on a local server, for the tests. Every record in it is invented.
import { createHash } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Boundary } from '../domain/areas.ts';
import type { Settings } from './fetch.ts';
import type { Region } from './region.ts';

/** Test State from section 11 of the requirements takes the place of Gujarat. */
export const testState: Boundary = {
  type: 'Polygon',
  coordinates: [
    [
      [-1, -1],
      [2, -1],
      [2, 2],
      [-1, 2],
      [-1, -1],
    ],
  ],
};
export const testRegion: Region = {
  names: ['Test State'],
  shape: { kind: 'boundary', boundary: testState },
};

export interface OcmRecord {
  ID: number;
  AddressInfo: Record<string, unknown>;
  Connections: unknown;
  [field: string]: unknown;
}

/** X-1 to X-6 of section 11 have the IDs 1 to 6. */
export function ocmRecord(
  id: number,
  { place = {}, ...fields }: { place?: Record<string, unknown>; [field: string]: unknown } = {},
): OcmRecord {
  return {
    ID: id,
    DataProviderID: 1,
    OperatorID: 9001,
    StatusTypeID: 50,
    DateLastStatusUpdate: '2026-12-01T20:00:00Z',
    Connections: [{ ID: id * 10, ConnectionTypeID: 33, PowerKW: 60, Quantity: 2 }],
    ...fields,
    AddressInfo: {
      Title: `Made-up place X-${id}`,
      AddressLine1: `Plot ${id}, Test Road`,
      Town: 'Test Town',
      Postcode: '000000',
      StateOrProvince: 'Test State',
      Latitude: Number((0.59 + id / 100).toFixed(4)),
      Longitude: 0,
      ...place,
    },
  };
}

export const sixRecords = (): OcmRecord[] => [
  ocmRecord(1, { OperatorID: undefined, Connections: [{ PowerKW: 160 }] }),
  ...[2, 3, 4, 5, 6].map((id) => ocmRecord(id)),
];

export const referenceData = {
  DataProviders: [
    { ID: 2, License: 'Other terms' },
    { ID: 1, License: 'Creative Commons Attribution 4.0 International (CC BY 4.0)' },
  ],
  Operators: [
    { ID: 1, Title: '(Unknown Operator)' },
    { ID: 9001, Title: 'Made-up Network One' },
    { ID: 9002, Title: 'Made-up Network Two' },
  ],
  ConnectionTypes: [
    { ID: 0, Title: 'Unknown' },
    { ID: 2, Title: 'CHAdeMO' },
    { ID: 25, Title: 'Type 2 (Socket Only)' },
    { ID: 33, Title: 'CCS (Type 2)' },
    { ID: 1036, Title: 'Type 2 (Tethered Connector) ' },
    { ID: 9003, Title: 'Made-up plug' },
  ],
  StatusTypes: [
    { ID: 0, Title: 'Unknown' },
    { ID: 50, Title: 'Operational' },
  ],
};

const hash = (kind: string, content: Uint8Array): string =>
  createHash('sha1').update(`${kind} ${content.length}\0`).update(content).digest('hex');

interface Entry {
  path: string;
  mode: string;
  type: string;
  sha: string;
}

export interface MadeUpExport {
  commit: string;
  /** Answers by address, without the server. A test can change or delete one. */
  answers: Map<string, Buffer>;
  /** The list of data/IN as GitHub gives it. */
  indiaList: string;
}

const repository = '/openchargemap/ocm-export';

/** What GitHub would answer for an export with these files in data/IN. */
export function makeExport(
  india: Record<string, string> | [name: string, text: string][],
  { reference = JSON.stringify(referenceData), commit = 'c'.repeat(40) } = {},
): MadeUpExport {
  const answers = new Map<string, Buffer>();
  const addFile = (folder: string, path: string, text: string): Entry => {
    const content = Buffer.from(text);
    answers.set(`${repository}/${commit}/${folder}/${path}`, content);
    return { path, mode: '100644', type: 'blob', sha: hash('blob', content) };
  };
  const addFolder = (path: string, entries: Entry[]): Entry => {
    const lines = entries.flatMap((entry) => [
      Buffer.from(`${entry.mode.replace(/^0/, '')} ${entry.path}\0`),
      Buffer.from(entry.sha, 'hex'),
    ]);
    const sha = hash('tree', Buffer.concat(lines));
    const list = JSON.stringify({ sha, tree: entries, truncated: false });
    answers.set(`/repos${repository}/git/trees/${sha}`, Buffer.from(list));
    return { path, mode: '040000', type: 'tree', sha };
  };
  const files = (Array.isArray(india) ? india : Object.entries(india)).map(([name, text]) =>
    addFile('data/IN', name, text),
  );
  const folder = addFolder('IN', files);
  const data = addFolder('data', [folder, addFile('data', 'referencedata.json', reference)]);
  const root = addFolder('', [data]);
  const version = Buffer.from(
    JSON.stringify([
      {
        sha: commit,
        commit: { committer: { date: '2026-12-20T06:00:00Z' }, tree: { sha: root.sha } },
      },
    ]),
  );
  for (const name of ['main', commit]) {
    answers.set(`/repos${repository}/commits?sha=${name}&per_page=1`, version);
  }
  return { commit, answers, indiaList: `/repos${repository}/git/trees/${folder.sha}` };
}

export const filesOf = (records: OcmRecord[]): Record<string, string> =>
  Object.fromEntries(records.map((record) => [`OCM-${record.ID}.json`, JSON.stringify(record)]));

export interface TestServer {
  /** For fetchExport. */
  settings: Partial<Settings>;
  /** The address of every request, in order. */
  asked: string[];
  close: () => Promise<void>;
}

/**
 * Serves the export. special may answer a request itself and then returns true. The waits between
 * tries are short.
 */
export async function serveExport(
  { answers }: Pick<MadeUpExport, 'answers'>,
  special: (...of: Parameters<RequestListener>) => boolean = () => false,
): Promise<TestServer> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url!);
    if (special(request, response)) return;
    const answer = answers.get(request.url!);
    response.writeHead(answer ? 200 : 404).end(answer);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    settings: { api: address, raw: address, firstWaitMs: 1 },
    asked,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
