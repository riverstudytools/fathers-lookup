#!/usr/bin/env bash
# Builds the MCP server as MCP Bundles (.mcpb) that Claude Desktop installs with a double-click
# (Settings ▸ Extensions), each with its own copy of the texts:
#
#   dist/fathers-anf.mcpb    Church Fathers: Ante-Nicene        the writers before the Council of Nicaea (325)
#   dist/fathers-npnf.mcpb   Church Fathers: Nicene and Post-Nicene   the writers from Nicaea on
#   dist/fathers-all.mcpb    Church Fathers: ANF and NPNF       both, in one server whose tools take an era
#   (each with a .sha256)
#
# Install ANF and NPNF side by side to search the whole collection, or only one of them; the all-in-one package
# is for someone who wants a single server (it ranks search results across both eras at once). Which volumes
# belong to which era is volumes.era in fathers.sqlite (work_aliases.json's "era"; tools/split_eras.py).
#
# The server runs on Claude Desktop's own Node with its built-in SQLite (node:sqlite), so the bundles hold no
# compiled code and work on macOS, Windows and Linux.
#
# Usage:
#   ./build_mcpb.sh              build all three
#   ./build_mcpb.sh anf npnf     build only the ones named
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="$ROOT/dist"
WORK="$DIST/mcpb"
DB="$ROOT/fathers.sqlite"
MCPB_CLI="@anthropic-ai/mcpb@2.1.2"

