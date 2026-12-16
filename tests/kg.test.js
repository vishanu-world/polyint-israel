// Tests for js/kg.js. Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const KG = require("../js/kg.js");

const node = (id, kind, extra) => Object.assign({ id, kind, names: { en: id } }, extra || {});
const fixture = () => ({
  generated_at: "2026-12-14T00:00:00Z",
  nodes: [
    node("IL:mk:1", "person", { names: { en: "Same Name" }, info: { terms: [{ knesset: 25, faction_id: 10, first_day: "2022-11-16", last_day: "2026-07-28" }, { knesset: 24, faction_id: 9 }] } }),
    node("IL:mk:2", "person", { names: { en: "Same Name" }, info: { terms: [{ knesset: 25, faction_id: 11 }] } }),
    node("IL:mk:3", "person"), node("IL:party:10", "party"), node("IL:party:11", "party"), node("IL:party:9", "party"),
    node("IL:ev:pl:a", "organization"), node("IL:ev:pl:b", "event"), node("C:ISR", "country")
  ],
  edges: [
    { s: "IL:mk:1", t: "IL:party:10", kind: "member", source: "knesset", knesset: 25, w: 100 },
    { s: "IL:mk:1", t: "IL:party:9", kind: "member", source: "knesset", knesset: 24, w: 90 },
    { s: "IL:mk:2", t: "IL:party:11", kind: "member", source: "knesset", knesset: 25, w: 80 },
    { s: "IL:mk:1", t: "IL:mk:2", kind: "votes_like", source: "knesset", knesset: 25, n: 100, w: 0.9, same_party: false },
    { s: "IL:mk:1", t: "IL:mk:3", kind: "votes_like", source: "knesset", knesset: 24, n: 50, w: 0.95, same_party: true },
    { s: "IL:party:10", t: "IL:party:11", kind: "agrees", source: "knesset", knesset: 25, n: 200, w: 0.3 },
    { s: "IL:mk:1", t: "IL:ev:pl:a", kind: "reported", source: "news", p: "met_with", claims: ["c1"], w: 1 },
    { s: "IL:ev:pl:a", t: "IL:mk:1", kind: "reported", source: "news", p: "met_with", claims: ["c2"], w: 1 },   // reverse direction: kept
    { s: "IL:mk:2", t: "IL:ev:pl:b", kind: "reported", source: "news", p: "participant", claims: ["c3"], w: 1 },
    { s: "IL:mk:2", t: "IL:ev:pl:a", kind: "reported", source: "news", p: "attacked", claims: ["c4", "c5"], w: 2 },
    { s: "IL:mk:2", t: "IL:ev:pl:a", kind: "reported", source: "news", p: "attacked", claims: ["c4", "c5"], w: 2 },  // exact duplicate
    { s: "IL:mk:3", t: "IL:mk:3", kind: "reported", source: "news", p: "said", claims: ["c6"] },                  // self-loop
    { s: "IL:mk:3", t: "IL:nope", kind: "reported", source: "news", p: "said", claims: ["c7"] },                  // missing entity
    { s: "IL:mk:3", t: "IL:mk:1", kind: "mystery" },                                                           // untypeable
    null
  ]
});
const evidence = { claims: [
  { id: "c1", q: "A met B", u: "https://x.test/1", s: "gov_il", d: "2026-11-01", p: "met_with", l: "en" },
  { id: "c2", q: "B met A", u: "https://x.test/2", s: "ynet", d: "null", p: "met_with", l: "he" },
  { id: "c3", q: "at the event", u: "https://x.test/3", s: "unknown_outlet", d: "2025-01-03", p: "participant", l: "en" },
  { id: "c4", q: "attack 1", u: "https://x.test/4", s: "ynet", d: "2026-10-10", p: "attacked", l: "en" },
  { id: "c5", q: "attack 2", u: "https://x.test/5", s: "ynet", d: "2026-10-12", p: "attacked", l: "en" }
] };
const sources = [{ id: "gov_il", name: "gov.il", kind: "government" }, { id: "ynet", name: "Ynet", kind: "media" }];

