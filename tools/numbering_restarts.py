#!/usr/bin/env python3
"""
numbering_restarts.py — find works whose chapter numbers start again part-way through.

    python3 tools/numbering_restarts.py [fathers.sqlite]

A work whose chapters run 1, 2, 3 and then 1, 2, 3 again is usually several pieces that ANF/NPNF print
together (the Fragments of Caius: a dialogue, a treatise and the Muratorian Fragment, each numbered from I).
Then '<work> 3' matches the third piece of every one of them, and links go to the wrong page. Fix such a
volume in work_aliases.json: "collections" (the group's children are separate works), "div_authors" and
"work_titles", then re-import it. A drop that is not to 1 (37 -> 33) is usually chapters printed out of
order, or a translator's numbering: look before changing anything.
"""
import sqlite3
import sys
from itertools import groupby


def restarts(con):
    rows = con.execute("""SELECT w.work_id, w.vol_id, w.author, w.title, p.book, p.chapter, p.div_id
                          FROM paragraphs p JOIN works w USING(work_id)
                          WHERE p.kind='text' AND p.chapter IS NOT NULL ORDER BY w.work_id, p.ord""").fetchall()
    for _, grp in groupby(rows, key=lambda r: r[0]):
        grp = list(grp)
        found = [(prev[5], r[5], r[6]) for prev, r in zip(grp, grp[1:]) if r[4] == prev[4] and r[5] < prev[5]]
        if found:
            yield grp[0][1], f"{grp[0][2]}, {grp[0][3]}", found


def main():
    con = sqlite3.connect(sys.argv[1] if len(sys.argv) > 1 else "fathers.sqlite")
    n = 0
    for vol, work, found in sorted(restarts(con)):
        n += 1
        to_one = sum(1 for _, b, _ in found if b <= 1)
        kind = "pieces numbered from 1" if to_one else "out of order"
        print(f"{vol}\t{work}\t{kind}: " + "; ".join(f"{a}->{b} at {d}" for a, b, d in found[:4])
              + (f" (+{len(found) - 4})" if len(found) > 4 else ""))
    print(f"{n} works", file=sys.stderr)


if __name__ == "__main__":
    main()
