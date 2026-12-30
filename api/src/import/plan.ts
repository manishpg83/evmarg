// Compares the file with what we hold and works out every change. It only reads, so the trial run and
// the import share it, and the import does exactly what the trial run said.
import type { Db } from '../db/pool.ts';
import { heldStations, type HeldStation } from '../db/records.ts';
import { loadStates } from '../db/states.ts';
import { isCovered } from '../domain/areas.ts';
import { distanceKm } from '../domain/distance.ts';
import { stationChanges, type Change, type StationRecord } from '../domain/records.ts';
import { networkKey } from '../domain/text.ts';
import { checkRow, typeKeys, type CheckedRow, type Known } from './check-row.ts';
import { nearPairs, pairKey, type Placed } from './duplicates.ts';
import { unreviewedChange } from './facts.ts';
import { sha256, type StationFile } from './read-csv.ts';
import { emptyReport, type Decision, type DecisionToSave, type Report } from './report.ts';
import { BadInput } from './text.ts';

export interface Save {
  record: StationRecord;
  held: HeldStation | undefined;
  /** A spelling that has no network yet. It gets one when the import is applied. */
  newNetwork: string | null;
}

export interface Plan {
  report: Report;
  saves: Save[];
  /** Fingerprint of the file, of the data it was compared with, and of the result. */
  code: string;
}

type Accepted = CheckedRow & { id: string; record: StationRecord };

async function readKnown(db: Db, sourceCode: string, today: string): Promise<Known> {
  const { rows: sources } = await db.query<{
    code: string;
    name: string;
    own: boolean;
    licenceName: string | null;
    supplies: string;
  }>(
    `SELECT code, name, kind = 'own' AS own, licence_name AS "licenceName", supplies
     FROM source WHERE code = $1`,
    [sourceCode],
  );
  const source = sources[0];
  if (!source) throw new BadInput('There is no source with that code.');
  if (source.supplies !== 'stations') throw new BadInput('That source holds no stations.');
  const { rows: types } = await db.query<{ code: string; label: string }>(
    'SELECT code, label FROM connector_type ORDER BY code',
  );
  const { rows: networks } = await db.query<{ spelling: string; slug: string }>(
    `SELECT a.spelling, n.slug FROM network_alias a JOIN network n ON n.id = a.network_id
     ORDER BY a.spelling`,
  );
  const { rows: staff } = await db.query<{ code: string; left: Date | null }>(
    'SELECT code, disabled_at AS "left" FROM staff ORDER BY code',
  );
  return {
    today,
    source,
    states: await loadStates(db),
    connectorTypes: new Map(types.flatMap((type) => typeKeys(type).map((key) => [key, type.code]))),
    networks: new Map(networks.map(({ spelling, slug }) => [spelling, slug])),
    staff: new Map(staff.map(({ code, left }) => [code, left])),
  };
}

/** The IDs whose duplicate_of leads back to themselves. Each ID is visited once. */
function onCircle(byId: Map<string, CheckedRow[]>): Set<string> {
  const circle = new Set<string>();
  const visited = new Set<string>();
  for (const start of byId.keys()) {
    const path: string[] = [];
    let next: string | null = start;
    while (next !== null && !visited.has(next)) {
      visited.add(next);
      path.push(next);
      next = byId.get(next)?.[0]?.duplicateOf ?? null;
    }
    const first = next === null ? -1 : path.indexOf(next);
    if (first >= 0) for (const id of path.slice(first)) circle.add(id);
  }
  return circle;
}

/**
 * The stations left out as a duplicate of one that is not there either, also through others that are
 * left out. Each is visited once. There is no circle, because those rows are rejected.
 */
function duplicatesOfNothing(
  leftOut: { id: string; of: string }[],
  isThere: (id: string) => boolean,
): Set<string> {
  const target = new Map(leftOut.map(({ id, of }) => [id, of]));
  const lost = new Map<string, boolean>();
  for (const { id } of leftOut) {
    const path: string[] = [];
    let end = id;
    while (target.has(end) && !lost.has(end)) {
      path.push(end);
      end = target.get(end)!;
    }
    const nothing = lost.get(end) ?? !isThere(end);
    for (const passed of path) lost.set(passed, nothing);
  }
  return new Set([...lost].flatMap(([id, nothing]) => (nothing ? [id] : [])));
}

