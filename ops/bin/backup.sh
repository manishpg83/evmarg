#!/usr/bin/env bash
# Writes a database dump to /var/backups/evmarg and proves that it can be read.
#   backup.sh [nightly|before-release|by-hand]      prints the file name as its last line
# Dumps older than 14 days are deleted, but only after a new one is safe.
set -euo pipefail
. "$(dirname "$(realpath "$0")")/../lib.sh"
require_root

reason=${1:-nightly}
[[ $reason =~ ^(nightly|before-release|by-hand)$ ]] || fail 'use: backup.sh [nightly|before-release|by-hand]'
install -d -m 0700 -o root -g root "$BACKUPS"
file="$BACKUPS/evmarg-$(date -u +%Y%m%dT%H%M%SZ)-$reason.dump"

finish() {
  local code=$?
  rm -f "$file.partial"
  # To standard error: after a failed dump, standard output still goes to the unfinished file.
  if ((code != 0)); then report backup problem 'The database backup failed.' >&2; fi
}
trap finish EXIT
umask 077

as_postgres pg_dump --format=custom --dbname="$DATABASE" >"$file.partial"
# Reads the whole dump, not only its list of contents.
as_postgres pg_restore --file=- <"$file.partial" >/dev/null
sync "$file.partial"
mv "$file.partial" "$file"
find "$BACKUPS" -maxdepth 1 -name 'evmarg-*.dump' -mmin +$((14 * 24 * 60)) -delete

report backup ok "Backup made, $(stat -c %s "$file") bytes."
say "$file"
