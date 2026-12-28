#!/usr/bin/env bash
# The only route to production. Keep the release check first.
# Needs EVMARG_PRODUCTION_SSH and a signed-in GitHub CLI. The archive comes straight from the CI run on
# main for this commit. An archive in release/ is never used.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 .agency/agency.py check release

. deploy/lib.sh
# The check is about the commit that is checked out at that moment, and does not print it. So the commit
# is read, and then checked: only this one is sent, also when the folder changes to another in between.
commit=$(git rev-parse HEAD)
python3 .agency/agency.py check release
deploy_release production "$commit"
