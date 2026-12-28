#!/usr/bin/env bash
# Each hour: how much was sent, whether an import was refused, and whether the server is well.
# Run by evmarg-hourly.timer.
set -euo pipefail
here=$(dirname "$(realpath "$0")")
. "$here/../lib.sh"
require_root
if ! (load_settings); then
  report transfer problem 'The settings are not valid. After a restart of the server, the site would stay off.'
  exit 1
fi
load_settings

readonly IMPORTS="$STATE/imports-seen" # until when refused imports were reported, in UTC

transfer() {
  local bytes percent text state=ok
  if ! bash "$here/firewall.sh" save || ! bytes=$(bash "$here/firewall.sh" sent); then
    report transfer problem 'The firewall is not loaded, so nothing limits the transfer.'
    return
  fi
  percent=$((bytes * 100 / (allowance_gib * 1024 * 1024 * 1024)))
  text="Sent this month: $percent% of $allowance_gib GiB."
  if ((percent >= 80)); then state=problem; fi
  if ((percent >= 95)); then
    # nginx stops serving the map file at once, and the app says that the map is unavailable.
    touch "$MAP_OFF"
    text+=' The map is switched off.'
    as_command "INSERT INTO app_setting (name, value) VALUES ('map_on', 'false')
      ON CONFLICT (name) DO UPDATE SET value = 'false'" ||
      text+=' The app could not be told.'
  # Each hour, because a restored backup can hold the setting from a time when the map was off.
  elif ! as_command "DELETE FROM app_setting WHERE name = 'map_on'"; then
    state=problem
    text+=' The app could not be told that the map is on.'
  elif [[ -f $MAP_OFF ]]; then
    rm "$MAP_OFF"
    text+=' The map is on again.'
  fi
  report transfer "$state" "$text"
}

# FC-8 and BR-9. The source and the result only: the maintainer saw the reasons on the screen, and
# they are in import_run.
imports() {
  local since='' now found
  now=$(date -u +%FT%TZ)
  if [[ -f $IMPORTS ]]; then read -r since <"$IMPORTS" || true; fi
  [[ $since =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] ||
    since=$(date -u -d '1 hour ago' +%FT%TZ)
  # One minute twice, because a run is saved shortly after its time of finishing.
  if ! found=$(as_command "SELECT string_agg(format('%s (%s)', s.code, i.outcome), ', ' ORDER BY i.id)
      FROM import_run i JOIN source s ON s.id = i.source_id
     WHERE i.outcome IN ('refused', 'failed')
       AND i.finished_at > '$since'::timestamptz - interval '1 minute'"); then
    report imports problem 'The list of imports could not be read.'
    return
  fi
  if [[ -n $found ]]; then
    report imports problem "Imports that changed nothing since $since, by source: $found."
  else
    report imports ok "No import was refused since $since."
  fi
  if [[ $sent == yes ]]; then echo "$now" >"$IMPORTS"; fi
}

server() {
  local problems=() used errors
  answers /api/v1/health '"ok"' 2>/dev/null || problems+=('The site does not answer.')
  used=$(df --output=pcent / | tr -dc 0-9)
  ((used < 80)) || problems+=("The disk is $used% full.")
  openssl x509 -noout -checkend $((14 * 86400)) -in "$(tls_dir)/fullchain.pem" >/dev/null 2>&1 ||
    problems+=('The certificate ends within 14 days.')
  # Level 50 and above are errors. The log has the request ID and stack of each.
  errors=$(journalctl -u evmarg-api --since '-1 hour' -o cat --no-pager |
    grep -cE '"level":[56]0' || true)
  ((errors == 0)) || problems+=("The API logged $errors errors in the last hour.")
  if ((${#problems[@]})); then
    report server problem "${problems[*]}"
  else
    report server ok 'The site, disk and certificate are in order.'
  fi
}

transfer
imports
server
