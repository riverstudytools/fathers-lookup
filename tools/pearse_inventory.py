"""List the works on Roger Pearse's "Additional Texts" index (tertullian.org/fathers/).

    python3 tools/pearse_inventory.py texts/pearse/index.htm texts/pearse/inventory.json

The index is hand-made HTML: an <h2> (later <h3>) per author or section, a <p><b> per work, and a <ul> of page
links under each. Some headings have no <p><b> and list their pages directly (the Chronography of 354, Chrysostom's
"Against the Jews"); those become one work named after the heading. Everything after the APPENDIX heading is
pagan or later literature and is marked appendix: true.
"""
import html
import json
import re
import sys

# Headings that are a work of the author above them, not a new author.
SUBHEADINGS = {'Chrysostom_Against_the_Jews': 'John Chrysostom', 'Chrysostom_Sermons': 'John Chrysostom'}

TOKENS = re.compile(
    r'<h([23])[^>]*>(?P<head>.*?)</h\1>'
    r'|<p[^>]*>\s*<b>(?P<work>.*?)</b>'
    r'|<a\s+href="(?P<href>[^"#]+)(?:#[^"]*)?"[^>]*>(?P<label>.*?)</a>',
    re.S | re.I)


def clean(x):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', x or ''))).strip()


def anchor(x):
    m = re.search(r'name="([^"]+)"', x or '')
    return m.group(1) if m else None


def inventory(text):
    works, author, work, appendix, heading = [], None, None, False, None
    for m in TOKENS.finditer(text):
        if m.group('head') is not None:
            name, a = clean(m.group('head')), anchor(m.group('head'))
            work = None
            if a == 'APPENDIX':
                appendix, author = True, None
            elif a in SUBHEADINGS:
                author, heading = SUBHEADINGS[a], name
            else:
                author = heading = name
        elif m.group('work') is not None:
            title = clean(m.group('work'))
            if title:
                work = {'author': author, 'title': title, 'pages': [], 'appendix': appendix}
                works.append(work)
        else:
            href = m.group('href')
            if href.startswith(('http', 'mailto', '../', '/')) or not href.endswith(('.htm', '.html')):
                continue
            if work is None:
                if author is None:
                    continue  # links in the page's own header and footer
                # Pages straight under a heading with no work line: the heading is the work.
                work = {'author': author, 'title': heading, 'pages': [], 'appendix': appendix}
                works.append(work)
            if href not in (p[0] for p in work['pages']):
                work['pages'].append([href, clean(m.group('label'))])
    return [w for w in works if w['pages']]


def work_id(w):
    """A stable id: the common prefix of the work's page files, else the first file's stem."""
    stems = [re.sub(r'\.html?$', '', p[0]) for p in w['pages']]
    prefix = stems[0]
    for s in stems[1:]:
        while not s.startswith(prefix):
            prefix = prefix[:-1]
    prefix = re.sub(r'(_\d{1,2})?[_\-]*$', '', prefix)
    return prefix if len(prefix) >= 4 else stems[0]


def main():
    text = open(sys.argv[1], encoding='utf-8', errors='replace').read()
    works = inventory(text)
    seen = {}
    for w in works:
        w['id'] = work_id(w)
        n = seen[w['id']] = seen.get(w['id'], 0) + 1
        if n > 1:
            w['id'] += f'_{n}'
    with open(sys.argv[2], 'w', encoding='utf-8') as f:
        json.dump(works, f, indent=1, ensure_ascii=False)
    main_works = [w for w in works if not w['appendix']]
    print(f"{len(works)} works ({len(main_works)} before the appendix), "
          f"{sum(len(w['pages']) for w in works)} pages")
    for w in works:
        print(f"{'A ' if w['appendix'] else '  '}{w['id']:40} {w['author']} | {w['title']} | {len(w['pages'])}")


if __name__ == '__main__':
    main()
