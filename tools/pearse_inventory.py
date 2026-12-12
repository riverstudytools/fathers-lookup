import re, json, sys, html
s = open(sys.argv[1], encoding='utf-8', errors='replace').read()
toks = re.finditer(r'<h2[^>]*>(.*?)</h2>|<p[^>]*>\s*<b>(.*?)</b>|<a\s+href="([^"#]+)"[^>]*>(.*?)</a>', s, re.S|re.I)
clean = lambda x: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', x or ''))).strip()
inv = []; author = None; work = None
for m in toks:
    if m.group(1) is not None: author = clean(m.group(1)); work = None
    elif m.group(2) is not None:
        work = {'author': author, 'title': clean(m.group(2)), 'pages': []}; inv.append(work)
    elif work and m.group(3) and not m.group(3).startswith(('http', 'mailto', '../')) and m.group(3).endswith(('.htm', '.html')):
        work['pages'].append([m.group(3), clean(m.group(4))])
json.dump(inv, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
print(len(inv), 'works', sum(len(w['pages']) for w in inv), 'pages')
for w in inv: print(f"{w['author']} | {w['title']} | {len(w['pages'])}")
