"""Static checks that need no browser.

1. No two top-level declarations in the page's inline script share a name. They all live in one global scope, so a later
   `function x` silently replaces an earlier one: that is how POLL INT's `gList(box,P)` replaced GEO INT's `gList()` and
   broke the GEO country list ("Cannot read properties of undefined (reading 'people')").
2. The GEO INT data contract the page relies on: data/geoint/index.json lists every country with a trade or country file,
   every listed file exists and has the fields the page reads, data/world.json has the map, and the quick picks name real
   countries.

Run from the repository root:  python3 tests/static_check.py"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = []

# ---------------------------------------------------------------- 1. one name, one declaration
html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
scripts = re.findall(r"<script>(.*?)</script>", html, re.S)
if not scripts:
    fails.append("index.html: no inline script found")
for n, src in enumerate(scripts):
    # top level = column 0 (the page's convention); `{`-wrapped language blocks are indented and skipped
    seen = {}
    for m in re.finditer(r"^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)", src, re.M):
        name = m.group(1) or m.group(2)
        line = src[:m.start()].count("\n") + 1
        if name in seen:
            fails.append(f"index.html inline script {n}: '{name}' declared twice at top level (script lines {seen[name]} and {line}); the later one replaces the earlier")
        else:
            seen[name] = line
# the external scripts must keep their names to themselves (an IIFE), or they would collide with the page too
for js in ("js/intel.js",):
    src = open(os.path.join(ROOT, js), encoding="utf-8").read()
    body = re.sub(r"^\s*/\*.*?\*/", "", src, flags=re.S).lstrip()
    if not body.startswith("(function"):
        fails.append(f"{js}: not wrapped in an IIFE; its top-level names would share the page's global scope")

# ---------------------------------------------------------------- 2. GEO INT data contract
D = os.path.join(ROOT, "data")
def jload(rel):
    try:
        with open(os.path.join(D, rel), encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        fails.append(f"data/{rel}: {e}")
        return None

idx = jload("geoint/index.json")
world = jload("world.json")
if idx is not None:
    if not isinstance(idx.get("countries"), dict) or not isinstance(idx.get("has"), dict):
        fails.append("data/geoint/index.json: needs 'countries' (object) and 'has' (object)")
    else:
        for key, folder, fields in (("imports", "imports", ("y", "groups", "weights", "x", "p")),
                                    ("country", "country", ("iso3",))):
            lst = idx["has"].get(key)
            if not isinstance(lst, list) or len(lst) < 150:
                fails.append(f"data/geoint/index.json: has.{key} missing or too short ({0 if not isinstance(lst, list) else len(lst)})")
                continue
            for iso in lst:
                f = os.path.join(D, "geoint", folder, iso + ".json")
                if not os.path.exists(f):
                    fails.append(f"data/geoint/{folder}/{iso}.json listed in index.json but missing"); continue
            # field check on a sample, including the countries the brief is tested with
            for iso in [c for c in ("ISR", "IRN", "SYR", "COD", "SSD", "USA") if c in lst]:
                d = jload(f"geoint/{folder}/{iso}.json")
                if d is None: continue
                miss = [k for k in fields if k not in d]
                if miss: fails.append(f"data/geoint/{folder}/{iso}.json: missing {miss}")
                if folder == "imports" and d and "y" in d:
                    bad = [o for o, p in d["p"].items() if len(p.get("t", [])) != len(d["y"])]
                    if bad: fails.append(f"data/geoint/imports/{iso}.json: series length differs from y for {bad[:5]}")
        ys = set()
        for iso in idx["has"].get("imports", [])[:400]:
            d = jload(f"geoint/imports/{iso}.json")
            if d: ys.add(tuple(d["y"]))
        if len(ys) > 1:
            fails.append(f"data/geoint/imports: {len(ys)} different year axes; the page assumes one shared axis")
if world is not None:
    for k in ("w", "h", "sphere", "countries", "all"):
        if k not in world: fails.append(f"data/world.json: missing '{k}'")
    if isinstance(world.get("all"), dict) and len(world["all"]) < 200:
        fails.append(f"data/world.json: only {len(world['all'])} countries")
    m = re.search(r"const GTRY=(\[\[.*?\]\]);", html)
    if not m:
        fails.append("index.html: quick picks (GTRY) not found")
    elif isinstance(world.get("all"), dict):
        for grp in json.loads(m.group(1)):
            for iso in grp:
                if iso not in world["all"]: fails.append(f"quick pick {grp}: {iso} is not a country in data/world.json")
    if idx is not None and isinstance(world.get("all"), dict):
        for c in ("ISR", "IRN", "SYR", "COD"):
            if c not in world["all"] or c not in world.get("countries", {}): fails.append(f"{c}: not on the map (data/world.json)")
            if c not in idx["has"].get("imports", []) or c not in idx["has"].get("country", []): fails.append(f"{c}: no GEO INT trade/country file")

for f in fails:
    print("FAIL", f)
    if os.environ.get("GITHUB_ACTIONS"): print(f"::error title=static check::{f}")
print("static checks:", "FAILED" if fails else "passed", f"({len(fails)} problems)")
sys.exit(1 if fails else 0)
