#!/usr/bin/env bash
# The only route to production. Keep the release check first.
# Needs EVMARG_PRODUCTION_SSH and a signed-in GitHub CLI. The archive comes straight from the CI run on
# main for this commit. An archive in release/ is never used.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 .agency/agency.py check release

. deploy/lib.sh
deploy_release production
