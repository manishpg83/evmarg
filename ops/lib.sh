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

say() { printf '%s\n' "$*"; }
fail() {
  printf 'STOPPED: %s\n' "$*" >&2
  exit 1
}

require_root() {
  [[ $EUID -eq 0 ]] || fail 'run this with sudo.'
}

# Only one release, rollback or restore at a time.
take_lock() {
  exec 9>/run/lock/evmarg-change
  flock -n 9 || fail 'another release, rollback or restore is running. See: release.sh status'
}

in_job() { [[ ${EVMARG_JOB:-} == yes ]]; }

# Runs a script as a systemd job, apart from the SSH session, and shows what it prints. So Ctrl+C or a
# lost connection ends only the showing, and never leaves the server halfway. Does not return.
as_job() { # <script> [arguments]
  local job code=0
  take_lock
  install -d -m 0755 "$STATE"
  install -m 0600 /dev/null "$CHANGE_LOG"
  exec 9>&- # the job takes the lock itself
  trap stopped_watching INT HUP TERM
  systemd-run --quiet --wait --collect --unit=evmarg-change --service-type=exec \
    --property="StandardOutput=append:$CHANGE_LOG" --property="StandardError=append:$CHANGE_LOG" \
    --setenv=EVMARG_JOB=yes /bin/bash "$@" &
  job=$!
  tail -n +1 -f -s 0.5 --pid="$job" "$CHANGE_LOG" || true
  wait "$job" || code=$?
  exit "$code"
}

stopped_watching() {
  trap '' INT HUP TERM PIPE
  say 'You stopped watching. THE CHANGE GOES ON: it ends healthy, or goes back by itself.' || true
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

wait_for_api() {
  local i
  for ((i = 0; i < 30; i++)); do
    if curl -fsS -o /dev/null -m 5 http://127.0.0.1:3000/api/v1/health 2>/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

# Asks nginx for a page of the site, as a visitor would.
answers() { # <path> <text that must be in the answer> [JSON to send]
  local body send=()
  if [[ -n ${3:-} ]]; then send=(-H 'Content-Type: application/json' --data-raw "$3"); fi
  body=$(curl -fsSk -m 10 --resolve "$domain:443:127.0.0.1" "${send[@]}" "https://$domain$1") &&
    [[ $body == *"$2"* ]]
}
