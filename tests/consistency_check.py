"""Cross-file consistency of the published data: one entity, one name, one status, one set of counts.

Reads only data/. Fails (exit 1) when:
  * a count in data/counts.json differs from what the worldwide directory (data/actors_world) actually lists;
  * a directory file holds a different number of rows than its index says, or a person row has an unknown status,
    a birth/death year while not deceased, or a deceased row without the flag;
  * a profile listed in data/profiles/index.json is missing, duplicated, or disagrees with its own file on name,
    countries or status; or the same id has a different name or status in the directory and in its profile;
  * a Knesset link maps two members to one Wikidata id, or points at a directory entry that is not a person;
  * Israel's registry breakdown in counts.json differs from data/actors/index.json;
  * a journey step links a profile that is not published.

    python tests/consistency_check.py [ROOT]
"""

import glob
import json
import os
import sys
from collections import Counter

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "data")
fails, notes = [], []


def L(*p):
    with open(os.path.join(D, *p), encoding="utf-8") as f:
        return json.load(f)


def fail(msg):
    if len(fails) < 200:
        fails.append(msg)


counts = L("counts.json")
aw = L("actors_world", "index.json")
C = counts["countries"]

# ---- 1. counts.json == the directory, per country and kind
ORGK = ("o", "y", "n", "i")
rows_by_id = {}
for c in aw["countries"]:
    iso, k = c["iso3"], c["k"]
    cc = C.get(iso)
    if cc is None:
        fail(f"{iso}: listed in the directory but absent from counts.json")
        continue
    p = cc["p"]
    if k.get("p", 0) != p["c"] + p["f"] + p["d"] + p["n"]:
        fail(f"{iso}: directory lists {k.get('p', 0)} people, counts.json says {p['c'] + p['f'] + p['d'] + p['n']}")
    ps = c.get("ps", {})
    for s in ("c", "f", "d", "n", "h"):
        if ps.get(s, 0) != p[s]:
            fail(f"{iso}: people with status {s}: directory {ps.get(s, 0)}, counts.json {p[s]}")
    for kk in ORGK:
        if k.get(kk, 0) != cc["o"][kk]:
            fail(f"{iso}: organisations of type {kk}: directory {k.get(kk, 0)}, counts.json {cc['o'][kk]}")
    if k.get("f", 0) != cc["f"]:
        fail(f"{iso}: offices: directory {k.get('f', 0)}, counts.json {cc['f']}")
    if k.get("e", 0) != cc["e"]:
        fail(f"{iso}: events: directory {k.get('e', 0)}, counts.json {cc['e']}")
    if c.get("gleif", 0) != cc["l"]:
        fail(f"{iso}: legal entities: directory {c.get('gleif', 0)}, counts.json {cc['l']}")
    a = sum(k.get(x, 0) for x in ("p",) + ORGK)
    if a != cc["a"]:
        fail(f"{iso}: actors (people + organisations): directory {a}, counts.json {cc['a']}")

# ---- 2. directory files == their index; person rows well formed
deep = set(L("profiles", "index.json").get("deep", []))
for c in aw["countries"]:
    for kk, n in c["k"].items():
        path = os.path.join(D, "actors_world", "c", f"{c['iso3']}-{kk}.json")
        if not os.path.exists(path):
            fail(f"{c['iso3']}-{kk}: file missing")
            continue
        rows = json.load(open(path, encoding="utf-8"))
        if len(rows) != n:
            fail(f"{c['iso3']}-{kk}: index says {n} rows, file has {len(rows)}")
        if kk == "p":
            st = Counter(r[7] for r in rows)
            if set(st) - {"c", "f", "d", "n"}:
                fail(f"{c['iso3']}-p: unknown status {set(st) - {'c', 'f', 'd', 'n'}}")
            if sum(r[8] for r in rows) != c.get("ps", {}).get("h", 0):
                fail(f"{c['iso3']}-p: historical rows differ from the index")
            for r in rows:
                if r[7] != "d" and len(r) > 9:
                    fail(f"{r[0]}: birth/death years published for a person who is not deceased")
                    break
        if c["iso3"] in deep:
            for r in rows:
                rows_by_id.setdefault(r[0], (r[1], r[7] if kk == "p" else None, c["iso3"]))

