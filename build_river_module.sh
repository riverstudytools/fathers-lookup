#!/usr/bin/env bash
# Builds the River Bible module (see River's modules/README.md) from river/, the query module,
# links.json and fathers.sqlite:
#
#   dist/fathers/                          the module folder
#   dist/fathers-river-module.tar.gz       the package River installs (Settings ▸ Modules)
#   dist/fathers-river-module.tar.gz.sha256
#
# Usage:
#   ./build_river_module.sh                  build the folder and the package
#   ./build_river_module.sh --no-archive     build the folder only (enough for the tests)
#   ./build_river_module.sh --install DIR    also copy the module into DIR/fathers, for example a
#                                            River website's modules/ folder (restart River after)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="$ROOT/dist"
MOD="$DIST/fathers"
PKG="fathers-river-module.tar.gz"
DB="$ROOT/fathers.sqlite"

archive=1
install_dir=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-archive) archive=0 ;;
    --install) shift; install_dir="${1:?--install needs a folder}" ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done

if [ ! -f "$DB" ]; then
  echo "fathers.sqlite is missing: download it from the latest release or build it (see README.md)" >&2
  exit 1
fi
version="$(node -p "require('$ROOT/node/package.json').version")"

rm -rf "$MOD"
mkdir -p "$MOD"
cp "$ROOT/river/server.js" "$ROOT/river/documents.js" "$ROOT/river/ui.js" "$ROOT/river/ui.css" "$MOD/"
cp "$ROOT/node/fathers-queries.js" "$ROOT/links.json" "$ROOT/LICENSE" "$MOD/"
# A consistent copy even if something has the database open.
if command -v sqlite3 >/dev/null; then
  sqlite3 "$DB" ".backup '$MOD/fathers.sqlite'"
else
  cp "$DB" "$MOD/fathers.sqlite"
fi
# The manifest's version comes from node/package.json, so the two can't drift apart.
node -e '
  const fs = require("fs");
  const [src, dst, version] = process.argv.slice(1);
  const m = JSON.parse(fs.readFileSync(src, "utf8"));
  m.version = version;
  fs.writeFileSync(dst, JSON.stringify(m, null, 2) + "\n");
' "$ROOT/river/manifest.json" "$MOD/manifest.json" "$version"
chmod -R u=rwX,go=rX "$MOD"
echo "built $MOD (version $version, $(du -sh "$MOD" | cut -f1))"

if [ "$archive" = 1 ]; then
  rm -f "$DIST/$PKG" "$DIST/$PKG.sha256"
  # Ordinary files only, sorted, with fixed owners and times, so the same input makes the same package.
  mtime="$(git -C "$ROOT" log -1 --format=%ct 2>/dev/null || date +%s)"
  tar -C "$DIST" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$mtime" --format=ustar -cf - fathers \
    | gzip -n -9 > "$DIST/$PKG"
  (cd "$DIST" && sha256sum "$PKG" > "$PKG.sha256")
  echo "packed $DIST/$PKG ($(du -h "$DIST/$PKG" | cut -f1)), sha256 $(cut -d' ' -f1 "$DIST/$PKG.sha256")"
fi

if [ -n "$install_dir" ]; then
  [ -d "$install_dir" ] || { echo "no such folder: $install_dir" >&2; exit 1; }
  target="$(cd "$install_dir" && pwd)/fathers"
  tmp="$(mktemp -d "$install_dir/.fathers-new-XXXXXX")"
  cp -r "$MOD/." "$tmp/"
  rm -rf "$target"
  mv "$tmp" "$target"
  echo "installed into $target; restart River (or reload its modules) to pick it up"
fi
