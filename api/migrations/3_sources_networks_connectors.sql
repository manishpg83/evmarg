-- Up Migration
SET LOCAL lock_timeout = '5s';

CREATE TABLE source (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (name <> ''),
  kind text NOT NULL CHECK (kind IN ('own', 'network', 'hub', 'government', 'community')),
  -- What we take from it. A source of the map and places holds no stations.
  supplies text NOT NULL DEFAULT 'stations' CHECK (supplies IN ('stations', 'map_and_places')),
  display text NOT NULL DEFAULT 'not_shown' CHECK (display IN ('shown', 'not_shown')),
  agreement_on date,
  url text CHECK (url ~ '^https?://'),
  licence_name text CHECK (licence_name <> ''),
  licence_url text CHECK (licence_url ~ '^https?://'),
  credit_text text NOT NULL CHECK (credit_text <> ''),
  -- AC-112 needs the date. AC-111 shows the licence with a link beside every such record.
  CONSTRAINT source_shown_needs_agreement CHECK (
    kind = 'own' OR display = 'not_shown'
    OR (agreement_on IS NOT NULL AND licence_name IS NOT NULL AND licence_url IS NOT NULL)
  )
);
CREATE UNIQUE INDEX source_one_own_list ON source (kind) WHERE kind = 'own';

INSERT INTO source (code, name, kind, supplies, display, url, licence_name, licence_url, credit_text)
VALUES
  ('own', 'EVMarg station list', 'own', 'stations', 'shown', NULL, NULL, NULL,
   'Our own checks, and details given by operators with permission to publish'),
  ('openstreetmap', 'OpenStreetMap', 'community', 'map_and_places', 'not_shown',
   'https://www.openstreetmap.org/copyright', 'ODbL 1.0',
   'https://opendatacommons.org/licenses/odbl/1-0/', '© OpenStreetMap contributors');

CREATE TABLE network (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 60)
    -- The filter value for "Network not known".
    CHECK (slug <> 'unknown'),
  name text NOT NULL CHECK (name <> '')
);

CREATE TABLE network_alias (
  -- As networkKey() in api/src/domain/text.ts makes it: small letters, single spaces.
  spelling text PRIMARY KEY CHECK (spelling <> '' AND spelling = lower(btrim(spelling))),
  network_id int NOT NULL REFERENCES network
);
CREATE INDEX network_alias_network ON network_alias (network_id);

CREATE TABLE network_contact (
  network_id int NOT NULL REFERENCES network,
  kind text NOT NULL CHECK (kind IN ('phone', 'website')),
  value text NOT NULL CHECK (value <> ''),
  -- BR-17: a charger or sign with a photo, or the network in writing.
  seen_source text NOT NULL CHECK (seen_source IN ('sign', 'network_in_writing')),
  seen_on date NOT NULL,
  evidence_ref text,
  PRIMARY KEY (network_id, kind),
  CONSTRAINT network_contact_website_is_http CHECK (kind <> 'website' OR value ~ '^https?://')
);

CREATE TABLE connector_type (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_]{2,30}$'),
  label text NOT NULL CHECK (label <> ''),
  vehicle_group text NOT NULL CHECK (vehicle_group IN ('car', 'light', 'unclear')),
  -- Null where OCPI has no single matching name. Only a later feed uses it.
  ocpi_standard text
);

-- BR-15 as written. A charging specialist must still check the groups.
INSERT INTO connector_type (code, label, vehicle_group, ocpi_standard) VALUES
  ('CCS2', 'CCS2', 'car', 'IEC_62196_T2_COMBO'),
  ('TYPE_2', 'Type 2', 'car', 'IEC_62196_T2'),
  ('CHADEMO', 'CHAdeMO', 'car', 'CHADEMO'),
  ('BHARAT_DC_001', 'Bharat DC-001 (GB/T)', 'car', 'GBT_DC'),
  ('BHARAT_AC_001', 'Bharat AC-001 (IEC 60309)', 'car', NULL),
  ('LECCS', 'LECCS', 'light', NULL),
  ('TYPE_6', 'Type 6', 'light', NULL),
  ('SOCKET_3_PIN', '3-pin socket', 'light', NULL),
  ('OTHER', 'Other', 'unclear', NULL);

-- Down Migration
SET LOCAL lock_timeout = '5s';

DROP TABLE connector_type;
DROP TABLE network_contact;
DROP TABLE network_alias;
DROP TABLE network;
DROP TABLE source;
