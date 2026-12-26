// The trial run and the import. The commands in index.ts and the tests call these.
import type { Pool, PoolClient } from 'pg';
import { networkForSpelling, writeAudit, type By } from '../db/changes.ts';
import { inTransaction } from '../db/pool.ts';
import { saveStation } from '../db/records.ts';
import { dateInIndia } from '../domain/dates.ts';
import { DataProblem } from '../domain/problems.ts';
import { makePlan, type Plan } from './plan.ts';
import { readStationFile, sha256 } from './read-csv.ts';
import { emptyReport, type DecisionToSave, type Report } from './report.ts';
import { BadFile, BadInput } from './text.ts';

export interface ImportInput {
  /** Source code, such as "own". */
  source: string;
  /** The file as it was downloaded. */
  bytes: Uint8Array;
  today?: string;
}

/** A rule stopped the import. Nothing was changed, and the refusal is in the log. */
export class ImportRefused extends DataProblem {
  readonly report: Report;

  constructor(report: Report) {
    super(report.refusals.join(' '));
    this.report = report;
  }
}

/**
 * The trial run (AC-71). It saves nothing at all: the database itself refuses to write in this
 * transaction. planCode is null when the import would be refused.
 */
export async function checkImport(
  pool: Pool,
  { source, bytes, today = dateInIndia() }: ImportInput,
): Promise<{ report: Report; planCode: string | null }> {
  const startedAt = new Date().toISOString();
  const file = readStationFile(bytes);
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { report, code } = await makePlan(client, source, file, today, {
      kind: 'trial',
      startedAt,
    });
    report.finishedAt = new Date().toISOString();
    return { report, planCode: report.outcome === 'ready' ? code : null };
  } finally {
    await client.query('ROLLBACK').catch((failure: Error) => {
      broken = failure;
    });
    client.release(broken);
  }
}

async function saveDecisions(
  client: PoolClient,
  by: By,
  source: string,
  decisions: DecisionToSave[],
): Promise<void> {
  for (const { ids, decision, before } of decisions) {
    await client.query(
      `INSERT INTO duplicate_decision (record_a, record_b, decision)
       SELECT min(r.id), max(r.id), $3
         FROM station_record r JOIN station s ON s.id = r.station_id
         JOIN source src ON src.id = r.source_id
         WHERE src.code = $1 AND s.public_id = ANY ($2)
       ON CONFLICT (record_a, record_b) DO UPDATE SET decision = excluded.decision`,
      [source, ids, decision],
    );
    const [id, other] = ids;
    await writeAudit(client, by, 'station', id, [
      { field: `duplicate decision with ${other}`, oldValue: before, newValue: decision },
    ]);
  }
}

async function savePlan(
  client: PoolClient,
  by: By,
  source: string,
  { saves, report }: Plan,
  today: string,
): Promise<void> {
  for (const { record, held, newNetwork } of saves) {
    const network =
      newNetwork === null
        ? record.network
        : (await networkForSpelling(client, by, newNetwork)).slug;
    await saveStation(client, by, source, { ...record, network }, held, today);
  }
  await saveDecisions(client, by, source, report.decisions);
}

/** Returns the number of the run, or null when there is no such source. */
async function saveRun(client: PoolClient, report: Report): Promise<number | null> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO import_run (source_id, file_sha256, started_at, finished_at, outcome, report)
     SELECT id, $2, $3, $4, $5, $6 FROM source WHERE code = $1 RETURNING id`,
    [
      report.source,
      report.fileSha256,
      report.startedAt,
      report.finishedAt,
      report.outcome,
      JSON.stringify(report),
    ],
  );
  return rows[0]?.id ?? null;
}

/**
 * Applies the file when the plan code is still the one that the trial run gave. All of it is saved,
 * or nothing. A refused or failed import is written to import_run and the audit log afterwards, in a
 * transaction of its own.
 */
export async function applyImport(
  pool: Pool,
  by: By,
  { source, bytes, planCode, today = dateInIndia() }: ImportInput & { planCode: string },
): Promise<Report> {
  const startedAt = new Date().toISOString();
  let started = false;
  let report = emptyReport({ source, kind: 'import', startedAt, fileSha256: sha256(bytes) });
  try {
    const file = readStationFile(bytes);
    return await inTransaction(pool, async (client) => {
      started = true;
      const plan = await makePlan(client, source, file, today, { kind: 'import', startedAt });
      report = plan.report;
      if (report.outcome === 'ready' && plan.code !== planCode.trim().toLowerCase()) {
        report.outcome = 'refused';
        report.refusals.push(
          'The plan code does not fit. The file or our data changed since the trial run, or this ' +
            'file was already applied. Do the trial run again and read its report.',
        );
      }
      if (report.outcome === 'refused') throw new ImportRefused(report);
      await savePlan(client, by, source, plan, today);
      // A copy, because the commit can still fail and then the outcome is another one.
      const done: Report = { ...report, outcome: 'applied', finishedAt: new Date().toISOString() };
      const run = await saveRun(client, done);
      await writeAudit(client, by, 'import', source, [
        { field: 'applied', oldValue: null, newValue: `import run ${run}` },
      ]);
      return done;
    });
  } catch (error) {
    // Another change was still running, or the database did not answer: there was no import.
    if (!started && !(error instanceof BadFile)) throw error;
    if (error instanceof BadInput && !(error instanceof BadFile)) throw error;
    if (!(error instanceof ImportRefused)) {
      // The message of the error can hold a staff code or words from the file, so it is not kept.
      const reason =
        error instanceof BadFile
          ? 'The file could not be read as a station list.'
          : 'A station or the report could not be saved.';
      report = { ...report, outcome: 'failed', refusals: [reason] };
    }
    report.finishedAt = new Date().toISOString();
    try {
      await inTransaction(pool, async (client) => {
        const run = await saveRun(client, report);
        if (run === null) return;
        await writeAudit(client, by, 'import', source, [
          { field: report.outcome, oldValue: null, newValue: `import run ${run}` },
        ]);
      });
    } catch {
      console.error('This could not be written to the import history.');
    }
    throw error;
  }
}