test("graph construction drops self-loops, missing entities, untypeable records and exact duplicates", () => {
  const G = KG.build(fixture());
  assert.equal(G.stats.dropped_self, 1);
  assert.equal(G.stats.dropped_missing, 1);
  assert.equal(G.stats.dropped_untyped, 1);
  assert.equal(G.stats.dropped_duplicate, 1);
  assert.equal(G.stats.malformed, 1);
  for (const B of G.bundles.values()) assert.notEqual(B.a, B.b);
  const met = [...G.bundles.values()].find(B => B.type === "rep_meeting");
  assert.equal(met.recs.length, 2, "both directions of a reported meeting are kept as separate records");
  assert.deepEqual(new Set(met.recs.map(e => e.s)), new Set(["IL:mk:1", "IL:ev:pl:a"]));
});

test("identity: actors with identical names are never merged; original ids are preserved", () => {
  const G = KG.build(fixture());
  assert.ok(G.nodes.has("IL:mk:1") && G.nodes.has("IL:mk:2"));
  assert.equal(G.nodes.get("IL:mk:1").names.en, G.nodes.get("IL:mk:2").names.en);
  const dup = { nodes: [node("X", "person"), node("X", "party")], edges: [] };
  const G2 = KG.build(dup);
  assert.equal(G2.nodes.size, 1);
  assert.equal(G2.nodes.get("X").kind, "person", "first record wins, the duplicate id is counted, not merged");
  assert.equal(G2.stats.dropped_duplicate, 1);
});

test("relationship typing keeps the three layers separate", () => {
  assert.equal(KG.typeOf({ kind: "member" }), "member_of_party");
  assert.equal(KG.typeOf({ kind: "votes_like", w: 0.99 }), "votes_alike");
  assert.equal(KG.typeOf({ kind: "agrees", w: 0.7 }), "party_alignment");
  assert.equal(KG.typeOf({ kind: "agrees", w: 0.2 }), "party_divergence");
  assert.equal(KG.typeOf({ kind: "reported", p: "met_with" }), "rep_meeting");
  assert.equal(KG.typeOf({ kind: "reported", p: "attacked" }), "rep_opposition");
  assert.equal(KG.typeOf({ kind: "reported", p: "supports" }), "rep_cooperation");
  assert.equal(KG.typeOf({ kind: "reported", p: "participant" }), "rep_event");
  assert.equal(KG.typeOf({ kind: "reported", p: "something_new" }), "rep_association");
  assert.equal(KG.typeOf({ kind: "comention" }), "co_mention");
  assert.equal(KG.layerOf("co_mention"), "reported");
  assert.equal(KG.typeOf({ kind: "unknown" }), null);
  // a news claim never becomes institutional or legislative, whatever its predicate says
  for (const p of Object.keys(KG.PRED_TYPE).concat(["member_of", "allied_with", "holds_position"]))
    assert.equal(KG.layerOf(KG.typeOf({ kind: "reported", p })), "reported", p);
});

test("evidence classes: official, computed, automatic; co-mentions never rise above class 5", () => {
  assert.equal(KG.recordClass({ kind: "member", source: "knesset" }), "official");
  assert.equal(KG.recordClass({ kind: "votes_like", source: "knesset" }), "official_derived");
  assert.equal(KG.recordClass({ kind: "reported", source: "news" }, [{ group: "primary", verified: false }]), "auto");
  assert.equal(KG.recordClass({ kind: "reported", source: "news" }, [{ group: "primary", verified: true }]), "primary");
  assert.equal(KG.recordClass({ kind: "reported", source: "news" }, [{ group: "media", verified: true }]), "secondary");
  assert.equal(KG.recordClass({ kind: "comention", source: "news" }, [{ group: "primary", verified: true }]), "co_mention");
});

test("dates: only ISO dates count; anything else is undated, never guessed", () => {
  assert.equal(KG.isoDate("2026-11-21"), "2026-11-21");
  assert.equal(KG.isoDate("2026-11-21T10:00:00Z"), "2026-11-21");
  for (const d of ["null", "", "שני, 3.8.2", null, undefined, "2026-13-01", "21/11/2026"]) assert.equal(KG.isoDate(d), null, String(d));
});

