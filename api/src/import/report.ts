// The import report (AC-31): stored as JSON in import_run, printed as JSON or as text.
// It names no person. Reasons say which column is wrong and never repeat what the cell holds.
import type { Change } from '../domain/records.ts';
import { printable } from './text.ts';

export type Decision = 'duplicate' | 'separate';

export interface DecisionToSave {
  /** Station IDs. The first is the one whose row says so. */
  ids: [string, string];
  decision: Decision;
  before: Decision | null;
}

export interface Report {
  source: string;
  /** "trial" is the trial run, which saves nothing, not even this report. */
  kind: 'trial' | 'import';
  outcome: 'ready' | 'applied' | 'refused' | 'failed';
  /** Why nothing was applied, or would be. */
  refusals: string[];
  startedAt: string;
  finishedAt: string;
  fileSha256: string;
  counts: {
    rows: number;
    added: number;
    changed: number;
    removed: number;
    unchanged: number;
    rejected: number;
    /** Stations in a pair of possible duplicates that nobody has decided on. */
    possibleDuplicates: number;
  };
  added: { id: string; name: string; area: string }[];
  changed: { id: string; changes: Change[] }[];
  removed: { id: string; changes: Change[] }[];
  /** id is null when the row has no usable station ID. */
  rejected: { row: number; id: string | null; reasons: string[]; earlierVersionStays: boolean }[];
  possibleDuplicates: { ids: [string, string]; metres: number; sameNetwork: boolean }[];
  /** New stations that wait for the reviewer's decision (AC-78). */
  heldBack: string[];
  /** New stations that the reviewer marked as a duplicate. They are not added. */
  leftOutAsDuplicate: {
    id: string;
    of: string;
    /** The other one is not there either, so drivers see neither. Left out of the report when false. */
    nothingLeft?: true;
  }[];
  /** The reviewer's decisions that are new or different, about two stations that we hold afterwards. */
  decisions: DecisionToSave[];
  notesLeftOut: { id: string; reason: string }[];
  newNetworks: { spelling: string; ids: string[] }[];
  /** Saved as "Other" (BR-3). */
  otherConnectorTypes: { spelling: string; ids: string[] }[];
  blankPower: { id: string; connectors: string[] }[];
  /** Held, but not in the file. They stay as they are (AC-86). */
  missing: string[];
  notFilledIn: string[];
  /** Accepted, but a person should look. */
  remarks: { id: string; remark: string }[];
}

export function emptyReport(
  start: Pick<Report, 'source' | 'kind' | 'startedAt' | 'fileSha256'>,
): Report {
  return {
    source: start.source,
    kind: start.kind,
    outcome: 'ready',
    refusals: [],
    startedAt: start.startedAt,
    finishedAt: start.startedAt,
    fileSha256: start.fileSha256,
    counts: {
      rows: 0,
      added: 0,
      changed: 0,
      removed: 0,
      unchanged: 0,
      rejected: 0,
      possibleDuplicates: 0,
    },
    added: [],
    changed: [],
    removed: [],
    rejected: [],
    possibleDuplicates: [],
    heldBack: [],
    leftOutAsDuplicate: [],
    decisions: [],
    notesLeftOut: [],
    newNetworks: [],
    otherConnectorTypes: [],
    blankPower: [],
    missing: [],
    notFilledIn: [],
    remarks: [],
  };
}

const shown = (value: string | null): string =>
  value === null ? '(empty)' : `"${printable(value, 400)}"`;

const changeLines = ({ id, changes }: { id: string; changes: Change[] }): string[] => [
  id,
  ...changes.map(({ field, oldValue, newValue }) =>
    field === 'checkedBy'
      ? '    who collected or reviewed it'
      : `    ${field}: ${shown(oldValue)} -> ${shown(newValue)}`,
  ),
];

