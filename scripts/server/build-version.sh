#!/bin/bash
# Makes one version of CARDLOT ready next to the others: its code, packages and screens. setup.sh and cardlot-update run
# this, as root. Nobody uses the version yet, so it can take its time, and be done again when it stopped halfway.
#     bash build-version.sh <commit id>
set -euo pipefail

CODE_DIR=/opt/cardlot
VERSIONS_DIR=/opt/cardlot-versions
[[ ${1:-} =~ ^[0-9a-f]{40}$ ]] || { echo "Give the full commit id." >&2; exit 1; }
version_dir="$VERSIONS_DIR/$1"
[[ ! -e $version_dir/.built ]] || exit 0

umask 022 # Caddy and CARDLOT, which are other users, have to read it
mkdir -p "$VERSIONS_DIR"/{business,screens/assets}
rm -rf "$version_dir"
git -C "$CODE_DIR" worktree prune
git -C "$CODE_DIR" worktree add --quiet --detach "$version_dir" "$1"

cd "$version_dir/backend"
python3 -m venv .venv
.venv/bin/pip install --quiet -e .
cd "$version_dir/frontend"
npm ci --no-fund --no-audit
npm run build
rm -rf node_modules # only the finished screens are used, and this is most of the version's size
cp -r dist/assets/. "$VERSIONS_DIR/screens/assets/"
touch "$version_dir/.built"
