#!/usr/bin/env bash
# Goes back to the release before, or to a commit that is still on the server:
#   deploy/rollback.sh staging|production [commit]
# It does not undo migrations or data written since. It needs no release approval, because the server
# accepts only a version that was healthy there before.
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib.sh
[[ ${1:-} =~ ^(staging|production)$ ]] || stop 'use: deploy/rollback.sh staging|production [commit]'
[[ ${2:-} =~ ^([0-9a-f]{40})?$ ]] || stop 'give the full commit.'
server_for "$1"
script=/srv/evmarg/current/ops/bin/release.sh
ssh -t "${KEEPALIVE[@]}" "$server" "sudo bash $script rollback $1 ${2:-}" ||
  stop_with_state "$?" "$1" "$script"
