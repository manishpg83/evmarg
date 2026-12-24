-- Up Migration
SET LOCAL lock_timeout = '5s';

CREATE TABLE place (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{1,60}$'),
  state_id int NOT NULL REFERENCES state,
  name text NOT NULL CHECK (name <> ''),
  -- District or state, to tell two places with one name apart.
  context text NOT NULL CHECK (context <> ''),
  -- Made by placeSearchText() in api/src/domain/text.ts, which explains the marks in it.
  search_text text NOT NULL CHECK (search_text LIKE '=%'),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  -- 1 is the largest.
  rank int NOT NULL CHECK (rank > 0)
);
CREATE INDEX place_state ON place (state_id);
CREATE INDEX place_search ON place USING gin (search_text gin_trgm_ops);

-- Down Migration
SET LOCAL lock_timeout = '5s';

DROP TABLE place;
