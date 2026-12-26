#!/bin/bash
# Sets CARDLOT up on a new Ubuntu 26.04 server, ready to open at its own web address (docs/ONLINE.md). Run as root:
#
#     bash /opt/cardlot/scripts/server/setup.sh <web address> <time zone>
#     bash /opt/cardlot/scripts/server/setup.sh cards.example.com America/New_York
#
# Safe to run again, for example after it stopped halfway: it never touches the data or settings that are there.
set -euo pipefail

CODE_DIR=/opt/cardlot
VERSIONS_DIR=/opt/cardlot-versions # what runs: each business has a version of its own (build-version.sh)
DATA_DIR=/var/lib/cardlot # each business gets a folder of its own in it (cardlot@.service)
DESK_DIR=/var/lib/cardlot-desk
SETTINGS_FILE=/etc/cardlot/settings.env
SERVER_FILES="$CODE_DIR/scripts/server"
SWAP_FILE=/swapfile
SWAP_SIZE=2G # building the screens needs more memory than the smallest server has
HEALTH_URL=http://127.0.0.1:8000/health # says ok once every business is open
START_WAIT_SECONDS=60

stop() {
  echo "Stopped: $1" >&2
  exit 1
}

check_what_was_typed() {
  [[ $EUID -eq 0 ]] || stop "run this as root (put sudo in front)."
  [[ $# -eq 2 ]] || stop "give the web address and the time zone, such as: setup.sh cards.example.com America/New_York"
  [[ $1 =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] ||
    stop "\"$1\" is not a web address. Leave out https:// and use small letters, such as cards.example.com"
  [[ $2 != /* && $2 != *..* && -f /usr/share/zoneinfo/$2 ]] ||
    stop "\"$2\" is not a time zone. \"timedatectl list-timezones\" lists them."
  [[ -f $SERVER_FILES/setup.sh ]] || stop "the code has to be in $CODE_DIR (docs/ONLINE.md, step 3)."
}

add_swap() {
  [[ -z $(swapon --noheadings) && ! -e $SWAP_FILE ]] || return 0
  fallocate -l "$SWAP_SIZE" "$SWAP_FILE"
  chmod 600 "$SWAP_FILE"
  mkswap "$SWAP_FILE" >/dev/null
  swapon "$SWAP_FILE"
  echo "$SWAP_FILE none swap sw 0 0" >>/etc/fstab
}

install_programs() {
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get install -qy curl git gnupg nodejs npm polkitd python3-venv restic
  # Caddy's own packages (https://caddyserver.com/docs/install): Ubuntu's is years old, and this one faces the internet.
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key |
    gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -qy caddy
}

add_cardlot_users() {
  id cardlot &>/dev/null || useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin cardlot
  id cardlot-desk &>/dev/null || useradd --system --home-dir "$DESK_DIR" --shell /usr/sbin/nologin cardlot-desk
  # The code belongs to root, so CARDLOT can't change it. Git then wants to hear that reading it is fine.
  grep -qxF "$CODE_DIR" <<<"$(git config --system --get-all safe.directory)" ||
    git config --system --add safe.directory "$CODE_DIR"
  grep -qxF "$VERSIONS_DIR/*" <<<"$(git config --system --get-all safe.directory)" ||
    git config --system --add safe.directory "$VERSIONS_DIR/*"
}

write_settings() {
  [[ ! -e $SETTINGS_FILE ]] || return 0
  install -d -m 700 "$(dirname "$SETTINGS_FILE")"
  (
    umask 077
    cat >"$SETTINGS_FILE" <<SETTINGS
# CARDLOT's settings on this server. backend/cardlot/config.py says what each one does. The keys for eBay, the bank and
# the others go here too. Every business on this server gets them. After a change: systemctl restart cardlot
CARDLOT_ONLINE=on
CARDLOT_SIGN_IN=on
CARDLOT_ADDRESS=https://$1
SETTINGS
  )
}

build_cardlot() {
  # Later versions come with cardlot-update, which moves this link too.
  [[ ! -e $VERSIONS_DIR/desk ]] || return 0
  local version
  version=$(git -C "$CODE_DIR" rev-parse HEAD)
  bash "$SERVER_FILES/build-version.sh" "$version"
  ln -sfn "$VERSIONS_DIR/$version" "$VERSIONS_DIR/desk"
}

start_cardlot() {
  install -m 644 "$SERVER_FILES"/*.{service,timer} /etc/systemd/system/
  install -m 644 "$SERVER_FILES/cardlot-desk.rules" /etc/polkit-1/rules.d/
  install -m 755 "$SERVER_FILES"/cardlot-{desk,manage,offsite,update} /usr/local/bin/
  systemctl daemon-reload
  systemctl enable --quiet cardlot
  systemctl enable --quiet --now cardlot-offsite.timer # does nothing until its settings are there
  systemctl restart cardlot
  curl -fsS --retry "$START_WAIT_SECONDS" --retry-delay 1 --retry-connrefused "$HEALTH_URL" >/dev/null ||
    stop "CARDLOT doesn't answer. \"journalctl -u cardlot -n 50\" says why."
}

open_to_the_internet() {
  sed "s/^CARDLOT_ADDRESS /$1 /" "$SERVER_FILES/Caddyfile" >/etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  systemctl enable --quiet caddy
  systemctl restart caddy
}

check_what_was_typed "$@"
umask 022
timedatectl set-timezone "$2" # CARDLOT takes "today" from the server's clock
add_swap
install_programs
add_cardlot_users
write_settings "$1"
build_cardlot
start_cardlot
open_to_the_internet "$1" # last, so nothing is on the internet before it works

echo
echo "CARDLOT runs at https://$1. The first visit can take a minute, while the certificate is made."
echo "Make the first business with: cardlot-desk add \"<Business name>\" <owner's email> <owner's username> --name \"<Owner's Name>\""
