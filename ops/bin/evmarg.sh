#!/usr/bin/env bash
# Installed as /usr/local/lib/evmarg/evmarg. Runs a maintainer command as evmarg_command.
# sudo puts the maintainer's own account in SUDO_USER, and that cannot be typed (FC-11).
set -euo pipefail
cd /
export NODE_ENV=production
export DATABASE_URL='postgresql://evmarg_command@/evmarg?host=/var/run/postgresql'
exec node /srv/evmarg/current/api/dist/evmarg.js "$@"
