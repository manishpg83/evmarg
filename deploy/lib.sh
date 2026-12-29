#!/usr/bin/env bash
# Shared by the scripts in this folder. Sourced, not run.
# The server is a name from the operator's own ~/.ssh/config, so no address is kept in git.

readonly REPOSITORY=manishpg83/evmarg
# A lost connection is noticed within a minute.
readonly KEEPALIVE=(-o ServerAliveInterval=15 -o ServerAliveCountMax=4)

stop() {
  printf 'STOPPED: %s\n' "$*" >&2
  exit 1
}

server_for() { # <staging|production>
  local name=EVMARG_STAGING_SSH
  if [[ $1 == production ]]; then name=EVMARG_PRODUCTION_SSH; fi
  server=${!name:-}
  [[ $server =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] ||
    stop "set $name to the server's name in your ~/.ssh/config."
}

# Fetches the archive from GitHub itself, out of a run of ci.yml that was started by a push to main,
# was for exactly this commit, and succeeded. So no file on this computer can take its place.
from_ci() { # <commit> <empty folder>
  local run
  command -v gh >/dev/null || stop 'the GitHub CLI is needed to fetch the archive: https://cli.github.com'
  run=$(gh api --hostname github.com \
    "repos/$REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$1&branch=main&event=push&status=success" \
    --jq "[.workflow_runs[] | select(.head_sha == \"$1\" and .head_branch == \"main\"
      and .event == \"push\" and .conclusion == \"success\")][0].id // empty") ||
    stop 'GitHub did not say whether CI passed for this commit. Is "gh auth status" in order?'
  [[ $run =~ ^[0-9]+$ ]] || stop "there is no successful CI run on main for $1."
  gh run download "$run" --repo "github.com/$REPOSITORY" --name "release-$1" --dir "$2" ||
    stop "CI run $run has no archive to download. GitHub keeps it 14 days. To make it again: gh run rerun $run"
  [[ -f $2/evmarg-$1.tar.gz ]] || stop "CI run $run holds no evmarg-$1.tar.gz."
  echo "The archive is from CI run $run on main."
}

# Says what the server runs after a command there did not end well. Never guesses.
stop_with_state() { # <exit code of ssh> <staging|production> [commit that was sent]
  local code=$1 state script=/srv/evmarg/current/ops/bin/release.sh see
  see="To see how it ended: ssh -t $server sudo bash"
  # During the first release there is no "current" yet, and before unpacking there is no folder either.
  # shellcheck disable=SC2016  # For the shell on the server.
  state=$(ssh -o ConnectTimeout=15 "$server" 'echo "$(systemctl is-active evmarg-change)" \
    "$(basename "$(readlink /srv/evmarg/current || echo nothing)")"
    ls '"$script /srv/evmarg/releases/${3:-none}/ops/bin/release.sh"' 2>/dev/null | head -n 1') ||
    stop "$2 does not answer, so it is not known what it runs. A change that had begun goes on there," \
      "unless the server itself was stopped or restarted: then check that the site was not left halfway." \
      "$see $script status"
  script=$(sed -n 2p <<<"$state")
  state=$(head -n 1 <<<"$state")
  if [[ -n $script ]]; then see+=" $script status"; else see='No release was unpacked there yet.'; fi
  # 76: take_lock in ops/lib.sh refused.
  if ((code == 76)); then
    stop "yours did not start, because another release, rollback or restore was running on $2. $see"
  fi
  if [[ $state =~ ^(active|activating) ]]; then
    stop "a change is running on $2 now. It needs nobody: it ends healthy, or goes back by itself. $see"
  fi
  if [[ $state == deactivating* ]]; then
    stop "a change on $2 is ending, or somebody is stopping it. Its result is not known yet. $see"
  fi
  # 255: the connection was lost. Others above 128: a signal ended ssh here. 75: Ctrl+C (ops/lib.sh). The
  # change may have ended well since then.
  if ((code > 128 || code == 75)); then
    stop "the result did not arrive here. No change is running on $2 now, and it runs ${state##* }. $see"
  fi
  stop "this did not succeed. $2 now runs ${state##* }. The reason is above. $see"
}

# Sends the packed release of the current commit and installs it. All the work on the server is in
# ops/bin/release.sh: backup, migrations, switch, health check, and going back when that fails.
# Production takes only the archive that CI made. Staging may use one made here, in release/.
# Production also names the commit that passed the release check, and nothing else is sent.
deploy_release() { # <staging|production> [commit]
  local commit archive sum folder code=0
  server_for "$1"
  [[ -z $(git status --porcelain) ]] || stop 'there are uncommitted changes.'
  commit=$(git rev-parse HEAD)
  [[ $1 == staging || ${2:-} == "$commit" ]] ||
    stop "the release check was for ${2:-no commit}, and this folder is now at $commit. Nothing was sent."
  archive="release/evmarg-$commit.tar.gz"
  if [[ $1 == staging && -f $archive ]]; then
    echo "Using $archive, which was made here. For staging only."
  else
    download=$(mktemp -d)
    trap 'rm -rf "$download"' EXIT
    from_ci "$commit" "$download"
    archive="$download/evmarg-$commit.tar.gz"
  fi
  [[ $(tar -xzOf "$archive" ./COMMIT) == "$commit" ]] || stop 'the archive is for another commit.'
  sum=$(sha256sum <"$archive" | cut -d' ' -f1)

  echo "Sending $commit to $1."
  folder=$(ssh "$server" 'mktemp -d /tmp/evmarg-release.XXXXXXXX')
  [[ $folder =~ ^/tmp/evmarg-release\.[A-Za-z0-9]{8}$ ]] || stop 'the server gave no folder.'
  scp -q "$archive" "$server:$folder/release.tar.gz"
  # -t lets sudo ask for the maintainer's password.
  ssh -t "${KEEPALIVE[@]}" "$server" "cd $folder && tar -xzf release.tar.gz ./ops &&
    sudo bash ops/bin/release.sh install $1 $folder/release.tar.gz $commit $sum" || code=$?
  # A change that goes on uses its own copy.
  # shellcheck disable=SC2029  # The name is checked above.
  ssh -o ConnectTimeout=15 "$server" "rm -rf $folder" || true
  ((code == 0)) || stop_with_state "$code" "$1" "$commit"
  echo "Deployed: $1 runs $commit and its health check passed."
}