eras=("$@")
[ ${#eras[@]} -gt 0 ] || eras=(anf npnf all)
for e in "${eras[@]}"; do
  case "$e" in anf|npnf|all) ;; -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown package: $e (anf, npnf or all)" >&2; exit 2 ;; esac
done
if [ ! -f "$DB" ]; then
  echo "fathers.sqlite is missing: download it from the latest release or build it (see README.md)" >&2
  exit 1
fi
version="$(node -p "require('$ROOT/node/package.json').version")"
mtime="$(git -C "$ROOT" log -1 --format=%ct 2>/dev/null || date +%s)"

# the server and its two libraries (pure JavaScript), installed once and copied into each bundle
SRV="$WORK/server"
rm -rf "$SRV"
mkdir -p "$SRV"
cp "$ROOT/node/mcp-server.js" "$ROOT/node/fathers-queries.js" "$ROOT/node/open-db.js" "$ROOT/links.json" "$SRV/"
node -e '
  const fs = require("fs");
  const [src, dst] = process.argv.slice(1);
  const p = JSON.parse(fs.readFileSync(src, "utf8"));
  const lock = JSON.parse(fs.readFileSync(src.replace(/package\.json$/, "package-lock.json"), "utf8"));
  // the versions the tests ran with; better-sqlite3 stays out (node:sqlite instead)
  const pin = (n) => lock.packages["node_modules/" + n].version;
  const deps = {};
  for (const n of Object.keys(p.dependencies)) if (n !== "better-sqlite3") deps[n] = pin(n);
  fs.writeFileSync(dst, JSON.stringify({ name: p.name, version: p.version, description: p.description,
    private: true, license: p.license, dependencies: deps }, null, 2) + "\n");
' "$ROOT/node/package.json" "$SRV/package.json"
(cd "$SRV" && npm install --omit=dev --no-audit --no-fund --no-package-lock --loglevel=error >/dev/null)

for e in "${eras[@]}"; do
  B="$WORK/$e"
  rm -rf "$B"
  mkdir -p "$B/data"
  cp -r "$SRV" "$B/server"
  cp "$ROOT/LICENSE" "$B/"
  if [ "$e" = all ]; then
    sqlite3 "$DB" ".backup '$B/data/fathers.sqlite'"
  else
    python3 "$ROOT/tools/split_eras.py" --db "$DB" --era "${e^^}" --out "$B/data/fathers.sqlite"
  fi
  node -e '
    const fs = require("fs");
    const [dst, era, version] = process.argv.slice(1);
    const info = {
      anf: { name: "fathers-anf", display_name: "Church Fathers: Ante-Nicene",
        description: "The Ante-Nicene Fathers (ANF 1–9), the writers before the Council of Nicaea: look up citations, search, check quotations and find where a Bible verse is cited, with printed pages and scans.",
        scope: "the writers before the Council of Nicaea (AD 325): the Ante-Nicene Fathers (ANF 1–9, Schaff edition, text from CCEL) and the public-domain translations of that time imported beside them (Irenaeus’ Demonstration, Origen’s Philocalia, the Marcionite and Anti-Marcionite prologues). Install the Nicene and Post-Nicene package as well to cover the later writers; Claude then uses both." },
      npnf: { name: "fathers-npnf", display_name: "Church Fathers: Nicene and Post-Nicene",
        description: "The Nicene and Post-Nicene Fathers (NPNF¹ and NPNF² 1–14) and later public-domain translations, the writers from the Council of Nicaea on: look up citations, search, check quotations and find where a Bible verse is cited.",
        scope: "the writers from the Council of Nicaea (AD 325) on: the Nicene and Post-Nicene Fathers (NPNF¹ 1–14 and NPNF² 1–14, Schaff edition, text from CCEL), works from Roger Pearse’s Additional Texts (tertullian.org), books scanned at archive.org and Gregory’s Morals on Job, all public domain in the US. Install the Ante-Nicene package as well to cover the earlier writers; Claude then uses both." },
      all: { name: "fathers", display_name: "Church Fathers: ANF and NPNF",
        description: "The Ante-Nicene and the Nicene and Post-Nicene Fathers, with later public-domain translations, in one server: look up citations, search either era or both, check quotations and find where a Bible verse is cited.",
        scope: "both eras in one server: the Ante-Nicene Fathers (ANF 1–9), the Nicene and Post-Nicene Fathers (NPNF¹ and NPNF² 1–14), works from Roger Pearse’s Additional Texts, books scanned at archive.org and Gregory’s Morals on Job. Search, quotation checks and Scripture citations cover both eras unless Claude asks for one (ANF: before the Council of Nicaea; NPNF: from Nicaea on). Install this one instead of the two single-era packages, not beside them." },
    }[era];
    const m = {
      manifest_version: "0.3",
      name: info.name,
      display_name: info.display_name,
      version,
      description: info.description,
      long_description: "Gives Claude the texts of " + info.scope + "\n\nTools: look up a citation (\"AH 3.3.2\", \"Conf. 8.12.29\", \"ANF 1:415\") and get the text with its printed page, page scan and a link; full-text search, by era, date or place of writing; check whether a quotation is really in the Fathers, and where; every place a Bible passage is cited. Claude is told never to quote a Father from memory, to verify quotations first and to cite the printed page with its scan link.\n\nEverything runs on your computer; nothing is sent anywhere.",
      author: { name: "River Study Tools", url: "https://github.com/riverstudytools" },
      repository: { type: "git", url: "https://github.com/riverstudytools/fathers-lookup" },
      homepage: "https://github.com/riverstudytools/fathers-lookup",
      documentation: "https://github.com/riverstudytools/fathers-lookup#readme",
      support: "https://github.com/riverstudytools/fathers-lookup/issues",
      server: {
        type: "node",
        entry_point: "server/mcp-server.js",
        mcp_config: {
          command: "node",
          args: ["${__dirname}/server/mcp-server.js", "--db", "${__dirname}/data/fathers.sqlite", "--links", "${__dirname}/server/links.json"],
        },
      },
      tools: [
        { name: "lookup_reference", description: "A citation to its text, printed page(s), scan and passage link; checks a claimed page" },
        { name: "verify_quote", description: "Is a quotation really in the Fathers? exact, close, loose or not found, with where" },
        { name: "search_fathers", description: "Full-text search of the Fathers’ own text" },
        { name: "scripture_citations", description: "Every place the Fathers cite a Bible verse or passage" },
        { name: "list_works", description: "The works available, with pages, abbreviations and when and where each was written" },
        { name: "list_places", description: "The places and regions the works were written in, for filtering by place" },
      ],
      keywords: ["church fathers", "patristics", "ANF", "NPNF", "early christianity", "bible", "citations"],
      license: "MIT-0 (code); the texts are public domain in the US",
      compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: ">=22.13.0" } },
    };
    fs.writeFileSync(dst, JSON.stringify(m, null, 2) + "\n");
  ' "$B/manifest.json" "$e" "$version"
  # fixed times, so the same input makes the same bundle
  find "$B" -exec touch -h -d "@$mtime" {} +
  out="$DIST/fathers-$e.mcpb"
  rm -f "$out" "$out.sha256"
  npx -y "$MCPB_CLI" pack "$B" "$out" >/dev/null
  (cd "$DIST" && sha256sum "fathers-$e.mcpb" > "fathers-$e.mcpb.sha256")
  echo "packed $out ($(du -h "$out" | cut -f1)), sha256 $(cut -d' ' -f1 "$out.sha256")"
done
