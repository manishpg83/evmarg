#!/usr/bin/env bash
# Each day (architecture, section 5). Run by evmarg-daily.timer. It also deletes old uploads in /tmp.
#   daily   requests refused yesterday (FC-12), names cleared after 24 months, and data from before a
#           restore that was kept for more than 14 days
#   areas   areas where rechecks have stopped, by name (FC-17)
set -euo pipefail
here=$(dirname "$(realpath "$0")")
. "$here/../lib.sh"
require_root

readonly STALE="$STATE/stale-areas" # the slugs in the last alert that was sent

daily() {
  local yesterday refused cleared kept state=ok text
  yesterday=$(date -d yesterday +%F)
  # The count holds no addresses.
  refused=$(find "$LOGS" -name 'access.log*' -mtime -3 -exec zcat -f {} + |
    awk -v day="$yesterday" 'index($1, day) == 1 && $5 == 429 { n++ } END { print n + 0 }')
  text="$refused requests were refused on $yesterday."
  if ((refused > 20)); then
    state=problem
    text+=' The limit may be too low (FC-12).'
  fi
  if cleared=$(cd / && runuser -u evmarg_command -- env NODE_ENV=production \
    DATABASE_URL="$(database_url evmarg_command)" node "$here/clear-staff-links.js"); then
    text+=" Links to staff cleared after 24 months: $cleared."
  else
    state=problem
    text+=' Links to staff older than 24 months could not be cleared.'
  fi
  # They hold staff names. A person deletes them: one can be the only copy of what a restore replaced.
  if ! kept=$(sql postgres "SELECT string_agg(datname, ', ' ORDER BY datname) FROM pg_database
      WHERE datname ~ '^evmarg_before_[0-9]{14}\$'
        AND right(datname, 14) < to_char(now() AT TIME ZONE 'UTC' - interval '14 days', 'YYYYMMDDHH24MISS')"); then
    state=problem
    text+=' The list of databases could not be read.'
  elif [[ -n $kept ]]; then
    state=problem
    text+=" Kept from before a restore for more than 14 days, delete by hand: $kept."
  fi
  report daily "$state" "$text"
}

# FC-17: more than 20% of the visible stations of an area are older than 180 days. The age is counted
# as on the site (isOutOfDate in api/src/domain/dates.ts).
areas() {
  local rows slugs names
  if ! rows=$(as_command "
    WITH day AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today)
    SELECT a.slug, format('%s (%s of %s)', a.name, count(*) FILTER (WHERE old), count(*))
      FROM day
      CROSS JOIN LATERAL visible_station(day.today) v
      JOIN station_record r ON r.id = v.record_id
      JOIN area a ON a.id = v.area_id
      CROSS JOIN LATERAL (SELECT r.confirmed_on IS NULL OR day.today - r.confirmed_on > 180) o (old)
     GROUP BY a.id, a.slug, a.name
    HAVING count(*) FILTER (WHERE old) * 5 > count(*)
     ORDER BY a.slug"); then
    report areas problem 'The age of the stations could not be read.'
    return
  fi
  if [[ -z $rows ]]; then
    report areas ok 'No area has more than 20% of its stations older than 180 days.'
    rm -f "$STALE"
    return
  fi
  slugs=$(cut -d'|' -f1 <<<"$rows")
  names=$(cut -d'|' -f2- <<<"$rows" | paste -sd ';' | sed 's/;/; /g')
  # Healthchecks.io emails only when a check changes. So when an alert is already open and another
  # area joins it, the check is closed first, and the new alert names them all.
  if [[ -f $STALE ]] && grep -qvxFf "$STALE" <<<"$slugs"; then
    report areas ok 'Another area needs rechecks. The next alert names all of them.'
  fi
  report areas problem "Rechecks are late. Stations older than 180 days: $names."
  if [[ $sent == yes ]]; then printf '%s\n' "$slugs" >"$STALE"; fi
}

# What a deploy sent and could not delete, because the connection was lost.
find /tmp -maxdepth 1 -type d -name 'evmarg-release.????????' -mmin +$((24 * 60)) -exec rm -rf {} + || true
daily
areas
