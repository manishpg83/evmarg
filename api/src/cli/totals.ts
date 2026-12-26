// evmarg totals: the daily totals and the success measures made from them (AC-36, AC-66, AC-91).
import type { Command } from 'commander';
import type { PoolClient } from 'pg';
import { CommandError } from '../command.ts';
import type { Total } from '../db/totals.ts';
import { date, reads, runRead, type ReadOptions } from './shared.ts';

const metrics = {
  search: 'Searches',
  search_no_results: 'Searches without results',
  search_several_networks: 'Searches with 2 or more networks',
  area_opened: 'Areas opened',
  station_opened: 'Station pages opened',
  directions_pressed: 'Directions pressed',
  request_refused: 'Requests refused, too many',
} satisfies Record<Total['metric'], string>;

interface Measure {
  id: 'SM-2' | 'SM-3' | 'SM-6';
  what: string;
  count: number;
  of: number;
  /** Rounded down to one decimal place. Null when there is nothing to divide by. */
  percent: number | null;
  target: number;
  met: boolean | null;
}

function measure(id: Measure['id'], what: string, count: number, of: number, target: number) {
  const percent = of === 0 ? null : Math.floor((count * 1000) / of) / 10;
  const met = of === 0 ? null : count * 100 >= of * target;
  return { id, what, count, of, percent, target, met } satisfies Measure;
}

export async function readTotals(client: PoolClient, from: string, to: string) {
  const { rows } = await client.query<Total & { count: number; verified: boolean }>(
    `SELECT t.metric, t.bucket, sum(t.count)::int AS count,
       coalesce(bool_or(a.status = 'verified'), false) AS verified
     FROM daily_total t LEFT JOIN area a ON a.slug = t.bucket
     WHERE t.day BETWEEN $1 AND $2
     GROUP BY t.metric, t.bucket ORDER BY t.metric, t.bucket`,
    [from, to],
  );
  const sum = (metric: Total['metric'], onlyVerified = false): number =>
    rows
      .filter((row) => row.metric === metric && (row.verified || !onlyVerified))
      .reduce((total, { count }) => total + count, 0);
  const searches = sum('search');
  const inVerified = sum('search', true);
  return {
    from,
    to,
    totals: rows.map(({ metric, bucket, count }) => ({ metric, bucket, count })),
    measures: [
      measure(
        'SM-6',
        'searches with results that show 2 or more networks',
        sum('search_several_networks'),
        searches - sum('search_no_results'),
        50,
      ),
      measure(
        'SM-2',
        'searches from inside an area that is Verified now, with results',
        inVerified - sum('search_no_results', true),
        inVerified,
        70,
      ),
      measure(
        'SM-3',
        'Directions pressed, for each search or opened area',
        sum('directions_pressed'),
        searches + sum('area_opened'),
        20,
      ),
    ],
  };
}

function totalLines(result: Awaited<ReturnType<typeof readTotals>>): string[] {
  const { from, to, totals, measures } = result;
  const lines = [`Totals from ${from} to ${to}, both days included.`];
  for (const [metric, name] of Object.entries(metrics)) {
    const found = totals.filter((total) => total.metric === metric);
    const sum = found.reduce((total, { count }) => total + count, 0);
    lines.push('', `${name}: ${sum}`);
    for (const { bucket, count } of found) {
      if (bucket !== 'all') lines.push(`  ${bucket}: ${count}`);
    }
  }
  lines.push('', 'Success measures:');
  for (const { id, what, count, of, percent, target } of measures) {
    const share = percent === null ? 'nothing to count yet' : `${percent}% (${count} of ${of})`;
    lines.push(`  ${id}, ${what}: ${share}. Target ${target}%`);
  }
  return lines;
}

export function addTotalsCommand(program: Command): void {
  reads(program.command('totals').description('Daily totals and success measures of a period'))
    .requiredOption('--from <date>', 'first day', date)
    .requiredOption('--to <date>', 'last day', date)
    .action(async ({ from, to, ...options }: ReadOptions & { from: string; to: string }) => {
      if (from > to) throw new CommandError('badInput', 'The first day is after the last day.');
      await runRead('totals', options, (client) => readTotals(client, from, to), totalLines);
    });
}
