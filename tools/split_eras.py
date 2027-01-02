#!/usr/bin/env python3
"""
split_eras.py — make a database that holds one era of fathers.sqlite: ANF (the writers before the Council of
Nicaea, 325) or NPNF (from Nicaea on), as volumes.era records it (work_aliases.json's "era", set by
import_ccel_thml.py). The .mcpb packages bundle these, so each era's package carries only its own volumes.

    python3 tools/split_eras.py --db fathers.sqlite --era ANF --out dist/fathers-anf.sqlite

The author aliases stay whole (they are shared by every volume); everything that belongs to the other era's
volumes goes, the search index is rebuilt and the file compacted.
"""
import argparse
import os
import shutil
import sqlite3
import sys


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default="fathers.sqlite")
    ap.add_argument("--era", required=True, choices=["ANF", "NPNF"])
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    if os.path.abspath(args.out) == os.path.abspath(args.db):
        sys.exit("--out must be a new file, not the database itself")

    tmp = args.out + ".tmp"
    shutil.copyfile(args.db, tmp)
    con = sqlite3.connect(tmp)
    cols = {r[1] for r in con.execute("PRAGMA table_info(volumes)")}
    if "era" not in cols:
        sys.exit("this database has no volumes.era: run import_ccel_thml.py --set-eras first")
    if con.execute("SELECT COUNT(*) FROM volumes WHERE era IS NULL OR era NOT IN ('ANF', 'NPNF')").fetchone()[0]:
        sys.exit("a volume has no era: run import_ccel_thml.py --set-eras first")

    con.execute("CREATE TEMP TABLE gone_vols AS SELECT vol_id FROM volumes WHERE era <> ?", (args.era,))
    con.execute("CREATE TEMP TABLE gone_works AS SELECT work_id FROM works WHERE vol_id IN (SELECT vol_id FROM gone_vols)")
    tables = [r[0] for r in con.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'paragraphs_fts%' AND name NOT LIKE 'sqlite_%'")]
    for t in tables:
        tcols = {r[1] for r in con.execute(f"PRAGMA table_info({t})")}
        if "vol_id" in tcols:
            con.execute(f"DELETE FROM {t} WHERE vol_id IN (SELECT vol_id FROM gone_vols)")
        elif "work_id" in tcols:
            con.execute(f"DELETE FROM {t} WHERE work_id IN (SELECT work_id FROM gone_works)")
    # Scripture references point at paragraphs by rowid; any left pointing into a removed volume would be dangling
    left = con.execute("SELECT COUNT(*) FROM scripture_refs WHERE cited_para NOT IN (SELECT para_rowid FROM paragraphs)").fetchone()[0]
    if left:
        sys.exit(f"{left} Scripture references point at removed paragraphs")
    con.execute("INSERT INTO paragraphs_fts(paragraphs_fts) VALUES('rebuild')")
    con.commit()
    con.execute("VACUUM")
    vols = con.execute("SELECT COUNT(*) FROM volumes").fetchone()[0]
    paras = con.execute("SELECT COUNT(*) FROM paragraphs").fetchone()[0]
    con.close()
    os.replace(tmp, args.out)
    print(f"{args.out}: {args.era}, {vols} volumes, {paras} paragraphs, {os.path.getsize(args.out) / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
