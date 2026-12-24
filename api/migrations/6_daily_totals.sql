-- Up Migration
SET LOCAL lock_timeout = '5s';

-- There is no column for an address, device, position or place, and there must never be one (AC-37).
CREATE TABLE daily_total (
  day date NOT NULL,
  metric text NOT NULL CHECK (metric IN (
    'search', 'search_no_results', 'search_several_networks',
    'area_opened', 'station_opened', 'directions_pressed', 'request_refused'
  )),
  -- An area slug, rest:<state slug>, outside, or all.
  bucket text NOT NULL CHECK (bucket ~ '^(rest:)?[a-z0-9]+(-[a-z0-9]+)*$'),
  count int NOT NULL CHECK (count > 0),
  PRIMARY KEY (day, metric, bucket)
);

-- Down Migration
SET LOCAL lock_timeout = '5s';

DROP TABLE daily_total;
