#!/bin/sh
# Download CCEL's ThML XML and PDF for each volume into texts/ (they are not kept in Git), and make the
# text of each PDF for verify_pages.py.  Usage: ./fetch_texts.sh [anf01 npnf101 …]   (default: anf01–anf09, npnf101–npnf108)
set -e
cd "$(dirname "$0")"
mkdir -p texts
vols="${*:-anf01 anf02 anf03 anf04 anf05 anf06 anf07 anf08 anf09 npnf101 npnf102 npnf103 npnf104 npnf105 npnf106 npnf107 npnf108}"
for v in $vols; do
  [ -f "texts/$v.xml" ] || curl -fsSL -o "texts/$v.xml" "https://ccel.org/ccel/schaff/$v.xml"
  [ -f "texts/$v.pdf" ] || curl -fsSL -o "texts/$v.pdf" "https://ccel.org/ccel/s/schaff/$v/cache/$v.pdf"
  [ -f "texts/$v.txt" ] || pdftotext -layout "texts/$v.pdf" "texts/$v.txt"
  echo "$v ok"
done
