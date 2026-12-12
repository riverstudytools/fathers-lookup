#!/bin/sh
# Download CCEL's ThML XML and PDF for each volume into texts/ (they are not kept in Git), and make the
# text of each PDF for verify_pages.py.  Usage: ./fetch_texts.sh [anf01 npnf101 …]   (default: every imported volume)
# CCEL has no XML for npnf205 (Gregory of Nyssa): put its ePUB at texts/npnf205.epub and the XML is rebuilt from it
# by epub_to_thml.py (needs lxml).
set -e
cd "$(dirname "$0")"
mkdir -p texts
vols="${*:-anf01 anf02 anf03 anf04 anf05 anf06 anf07 anf08 anf09 npnf101 npnf102 npnf103 npnf104 npnf105 npnf106 npnf107 npnf108 npnf109 npnf110 npnf111 npnf112 npnf113 npnf114
  npnf201 npnf202 npnf203 npnf204 npnf205 npnf206 npnf207 npnf208 npnf209 npnf210 npnf211 npnf212 npnf213 npnf214}"
for v in $vols; do
  if [ ! -f "texts/$v.xml" ] && ! curl -fsSL -o "texts/$v.xml" "https://ccel.org/ccel/schaff/$v.xml"; then
    rm -f "texts/$v.xml"
    if [ -f "texts/$v.epub" ]; then python3 epub_to_thml.py "texts/$v.epub" "texts/$v.xml"
    else echo "$v: CCEL has no XML; save its ePUB as texts/$v.epub and run again" >&2; exit 1; fi
  fi
  [ -f "texts/$v.pdf" ] || curl -fsSL -o "texts/$v.pdf" "https://ccel.org/ccel/s/schaff/$v/cache/$v.pdf"
  [ -f "texts/$v.txt" ] || pdftotext -layout "texts/$v.pdf" "texts/$v.txt"
  echo "$v ok"
done
