"""Every frontend API call must hit a backend route with the same HTTP method.
Usage: python3 tools/audit/route_parity.py   (from repo root)"""
import re, glob, sys

def norm(path):
    # `/x${q ? `?q=${q}` : ""}` — the regex stops at the inner backtick, leaving an
    # unclosed `${`: that tail is always an optional query string, so drop it.
    i = path.rfind("${")
    if i != -1 and "}" not in path[i:]: path = path[:i]
    path = re.sub(r"\$\{[^}]*\}", "{}", path)
    path = re.sub(r"\{[^}]*\}", "{}", path)
    path = path.split("?")[0].rstrip("/")
    return path.lower()

routes = set()
for f in glob.glob("backend/src/NyumbaPro.Api/**/*.cs", recursive=True):
    src = open(f, encoding="utf-8").read()
    for cls in re.finditer(r'\[Route\("([^"]+)"\)\][^{]*?class\s+\w+[^{]*\{', src):
        base = cls.group(1)
        start = cls.end()
        nxt = re.search(r'\[Route\("[^"]+"\)\][^{]*?class\s', src[start:])
        body = src[start:start + nxt.start()] if nxt else src[start:]
        for m in re.finditer(r'\[Http(Get|Post|Put|Delete|Patch)(?:\("([^"]*)"[^)]*\))?\]', body):
            verb, sub = m.group(1).upper(), m.group(2) or ""
            full = sub[1:] if sub.startswith("~/") else (base + ("/" + sub if sub else ""))
            routes.add((verb, norm("/" + full.lstrip("/"))))
    # minimal APIs
    for m in re.finditer(r'app\.Map(Get|Post|Put|Delete)\("([^"]+)"', src):
        routes.add((m.group(1).upper(), norm(m.group(2))))

def matches(verb, path):
    segs = path.split("/")
    for v, r in routes:
        if v != verb: continue
        rs = r.split("/")
        if len(rs) != len(segs): continue
        if all(a == b or a == "{}" or b == "{}" for a, b in zip(rs, segs)): return True
    return False

calls = []
api = open("frontend/lib/api.ts", encoding="utf-8").read()
for m in re.finditer(r'\bget<[^>]*(?:<[^>]*>[^>]*)*>\(\s*[`"]([^`"]+)[`"]', api):
    calls.append(("GET", "/api" + m.group(1), "lib/api.ts"))
for m in re.finditer(r'\bget\(\s*[`"]([^`"]+)[`"]', api):
    calls.append(("GET", "/api" + m.group(1), "lib/api.ts"))
for m in re.finditer(r'send(?:<[^>]*>)?\(\s*"(GET|POST|PUT|DELETE|PATCH)",\s*[`"]([^`"]+)[`"]', api):
    calls.append((m.group(1), "/api" + m.group(2), "lib/api.ts"))
for f in glob.glob("frontend/app/**/*.tsx", recursive=True) + glob.glob("frontend/components/**/*.tsx", recursive=True):
    s = open(f, encoding="utf-8").read()
    for m in re.finditer(r'fetch\(\s*[`"](/api/[^`"]+)[`"](\s*,\s*\{[^}]*method:\s*"(\w+)")?', s):
        calls.append(((m.group(3) or "GET").upper(), m.group(1), f.replace("frontend/", "")))

bad = [(v, p, f) for v, p, f in calls if not matches(v, norm(p))]
print(f"{len(routes)} backend routes, {len(calls)} frontend calls")
for v, p, f in sorted(set(bad)): print(f"  NO ROUTE  {v:6} {p}   ({f})")
sys.exit(1 if bad else 0)
