#!/usr/bin/env bash
# Shared by the scripts that run on the server. Sourced, not run.
# shellcheck disable=SC2034  # The scripts that source this file use the variables.

readonly DATABASE=evmarg
readonly CONFIG=/etc/evmarg
readonly SITE=/srv/evmarg
readonly STATE=/var/lib/evmarg
readonly BACKUPS=/var/backups/evmarg
readonly LOGS=/var/log/evmarg
readonly MAP_OFF="$STATE/map-off"
readonly CHANGE_LOG="$STATE/change.log" # what the last release, rollback or restore printed
readonly CHANGES="$STATE/changes"       # "<id> started ...", then "<id> ended <code>" from ops/bin/job.sh

say() { printf '%s\n' "$*"; }
fail() {
  printf 'STOPPED: %s\n' "$*" >&2
  exit 1
}

require_root() {
  [[ $EUID -eq 0 ]] || fail 'run this with sudo.'
}

# Only one release, rollback or restore at a time.
try_lock() {
  exec 9>/run/lock/evmarg-change
  flock -n 9
}
take_lock() {
  try_lock && return
  say 'STOPPED: another release, rollback or restore is running, so this one did not start.' >&2
  exit 76 # deploy/lib.sh knows this number
}

in_job() { [[ ${EVMARG_JOB:-} == yes ]]; }

# Runs a script as a systemd job, apart from the SSH session, and shows what it prints. So Ctrl+C or a
# lost connection ends only the showing, and never leaves the server halfway. Does not return.
# The result comes from what the job wrote at its end and not from systemd, which also calls a job that
# was stopped, for example by a shutdown, a success.
as_job() { # <script in ops/bin> [arguments]
  local job code id
  take_lock
  install -d -m 0755 "$STATE"
  install -m 0600 /dev/null "$CHANGE_LOG"
  id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
  printf '%s started %s\n' "$id" "$(basename "$1")" >>"$CHANGES"
  sync "$CHANGES" # so that the status knows of it after a power cut
  exec 9>&- # the job takes the lock itself
  trap stopped_watching INT HUP TERM
  systemd-run --quiet --wait --collect --unit=evmarg-change --service-type=exec \
    --property="StandardOutput=append:$CHANGE_LOG" --property="StandardError=append:$CHANGE_LOG" \
    --setenv=EVMARG_JOB=yes --expand-environment=no /bin/bash "${1%/*}/job.sh" "$id" "$@" &
  job=$!
  tail -n +1 -f -s 0.5 --pid="$job" "$CHANGE_LOG" || true
  wait "$job" || true
  code=$(sed -n "s/^$id ended //p" "$CHANGES")
  [[ -z $code ]] || exit "$code"
  if systemctl is-active --quiet evmarg-change; then stopped_watching; fi
  fail 'this change was stopped before its end, so it DID NOT SUCCEED. What runs now may be unchecked.'
}

# Says that the change goes on only when systemd confirms it. During a shutdown it may not answer any more.
stopped_watching() {
  local job system
  trap '' INT HUP TERM PIPE
  system=$(timeout 5 systemctl is-system-running 2>/dev/null) || true
  job=$(timeout 5 systemctl is-active evmarg-change 2>/dev/null) || true
  if [[ $system != stopping && $job =~ ^(active|activating)$ ]]; then
    say 'You stopped watching. THE CHANGE GOES ON: it ends healthy, or goes back by itself.' || true
  else
    say 'You stopped watching, and THE RESULT IS NOT KNOWN: the change ended, or the server is shutting' \
      'down and stops it. Look at the status.' || true
  fi
  exit 75
}

