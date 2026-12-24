-- Up Migration
SET LOCAL lock_timeout = '5s';

-- The only definition of a visible station (BR-5) and of what it suits (BR-15). Every page, filter,
-- number and total starts here. It reads the connectors once for each station, because reading them
-- again for the answer doubled the time of a search. PostgreSQL merges it into the query that calls it, so that query's
-- indexes still work. That stops if it is made STRICT, VOLATILE or is given a SET clause.
CREATE FUNCTION visible_station(today date)
RETURNS TABLE (
  station_id int, record_id int, area_id int, own_list boolean, vehicle_fit text, connectors json
)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
  SELECT s.id, r.id, s.area_id, src.kind = 'own',
    CASE
      WHEN r.vehicles_served IS NOT NULL THEN r.vehicles_served
      WHEN plugs.any_car THEN 'car'
      WHEN plugs.all_light THEN 'light_only'
      ELSE 'unclear'
    END,
    plugs.list
  FROM station s
  JOIN area a ON a.id = s.area_id
  JOIN station_record r ON r.station_id = s.id
  JOIN source src ON src.id = r.source_id
  CROSS JOIN LATERAL (
    SELECT bool_or(t.vehicle_group = 'car') AS any_car,
      bool_and(t.vehicle_group = 'light') AS all_light,
      json_agg(json_build_object(
        'code', t.code, 'label', t.label, 'powerKw', c.power_kw, 'quantity', c.quantity)) AS list
    FROM connector c JOIN connector_type t ON t.code = c.type_code
    WHERE c.record_id = r.id
    -- BR-7: a record without a connector is not valid.
    HAVING count(*) > 0
  ) plugs
  WHERE a.status IN ('verified', 'partly_covered')
    AND s.in_area
    AND s.hidden_at IS NULL
    AND r.status <> 'removed'
    AND r.access IS DISTINCT FROM 'private'
    AND src.display = 'shown'
    AND (
      src.kind <> 'own'
      OR (
        r.confirmed_on >= today - 365
        AND EXISTS (
          SELECT 1 FROM station_check k
          WHERE k.record_id = r.id AND k.checked_on = r.confirmed_on
        )
      )
    )
$$;

-- Gives the two programs their rights (architecture.md, section 5). The migrations run as the owner.
-- Roles belong to the whole server, so they are made when it is set up, before this runs. On a
-- developer's computer and in CI they do not exist, and everything runs as the owner.
-- It can run again at any time: after the roles are made, or in a migration that adds a table. The
-- API may read only what is listed here, so a new table stays closed to it until it is added.
CREATE PROCEDURE grant_program_rights()
LANGUAGE plpgsql
AS $$
DECLARE
  api boolean := to_regrole('evmarg_api') IS NOT NULL;
  command boolean := to_regrole('evmarg_command') IS NOT NULL;
BEGIN
  IF NOT api AND NOT command THEN
    RAISE NOTICE 'No roles evmarg_api and evmarg_command here, so no rights were given.';
    RETURN;
  ELSIF NOT (api AND command) THEN
    RAISE EXCEPTION 'Only one of the roles evmarg_api and evmarg_command exists. Make both.';
  END IF;

  GRANT USAGE ON SCHEMA public TO evmarg_api, evmarg_command;
  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM evmarg_api, evmarg_command;

  -- The API: read what its answers need, and write only the daily totals.
  GRANT SELECT ON app_setting, state, area, source, network, network_contact, connector_type,
    station, station_record, connector, place TO evmarg_api;
  -- Without who checked, the evidence, and the report of an import.
  GRANT SELECT (record_id, checked_on, method) ON station_check TO evmarg_api;
  GRANT SELECT (source_id, finished_at, outcome) ON import_run TO evmarg_api;
  GRANT SELECT, INSERT, UPDATE ON daily_total TO evmarg_api;

  -- The command: read and write. It cannot rewrite history, only clear who did it after 24 months.
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO evmarg_command;
  REVOKE UPDATE, DELETE ON audit_log FROM evmarg_command;
  GRANT UPDATE (staff_id) ON audit_log TO evmarg_command;
  IF to_regclass('public.schema_migration') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON schema_migration FROM evmarg_command;
  END IF;
END
$$;
REVOKE ALL ON PROCEDURE grant_program_rights() FROM PUBLIC;
CALL grant_program_rights();

-- Down Migration
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regrole('evmarg_api') IS NOT NULL AND to_regrole('evmarg_command') IS NOT NULL THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM evmarg_api, evmarg_command;
    REVOKE ALL ON SCHEMA public FROM evmarg_api, evmarg_command;
  END IF;
END
$$;
DROP PROCEDURE grant_program_rights();
DROP FUNCTION visible_station(date);
