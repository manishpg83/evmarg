# Running the EVMarg server

One Ubuntu 26.04 server, as in sections 2, 5 and 8 of `docs/architecture/architecture.md`.
The scripts in `deploy/` run on the operator's computer. Everything in `ops/` runs on the server, from
the release that is live, so its settings change with each release and go back with a rollback.

## What a person must supply

| Item                                                                | Where it goes                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| A server, after a yes to its cost, and an SSH key with a passphrase | The hosting account                                                                   |
| The server's name for SSH                                           | `~/.ssh/config`, then `EVMARG_STAGING_SSH` or `EVMARG_PRODUCTION_SSH` holds that name |
| The address of the site, and the plan's transfer allowance          | `/etc/evmarg/settings`, from `settings.example`                                       |
| The site password                                                   | `/etc/evmarg/htpasswd`                                                                |
| `HEALTHCHECK_URL`, a secret                                         | `/etc/evmarg/secrets`: `https://hc-ping.com/<ping key>`, without a check name         |
| Six checks at Healthchecks.io                                       | See "Alerts" below for their names                                                    |
| An uptime check                                                     | DigitalOcean Uptime, on `https://<site>/api/v1/health`. It needs no password          |
| Spend alerts                                                        | The hosting account, at 80%, 100% and 120%                                            |

## Set up a new server

1. As root: make each maintainer's own account, with their SSH key. Give the right to use `sudo` only to
   the person who deploys: with it, somebody can act under another name or change the database directly,
   so the audit log no longer proves who did what. The `evmarg` command does not need it. Turn off
   sign-in by password and by root in `/etc/ssh/sshd_config.d/`. Keep SSH on port 22: the firewall
   opens only 22, 80 and 443, and the setup stops when SSH is not on 22.