# ---- 3. profiles: index == files; profile == directory
pidx = L("profiles", "index.json")
ids = Counter(r[0] for r in pidx["rows"])
dups = [i for i, n in ids.items() if n > 1]
if dups:
    fail(f"profiles index: {len(dups)} ids listed twice, e.g. {dups[:3]}")
ST = {"c": "current", "f": "former", "d": "deceased", "n": "no_role"}
checked = mismatched = 0
for r in pidx["rows"]:
    i, label, k = r[0], r[1], r[2]
    if not label:
        fail(f"profile {i}: no name")
    path = os.path.join(D, "profiles", "e", f"{i}.json")
    if not os.path.exists(path):
        fail(f"profile {i}: listed but no file")
        continue
    doc = json.load(open(path, encoding="utf-8"))
    if doc.get("label") != label:
        fail(f"profile {i}: index name {label!r}, file name {doc.get('label')!r}")
    if sorted(doc.get("countries") or []) != sorted(r[3] or []):
        fail(f"profile {i}: index countries {r[3]}, file countries {doc.get('countries')}")
    if k == "p":
        if doc.get("status") != ST.get(r[6]):
            fail(f"profile {i}: index status {r[6]}, file status {doc.get('status')}")
        if doc.get("status") == "current" and doc.get("deceased"):
            fail(f"profile {i}: deceased and current")
        if doc.get("lifespan") and doc.get("status") != "deceased":
            fail(f"profile {i}: lifespan published for a person who is not deceased")
    if i in rows_by_id:
        checked += 1
        name, st, iso = rows_by_id[i]
        if name != label or (k == "p" and st != r[6]):
            mismatched += 1
            fail(f"{i}: directory ({iso}) says {name!r}/{st}, profile says {label!r}/{r[6] if k == 'p' else None}")
notes.append(f"{checked:,} profiles compared with their directory rows, {mismatched} mismatched")

# ---- 4. Knesset crosswalk
xw_path = os.path.join(D, "crosswalk", "knesset.json")
if os.path.exists(xw_path):
    xw = json.load(open(xw_path, encoding="utf-8"))
    q = Counter(v["qid"] for v in xw["links"].values())
    for qid, n in q.items():
        if n > 1:
            fail(f"crosswalk: {n} Knesset members linked to {qid}")
    allrows = {}
    for path in glob.glob(os.path.join(D, "actors_world", "c", "ISR-*.json")):
        kk = path.rsplit("-", 1)[1][:-5]
        for r in json.load(open(path, encoding="utf-8")):
            allrows[r[0]] = kk
    for m, v in xw["links"].items():
        if v["qid"] in allrows and allrows[v["qid"]] != "p":
            fail(f"crosswalk: {m} -> {v['qid']}, which the directory lists as {allrows[v['qid']]}, not a person")
    notes.append(f"Knesset crosswalk: {len(xw['links'])} linked, {len(xw.get('unlinked', []))} unlinked, {len(xw.get('conflicts', []))} conflicts")

# ---- 5. Israel registry breakdown
reg = counts.get("israel_registry") or {}
il = L("actors", "index.json")
if reg.get("total_records") != len(il):
    fail(f"counts.json israel_registry.total_records {reg.get('total_records')} != {len(il)} records in data/actors/index.json")
if reg.get("knesset_members") != sum(1 for r in il if r["id"].startswith("IL:mk:")):
    fail("counts.json israel_registry.knesset_members differs from data/actors/index.json")

# ---- 6. journeys link only published profiles
if os.path.exists(os.path.join(D, "journeys.json")):
    pub = set(ids)
    for j in L("journeys.json")["journeys"]:
        for s in j["steps"]:
            link = s.get("link") or ""
            if link.startswith("#profile/"):
                q_ = link.split("/")[1]
                if q_ not in pub:
                    fail(f"journey {j.get('title')!r}: step links unpublished profile {q_}")

print("\n".join(notes))
print("\n".join(fails) if fails else "ok: counts, directory, profiles, crosswalk, registry and journeys agree")
if os.environ.get("GITHUB_ACTIONS"):
    for f in fails[:40]:
        print("::error title=consistency::" + f.replace("%", "%25").replace("\n", " "))
sys.exit(1 if fails else 0)
