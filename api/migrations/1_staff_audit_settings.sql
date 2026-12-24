-- Up Migration
SET LOCAL lock_timeout = '5s';

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE staff (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code <> ''),
  name text NOT NULL CHECK (name <> ''),
  -- The Linux account of a maintainer. Collectors and reviewers have none.
  os_user text UNIQUE CHECK (os_user <> ''),
  is_maintainer boolean NOT NULL DEFAULT false,
  disabled_at timestamptz
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  -- Cleared after 24 months. Never write a staff name or code into the text columns.
  staff_id int REFERENCES staff,
  entity text NOT NULL CHECK (entity <> ''),
  entity_id text NOT NULL CHECK (entity_id <> ''),
  field text,
  old_value text,
  new_value text,
  reason text NOT NULL CHECK (reason <> '')
);
CREATE INDEX audit_log_entity ON audit_log (entity, entity_id, at DESC);
CREATE INDEX audit_log_staff ON audit_log (staff_id, at) WHERE staff_id IS NOT NULL;

CREATE TABLE app_setting (
  name text PRIMARY KEY CHECK (name <> ''),
  value text NOT NULL
);

-- Down Migration
SET LOCAL lock_timeout = '5s';

DROP TABLE app_setting;
DROP TABLE audit_log;
DROP TABLE staff;
DROP EXTENSION pg_trgm;