2. Install `nginx`, `postgresql-18`, `nftables`, `logrotate` and `certbot` from Ubuntu. Install Node.js 24
   from [NodeSource](https://github.com/nodesource/distributions) (`node_24.x`), because Ubuntu 26.04 has
   version 22. Nothing else may manage the firewall: the setup stops while the service `ufw` or `nftables`
   is enabled.
3. Make the files:

   ```bash
   sudo install -d /etc/evmarg
   sudo nano /etc/evmarg/settings      # from ops/settings.example
   sudo sh -c 'umask 077; printf "evmarg:%s\n" "$(openssl passwd -6)" > /etc/evmarg/htpasswd'
   sudo sh -c 'umask 077; cat > /etc/evmarg/secrets'      # HEALTHCHECK_URL=..., then Ctrl+D
   ```

4. Deploy to it (below). This makes the accounts, the database, the jobs and the firewall. Until step 5
   the site has a temporary certificate, and browsers warn about it.
5. Get the real certificate, then run the setup again so that nginx uses it:

   ```bash
   sudo certbot certonly --webroot -w /var/lib/evmarg/acme -d <site> --deploy-hook "systemctl reload nginx"
   sudo bash /srv/evmarg/current/ops/setup.sh services
   ```

6. Copy the map file to `/srv/evmarg/tiles/`. Its name must be the one in `api/src/http/map.ts`.
7. Let maintainers use the `evmarg` command: `sudo usermod -aG evmarg-maintainers <account>`. It also
   refuses anyone who is not a maintainer in the `staff` table. **How the first one gets there is not
   decided yet**, and until then no import can be made.
8. Try the restore. The dump from the first release is from before there were tables, so make a new one:

   ```bash
   sudo bash /srv/evmarg/current/ops/bin/backup.sh by-hand
   sudo bash /srv/evmarg/current/ops/bin/restore.sh test
   ```

## Release and rollback

The archive is `evmarg-<commit>.tar.gz`. CI makes it for each commit pushed to `main`, and GitHub keeps it 14
days. The scripts fetch it with the GitHub CLI (`gh auth login` once), from a successful CI run on `main`
for exactly that commit. Without such a run they stop. So release from `main` itself: a merge makes a new
commit, and only that one has an archive.

For staging only, an archive in `release/` goes first. Make it from a committed tree:
`npm run build && npm run release:build`. The production script never uses `release/`. Rehearse a real
release without that file, so that staging gets the archive that production will get.

```bash
EVMARG_STAGING_SSH=<name> bash deploy/staging.sh
EVMARG_STAGING_SSH=<name> bash deploy/rollback.sh staging
```

A release backs up the database, runs the migrations, points the `current` link at the new version,
restarts it, checks its health and makes one search. A failed backup or migration stops it before the
running version is touched. A failed check puts the earlier healthy version back.

The change runs on the server as the systemd job `evmarg-change`. **Ctrl+C or a lost connection does not
stop it.** It ends healthy, or goes back by itself. To see what runs and how the last change ended:

```bash
ssh -t <name> sudo bash /srv/evmarg/current/ops/bin/release.sh status
```

Only a restart of the server in the middle can leave a version that was not checked. The status then says
"never passed its check". Run the rollback.

While the API restarts, visitors get "unavailable". This is short, but it can last about 20 seconds when a
request holds the old API open: systemd then ends it. The release waits for this.

A rollback goes only to a version that was healthy on this server, and returns by itself when that version
is not healthy now. A second rollback in a row needs the commit, so that it cannot bring back the version
you just left.

A rollback never undoes migrations or data. So a migration may only add. What it replaces is removed in a
later release.

## Backup and restore

Each night at 01:30 in India, and before each release, a dump goes to `/var/backups/evmarg`. Dumps are kept
14 days. Once a month and before each release, copy the newest to an encrypted disk of your own:

```bash
ssh -t <name> 'sudo sh -c "install -m 0600 -o \$SUDO_USER \$(ls /var/backups/evmarg/*.dump | tail -n 1) /home/\$SUDO_USER/evmarg.dump"'
scp <name>:evmarg.dump .
ssh <name> 'rm evmarg.dump'
```

```bash
sudo bash /srv/evmarg/current/ops/bin/backup.sh by-hand
sudo bash /srv/evmarg/current/ops/bin/restore.sh test [file]           # changes nothing
sudo bash /srv/evmarg/current/ops/bin/restore.sh replace-live <file>   # keeps the old data beside it
```

On a new server, do steps 1 to 4 above first, then `replace-live` with your copy.

## The transfer cap

| Sent this month                      | What happens                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| 80% of `TRANSFER_ALLOWANCE_GIB`      | An alert                                                                           |
| 95%                                  | The map is switched off. It comes back in the new month, or when the setting rises |
| All of it, plus `TRANSFER_EXTRA_GIB` | Everything except SSH stops                                                        |

The month is counted in UTC, on the server, and saved every 5 minutes. A crash forgets at most what was sent
since then. The provider's own count decides the bill, so compare the two in the first month. To correct
ours: `sudo bash /srv/evmarg/current/ops/bin/firewall.sh set <GiB>`. If the saved count is damaged, the
allowance counts as used until you correct it: the map is off, and the site stays up.

To open the site again early, raise a setting and run `sudo systemctl reload evmarg-firewall`.

nginx does not run without the firewall. So a mistake in `/etc/evmarg/settings` keeps the site off after a
restart. Correct it, then run `sudo systemctl start nginx`.

## Alerts

The jobs report to Healthchecks.io, which emails when a check reports a problem or stops reporting. The
last result is also in `journalctl -u evmarg-hourly -u evmarg-daily -u evmarg-backup`.

| Check      | Period | Reports a problem when                                                                                   |
| ---------- | ------ | -------------------------------------------------------------------------------------------------------- |
| `transfer` | Hour   | 80% of the transfer allowance was sent, the firewall is not loaded, or the settings are not valid        |
| `imports`  | Hour   | An import was refused or failed (FC-8, BR-9). It names the source. The reasons are in `import_run`       |
| `server`   | Hour   | The site does not answer, the API logged errors, the disk is 80% full or the certificate ends in 14 days |
| `daily`    | Day    | More than 20 requests were refused (FC-12), or names older than 24 months could not be cleared           |
| `areas`    | Day    | More than 20% of an area's visible stations are older than 180 days (FC-17). It names each area          |
| `backup`   | Day    | The nightly backup, or one before a release, failed                                                      |

A check that already reports a problem sends no second email for a new one, except `areas`, so repair the
first soon.

Before launch, make each check fail once and read the email. The one from `areas` must name the area. If
it does not, the architecture asks for one check for each covered area.

An import leaves no record, and so no alert, when its source is unknown, its file is over 5 MB, or another
change was running. The maintainer then sees the refusal only on the screen.

## Logs

| Log                          | Holds                                                               | Kept              |
| ---------------------------- | ------------------------------------------------------------------- | ----------------- |
| `/var/log/evmarg/access.log` | Time, IP address, method, page type, status, size, duration         | 180 days          |
| `journalctl -u evmarg-api`   | The API's errors: request ID, code and stack                        | 180 days, or 1 GB |
| `/var/log/nginx/error.log`   | nginx starting, stopping and process errors. Nothing about requests | As Ubuntu sets it |

Never raise the level of `error_log` in `nginx/evmarg.conf`, or change `postgresql.conf` here, to find a
fault on a live server: both would start to write coordinates and place names.
