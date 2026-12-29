// Compares the decisions with the leads we hold. It changes nothing.
import type { Change } from '../domain/records.ts';
import type { Decision, Lead, LeadConnector } from './rules.ts';

export interface HeldLead {
  lead: Lead;
  /** The mark "No longer in the export" with its date. */
  goneSince: string | null;
}

type Listed = Extract<Decision, { result: 'rejected' | 'misplaced' }> & {
  /** We hold an earlier version. It stays exactly as it is. */
  held: boolean;
};

export interface Comparison {
  added: Lead[];
  /** back: it had a mark, which must be removed. Then changes can be empty. */
  changed: { lead: Lead; changes: Change[]; back: boolean }[];
  unchanged: Lead[];
  /** Held leads that get the mark now. */
  marked: { lead: Lead; reason: string }[];
  /** Held leads that keep the mark they have. */
  stillMarked: Lead[];
  rejected: Listed[];
  misplaced: Listed[];
  /** Records that would otherwise be in Gujarat (AC-122), and those that name another state. */
  leftOut: { provider: number; state: number };
  /** Why nothing may be saved. Empty when it may. */
  refusals: string[];
}

const connectorText = ({ typeId, title, code, powerKw, quantity }: LeadConnector): string => {
  const type = typeId === null ? 'Not known' : `${title} (ID ${typeId}, ${code})`;
  return `${type}, ${powerKw ?? 'not known'} kW, quantity ${quantity ?? 'not known'}`;
};

const plainFields = [
  'title',
  'address',
  'lat',
  'lon',
  'state',
  'operatorId',
  'operator',
  'status',
  'updatedOn',
] as const satisfies (keyof Lead)[];

const asText = (value: string | number | null): string | null =>
  value === null ? null : String(value);

/** Every field that differs. Empty when the two are the same. */
export function leadChanges(held: Lead, next: Lead): Change[] {
  const changes: Change[] = plainFields
    .filter((field) => held[field] !== next[field])
    .map((field) => ({ field, oldValue: asText(held[field]), newValue: asText(next[field]) }));
  const [oldValue, newValue] = [held, next].map((lead) =>
    lead.connectors.map(connectorText).join('; '),
  ) as [string, string];
  if (oldValue !== newValue) changes.push({ field: 'connectors', oldValue, newValue });
  return changes;
}

const whyMarked = {
  provider: 'Its provider is no longer Open Charge Map itself',
  state: 'It now names another state',
  place: 'Its coordinates are no longer in the state',
} as const;

export function compareLeads(decisions: Decision[], held: HeldLead[]): Comparison {
  const heldByRef = new Map(held.map((one) => [one.lead.ref, one]));
  const result: Comparison = {
    added: [],
    changed: [],
    unchanged: [],
    marked: [],
    stillMarked: [],
    rejected: [],
    misplaced: [],
    leftOut: { provider: 0, state: 0 },
    refusals: [],
  };
  const mark = ({ lead, goneSince }: HeldLead, reason: string): void => {
    if (goneSince === null) result.marked.push({ lead, reason });
    else result.stillMarked.push(lead);
  };
  const inExport = new Set<string>();
  for (const decision of decisions) {
    inExport.add(decision.ref);
    const earlier = heldByRef.get(decision.ref);
    switch (decision.result) {
      case 'save': {
        const { lead } = decision;
        if (!earlier) {
          result.added.push(lead);
          break;
        }
        const changes = leadChanges(earlier.lead, lead);
        const back = earlier.goneSince !== null;
        if (back || changes.length > 0) result.changed.push({ lead, changes, back });
        else result.unchanged.push(lead);
        break;
      }
      case 'left_out':
        if (decision.counted && decision.why !== 'place') result.leftOut[decision.why] += 1;
        if (earlier) mark(earlier, whyMarked[decision.why]);
        break;
      default:
        result[decision.result].push({ ...decision, held: earlier !== undefined });
    }
  }
  for (const one of held) {
    if (!inExport.has(one.lead.ref)) mark(one, 'It is not in the export');
  }

  if (!decisions.some((decision) => decision.result === 'save')) {
    result.refusals.push('The export holds no record that can be saved.');
  }
  const unmarked = held.filter(({ goneSince }) => goneSince === null).length;
  // Whole numbers, so that exactly 20% is never more than 20% by rounding.
  if (result.marked.length * 5 > unmarked) {
    result.refusals.push(
      `${result.marked.length} of ${unmarked} held records would be marked "No longer in the ` +
        'export". That is more than 20%, so nothing is saved.',
    );
  }
  return result;
}
