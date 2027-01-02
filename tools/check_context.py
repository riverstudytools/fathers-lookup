#!/usr/bin/env python3
"""
check_context.py — check work_context.json against the database: every work should have a date, and every
name in the file should match a work or author the database has. Lists works with no place (allowed, for
works whose origin is unknown) with --places.

    .venv/bin/python tools/check_context.py [--db fathers.sqlite] [--context work_context.json] [--places]
"""
import argparse
import json
import os
import sqlite3
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from import_ccel_thml import work_context  # noqa: E402


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=os.path.join(root, "fathers.sqlite"))
    ap.add_argument("--context", default=os.path.join(root, "work_context.json"))
    ap.add_argument("--places", action="store_true", help="also list the works with no place")
    args = ap.parse_args()
    with open(args.context, encoding="utf-8") as f:
        data = json.load(f)
    con = sqlite3.connect(args.db)
    works = con.execute("SELECT vol_id, slug, author, editorial FROM works ORDER BY work_id").fetchall()
    have = {(v, s) for v, s, _, _ in works}
    authors = {a for _, _, a, _ in works}
    problems = 0
    for a in data.get("authors", {}):
        if a not in authors:
            print(f"author not in the database: {a}"); problems += 1
    for v, entries in data.get("works", {}).items():
        for s in entries:
            if (v, s) not in have:
                print(f"work not in the database: {v}/{s}"); problems += 1
    no_place = []
    for v, s, a, editorial in works:
        if editorial:
            continue
        try:
            c = work_context(data, v, s, a)
        except ValueError as e:
            print(e); problems += 1
            continue
        if not c or c["year_from"] is None:
            print(f"no date: {v}/{s} ({a})"); problems += 1
        elif not c["place"]:
            no_place.append(f"{v}/{s} ({a})")
    n = sum(1 for w in works if not w[3])
    print(f"{n} works, {problems} problems, {len(no_place)} with no place")
    if args.places:
        print("\n".join(no_place))
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