test("filtering by type, term, date, source type and minimum evidence", () => {
  const G = KG.attachEvidence(KG.build(fixture()), evidence, sources);
  const F = KG.defaultFilter();
  let v = KG.ego(G, "IL:mk:1", F);
  assert.ok(v.nodes.includes("IL:mk:3") && v.nodes.includes("IL:ev:pl:a"));
  F.term = "25"; v = KG.ego(G, "IL:mk:1", F);
  assert.ok(!v.nodes.includes("IL:mk:3"), "the 24th-Knesset vote-alike tie is outside term 25");
  assert.ok(v.nodes.includes("IL:ev:pl:a"), "news ties ignore the Knesset term");
  const F2 = KG.defaultFilter(); F2.types = new Set(["rep_meeting"]); F2.from = "2026-10-01"; F2.undated = false;
  v = KG.ego(G, "IL:mk:1", F2);
  const e = v.edges.find(x => x.type === "rep_meeting");
  assert.deepEqual(e.claims, ["c1"], "the undated reverse claim is dropped when undated claims are excluded");
  F2.from = "2026-11-02"; v = KG.ego(G, "IL:mk:1", F2);
  assert.equal(v.edges.length, 0);
  const F3 = KG.defaultFilter(); F3.sources = new Set(["official", "primary"]);
  v = KG.ego(G, "IL:mk:1", F3);
  assert.deepEqual(v.edges.find(x => x.type === "rep_meeting").claims, ["c1"], "only the gov.il claim is a primary source");
  const F4 = KG.defaultFilter(); F4.minEvidence = 2;
  v = KG.ego(G, "IL:mk:2", F4);
  assert.ok(v.edges.some(x => x.type === "rep_opposition"), "two claims pass a minimum of 2");
  assert.ok(!v.edges.some(x => x.type === "rep_event"), "one claim does not");
  assert.ok(v.edges.some(x => x.type === "member_of_party"), "minimum evidence applies to news ties only");
  const F5 = KG.defaultFilter(); F5.kinds = new Set(["person"]);
  v = KG.ego(G, "IL:mk:1", F5);
  assert.ok(v.nodes.every(id => G.nodes.get(id).kind === "person"));
  const F6 = KG.defaultFilter(); F6.recOk = e => e.p !== "met_with";
  v = KG.ego(G, "IL:mk:1", F6);
  assert.ok(!v.edges.some(x => x.type === "rep_meeting"));
});

test("evidence retrieval returns every record with its claims, classes and sources", () => {
  const G = KG.attachEvidence(KG.build(fixture()), evidence, sources);
  const v = KG.ego(G, "IL:mk:2", KG.defaultFilter()).edges.find(x => x.type === "rep_opposition");
  const ev = KG.evidenceFor(G, v);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].cls, "auto");
  assert.deepEqual(ev[0].claims.map(c => c.id), ["c5", "c4"], "newest claim first");
  assert.equal(ev[0].claims[0].srcName, "Ynet");
  assert.equal(ev[0].claims[0].q, "attack 2", "the quotation is the source text, untouched");
  const ev2 = KG.evidenceFor(G, KG.ego(G, "IL:mk:2", KG.defaultFilter()).edges.find(x => x.type === "rep_event"));
  assert.equal(ev2[0].claims[0].group, "uncatalogued");
  assert.deepEqual(KG.span(G, v), { first: "2026-10-10", last: "2026-10-12" });
});

test("ego expansion: second degree ranks by connectors and respects the caps", () => {
  const G = KG.build(fixture());
  const v1 = KG.ego(G, "IL:mk:3", KG.defaultFilter(), { depth: 1 });
  assert.deepEqual(v1.nodes.sort(), ["IL:mk:1", "IL:mk:3"]);
  const v2 = KG.ego(G, "IL:mk:3", KG.defaultFilter(), { depth: 2, cap2: 2 });
  assert.equal(v2.shown2, 2);
  assert.ok(v2.total2 >= 2);
  assert.equal(KG.ego(G, "missing", KG.defaultFilter()).nodes.length, 0);
});

