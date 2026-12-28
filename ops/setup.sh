#!/usr/bin/env bash
# Brings the server in line with this release. release.sh runs it; it can run again at any time.
#   setup.sh base       accounts, folders, database. Does not touch the running site
#   setup.sh services   firewall, jobs, logs, API and nginx, from this release
set -euo pipefail
ops=$(dirname "$(realpath "$0")")
. "$ops/lib.sh"
require_root
load_settings

base() {
  local tool version user log
  for tool in curl flock logrotate nft nginx node openssl psql ss; do
    command -v "$tool" >/dev/null || fail "$tool is not installed. See ops/README.md."
  done
  # Either would remove or overrule the transfer cap. "nft" itself needs no service.
  if systemctl is-enabled --quiet ufw nftables 2>/dev/null; then
    fail 'another firewall is on. Run: sudo systemctl disable ufw nftables'
  fi
  # The firewall opens port 22 only, so SSH on another port would lock everybody out.
  [[ -n $(ss -Hltn 'sport = :22') ]] || fail 'SSH does not listen on port 22. See ops/README.md, step 1.'
  version=$(node --version)
  [[ $version =~ ^v24\. ]] || fail "Node.js 24 is needed, and this is $version."

  for user in evmarg_owner evmarg_api evmarg_command; do
    id "$user" >/dev/null 2>&1 ||
      useradd --system --user-group --no-create-home --home-dir /nonexistent \
        --shell /usr/sbin/nologin "$user"
  done
  getent group evmarg-maintainers >/dev/null || groupadd --system evmarg-maintainers

  install -d -m 0755 "$SITE" "$SITE/releases" "$SITE/tiles" "$STATE" "$STATE/acme" "$CONFIG"
  install -d -m 0700 "$BACKUPS"
  if [[ -e $CONFIG/secrets ]]; then
    chown root:root "$CONFIG/secrets"
    chmod 0600 "$CONFIG/secrets"
  fi
  # After a rotation the workers of nginx open the files themselves, so www-data must get into the
  # folder. The files hold IP addresses and are closed to others.
  install -d -m 0755 -g adm "$LOGS"
  for log in access.log error.log; do
    [[ -e $LOGS/$log ]] || install -m 0640 -o www-data -g adm /dev/null "$LOGS/$log"
  done

  database
}

database_settings_run() {
  local wanted names running
  wanted=$(sed -nE "s/^([a-z_]+) = '?([^']*)'?\$/\1=\2/p" "$ops/postgresql.conf" | sort)
  names=$(cut -d= -f1 <<<"$wanted" | paste -sd ,)
  running=$(sql postgres "SELECT name || '=' || setting FROM pg_settings
    WHERE name = ANY (string_to_array('$names', ','))" 2>/dev/null | sort) && [[ $running == "$wanted" ]]
}

database() {
  local dir role i
  for dir in /etc/postgresql/18/*/; do break; done
  [[ -d ${dir}conf.d ]] || fail 'PostgreSQL 18 is not installed. See ops/README.md.'
  # What PostgreSQL runs with counts, not the file: an earlier restart may have failed.
  install -m 0644 "$ops/postgresql.conf" "${dir}conf.d/evmarg.conf"
  if ! database_settings_run; then
    systemctl restart postgresql
    for ((i = 0; i < 15; i++)); do
      if database_settings_run; then break; fi
      sleep 1
    done
    database_settings_run || fail 'PostgreSQL does not run with ops/postgresql.conf. See its log.'
  fi
  # Each role is the Linux user of the same name, so none has a password.
  for role in evmarg_owner evmarg_api evmarg_command; do
    [[ $(sql postgres "SELECT count(*) FROM pg_roles WHERE rolname = '$role'") == 1 ]] ||
      sql postgres "CREATE ROLE $role LOGIN"
  done
  [[ $(sql postgres "SELECT count(*) FROM pg_database WHERE datname = '$DATABASE'") == 1 ]] ||
    create_database "$DATABASE"
}

services() {
  local unit
  # First the firewall: nothing is served before the cap is in place.
  for unit in "$ops"/systemd/*.service "$ops"/systemd/*.timer; do
    install -m 0644 "$unit" /etc/systemd/system/
  done
  install -D -m 0644 "$ops/systemd/nginx.conf" /etc/systemd/system/nginx.service.d/evmarg.conf
  systemctl daemon-reload
  systemctl enable --quiet evmarg-firewall evmarg-api
  systemctl reload-or-restart evmarg-firewall

  install -D -m 0644 "$ops/systemd/journald.conf" /etc/systemd/journald.conf.d/evmarg.conf
  systemctl restart systemd-journald
  install -m 0644 "$ops/logrotate.conf" /etc/logrotate.d/evmarg

  install -D -m 0755 "$ops/bin/evmarg.sh" /usr/local/lib/evmarg/evmarg
  install -m 0755 "$ops/bin/evmarg-sudo.sh" /usr/local/bin/evmarg
  visudo -cqf "$ops/sudoers" || fail 'ops/sudoers is not valid.'
  install -m 0440 "$ops/sudoers" /etc/sudoers.d/evmarg

  systemctl restart evmarg-api
  nginx_files
  systemctl enable --quiet --now evmarg-{count,hourly,daily,backup}.timer
}

nginx_files() {
  local password=''
  if [[ $site_password == on ]]; then
    [[ -s $CONFIG/htpasswd ]] || fail "$CONFIG/htpasswd is missing. See ops/README.md."
    chown root:www-data "$CONFIG/htpasswd"
    chmod 0640 "$CONFIG/htpasswd"
    # The server itself needs no password, so that a release can check the pages.
    password="    satisfy any; allow 127.0.0.1; deny all;"
    password+=" auth_basic \"EVMarg\"; auth_basic_user_file $CONFIG/htpasswd;"
  fi
  if [[ ! -f $CONFIG/tls/fullchain.pem ]]; then
    # Lets nginx start before the first real certificate. Browsers warn about it.
    install -d -m 0700 "$CONFIG/tls"
    openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=$domain" \
      -keyout "$CONFIG/tls/privkey.pem" -out "$CONFIG/tls/fullchain.pem" 2>/dev/null
  fi

  install -d -m 0755 /etc/nginx/evmarg
  install -m 0644 "$ops"/nginx/{errors,headers,proxy}.conf /etc/nginx/evmarg/
  if [[ $site_password == on ]]; then
    echo 'add_header X-Robots-Tag "noindex, nofollow" always;'
  fi >/etc/nginx/evmarg/robots.conf
  sed -e "s|@DOMAIN@|$domain|g" -e "s|@TLS@|$(tls_dir)|g" -e "s|^@PASSWORD@\$|$password|" \
    "$ops/nginx/evmarg.conf" >/etc/nginx/conf.d/evmarg.conf
  # Ubuntu's example site would log full addresses.
  rm -f /etc/nginx/sites-enabled/default
  nginx -t -q || fail 'nginx refuses the new settings. It still runs with the old ones.'
  systemctl enable --quiet nginx
  systemctl reload-or-restart nginx
}

case ${1:-} in
  base) base ;;
  services) services ;;
  *) fail 'use: setup.sh base|services' ;;
esac
