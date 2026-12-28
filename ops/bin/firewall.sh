#!/usr/bin/env bash
# The firewall and the monthly transfer cap (architecture, section 2). Run by evmarg-firewall.service.
#   load   puts the rules in place, with what was already sent this month
#   save   writes down what was sent, so that a restart does not forget it
#   sent   prints the bytes sent this month
#   set <GiB>   corrects the count, for example to the provider's own
set -euo pipefail
. "$(dirname "$(realpath "$0")")/../lib.sh"

readonly SENT="$STATE/transfer" # "2026-12 123456": the month (UTC) and the bytes
readonly GIB=$((1024 * 1024 * 1024))

readable() { [[ -f $SENT && $(cat "$SENT") =~ ^[0-9]{4}-[0-9]{2}\ [0-9]{1,15}$ ]]; }

saved() {
  local month bytes
  if readable; then
    read -r month bytes <"$SENT"
    if [[ $month == "$(date -u +%Y-%m)" ]]; then echo "$bytes"; else echo 0; fi
  elif [[ -e $SENT ]]; then
    # Unknown is not zero, or a whole new allowance would be open. This switches the map off and raises
    # an alert, and the site stays up.
    say "$SENT is damaged. The allowance counts as used. To correct it: firewall.sh set <GiB>" >&2
    echo $((allowance_gib * GIB))
  else
    echo 0
  fi
}

counted() { # nothing when the rules are not loaded
  { nft list counter inet evmarg sent 2>/dev/null || true; } |
    sed -n 's/.* bytes \([0-9][0-9]*\).*/\1/p'
}

write() { # <bytes>
  printf '%s %s\n' "$(date -u +%Y-%m)" "$1" >"$SENT.new"
  sync "$SENT.new"
  mv "$SENT.new" "$SENT"
}

save() {
  local bytes
  bytes=$(counted)
  [[ -n $bytes ]] || fail 'the firewall rules are not loaded.'
  # A new month starts from zero, in the file and in the rules.
  if readable && [[ $(cut -d' ' -f1 "$SENT") != "$(date -u +%Y-%m)" ]]; then
    write 0
    rules
  else
    write "$bytes"
  fi
}

rules() {
  local used cap in_quota
  load_settings
  used=$(saved)
  cap=$(((allowance_gib + extra_gib) * GIB))
  # The kernel refuses a quota with more used than its size, and then no rule at all would load. A quota
  # that is exactly used up already counts as "over".
  in_quota=$((used < cap ? used : cap))
  # One file is one change: there is no moment without rules.
  nft -f - <<EOF
table inet evmarg
delete table inet evmarg
table inet evmarg {
  counter sent { packets 0 bytes $used }
  quota cap { over $cap bytes used $in_quota bytes }

  chain input {
    type filter hook input priority filter; policy drop;
    iif lo accept
    ct state established,related accept
    ct state invalid drop
    meta l4proto { icmp, ipv6-icmp } accept
    tcp dport { 22, 80, 443 } accept
  }
  chain forward {
    type filter hook forward priority filter; policy drop;
  }
  chain output {
    type filter hook output priority filter; policy accept;
    oif lo accept
    quota name cap goto capped
    counter name sent
  }
  # Above the cap only SSH still gets out, and the messages IPv6 needs to work at all. What is dropped
  # was not sent, so it is not counted.
  chain capped {
    tcp sport 22 counter name sent accept
    icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert, nd-router-solicit } counter name sent accept
    drop
  }
}
EOF
}

require_root
mkdir -p "$STATE"
exec 8>/run/evmarg-firewall.lock
flock 8 # two timers and a person can come here at the same time
case ${1:-} in
  load)
    # Keep what was counted since the last save.
    if [[ -n $(counted) ]]; then save; fi
    rules
    ;;
  save) save ;;
  sent) counted ;;
  set)
    [[ ${2:-} =~ ^(0|[1-9][0-9]{0,6})$ ]] || fail 'use: firewall.sh set <GiB, a whole number>'
    write $(($2 * GIB))
    rules
    ;;
  *) fail 'use: firewall.sh load|save|sent|set <GiB>' ;;
esac
