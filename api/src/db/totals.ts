import type { Db } from './pool.ts';

export interface Total {
  metric:
    | 'search'
    | 'search_no_results'
    | 'search_several_networks'
    | 'area_opened'
    | 'station_opened'
    | 'directions_pressed'
    | 'request_refused';
  /** An area slug, rest:<state slug>, outside, or all. */
  bucket: string;
}

/** Adds one to each total of the day. It holds nothing about the driver (AC-37). */
export async function addTotals(db: Db, day: string, totals: Total[]): Promise<void> {
  if (totals.length === 0) return;
  // Always in the same order, so that two requests at once cannot each wait for the other.
  await db.query(
    `INSERT INTO daily_total (day, metric, bucket, count)
     SELECT $1::date, metric, bucket, 1
       FROM unnest($2::text[], $3::text[]) AS t (metric, bucket) ORDER BY metric, bucket
     ON CONFLICT (day, metric, bucket) DO UPDATE SET count = daily_total.count + 1`,
    [day, totals.map(({ metric }) => metric), totals.map(({ bucket }) => bucket)],
  );
}