/** Two rows with one ID, and decisions that name nothing or each other. */
function checkTogether(rows: CheckedRow[], held: Map<string, HeldStation>): void {
  const byId = new Map<string, CheckedRow[]>();
  for (const row of rows) {
    if (row.id === null) continue;
    const same = byId.get(row.id);
    if (same) same.push(row);
    else byId.set(row.id, [row]);
  }
  for (const same of byId.values()) {
    if (same.length === 1) continue;
    // Not all of them: each row gets this text, so the report would grow with their square.
    const more = same.length > 10 ? ` and ${same.length - 10} more` : '';
    const numbers =
      same
        .slice(0, 10)
        .map(({ row }) => row)
        .join(', ') + more;
    for (const row of same) row.problems.push(`station_id is used in several rows: ${numbers}`);
  }
  const markedBoth = new Set<string>();
  const told = new Set<string>();
  /** Once at most for an ID in several rows: they are rejected already, and the report stays short. */
  const markedTwice = (id: string, message: string): void => {
    const same = byId.get(id)!;
    if (same.length > 1 && told.has(id)) return;
    told.add(id);
    for (const row of same) row.problems.push(message);
  };
  const circle = onCircle(byId);
  const exists = (id: string): boolean => held.has(id) || byId.has(id);
  for (const row of rows) {
    if (row.duplicateOf !== null && !exists(row.duplicateOf)) {
      row.problems.push('duplicate_of names a station that is not in the file or in our list');
    }
    if (!row.separateFrom.every(exists)) {
      row.problems.push('separate_from names a station that is not in the file or in our list');
    }
    for (const other of row.id === null ? [] : row.separateFrom) {
      const key = `${row.id} ${other}`;
      if (markedBoth.has(key)) continue;
      if (!byId.get(other)?.some(({ duplicateOf }) => duplicateOf === row.id)) continue;
      markedBoth.add(key);
      const message = `${row.id} and ${other} are marked both as duplicates and as separate`;
      markedTwice(row.id!, message);
      markedTwice(other, message);
    }
    if (row.id !== null && circle.has(row.id) && circle.has(row.duplicateOf ?? '')) {
      row.problems.push('duplicate_of goes round in a circle, so no station would be left');
    }
  }
}

async function storedDecisions(db: Db, sourceCode: string): Promise<Map<string, Decision>> {
  const { rows } = await db.query<{ a: string; b: string; decision: Decision }>(
    `SELECT sa.public_id AS a, sb.public_id AS b, d.decision
     FROM duplicate_decision d
     JOIN station_record ra ON ra.id = d.record_a JOIN station sa ON sa.id = ra.station_id
     JOIN station_record rb ON rb.id = d.record_b JOIN station sb ON sb.id = rb.station_id
     JOIN source src ON src.id = ra.source_id AND src.code = $1`,
    [sourceCode],
  );
  return new Map(rows.map(({ a, b, decision }) => [pairKey(a, b), decision]));
}

/** The changes as the report shows them: with the new spelling, because it has no slug yet. */
function changesOf({ record, held, newNetwork }: Save & { held: HeldStation }): Change[] {
  if (newNetwork === null) return stationChanges(held, record);
  // No slug has a space, so this always counts as a change.
  return stationChanges(held, { ...record, network: `new: ${newNetwork}` });
}

function group(rows: Accepted[], spellings: (row: Accepted) => string[]) {
  const groups = new Map<string, { spelling: string; ids: string[] }>();
  for (const row of rows) {
    for (const spelling of new Set(spellings(row))) {
      const key = networkKey(spelling);
      const known = groups.get(key) ?? { spelling, ids: [] };
      if (!known.ids.includes(row.id)) known.ids.push(row.id);
      groups.set(key, known);
    }
  }
  return [...groups.values()];
}

