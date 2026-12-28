#!/bin/sh
# Installed as /usr/local/bin/evmarg, for accounts in the group evmarg-maintainers.
exec sudo -n -u evmarg_command /usr/local/lib/evmarg/evmarg "$@"