/** For the maintainer's screen. The plan code, if any, is the last line. */
export function reportText(report: Report, planCode: string | null = null): string {
  const { counts, kind, outcome } = report;
  const trial = kind === 'trial';
  const title = {
    ready: 'TRIAL RUN. Nothing was changed.',
    applied: 'IMPORT APPLIED.',
    refused: trial
      ? 'TRIAL RUN. This import would be refused. Nothing was changed.'
      : 'IMPORT REFUSED. Nothing was changed.',
    failed: 'IMPORT FAILED. Nothing was changed.',
  }[outcome];
  const lines = [title, ...report.refusals.map((reason) => `  ${reason}`), ''];
  lines.push(
    `Source: ${report.source}`,
    `Started: ${report.startedAt}`,
    `Finished: ${report.finishedAt}`,
    `Rows read: ${counts.rows}`,
    `Added: ${counts.added}`,
    `Changed: ${counts.changed}`,
    `Removed: ${counts.removed}`,
    `Not changed: ${counts.unchanged}`,
    `Rejected: ${counts.rejected}`,
    `Possible duplicates: ${counts.possibleDuplicates}`,
  );
  const section = (heading: string, items: string[]): void => {
    if (items.length === 0) return;
    lines.push('', `${heading}:`);
    // One by one: a function call cannot take a hundred thousand lines.
    for (const item of items) lines.push(`  ${item}`);
  };

  section(
    'Rejected. Correct these rows in the sheet',
    report.rejected.flatMap(({ row, id, reasons, earlierVersionStays }) => [
      `Row ${row}, ${id ?? 'no usable station ID'}${earlierVersionStays ? ' (the earlier version stays)' : ''}`,
      ...reasons.map((reason) => `    ${reason}`),
    ]),
  );
  section('Removed', report.removed.flatMap(changeLines));
  section(
    'Possible duplicates, within 50 m of each other',
    report.possibleDuplicates.map(({ ids, metres, sameNetwork }) => {
      const why = sameNetwork ? 'same network' : 'a network is not known';
      return `${ids.join(' and ')}: ${metres} m apart, ${why}`;
    }),
  );
  section(
    'Not added yet. The reviewer must fill in duplicate_of or separate_from',
    report.heldBack,
  );
  section(
    'Not added, because the reviewer marked them as duplicates',
    report.leftOutAsDuplicate.map(
      ({ id, of, nothingLeft }) =>
        `${id}, a duplicate of ${of}` +
        (nothingLeft ? '. PLEASE LOOK: drivers do not see that one either' : ''),
    ),
  );
  section(
    "The reviewer's decisions on possible duplicates",
    report.decisions.map(({ ids: [id, other], decision, before }) => {
      const says = {
        duplicate: `${id} is a duplicate of ${other}`,
        separate: `${id} and ${other}: separate stations`,
      }[decision];
      if (before === null) return says;
      return `${says} (until now: ${before === 'separate' ? 'separate stations' : 'duplicates'})`;
    }),
  );
  section(
    'Finding notes left out. The station itself is accepted',
    report.notesLeftOut.map(({ id, reason }) => `${id}: the note ${reason}`),
  );
  section(
    'Please look at these. They are accepted',
    report.remarks.map(({ id, remark }) => `${id}: ${remark}`),
  );
  const spelling = (item: { spelling: string; ids: string[] }): string =>
    `"${printable(item.spelling)}" in ${item.ids.join(', ')}`;
  section(
    'New network spellings. Each is a network of its own until you map it',
    report.newNetworks.map(spelling),
  );
  section('Connector types saved as "Other"', report.otherConnectorTypes.map(spelling));
  section(
    'Power left blank, so shown as not known',
    report.blankPower.map(({ id, connectors }) => `${id}: ${connectors.join(', ')}`),
  );
  section('Held, but missing from this file. They stay as they are', report.missing);
  section('Station IDs that are not filled in yet', report.notFilledIn);
  section(
    'Added',
    report.added.map(({ id, name, area }) => `${id}: ${printable(name, 150)} (${area})`),
  );
  section('Changed', report.changed.flatMap(changeLines));
  if (planCode !== null) lines.push('', `Plan code: ${planCode}`);
  return `${lines.join('\n')}\n`;
}
