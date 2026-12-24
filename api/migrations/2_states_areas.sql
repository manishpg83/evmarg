-- Up Migration
SET LOCAL lock_timeout = '5s';

CREATE TABLE state (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 60),
  name text NOT NULL CHECK (name <> ''),
  -- GeoJSON Polygon or MultiPolygon. It only chooses a message (BR-19) and is never drawn.
  boundary jsonb NOT NULL CHECK (boundary ->> 'type' IN ('Polygon', 'MultiPolygon'))
);

CREATE TABLE area (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state_id int NOT NULL REFERENCES state,
  -- Unique in the whole country, because commands name an area by its slug alone. The three refused
  -- words have their own meaning in web addresses or in daily_total.bucket.
  slug text NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 60)
    CHECK (slug NOT IN ('rest', 'outside', 'all')),
  type text NOT NULL CHECK (type IN ('city', 'highway')),
  name text NOT NULL CHECK (name <> ''),
  boundary jsonb NOT NULL CHECK (boundary ->> 'type' IN ('Polygon', 'MultiPolygon')),
  road_line jsonb CHECK (road_line ->> 'type' IN ('LineString', 'MultiLineString')),
  ref_name text NOT NULL CHECK (ref_name <> ''),
  ref_lat double precision NOT NULL CHECK (ref_lat BETWEEN -90 AND 90),
  ref_lon double precision NOT NULL CHECK (ref_lon BETWEEN -180 AND 180),
  status text NOT NULL DEFAULT 'not_covered'
    CHECK (status IN ('verified', 'partly_covered', 'not_covered')),
  verified_on date,
  CONSTRAINT area_road_line_only_for_highway CHECK ((type = 'highway') = (road_line IS NOT NULL)),
  CONSTRAINT area_date_only_when_verified CHECK ((status = 'verified') = (verified_on IS NOT NULL))
);
CREATE INDEX area_state ON area (state_id);

CREATE TABLE coverage_check (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  area_id int NOT NULL REFERENCES area,
  checked_on date NOT NULL,
  sample_size int NOT NULL CHECK (sample_size > 0),
  found int NOT NULL CHECK (found >= 0),
  network_count int NOT NULL CHECK (network_count > 0),
  largest_network_share int NOT NULL CHECK (largest_network_share > 0),
  passed boolean NOT NULL,
  CONSTRAINT coverage_check_numbers_fit CHECK (
    found <= sample_size AND network_count <= sample_size AND largest_network_share <= sample_size
  )
);
COMMENT ON COLUMN coverage_check.largest_network_share IS
  'Number of sample stations from the network with the most, not a percentage (section 8.5)';
CREATE INDEX coverage_check_area ON coverage_check (area_id, checked_on DESC);

-- Down Migration
SET LOCAL lock_timeout = '5s';

DROP TABLE coverage_check;
DROP TABLE area;
DROP TABLE state;
