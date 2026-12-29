#!/usr/bin/env bash
# Restores a dump made by backup.sh.
#   restore.sh test [file]           into a database of its own, compares it with the live one, removes it
#   restore.sh replace-live <file>   puts it in place of the live database
# Without a file, "test" takes the newest dump. The live database is never deleted: replace-live
# keeps it under another name, and puts it back when the site does not pass the check of a release.
set -euo pipefail
. "$(dirname "$(realpath "$0")")/../lib.sh"
require_root

mode=${1:-}
file=${2:-}
stamp=$(date -u +%Y%m%d%H%M%S)
readonly fresh="evmarg_restore_$stamp"
readonly empty="${fresh}_empty"
readonly old="evmarg_before_$stamp"

if [[ $mode == test && -z $file ]]; then
  file=$(find "$BACKUPS" -maxdepth 1 -name 'evmarg-*.dump' | sort | tail -n 1)
fi
[[ $mode =~ ^(test|replace-live)$ && -n $file ]] ||
  fail 'use: restore.sh test [file] | restore.sh replace-live <file>'
[[ -f $file ]] || fail "there is no file $file."
if [[ $mode == replace-live ]]; then
  load_settings
  in_job || as_job "$(realpath "$0")" replace-live "$(realpath "$file")"
fi
take_lock
drop_restore_copies || fail 'the copy that an earlier restore left behind could not be deleted.'

drop_fresh() {
  local name code=0
  for name in "$fresh" "$empty"; do
    PGOPTIONS='-c client_min_messages=warning' as_postgres dropdb --if-exists "$name" || code=1
  done
  return "$code"
}
trap drop_fresh EXIT

counts() { # <database>: "table rows" for each table
  sql "$1" "SELECT format('%s %s', c.relname, (xpath('/row/n/text()',
      query_to_xml(format('SELECT count(*) AS n FROM %I.%I', 'public', c.relname),
        false, true, '')))[1])
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
    ORDER BY c.relname"
}
tables() { counts "$1" | cut -d' ' -f1 | sort; }

say "Restoring $file into $fresh."
create_database "$fresh"
as_postgres pg_restore --exit-on-error --single-transaction --dbname="$fresh" <"$file" ||
  fail 'the dump cannot be restored. Nothing was changed.'
restored=$(counts "$fresh")
[[ -n $restored ]] ||
  fail 'the dump holds no tables. It is from before the first release. Make a new one: backup.sh by-hand'
# A dump from before a release may need that release's migrations.
migrate "$SITE/current" "$fresh" || fail 'the migrations failed on the restored data. Nothing was changed.'

if [[ $mode == test ]]; then
  restored=$(counts "$fresh")
  live=$(counts "$DATABASE")
  [[ $(cut -d' ' -f1 <<<"$restored") == "$(cut -d' ' -f1 <<<"$live")" ]] ||
    fail 'the restored database does not have the same tables as the live one.'
  say 'Table: rows restored, rows live now (these differ when data changed after the dump).'
  join <(sort <<<"$restored") <(sort <<<"$live")
  say 'The dump can be restored. The live database was not touched.'
  exit 0
fi

# Compared with a new, empty database and not with the live one, which may itself be damaged. A dump may
# hold more tables: those of a newer release, after a rollback.
create_database "$empty"
migrate "$SITE/current" "$empty" >/dev/null || fail 'the migrations failed on an empty database. Nothing was changed.'
wanted=$(tables "$empty")
held=$(tables "$fresh")
missing=$(comm -23 <(echo "$wanted") <(echo "$held") | paste -sd ' ')
[[ -z $missing ]] || fail "the dump is not complete. Nothing was changed. Missing tables: $missing."
as_postgres dropdb "$empty" || fail "$empty could not be deleted. Nothing was changed."

say 'Stopping the API and changing over.'
systemctl stop evmarg-api
if ! sql postgres "BEGIN; ALTER DATABASE $DATABASE RENAME TO $old;
    ALTER DATABASE $fresh RENAME TO $DATABASE;
    COMMENT ON DATABASE $DATABASE IS 'THE LIVE DATA HAS NOT PASSED ITS CHECK since a restore put it there. '
      'The data from before is in $old. See \"Backup and restore\" in ops/README.md.'; COMMIT"; then
  systemctl start evmarg-api
  fail 'something else is using the database. Nothing was changed.'
fi
trap - EXIT
systemctl start evmarg-api
if ! healthy; then
  systemctl stop evmarg-api
  # A timer can hold the database for a moment, and then it cannot be renamed.
  for ((i = 0; i < 30; i++)); do
    if sql postgres "BEGIN; ALTER DATABASE $DATABASE RENAME TO $fresh;
      ALTER DATABASE $old RENAME TO $DATABASE; COMMIT"; then
      say 'The earlier database is back.'
      systemctl start evmarg-api
      drop_fresh || say "The restored copy, $fresh, could not be deleted. The next nightly backup tries again."
      wait_for_api || say 'The API does not answer with the earlier database either.'
      fail 'the site did not pass its check with the restored data, so the earlier database is back.'
    fi
    sleep 2
  done
  systemctl start evmarg-api
  fail "the site is NOT HEALTHY with the restored data, and the earlier database, $old, could not be put back."
fi
data_is_checked
say "Restored and healthy. The earlier database is kept as $old. When it is no longer needed:"
say "  sudo -u postgres dropdb $old"
