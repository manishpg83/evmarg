#!/usr/bin/env bash
# Changes the running release. The scripts in deploy/ call it over SSH.
#   release.sh install <staging|production> <archive> <commit> <sha256>
#   release.sh rollback <staging|production> [commit]
#   release.sh status
# The change itself runs as a systemd job (as_job in ops/lib.sh), so it does not need the connection.
# In the folder of a release, .healthy means that it passed its check here once, and .left that a
# rollback went away from it.
set -euo pipefail
. "$(dirname "$(realpath "$0")")/../lib.sh"
require_root

now_running() { basename "$(readlink "$SITE/$1" 2>/dev/null || echo none)"; } # <current|previous>

expect_server() { # <staging|production>
  load_settings
  [[ $1 == "$environment" ]] || fail "this server is $environment, not $1."
}

point() { # <link> <commit>: in one step, so there is no moment without the link
  ln -sfn "releases/$2" "$SITE/$1.new" && mv -T "$SITE/$1.new" "$SITE/$1"
}

# The health check, then the main journey through nginx: the page, the list of areas and a search. The
# search is at 0, 0, where nobody is, and "refine" keeps it out of the daily totals.
healthy() {
  wait_for_api || { say 'The API is not healthy.' && return 1; }
  answers /api/v1/health '"ok"' || { say 'nginx does not pass on the health check.' && return 1; }
  answers / 'id="app"' || { say 'The home page does not open.' && return 1; }
  answers /api/v1/site '"states"' || { say 'The API does not answer /api/v1/site.' && return 1; }
  answers /api/v1/searches '"coverage"' '{"intent":"refine","origin":{"kind":"device","lat":0,"lon":0},
    "radiusKm":10,"filters":{"connectorTypes":[],"networks":[],"minPowerKw":null,"hideOutOfService":true,
    "includeLightVehicle":false}}' || { say 'A search does not work.' && return 1; }
}

activate() { # <commit>. Called in conditions, where "set -e" does not work, so every step has &&
  local folder="$SITE/releases/$1"
  point current "$1" && bash "$folder/ops/setup.sh" services && healthy &&
    touch "$folder/.healthy" && rm -f "$folder/.left"
}

# The release to return to when <commit> fails: the running one, or the one before when the running one
# never passed its check, for example because the server went down in the middle of a release.
good_release() { # <commit>
  local name release
  for name in current previous; do
    release=$(now_running "$name")
    if [[ $release != none && $release != "$1" && -e $SITE/releases/$release/.healthy &&
      ! -e $SITE/releases/$release/.left ]]; then
      echo "$release"
      return
    fi
  done
  echo none
}

unpack() { # <archive> <commit> <sha256>
  local folder="$SITE/releases/$2"
  if [[ -d $folder ]]; then
    if [[ $(cat "$folder/SHA256" 2>/dev/null) == "$3" ]]; then
      say 'This release is already unpacked.'
      return
    fi
    # The same commit was packed twice, here and by CI for example. What runs must be what was sent.
    [[ $2 != "$(now_running current)" && $2 != "$(now_running previous)" ]] ||
      fail 'this commit is in use here from another archive. Release a newer commit instead.'
    rm -rf "$folder"
  fi
  rm -rf "$folder.partial"
  mkdir "$folder.partial"
  tar -xzf "$1" -C "$folder.partial" --no-same-owner --no-same-permissions
  [[ $(cat "$folder.partial/COMMIT") == "$2" ]] || fail 'the archive is for another commit.'
  rm -f "$folder.partial"/{.healthy,.left}
  echo "$3" >"$folder.partial/SHA256"
  chmod -R u=rwX,go=rX "$folder.partial"
  touch "$folder.partial"
  # A crash must not leave empty files in a folder that looks finished.
  sync --file-system "$folder.partial"
  mv -T "$folder.partial" "$folder"
}

prune() { # keeps the 5 newest, and always the two in use
  local name
  find "$SITE/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' | sort -rn |
    tail -n +6 | cut -d' ' -f2 | while read -r name; do
    if [[ $name != "$(now_running current)" && $name != "$(now_running previous)" ]]; then
      rm -rf "${SITE:?}/releases/${name:?}"
    fi
  done
}

# Nothing that runs is touched here, so this part may be interrupted.
install_release() { # <archive> <commit> <sha256>
  [[ $2 =~ ^[0-9a-f]{40}$ && $3 =~ ^[0-9a-f]{64}$ && -f $1 ]] || fail 'wrong arguments.'
  take_lock
  sha256sum --check --quiet <<<"$3  $1" || fail 'the archive was damaged on the way.'
  install -d -m 0755 "$SITE" "$SITE/releases"
  unpack "$1" "$2" "$3"
  as_job "$SITE/releases/$2/ops/bin/release.sh" apply "$environment" "$2"
}

