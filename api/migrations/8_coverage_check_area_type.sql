-- Up Migration
SET LOCAL lock_timeout = '5s';

-- The type the area had when it was checked. A check counts only for that type (AC-108, BR-21),
-- because a city and a highway need different samples. Empty means not known, and such a check does
-- not count. It must stay nullable: an earlier program, running after a rollback, does not fill it.
ALTER TABLE coverage_check ADD COLUMN area_type text CHECK (area_type IN ('city', 'highway'));

-- An area whose type ever changed keeps empty checks, also when it was changed back: a check could be
-- from either time. Those must be recorded again. "geo apply" logs the change under the area's slug.
UPDATE coverage_check c SET area_type = a.type
FROM area a
WHERE a.id = c.area_id
  AND NOT EXISTS (
    SELECT 1 FROM audit_log l
    WHERE l.entity = 'area' AND l.entity_id = a.slug AND l.field = 'type'
  );

-- Down Migration
SET LOCAL lock_timeout = '5s';

ALTER TABLE coverage_check DROP COLUMN area_type;
