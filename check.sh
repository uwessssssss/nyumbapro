#!/usr/bin/env bash
# NyumbaPro pre-flight gates. Exits NON-ZERO if any gate fails, so it can sit in
# CI or a pre-commit hook. (An earlier version printed "✗ FIX THESE" and still
# exited 0 — a gate whose verdict nothing can read is decoration.)
#
# Resolve the repo root ONCE, before any cd — a gate that silently cannot find
# its files is worse than no gate at all.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FAIL=0

# ── 1 · frontend types ─────────────────────────────────────────────────────
# A generated tsconfig (tools/typecheck/make-config.py) carries BOTH the "@/*"
# alias and the file list. Earlier versions used --ignoreConfig, which dropped
# the alias: every import of our own modules became `any`, and a call to an API
# method that didn't exist (api.units) sailed through. Without node_modules a
# small React shim stands in for @types/react; with them, the real types are used.
#
# Filtered noise (shim artifacts only): untyped JSX event params, the `key`
# prop, and JSX `children` mapping.
echo "── type gate ──"
TSCFG="$(mktemp -d)/tsconfig.json"
python3 "$ROOT/tools/typecheck/make-config.py" "$ROOT/frontend" "$TSCFG" \
  "$ROOT/tools/typecheck/react-shim.d.ts" | sed 's/^/  /'
TSC="tsc"; command -v tsc >/dev/null || TSC="npx --yes tsc"
TS_OUT="$($TSC -p "$TSCFG" 2>&1 | grep -E "error TS" \
  | grep -vE "Parameter '(e|el|ev|r|x)' implicitly has an 'any' type" \
  | grep -vE "\{ key: any|Property 'children' is missing in type|TS7026")"
if [ -n "$TS_OUT" ]; then
  echo "$TS_OUT" | head -40
  echo "  ✗ $(echo "$TS_OUT" | wc -l) type error(s)"
  FAIL=1
else
  echo "  ✓ clean"
fi

# ── 2 · case collisions ────────────────────────────────────────────────────
# Two paths differing only by case work on Linux and break on Windows/macOS.
echo "── case-collision gate (Windows breaks on these) ──"
python3 - "$ROOT/frontend" <<'PY' || FAIL=1
import os, sys, collections
seen = collections.defaultdict(list)
for root, dirs, files in os.walk(sys.argv[1]):
    if 'node_modules' in root or '.next' in root: continue
    for f in files: seen[os.path.join(root, f).lower()].append(os.path.join(root, f))
d = {k: v for k, v in seen.items() if len(v) > 1}
if d:
    print(f"  ✗ COLLISION: {d}"); sys.exit(1)
print("  ✓ clean")
PY

# ── 3 · multi-tenant read-leak guard ───────────────────────────────────────
# Every ITenantOwned entity needs a global query filter. Writes are stamped
# automatically by StampTenant(), so a missing filter looks fine in the data and
# only shows up as one company READING another's rows. Three entities slipped
# through once; this makes that impossible to repeat silently.
echo "── tenant query-filter gate ──"
python3 - "$ROOT" <<'PY' || FAIL=1
import re, glob, sys, os
ROOT = sys.argv[1]
ents = set()
for f in glob.glob(os.path.join(ROOT, 'backend/src/NyumbaPro.Api/Entities/*.cs')):
    ents |= set(re.findall(r'public class (\w+)\s*:\s*ITenantOwned', open(f, errors='ignore').read()))
ctx = open(os.path.join(ROOT, 'backend/src/NyumbaPro.Api/Data/AppDbContext.cs'), errors='ignore').read()
filtered = set(re.findall(r'Entity<(\w+)>\(\)\.HasQueryFilter', ctx))
gaps = sorted(ents - filtered)
if gaps:
    print(f"  ✗ TENANT LEAK: {len(gaps)} entity(ies) have no query filter: {', '.join(gaps)}")
    sys.exit(1)
print(f"  ✓ all {len(ents)} tenant-owned entities filtered")
PY

echo ""
echo "── <style>{…}</style> hydration gate"
# React SSR HTML-escapes quotes inside <style> text; the browser doesn't → hydration
# mismatch → the whole page is thrown away and client-rendered. Use
# <style dangerouslySetInnerHTML={{ __html: css }} /> (or <style jsx>).
if grep -rnE "<style>\{|<style jsx" "$ROOT/frontend/app" "$ROOT/frontend/components" --include=*.tsx; then
  echo "  ✗ plain <style>{...}</style> found (see above)"; FAIL=1
else echo "  ✓ none"; fi

if [ "$FAIL" -ne 0 ]; then echo "✗ CHECKS FAILED"; else echo "✓ ALL CHECKS PASSED"; fi
exit "$FAIL"