/** Call it inside the transaction that applies the result, or inside one that only reads. */
export async function makePlan(
  db: Db,
  sourceCode: string,
  file: StationFile,
  today: string,
  start: Pick<Report, 'kind' | 'startedAt'>,
): Promise<Plan> {
  const known = await readKnown(db, sourceCode, today);
  const { own } = known.source;
  const heldList = await heldStations(db, sourceCode);
  const held = new Map(heldList.map((station) => [station.id, station]));
  const decided = await storedDecisions(db, sourceCode);
  const { rows: others } = await db.query<{ id: string }>(
    `SELECT s.public_id AS id FROM station s JOIN station_record r ON r.station_id = s.id
     JOIN source src ON src.id = r.source_id WHERE src.code <> $1 ORDER BY 1`,
    [sourceCode],
  );
  const usedElsewhere = new Set(others.map(({ id }) => id));

  const report = emptyReport({ ...start, source: sourceCode, fileSha256: file.sha256 });
  const rows = file.rows.map((row) => checkRow(row, known));
  for (const row of rows) {
    if (row.id !== null && usedElsewhere.has(row.id)) {
      row.problems.push('station_id is already used by another source');
    }
  }
  checkTogether(rows, held);
  if (own) {
    for (const row of rows) {
      const before = row.id === null ? undefined : held.get(row.id);
      if (!before || !row.record || row.problems.length > 0) continue;
      const { record, newNetwork } = row;
      const changes = changesOf({ record, held: before, newNetwork });
      const problem = unreviewedChange(before, record, changes);
      if (problem !== null) row.problems.push(problem);
    }
  }

  const accepted: Accepted[] = [];
  for (const row of rows) {
    if (row.problems.length > 0) {
      report.rejected.push({
        row: row.row,
        id: row.id,
        reasons: row.problems,
        earlierVersionStays: row.id !== null && held.has(row.id),
      });
    } else if (row.notFilledIn) report.notFilledIn.push(row.id!);
    else accepted.push(row as Accepted);
  }

  // The reviewer's decisions, from the file first and then from earlier imports (AC-78).
  const decisions: DecisionToSave[] = [];
  const decide = (id: string, other: string, decision: Decision): void => {
    const key = pairKey(id, other);
    const before = decided.get(key) ?? null;
    if (before === decision) return;
    decided.set(key, decision);
    decisions.push({ ids: [id, other], decision, before });
  };
  for (const { id, duplicateOf, separateFrom } of accepted) {
    for (const other of separateFrom) decide(id, other, 'separate');
    if (duplicateOf !== null) decide(id, duplicateOf, 'duplicate');
  }

  const networkOf = ({ record, newNetwork }: Accepted): string | null =>
    newNetwork === null ? record.network : `new: ${networkKey(newNetwork)}`;
  // Every station of this source as it would be after the import.
  const after = new Map<string, Placed & { removed: boolean }>(
    heldList.map(({ id, lat, lon, network, status }) => [
      id,
      { id, lat, lon, network, removed: status === 'removed' },
    ]),
  );
  for (const row of accepted) {
    const { id, lat, lon, status } = row.record;
    if (row.duplicateOf !== null && !held.has(id)) after.delete(id);
    else after.set(id, { id, lat, lon, network: networkOf(row), removed: status === 'removed' });
  }
  const heldBack = new Set<string>();
  for (const pair of nearPairs([...after.values()].filter(({ removed }) => !removed))) {
    if (decided.has(pairKey(...pair.ids))) continue;
    report.possibleDuplicates.push(pair);
    if (!own || !pair.sameNetwork) continue;
    for (const id of pair.ids) if (!held.has(id)) heldBack.add(id);
  }

  const saves: Save[] = [];
  const added = new Set<string>();
  const saved: Accepted[] = [];
  const statusOf = new Map(
    known.states.flatMap(({ areas }) => areas.map((area) => [area.slug, area] as const)),
  );
  for (const row of accepted) {
    const { id, record, newNetwork, duplicateOf } = row;
    const before = held.get(id);
    if (!before && duplicateOf !== null) {
      report.leftOutAsDuplicate.push({ id, of: duplicateOf });
      continue;
    }
    if (heldBack.has(id)) {
      report.heldBack.push(id);
      continue;
    }
    saved.push(row);
    const save = { record, held: before, newNetwork };
    const remark = (text: string): void => void report.remarks.push({ id, remark: text });
    row.remarks.forEach(remark);
    const area = statusOf.get(record.area)!;
    if (!before) {
      report.added.push({ id, name: record.name, area: area.name });
      added.add(id);
      saves.push(save);
    } else {
      const changes = changesOf({ ...save, held: before });
      if (changes.length === 0) report.counts.unchanged += 1;
      else {
        const removed = record.status === 'removed' && before.status !== 'removed';
        report[removed ? 'removed' : 'changed'].push({ id, changes });
        saves.push(save);
        const km = distanceKm(before, record);
        if (km > 0.5) {
          remark(`moved ${km.toFixed(1)} km. A station ID is never used for another station`);
        }
        if ((record.confirmedOn ?? '') < (before.confirmedOn ?? '')) {
          remark('has an earlier check date than the one we hold. Is this an old file?');
        }
      }
      if (before.hidden) remark('is hidden by a maintainer, and stays hidden');
      if (duplicateOf !== null && record.status !== 'removed') {
        remark(`is marked as a duplicate of ${duplicateOf}, but stays until its status is Removed`);
      }
    }
    if (record.status === 'removed') continue;
    if (record.access === 'private') remark('is private, so drivers do not see it');
    if (!isCovered(area)) remark(`is in ${area.name}, which is not yet covered, so not shown`);
  }

  const lost = duplicatesOfNothing(report.leftOutAsDuplicate, (id) => {
    const there = after.get(id);
    return there !== undefined && !there.removed && (held.has(id) || added.has(id));
  });
  for (const left of report.leftOutAsDuplicate) if (lost.has(left.id)) left.nothingLeft = true;

  for (const { id, noteLeftOut, blankPower } of saved) {
    if (noteLeftOut !== null) report.notesLeftOut.push({ id, reason: noteLeftOut });
    if (blankPower.length > 0) report.blankPower.push({ id, connectors: blankPower });
  }
  // A decision needs two records that we hold, or will hold.
  const kept = new Set([...held.keys(), ...saves.map(({ record }) => record.id)]);
  report.decisions = decisions.filter(({ ids }) => ids.every((id) => kept.has(id)));
  report.newNetworks = group(saved, ({ newNetwork }) => (newNetwork === null ? [] : [newNetwork]));
  report.otherConnectorTypes = group(saved, ({ otherTypes }) => otherTypes);
  const inFile = new Set(rows.filter((row) => !row.notFilledIn).map(({ id }) => id));
  report.missing = heldList.map(({ id }) => id).filter((id) => !inFile.has(id));
  Object.assign(report.counts, {
    rows: rows.length,
    added: report.added.length,
    changed: report.changed.length,
    removed: report.removed.length,
    rejected: report.rejected.length,
    possibleDuplicates: new Set(report.possibleDuplicates.flatMap(({ ids }) => ids)).size,
  });

  // BR-9. Stations already removed do not count as held: they would hide a large removal.
  const active = heldList.filter(({ status }) => status !== 'removed').length;
  const { removed } = report.counts;
  if (removed * 5 > active) {
    report.refusals.push(
      `It would remove ${removed} of the ${active} stations held from this source, ` +
        'which is more than 20% (BR-9). Check the status column of the file.',
    );
  }
  if (saved.length === 0 && report.leftOutAsDuplicate.length + report.heldBack.length === 0) {
    report.refusals.push('No row of the file can be used.');
  }
  if (report.refusals.length > 0) report.outcome = 'refused';

  const code = sha256(
    JSON.stringify([
      file.sha256,
      { ...known, today: null, connectorTypes: [...known.connectorTypes] },
      [...known.networks],
      [...known.staff],
      heldList,
      [...usedElsewhere],
      // Without the times. A new day can change which dates are accepted.
      { ...report, kind: null, startedAt: null, finishedAt: null },
      decisions,
    ]),
  ).slice(0, 16);
  return { report, saves, code };
}