apply() { # <commit>, already unpacked
  local commit=$1 folder="$SITE/releases/$1" before earlier back dump
  bash "$folder/ops/setup.sh" base
  before=$(now_running current)
  earlier=$(now_running previous)
  back=$(good_release "$commit")

  say 'Backing up the database.'
  dump=$(bash "$folder/ops/bin/backup.sh" before-release | tail -n 1) || dump=''
  [[ -s $dump ]] || fail 'there is no backup, so nothing was changed.'
  say "Backup: $dump"

  say 'Running the migrations.'
  migrate "$folder" "$DATABASE" ||
    fail "a migration failed. The running release ($before) was not changed."

  if [[ $back != none ]]; then point previous "$back"; fi
  say "Switching from $before to $commit."
  if activate "$commit"; then
    prune
    say "Release $commit is running and healthy."
    return
  fi

  say 'Last lines of the API log:'
  journalctl -u evmarg-api -n 20 -o cat --no-pager || true
  [[ $back != none ]] ||
    fail "$commit is live and NOT HEALTHY, and there is no earlier healthy release to go back to."
  say "Going back to $back."
  if [[ $earlier == none || $earlier == "$back" ]]; then
    rm -f "$SITE/previous"
  else
    point previous "$earlier"
  fi
  activate "$back" || fail "NEITHER RELEASE IS HEALTHY. The site needs a person now. Backup: $dump"
  remains "$dump"
  fail "the new release was not healthy. $back is running again and healthy."
}

remains() { # <dump>
  say 'Still in place: the migrations of the newer release, and all data written since.'
  say "If the data itself is damaged: sudo bash $SITE/current/ops/bin/restore.sh replace-live $1"
}

rollback() { # [commit]
  local target=${1:-} before dump
  before=$(now_running current)
  if [[ -z $target ]]; then
    target=$(now_running previous)
    # Otherwise a second rollback would bring back the release that the first one went away from.
    [[ ! -e $SITE/releases/$target/.left ]] ||
      fail "the last change was already a rollback, from $target. Name the commit to go to."
  fi
  [[ $target =~ ^[0-9a-f]{40}$ && -d $SITE/releases/$target ]] ||
    fail 'there is no such release on this server. See: release.sh status'
  [[ $target != "$before" ]] || fail "$target is already running. Name another commit to go back further."
  [[ -e $SITE/releases/$target/.healthy ]] ||
    fail "$target never passed its check on this server. See: release.sh status"
  say "Going back from $before to $target."
  if ! activate "$target"; then
    say "$target is not healthy. Returning to $before."
    activate "$before" || fail 'NEITHER RELEASE IS HEALTHY. The site needs a person now.'
    fail "$target was not healthy. $before is running again and healthy."
  fi
  if [[ $before != none ]]; then
    touch "$SITE/releases/$before/.left"
    # Pages that were opened before the rollback still ask for the files of this release.
    point previous "$before"
  fi
  say "Release $target is running and healthy."
  dump=$(find "$BACKUPS" -name 'evmarg-*-before-release.dump' | sort | tail -n 1)
  remains "${dump:-<file>}"
}

status() {
  local name note
  say "current: $(now_running current)"
  say "previous: $(now_running previous)"
  say 'On this server, the last used first:'
  while read -r name; do
    note='never passed its check'
    if [[ -e $SITE/releases/$name/.healthy ]]; then note='was healthy'; fi
    if [[ -e $SITE/releases/$name/.left ]]; then note+=', left by a rollback'; fi
    say "  $name  $note"
  done < <(find "$SITE/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' |
    sort -rn | cut -d' ' -f2)
  if systemctl is-active --quiet evmarg-change; then say 'A CHANGE IS RUNNING NOW.'; fi
  if [[ -s $CHANGE_LOG ]]; then
    say 'The last change printed:'
    tail -n 30 "$CHANGE_LOG"
  fi
}

case ${1:-} in
  install)
    expect_server "${2:-}"
    install_release "${3:-}" "${4:-}" "${5:-}"
    ;;
  apply | rollback)
    expect_server "${2:-}"
    in_job || as_job "$(realpath "$0")" "$@"
    take_lock
    "$1" "${3:-}"
    ;;
  status) status ;;
  *) fail 'use: release.sh install|rollback|status' ;;
esac
