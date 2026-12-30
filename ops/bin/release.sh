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

in_use() { [[ $1 == "$(now_running current)" || $1 == "$(now_running previous)" ]]; } # <commit>

# First renames the folder: a crash halfway must not leave files missing in one that looks finished.
remove_release() { # <commit>, never one in use
  local folder="$SITE/releases/${1:?}"
  if in_use "$1"; then fail "$1 is in use, so it was not deleted."; fi
  rm -rf "$folder.partial"
  mv -T "$folder" "$folder.partial"
  rm -rf "$folder.partial"
}

activate() { # <commit>. Called in conditions, where "set -e" does not work, so every step has &&
  local folder="$SITE/releases/$1"
  point current "$1" && bash "$folder/ops/setup.sh" services && healthy &&
    touch "$folder/.healthy" && rm -f "$folder/.left" && touch "$folder" && # the last used, for the lists
    data_is_checked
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
    if in_use "$2"; then
      fail 'this commit is in use here from another archive. Release a newer commit instead.'
    fi
    remove_release "$2"
  fi
  rm -rf "$folder.partial"
  mkdir "$folder.partial"
  tar -xzf "$1" -C "$folder.partial" --no-same-owner --no-same-permissions
  [[ $(cat "$folder.partial/COMMIT") == "$2" ]] || fail 'the archive is for another commit.'
  rm -f "$folder.partial"/{.healthy,.left,FILES,SHA256}
  (cd "$folder.partial" && find . -type f ! -path ./FILES -exec sha256sum {} + >FILES)
  echo "$3" >"$folder.partial/SHA256"
  chmod -R u=rwX,go=rX "$folder.partial"
  touch "$folder.partial"
  # A crash must not leave empty files in a folder that looks finished.
  sync --file-system "$folder.partial"
  mv -T "$folder.partial" "$folder"
}

# Only folders with the name of a commit are ours. Whatever else a person put there is left alone.
our_folders() { # <end of the name> <what find must do>
  LC_ALL=C find "$SITE/releases" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended \
    -regex "$SITE/releases/[0-9a-f]{40}$1" "${@:2}"
}

releases() { # those that are complete, the last used first
  our_folders '' -printf '%T@ %f\n' | sort -rn | cut -d' ' -f2
}

prune() { # keeps the 5 last used, and always the two in use
  local name
  our_folders '\.partial' -exec rm -rf {} + # cut off by a crash
  releases | tail -n +6 | while read -r name; do
    if ! in_use "$name"; then remove_release "$name"; fi
  done
}

# Nothing that runs is touched here, so this part may be interrupted.
install_release() { # <archive> <commit> <sha256>
  [[ $2 =~ ^[0-9a-f]{40}$ && $3 =~ ^[0-9a-f]{64}$ && -f $1 ]] || fail 'wrong arguments.'
  take_lock
  sha256sum --check --quiet <<<"$3  $1" || fail 'the archive was damaged on the way.'
  install -d -m 0755 "$SITE" "$SITE/releases"
  unpack "$1" "$2" "$3"
  # The upload is not needed any more, and the connection may be lost before the operator deletes it.
  if [[ $1 =~ ^/tmp/evmarg-release\.[A-Za-z0-9]{8}/release\.tar\.gz$ ]]; then
    cd /
    rm -rf "${1%/*}"
  fi
  as_job "$SITE/releases/$2/ops/bin/release.sh" apply "$environment" "$2"
}

apply() { # <commit>, already unpacked
  local commit=$1 folder="$SITE/releases/$1" before earlier back dump returned=yes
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
  # "previous" changes last, so that after a crash in between one of the two still names the good one.
  activate "$back" || returned=no
  if [[ $earlier == none || $earlier == "$back" ]]; then
    rm -f "$SITE/previous"
  else
    point previous "$earlier"
  fi
  [[ $returned == yes ]] || fail "NEITHER RELEASE IS HEALTHY. The site needs a person now. Backup: $dump"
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
  [[ -e $SITE/releases/$target/.healthy ]] ||
    fail "$target never passed its check on this server. See: release.sh status"
  if [[ $target == "$before" ]]; then
    # A rollback that was stopped after the switch leaves this. Naming the commit finishes it.
    [[ -n ${1:-} ]] || fail "$target is already running. Name it to set it up and check it again," \
      'or name another commit to go back further.'
    say "$target is already running. Setting it up and checking it again."
    activate "$target" || fail "$target is running and NOT HEALTHY. Go back to another commit."
    say "Release $target is running and healthy."
    return
  fi
  say "Going back from $before to $target."
  if ! activate "$target"; then
    say "$target is not healthy. Returning to $before."
    activate "$before" || fail 'NEITHER RELEASE IS HEALTHY. The site needs a person now.'
    fail "$target was not healthy. $before is running again and healthy."
  fi
  if [[ $before != none ]]; then
    touch "$SITE/releases/$before/.left"
    touch "$SITE/releases/$target" # still the last used
    # Pages that were opened before the rollback still ask for the files of this release.
    point previous "$before"
  fi
  say "Release $target is running and healthy."
  dump=$(find "$BACKUPS" -name 'evmarg-*-before-release.dump' | sort | tail -n 1)
  remains "${dump:-<file>}"
}

status() {
  local name note data
  say "current: $(now_running current)"
  say "previous: $(now_running previous)"
  say 'On this server, the last used first:'
  while read -r name; do
    note='never passed its check'
    if [[ -e $SITE/releases/$name/.healthy ]]; then note='was healthy'; fi
    if [[ -e $SITE/releases/$name/.left ]]; then note+=', left by a rollback'; fi
    say "  $name  $note"
  done < <(releases)
  if systemctl is-active --quiet evmarg-change; then
    say 'A CHANGE IS RUNNING NOW.'
  else
    if [[ $(tail -n 1 "$CHANGES" 2>/dev/null) == *' started '* ]]; then
      say 'THE LAST CHANGE WAS STOPPED BEFORE ITS END. What runs now may be unchecked. See ops/README.md.'
    fi
    data=$(unchecked_data) || data='The database does not answer.'
    if [[ -n $data ]]; then say "$data"; fi
  fi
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