test("metrics on known graphs", () => {
  // path a-b-c-d-e: betweenness of c = (number of pairs through c) / ((n-1)(n-2)/2) = 4/6
  const path = { nodes: ["a", "b", "c", "d", "e"], edges: [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"]].map(([a, b]) => ({ a, b, type: "votes_alike", w: 1 })) };
  const A = KG.analyse(path);
  const b = Object.fromEntries(A.betweenness.map(r => [r.id, r.v]));
  assert.ok(Math.abs(b.c - 4 / 6) < 1e-9);
  assert.equal(b.a, 0);
  assert.equal(A.components, 1);
  assert.ok(Math.abs(A.density - 0.4) < 1e-9);
  const c = Object.fromEntries(A.closeness.map(r => [r.id, r.v]));
  assert.ok(Math.abs(c.c - (1 + 1 + 0.5 + 0.5) / 4) < 1e-9);
  // two 5-cliques joined through one bridge node x
  const nodes = [], edges = [];
  for (const g of ["p", "q"]) { for (let i = 0; i < 5; i++) nodes.push(g + i); for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) edges.push({ a: g + i, b: g + j, type: "votes_alike", w: 1 }); }
  nodes.push("x", "lonely"); edges.push({ a: "x", b: "p0", type: "votes_alike", w: 1 }, { a: "x", b: "q0", type: "votes_alike", w: 1 });
  const B = KG.analyse({ nodes, edges });
  assert.equal(B.comm.get("p1"), B.comm.get("p4"));
  assert.notEqual(B.comm.get("p1"), B.comm.get("q1"));
  assert.ok(B.modularity > 0.3);
  assert.deepEqual(B.isolates, ["lonely"]);
  assert.equal(B.components, 2);
  assert.ok(["x", "p0", "q0"].includes(B.bridges[0].id), "the top bridge sits between the two cliques");
  assert.equal(B.betweenness[0].id, "x");
});

test("layout is deterministic and keeps earlier positions", () => {
  const G = KG.build(fixture());
  const v = KG.ego(G, "IL:mk:1", KG.defaultFilter(), { depth: 2 });
  const a = KG.layout(v), b = KG.layout(v);
  for (const id of v.nodes) assert.deepEqual(a.get(id), b.get(id));
  assert.deepEqual(a.get("IL:mk:1"), { x: 0, y: 0 }, "the focus stays at the centre");
  const prev = new Map([["IL:mk:2", { x: 500, y: 500 }]]);
  const c = KG.layout(v, { prev, pinned: ["IL:mk:2"] });
  assert.deepEqual(c.get("IL:mk:2"), { x: 500, y: 500 });
});

test("terms and term comparison report listings, not inferred endings", () => {
  const G = KG.build(fixture());
  const T = KG.terms(G);
  assert.deepEqual(T.map(x => x.term), [25, 24]);
  assert.equal(T[0].first, "2022-11-16");
  const C = KG.compareTerms(G, "IL:mk:1", "25", "24");
  assert.deepEqual(C.A.faction, ["IL:party:10"]);
  assert.deepEqual(C.B.faction, ["IL:party:9"]);
  assert.deepEqual(C.onlyA, ["IL:mk:2"]);
  assert.deepEqual(C.onlyB, ["IL:mk:3"]);
  assert.equal(C.A.cross, 1);
  const fa = KG.factionAgreement(G, "IL:party:10", 25);
  assert.equal(fa[0].o, "IL:party:11");
});

test("monthly activity counts dated claims once and keeps undated ones apart", () => {
  const G = KG.attachEvidence(KG.build(fixture()), evidence, sources);
  const v = KG.ego(G, "IL:ev:pl:a", KG.defaultFilter());
  const M = KG.monthly(G, v.edges.filter(e => e.layer === "reported"));
  assert.deepEqual(M.months, [["2026-10", 2], ["2026-11", 1]]);
  assert.equal(M.undated, 1);
});

test("malformed input does not throw", () => {
  assert.doesNotThrow(() => KG.build(null));
  assert.doesNotThrow(() => KG.build({ nodes: [null, {}, { id: 5 }], edges: [{}, { s: 1 }] }));
  assert.equal(KG.analyse({ nodes: [], edges: [] }).n, 0);
  assert.equal(KG.layout({ nodes: [], edges: [] }).size, 0);
});

const DATA = path.join(__dirname, "..", "data");
test("real data: every news edge stays news, every claim resolves, no co-mention is invented", { skip: !fs.existsSync(path.join(DATA, "network.json")) }, () => {
  const N = JSON.parse(fs.readFileSync(path.join(DATA, "network.json"), "utf8"));
  const E = JSON.parse(fs.readFileSync(path.join(DATA, "evidence.json"), "utf8"));
  const S = JSON.parse(fs.readFileSync(path.join(DATA, "sources.json"), "utf8"));
  const G = KG.attachEvidence(KG.build(N), E, S);
  let recs = 0;
  for (const B of G.bundles.values()) {
    assert.notEqual(B.a, B.b);
    for (const e of B.recs) {
      recs++;
      if (e.source === "news") { assert.equal(B.layer, "reported"); for (const id of e.claims || []) assert.ok(G.claims.has(id), id); }
      else assert.notEqual(B.layer, "reported");
    }
    assert.notEqual(B.type, "co_mention", "the data has no co-mention records, so none may appear");
  }
  assert.equal(recs + G.stats.dropped_self + G.stats.dropped_missing + G.stats.dropped_untyped + G.stats.dropped_duplicate + G.stats.malformed, N.edges.length);
  const nt = N.nodes.find(n => n.names && n.names.en === "Benjamin Netanyahu");
  const v = KG.ego(G, nt.id, KG.defaultFilter(), { depth: 2 });
  assert.ok(v.nodes.length > 50);
  const t0 = Date.now(); KG.analyse(v); KG.layout(v); assert.ok(Date.now() - t0 < 3000, "ego analysis and layout stay interactive");
  const tc = KG.termCommunities(G, "25");
  assert.ok(tc.communities >= 2 && tc.modularity > 0.3);
});

test("ego: further degrees, fan-out and a total cap", () => {
  const chain = { nodes: ["a", "b", "c", "d", "e", "x", "y"].map(id => ({ id: "IL:mk:" + id, kind: "person", names: { en: id } })),
    edges: [["a", "b"], ["b", "c"], ["c", "d"], ["d", "e"], ["a", "x"], ["a", "y"]].map(([s, t]) =>
      ({ s: "IL:mk:" + s, t: "IL:mk:" + t, kind: "reported", source: "news", p: "met_with", claims: ["k" + s + t] })) };
  const G = KG.build(chain), F = KG.defaultFilter(), ids = v => v.nodes.map(x => x.slice(6)).sort().join("");
  assert.equal(ids(KG.ego(G, "IL:mk:a", F, { depth: 1 })), "abxy");
  assert.equal(ids(KG.ego(G, "IL:mk:a", F, { depth: 2 })), "abcxy");
  const v4 = KG.ego(G, "IL:mk:a", F, { depth: 4 });
  assert.equal(ids(v4), "abcdexy");
  assert.equal(v4.hop.get("IL:mk:e"), 4);
  assert.equal(KG.ego(G, "IL:mk:a", F, { depth: 4, fan: 1 }).nodes.length, 5);   // one tie followed from each actor
  assert.equal(KG.ego(G, "IL:mk:a", F, { depth: 4, max: 4 }).nodes.length, 4);
  const p = KG.path(G, "IL:mk:x", "IL:mk:e", F);
  assert.equal(p.hops, 5);
  assert.equal(ids(p), "abcdex");
  assert.equal(p.edges.length, 5);
  assert.ok(KG.path(G, "IL:mk:x", "IL:mk:e", F, 3).none);
  const e = KG.expand(G, KG.ego(G, "IL:mk:a", F, { depth: 1 }), ["IL:mk:b"], F, 5);
  assert.equal(ids(e), "abcxy");
  assert.equal(e.added, 1);
});
