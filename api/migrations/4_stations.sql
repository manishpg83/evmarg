-- Up Migration
SET LOCAL lock_timeout = '5s';

CREATE TABLE station (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Capitals only, so that GJ0001 and gj0001 cannot be two stations.
  public_id text NOT NULL UNIQUE CHECK (public_id ~ '^[A-Z0-9-]{1,20}$'),
  area_id int NOT NULL REFERENCES area,
  -- False when a boundary changed and no area holds the station any more. It is then not visible
  -- (BR-5), and area_id is the area it was in last. reassignStations() and saveStation() keep this
  -- right.
  in_area boolean NOT NULL DEFAULT true,
  hidden_at timestamptz,
  hidden_reason text,
  recheck_requested_on date,
  recheck_reason text,
  CONSTRAINT station_hidden_has_reason CHECK ((hidden_at IS NULL) = (hidden_reason IS NULL)),
  CONSTRAINT station_recheck_has_reason
    CHECK ((recheck_requested_on IS NULL) = (recheck_reason IS NULL))
);
CREATE INDEX station_area ON station (area_id);

-- What one source says about one station.
CREATE TABLE station_record (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  station_id int NOT NULL REFERENCES station,
  source_id int NOT NULL REFERENCES source,
  source_ref text NOT NULL CHECK (source_ref <> ''),
  name text NOT NULL CHECK (name <> ''),
  address text CHECK (address <> ''),
  pin_code text CHECK (pin_code ~ '^[0-9]{6}$'),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  road_name text CHECK (road_name <> ''),
  direction text CHECK (direction IN ('towards', 'both', 'unknown')),
  towards text CHECK (towards <> ''),
  -- Null means "Network not known" (AC-52).
  network_id int REFERENCES network,
  network_as_supplied text,
  operator text CHECK (operator <> ''),
  charging_points int CHECK (charging_points > 0),
  status text NOT NULL CHECK (status IN ('operational', 'out_of_service', 'unknown', 'removed')),
  access text CHECK (access IN ('open', 'customers_only', 'paid_entry', 'private')),
  opening_hours text CHECK (opening_hours <> ''),
  price_text text CHECK (price_text <> ''),
  price_seen_on date,
  network_station_ref text CHECK (network_station_ref <> ''),
  -- Only when a sign or the source says so. It then wins over the connectors (BR-15).
  vehicles_served text CHECK (vehicles_served IN ('car', 'light_only')),
  finding_note text CHECK (finding_note <> '' AND char_length(finding_note) <= 120),
  licence text CHECK (licence <> ''),
  confirmed_on date,
  -- At launch a station has one record. The [Feed] release drops this rule.
  CONSTRAINT station_record_one_per_station UNIQUE (station_id),
  CONSTRAINT station_record_source_ref UNIQUE (source_id, source_ref),
  CONSTRAINT station_record_towards_has_place
    CHECK ((direction IS NOT DISTINCT FROM 'towards') = (towards IS NOT NULL)),
  CONSTRAINT station_record_price_has_date CHECK ((price_text IS NULL) = (price_seen_on IS NULL))
);
CREATE INDEX station_record_position ON station_record (lat, lon);
CREATE INDEX station_record_network ON station_record (network_id);
CREATE INDEX station_record_confirmed ON station_record (confirmed_on);

CREATE TABLE connector (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id int NOT NULL REFERENCES station_record ON DELETE CASCADE,
  type_code text NOT NULL REFERENCES connector_type,
  type_as_supplied text,
  power_kw numeric CHECK (power_kw > 0 AND power_kw <= 1000),
  quantity int CHECK (quantity > 0)
);
CREATE INDEX connector_record ON connector (record_id);
CREATE INDEX connector_type_code ON connector (type_code);

CREATE TABLE station_check (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id int NOT NULL REFERENCES station_record ON DELETE CASCADE,
  checked_on date NOT NULL,
  -- "By phone" is not a check (BR-18).
  method text NOT NULL CHECK (method IN ('in_person', 'operator')),
  -- Both are cleared after 24 months, so they can be null. saveStation() requires them.
  collector_id int REFERENCES staff,
  reviewer_id int REFERENCES staff,
  reviewed_on date NOT NULL,
  permission_ref text,
  evidence_ref text,
  -- Its index also finds the history of a station, newest first.
  CONSTRAINT station_check_one_a_day UNIQUE (record_id, checked_on),
  CONSTRAINT station_check_two_people CHECK (collector_id <> reviewer_id),
  CONSTRAINT station_check_reviewed_after CHECK (reviewed_on >= checked_on)
);
CREATE INDEX station_check_collector ON station_check (collector_id);
CREATE INDEX station_check_reviewer ON station_check (reviewer_id);

CREATE TABLE duplicate_decision (
  record_a int NOT NULL REFERENCES station_record ON DELETE CASCADE,
  record_b int NOT NULL REFERENCES station_record ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('duplicate', 'separate')),
  PRIMARY KEY (record_a, record_b),
  -- One row for a pair, whichever way round it is found.
  CONSTRAINT duplicate_decision_in_order CHECK (record_a < record_b)
);
CREATE INDEX duplicate_decision_b ON duplicate_decision (record_b);

CREATE TABLE import_run (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id int NOT NULL REFERENCES source,
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  -- Null while it runs.
  outcome text CHECK (outcome IN ('applied', 'refused', 'failed')),
  report jsonb,
  CONSTRAINT import_run_finished_has_outcome CHECK ((finished_at IS NULL) = (outcome IS NULL))
);
CREATE INDEX import_run_latest ON import_run (source_id, finished_at DESC);

-- Down Migration
SET LOCAL lock_timeout = '5s';

DROP TABLE import_run;
DROP TABLE duplicate_decision;
DROP TABLE station_check;
DROP TABLE connector;
DROP TABLE station_record;
DROP TABLE station;
