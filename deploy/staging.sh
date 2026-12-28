#!/usr/bin/env bash
# Puts the current commit on staging. Needs EVMARG_STAGING_SSH, and release/evmarg-<commit>.tar.gz or a
# successful CI run on main for this commit.
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib.sh
deploy_release staging
