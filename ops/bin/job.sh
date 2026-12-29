#!/usr/bin/env bash
# Run by as_job in ops/lib.sh, inside the systemd job: job.sh <id> <script> [arguments]
# Runs the script, then writes down that it came to its end and how. A script that a signal ended (a code
# above 128) did not come to its end. When this job itself is stopped, nothing is written either.
set -euo pipefail
. "$(dirname "$(realpath "$0")")/../lib.sh"
code=0
/bin/bash "${@:2}" || code=$?
((code > 128)) || printf '%s ended %s\n' "$1" "$code" >>"$CHANGES"
exit "$code"
