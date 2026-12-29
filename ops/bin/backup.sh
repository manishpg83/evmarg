#!/usr/bin/env bash
# Writes a database dump to /var/backups/evmarg and proves that it can be read.
#   backup.sh [nightly|before-release|by-hand]      prints the file name as its last line
# Dumps older than 14 days are deleted, but only after a new one is safe. What a crash left behind also
# holds staff names: a cut-off dump goes after a day, and the nightly run deletes a restore's own copies.
set -euo pipefail
. "$(dirname "$(realpath "$0")")/../lib.sh"
require_root

reason=${1:-nightly}
[[ $reason =~ ^(nightly|before-release|by-hand)$ ]] || fail 'use: backup.sh [nightly|before-release|by-hand]'
install -d -m 0700 -o root -g root "$BACKUPS"
file="$BACKUPS/evmarg-$(date -u +%Y%m%dT%H%M%SZ)-$reason.dump"

problem='The database backup failed.'
finish() {
  local code=$?
  rm -f "$file.partial"
  # To standard error: after a failed dump, standard output still goes to the unfinished file.
  if ((code != 0)); then report backup problem "$problem" >&2; fi
}
trap finish EXIT
umask 077

as_postgres pg_dump --format=custom --dbname="$DATABASE" >"$file.partial"
# Reads the whole dump, not only its list of contents.
as_postgres pg_restore --file=- <"$file.partial" >/dev/null
sync "$file.partial"
mv "$file.partial" "$file"

# From here on the backup is safe. An old copy that cannot be deleted is reported, but it must not make
# this backup, and the release that waits for it, fail.
problem='The backup was made, but the script ended early.'
deleted=yes
find "$BACKUPS" -maxdepth 1 -name 'evmarg-*.dump' -mmin +$((14 * 24 * 60)) -delete || deleted=no
# No backup takes a day, so these are not being written now.
find "$BACKUPS" -maxdepth 1 -name 'evmarg-*.dump.partial' -mmin +$((24 * 60)) -delete || deleted=no
if [[ $reason == nightly ]]; then
  # While a release or restore holds the lock, this waits until the next night.
  if try_lock; then drop_restore_copies || deleted=no; fi
  exec 9>&-
fi

if [[ $deleted == yes ]]; then
  report backup ok "Backup made, $(stat -c %s "$file") bytes."
else
  report backup problem 'The backup was made, but old copies of the data could not be deleted.'
fi
say "$file"