load_settings() {
  [[ -f $CONFIG/settings ]] || fail "$CONFIG/settings is missing. See ops/README.md."
  local ENVIRONMENT='' DOMAIN='' SITE_PASSWORD=on
  local TRANSFER_ALLOWANCE_GIB='' TRANSFER_EXTRA_GIB=''
  # shellcheck source=/dev/null
  . "$CONFIG/settings"
  [[ $ENVIRONMENT =~ ^(staging|production)$ ]] ||
    fail 'ENVIRONMENT must be staging or production.'
  [[ $DOMAIN =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || fail 'DOMAIN is not a valid name.'
  [[ $SITE_PASSWORD =~ ^(on|off)$ ]] || fail 'SITE_PASSWORD must be on or off.'
  [[ $TRANSFER_ALLOWANCE_GIB =~ ^[1-9][0-9]{0,6}$ ]] ||
    fail 'TRANSFER_ALLOWANCE_GIB must be a whole number.'
  [[ $TRANSFER_EXTRA_GIB =~ ^(0|[1-9][0-9]{0,6})$ ]] ||
    fail 'TRANSFER_EXTRA_GIB must be a whole number.'
  [[ $ENVIRONMENT == production || $SITE_PASSWORD == on ]] ||
    fail 'staging must stay behind the password.'
  environment=$ENVIRONMENT
  domain=$DOMAIN
  site_password=$SITE_PASSWORD
  allowance_gib=$TRANSFER_ALLOWANCE_GIB
  extra_gib=$TRANSFER_EXTRA_GIB
}

# The database connects by socket and trusts the Linux user, so there is no password.
database_url() { # <role> [database]
  printf 'postgresql://%s@/%s?host=/var/run/postgresql' "$1" "${2:-$DATABASE}"
}

as_postgres() { (cd / && runuser -u postgres -- "$@"); }

sql() { # <database> <SQL>
  as_postgres psql -XAtq -v ON_ERROR_STOP=1 -d "$1" -c "$2"
}

as_command() { # <SQL>, with the rights of the evmarg command
  (cd / && runuser -u evmarg_command -- psql -XAtq -v ON_ERROR_STOP=1 -d "$DATABASE" -c "$1")
}

migrate() { # <release folder> <database>
  (cd / && runuser -u evmarg_owner -- env NODE_ENV=production \
    DATABASE_URL="$(database_url evmarg_owner "$2")" node "$1/api/dist/migrate.js" up)
}

# Tells Healthchecks.io. Without HEALTHCHECK_URL the result is only in the system log.
# Never put an address, a position or a place that a driver typed in the text.
# Afterwards $sent is "no" when Healthchecks.io should have been told and was not.
report() { # <check> <ok|problem> <text>
  local suffix='' HEALTHCHECK_URL=''
  sent=yes
  [[ $2 == ok ]] || suffix=/fail
  say "$1: $2. $3"
  if [[ -f $CONFIG/secrets ]]; then
    # shellcheck source=/dev/null
    . "$CONFIG/secrets"
  fi
  [[ -n $HEALTHCHECK_URL ]] || return 0
  # The address is a secret, so it goes through standard input and not the list of processes.
  printf 'url = "%s/%s%s"\n' "${HEALTHCHECK_URL%/}" "$1" "$suffix" |
    curl --config - -fsS -o /dev/null -m 15 --retry 3 --data-raw "$3" || {
    sent=no
    say "$1: the report could not be sent."
  }
}

# The Let's Encrypt certificate, or the temporary one that setup.sh makes until it exists.
tls_dir() {
  if [[ -f /etc/letsencrypt/live/$domain/fullchain.pem ]]; then
    echo "/etc/letsencrypt/live/$domain"
  else
    echo "$CONFIG/tls"
  fi
}

create_database() { # <name>
  as_postgres createdb --owner=evmarg_owner --encoding=UTF8 --locale=C.UTF-8 --template=template0 "$1"
  sql "$1" "REVOKE ALL ON DATABASE $1 FROM PUBLIC;
    GRANT CONNECT ON DATABASE $1 TO evmarg_api, evmarg_command"
}

# A restore puts a note on the database in the same step that makes it live. It goes when a check has
# passed, so after a crash in between it is still there.
unchecked_data() { # prints the note, or nothing
  sql postgres "SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = '$DATABASE'"
}
data_is_checked() {
  sql postgres "COMMENT ON DATABASE $DATABASE IS NULL" ||
    say 'The note that the data is unchecked could not be removed. The check did pass.'
}

# Copies of the data that a restore makes for itself. Call it only while the lock is held: then no restore
# runs, and what is still there was cut off by a crash.
drop_restore_copies() {
  local names name
  names=$(sql postgres "SELECT datname FROM pg_database
    WHERE datname ~ '^evmarg_restore_[0-9]{14}(_empty)?$'") || return 1
  for name in $names; do
    as_postgres dropdb "$name" || return 1
    say "Deleted $name, which a restore had left behind."
  done
}

wait_for_api() {
  local i
  for ((i = 0; i < 30; i++)); do
    if curl -fsS -o /dev/null -m 5 http://127.0.0.1:3000/api/v1/health 2>/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

# Asks nginx, as a visitor would.
ask() { # <path> [more for curl]
  curl -fsSk -m 10 --resolve "$domain:443:127.0.0.1" "https://$domain$1" "${@:2}"
}

answers() { # <path> <text that must be in the answer> [JSON to send]
  local body send=()
  if [[ -n ${3:-} ]]; then send=(-H 'Content-Type: application/json' --data-raw "$3"); fi
  body=$(ask "$1" "${send[@]}") && [[ $body == *"$2"* ]]
}

# The home page and every file in assets/ that it names. Without them the page stays blank. nginx would
# take a missing one from the release before, so this also looks in the folder.
home_page_opens() {
  local page files file
  page=$(ask /) && [[ $page == *'id="app"'* ]] || return 1
  files=$(grep -oE '/assets/[A-Za-z0-9._-]+' <<<"$page") || return 1
  for file in $files; do
    [[ -s $SITE/current/web/dist$file ]] && ask "$file" -o /dev/null || return 1
  done
}

# Every file is as it was unpacked (ops/bin/release.sh writes the list). This also covers the scripts that
# the home page loads later and does not name.
files_are_intact() {
  [[ ! -e $SITE/current/FILES ]] || (cd "$SITE/current" && sha256sum --check --quiet FILES)
}

# The health check, then the main journey through nginx: the page, the list of areas and a search. The
# search is at 0, 0, where nobody is, and "refine" keeps it out of the daily totals.
healthy() {
  files_are_intact || { say 'A file of this release is missing or damaged.' && return 1; }
  wait_for_api || { say 'The API is not healthy.' && return 1; }
  answers /api/v1/health '"ok"' || { say 'nginx does not pass on the health check.' && return 1; }
  home_page_opens || { say 'The home page does not open, or a file it needs is missing.' && return 1; }
  answers /api/v1/site '"states"' || { say 'The API does not answer /api/v1/site.' && return 1; }
  answers /api/v1/searches '"coverage"' '{"intent":"refine","origin":{"kind":"device","lat":0,"lon":0},
    "radiusKm":10,"filters":{"connectorTypes":[],"networks":[],"minPowerKw":null,"hideOutOfService":true,
    "includeLightVehicle":false}}' || { say 'A search does not work.' && return 1; }
}
