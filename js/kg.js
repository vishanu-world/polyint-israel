/* POLYINT knowledge-graph engine.
   Pure functions, no DOM: relationship taxonomy, evidence classification, graph building, filtering,
   ego expansion, a deterministic force layout, structural metrics and term (time) comparisons.
   Loaded by index.html as window.KG and by the tests with require(). Every metric is documented in
   docs/network-methods.md. Nothing here creates a relationship that is not in the input records. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KG = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ------------------------------------------------------------------ taxonomy
     Three layers that never mix. A record's type comes only from its own kind and predicate. */
  const LAYERS = ["institutional", "legislative", "reported"];
  const TYPES = {
    member_of_party:  { layer: "institutional" },
    votes_alike:      { layer: "legislative" },
    party_alignment:  { layer: "legislative" },   // faction majorities voted the same way in at least half of shared votes
    party_divergence: { layer: "legislative" },   // ... in fewer than half
    rep_meeting:      { layer: "reported" },
    rep_cooperation:  { layer: "reported" },
    rep_opposition:   { layer: "reported" },
    rep_position:     { layer: "reported" },
    rep_statement:    { layer: "reported" },
    rep_event:        { layer: "reported" },
    rep_association:  { layer: "reported" },
    co_mention:       { layer: "reported" }       // defined so it can never be confused with the rest; no such records exist yet
  };
  const TYPE_ORDER = Object.keys(TYPES);
  const PRED_TYPE = {};
  const setP = (type, preds) => preds.forEach(p => (PRED_TYPE[p] = type));
  setP("rep_meeting", ["met_with", "visited"]);
  setP("rep_cooperation", ["supports", "allied_with", "funds", "provided", "praised", "signed", "voted_for"]);
  setP("rep_opposition", ["opposes", "criticized", "accused", "attacked", "blocked", "rejected", "protested", "sanctioned",
    "arrested", "investigated", "denied", "voted_against", "dismissed"]);
  setP("rep_position", ["holds_position", "member_of", "leads", "employed_by", "founded", "appointed", "elected", "resigned"]);
  setP("rep_statement", ["said", "announced", "urged", "proposed", "decided", "ordered", "approved", "filed", "warned", "expressed_concern"]);
  setP("rep_event", ["participant", "organizer", "speaker", "target", "affected"]);

  /** The relationship type of one raw edge of network.json, or null when the record cannot be typed. */
  function typeOf(e) {
    if (!e || typeof e !== "object") return null;
    switch (e.kind) {
      case "member": return "member_of_party";
      case "votes_like": return "votes_alike";
      case "agrees": return typeof e.w === "number" ? (e.w >= 0.5 ? "party_alignment" : "party_divergence") : null;
      case "reported": return PRED_TYPE[e.p] || "rep_association";
      case "comention": case "co_mention": return "co_mention";
      default: return null;
    }
  }
  const layerOf = type => (TYPES[type] || {}).layer || null;

  /* ------------------------------------------------------------------ evidence classes
     1 official record, 1b computed from official records, 2 primary document (human-verified),
     3 credible secondary source (human-verified), 4 automatically extracted, awaiting verification, 5 co-mention.
     No claim carries a verification flag today, so every news record is class 4; a future boolean `v`
     on a claim would move it to 2 or 3 by its source type. */
  const CLASSES = ["official", "official_derived", "primary", "secondary", "auto", "co_mention"];
  const PRIMARY_KINDS = new Set(["government", "parliament", "judiciary", "head_of_state", "military", "central_bank",
    "election_authority", "regulator", "local_government", "oversight", "security", "registry", "statistics", "party"]);
  const SOURCE_GROUP = k => !k ? "uncatalogued" : k === "parliament" ? "primary" : PRIMARY_KINDS.has(k) ? "primary"
    : k === "media" ? "media" : ["ngo", "think_tank", "academic", "international_org", "media_watchdog"].includes(k) ? "civil"
    : ["dataset", "reference", "archive"].includes(k) ? "reference" : "uncatalogued";
  const SOURCE_GROUPS = ["official", "primary", "media", "civil", "reference", "uncatalogued"];

  function recordClass(e, claimInfos) {
    const ty = typeOf(e);
    if (ty === "co_mention") return "co_mention";
    if (e.source === "knesset") return e.kind === "member" ? "official" : "official_derived";
    const cs = claimInfos || [];
    if (cs.some(c => c && c.verified && c.group === "primary")) return "primary";
    if (cs.some(c => c && c.verified)) return "secondary";
    return "auto";
  }
  const classRank = c => { const i = CLASSES.indexOf(c); return i < 0 ? 99 : i; };

  /* ------------------------------------------------------------------ dates */
  const ISO = /^(\d{4})-(\d{2})-(\d{2})/;
  /** An ISO date (YYYY-MM-DD) or null. Anything else ("null", "שני, 3.8.2", "") is undated: never guessed. */
  function isoDate(d) {
    if (typeof d !== "string") return null;
    const m = d.match(ISO);
    if (!m) return null;
    const y = +m[1], mo = +m[2], da = +m[3];
    if (y < 1800 || mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    return `${m[1]}-${m[2]}-${m[3]}`;
  }

  /* ------------------------------------------------------------------ evidence index */
  /** Claim id -> {d, src, srcName, group, verified}, from evidence.json and sources.json. */
  function claimIndex(evidence, sources) {
    const S = new Map((Array.isArray(sources) ? sources : []).map(s => [s.id, s]));
    const out = new Map();
    for (const c of ((evidence || {}).claims || [])) {
      if (!c || !c.id) continue;
      const s = S.get(c.s);
      out.set(c.id, { id: c.id, d: isoDate(c.d), src: c.s || null, srcName: s ? s.name : (c.s || null), srcKind: s ? s.kind : null,
        group: s ? SOURCE_GROUP(s.kind) : "uncatalogued", verified: c.v === true, q: c.q, u: c.u, l: c.l, p: c.p });
    }
    return out;
  }

  /* ------------------------------------------------------------------ build
     nodes: Map id -> node. bundles: one per unordered pair and relationship type, holding every
     underlying record (direction kept on each). Self-loops, dangling ends, untypeable records and exact
     duplicates are dropped and counted. `lift` maps a node id to the ids it is shown as (identity by default). */
  function build(net, opts) {
    opts = opts || {};
    const lift = opts.lift || (id => [id]);
    const stats = { raw: 0, dropped_self: 0, dropped_missing: 0, dropped_untyped: 0, dropped_duplicate: 0, malformed: 0 };
    const nodes = new Map();
    for (const n of ((net || {}).nodes || [])) {
      if (!n || typeof n.id !== "string" || !n.id) { stats.malformed++; continue; }
      if (nodes.has(n.id)) { stats.dropped_duplicate++; continue; }   // first record wins; ids are never merged by name
      nodes.set(n.id, n);
    }
    const bundles = new Map(), adj = new Map(), seen = new Set();
    const addAdj = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); };
    for (const e of ((net || {}).edges || [])) {
      stats.raw++;
      if (!e || typeof e.s !== "string" || typeof e.t !== "string") { stats.malformed++; continue; }
      if (e.s === e.t) { stats.dropped_self++; continue; }
      if (!nodes.has(e.s) || !nodes.has(e.t)) { stats.dropped_missing++; continue; }
      const type = typeOf(e);
      if (!type) { stats.dropped_untyped++; continue; }
      const sig = [e.s, e.t, e.kind, e.knesset ?? "", e.p ?? "", (e.claims || []).join(",")].join("|");
      if (seen.has(sig)) { stats.dropped_duplicate++; continue; }
      seen.add(sig);
      for (const a of lift(e.s)) for (const b of lift(e.t)) {
        if (!a || !b || a === b || !nodes.has(a) || !nodes.has(b)) continue;
        const [x, y] = a < b ? [a, b] : [b, a];
        const key = x + "\u0001" + y + "\u0001" + type;
        let B = bundles.get(key);
        if (!B) { B = { id: key, a: x, b: y, type, layer: layerOf(type), recs: [] }; bundles.set(key, B); addAdj(x, B); addAdj(y, B); }
        B.recs.push(e);
      }
    }
    return { nodes, bundles, adj, stats, claims: null, generated_at: (net || {}).generated_at || null, countries: (net || {}).countries || {} };
  }
  /** Attach claim metadata (dates, outlets, source types) so date and source filters can work. */
  function attachEvidence(G, evidence, sources) { G.claims = claimIndex(evidence, sources); G._fv = null; return G; }

  /* ------------------------------------------------------------------ filters */
  function defaultFilter() {
    return { types: new Set(TYPE_ORDER), kinds: null, country: "", sources: new Set(SOURCE_GROUPS), from: "", to: "",
      undated: true, minEvidence: 1, term: "all" };
  }
  /** The part of a bundle that passes the filter, or null. Official records ignore date, source and minimum-evidence
      settings except the Knesset term; news records ignore the term. */
  function passBundle(G, B, F) {
    if (!F.types.has(B.type)) return null;
    const base = F.recOk ? B.recs.filter(F.recOk) : B.recs;   // optional caller constraint on records (e.g. between two groups)
    if (!base.length) return null;
    if (B.layer !== "reported") {
      const recs = F.term === "all" ? base : base.filter(e => String(e.knesset) === String(F.term));
      if (!recs.length) return null;
      if (!F.sources.has("official")) return null;
      return { recs, claims: [], nClaims: 0 };
    }
    const filtering = !!(F.from || F.to || !F.undated || SOURCE_GROUPS.some(g => g !== "official" && !F.sources.has(g)));
    const recs = [], claimIds = new Set();
    for (const e of base) {
      const ids = (e.claims || []).filter(Boolean);
      let ok = ids;
      if (filtering) {
        if (!G.claims) ok = F.from || F.to || !F.undated ? [] : ids;   // filters that need claim metadata pass nothing until it loads
        else ok = ids.filter(id => {
          const c = G.claims.get(id); if (!c) return false;
          if (!F.sources.has(c.group)) return false;
          if (!c.d) return F.undated;   // undated claims are kept or dropped as a whole; never placed in a range
          if (F.from && c.d < F.from) return false;
          if (F.to && c.d > F.to) return false;
          return true;
        });
      }
      if (ok.length) { recs.push(e); ok.forEach(id => claimIds.add(id)); }
    }
    if (!recs.length || claimIds.size < (F.minEvidence || 1)) return null;
    return { recs, claims: [...claimIds], nClaims: claimIds.size };
  }
  function passNode(G, id, F, keep) {
    if (keep && keep.has(id)) return true;
    const n = G.nodes.get(id); if (!n) return false;
    if (F.kinds && !F.kinds.has(kindOf(n))) return false;
    if (F.country) { const g = n.g || []; if (!(n.id === F.country || g.includes(F.country))) return false; }
    return true;
  }
  /** Entity kinds used for shapes and filters. MKs are people; "group" (a group of people) is its own kind. */
  const KINDS = ["person", "party", "organization", "country", "event", "place", "group"];
  function kindOf(n) { return KINDS.includes(n && n.kind) ? n.kind : "organization"; }

  /* ------------------------------------------------------------------ views */
  /** Shown weight of an edge (documented per type in docs/network-methods.md), from the records that passed. */
  function edgeWeight(type, recs, nClaims) {
    if (type === "member_of_party") return 1;
    if (type === "votes_alike" || type === "party_alignment" || type === "party_divergence") {
      const r = latest(recs); return typeof r.w === "number" ? r.w : 0;
    }
    return Math.max(1, nClaims || recs.length);
  }
  const latest = recs => recs.slice().sort((x, y) => (y.knesset || 0) - (x.knesset || 0))[0];
  function bundleRank(v) {   // official before computed before reported; then more evidence
    return (v.layer === "institutional" ? 3e6 : v.layer === "legislative" ? 2e6 : 0) + (v.nClaims || v.recs.length);
  }

  /** An ego network: the focus, its direct ties and, at each further degree (up to 4), the actors reached through
      the ones already shown. Each further degree is ranked by how many shown actors connect to it, then by evidence.
      opt: depth 1-4; cap1 = most direct ties shown; cap2 = most actors added at each further degree; max = most
      actors in all; fan = at most this many ties followed from each actor (strongest first; 0 = all). */
  function ego(G, focus, F, opt) {
    opt = Object.assign({ depth: 1, cap1: 80, cap2: 120, max: 0, fan: 0 }, opt || {});
    if (!G.nodes.has(focus)) return emptyView();
    const keep = new Set([focus]);
    const views = new Map();
    const viewOf = B => { if (views.has(B.id)) return views.get(B.id); const p = passBundle(G, B, F);
      const v = p ? Object.assign({ id: B.id, a: B.a, b: B.b, type: B.type, layer: B.layer, all: B.recs.length }, p) : null;
      if (v) v.w = edgeWeight(B.type, v.recs, v.nClaims); views.set(B.id, v); return v; };
    const ties = (id, skip) => {   // id's passing ties to actors not yet shown that pass the filter, strongest first, cut to the fan-out
      const by = new Map();
      for (const B of (G.adj.get(id) || [])) {
        const o = B.a === id ? B.b : B.a;
        if (skip && skip.has(o)) continue;
        const v = viewOf(B); if (!v) continue;
        if (!passNode(G, o, F, keep)) continue;
        if (!by.has(o)) by.set(o, []);
        by.get(o).push(v);
      }
      const sc = o => Math.max(...by.get(o).map(bundleRank)) + by.get(o).length;
      const out = [...by.keys()].sort((a, b) => sc(b) - sc(a) || (a < b ? -1 : 1)).map(o => [o, by.get(o)]);
      return opt.fan > 0 ? out.slice(0, opt.fan) : out;
    };
    const first = ties(focus);
    const room = () => opt.max > 0 ? Math.max(0, opt.max - shown.size) : Infinity;
    const shown = new Set([focus]);
    const firstIds = first.map(x => x[0]).slice(0, Math.min(opt.cap1, opt.max > 0 ? opt.max - 1 : Infinity));
    firstIds.forEach(id => shown.add(id));
    const hop = new Map([[focus, 0], ...firstIds.map(id => [id, 1])]);
    let frontier = firstIds, secondTotal = 0, further = 0;
    for (let d = 2; d <= Math.min(4, opt.depth); d++) {
      const cand = new Map();   // id -> {via:Set, ev}
      for (const m of frontier) for (const [o, vs] of ties(m, shown)) {
        if (shown.has(o)) continue;
        let c = cand.get(o); if (!c) { c = { via: new Set(), ev: 0 }; cand.set(o, c); }
        c.via.add(m); for (const v of vs) c.ev += v.nClaims || v.recs.length;
      }
      if (d === 2) secondTotal = cand.size; else further += cand.size;
      const order = [...cand.entries()].sort((x, y) => y[1].via.size - x[1].via.size || y[1].ev - x[1].ev || (x[0] < y[0] ? -1 : 1));
      frontier = order.slice(0, Math.min(opt.cap2, room())).map(x => x[0]);
      frontier.forEach(id => { shown.add(id); hop.set(id, d); });
      if (!frontier.length) break;
    }
    return Object.assign(viewFrom(G, shown, viewOf), { hop, focus, total1: first.length, shown1: firstIds.length, total2: secondTotal,
      shown2: shown.size - 1 - firstIds.length, further });
  }
  /** Every passing bundle among the shown actors (so ties between neighbours are visible too). */
  function viewFrom(G, shown, viewOf) {
    const edges = [];
    for (const id of shown) for (const B of (G.adj.get(id) || [])) {
      if (B.a !== id) continue;   // visit each bundle once, from its smaller end
      if (!shown.has(B.b)) continue;
      const v = viewOf(B); if (v) edges.push(v);
    }
    return { nodes: [...shown], edges };
  }
  function viewMaker(G, F) {
    const views = new Map();
    return B => { if (views.has(B.id)) return views.get(B.id); const p = passBundle(G, B, F);
      const v = p ? Object.assign({ id: B.id, a: B.a, b: B.b, type: B.type, layer: B.layer, all: B.recs.length }, p) : null;
      if (v) v.w = edgeWeight(B.type, v.recs, v.nClaims); views.set(B.id, v); return v; };
  }
  /** Add the neighbours of some shown actors to a view (shift-click "add its neighbours"): at most `fan` each. */
  function expand(G, view, ids, F, fan) {
    const viewOf = viewMaker(G, F), shown = new Set(view.nodes), hop = new Map(view.hop || []), keep = new Set(ids);
    for (const id of ids) {
      if (!G.nodes.has(id)) continue;
      if (!shown.has(id)) { shown.add(id); hop.set(id, 9); }
      const by = new Map();
      for (const B of (G.adj.get(id) || [])) { const v = viewOf(B); if (!v) continue; const o = B.a === id ? B.b : B.a;
        if (!passNode(G, o, F, keep)) continue; by.set(o, Math.max(by.get(o) || 0, bundleRank(v))); }
      [...by.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, fan > 0 ? fan : 12)
        .forEach(([o]) => { if (!shown.has(o)) { shown.add(o); hop.set(o, 9); } });
    }
    return Object.assign({}, view, viewFrom(G, shown, viewOf), { hop, added: shown.size - view.nodes.length });
  }
  /** How two actors connect: every shortest chain of passing ties between them, up to maxHops ties long.
      Returns the actors and ties on those chains (at most `max` actors), or {none:true}. */
  function path(G, from, to, F, maxHops, max) {
    maxHops = maxHops || 6; max = max || 80;
    if (!G.nodes.has(from) || !G.nodes.has(to)) return { none: true, nodes: [], edges: [] };
    const viewOf = viewMaker(G, F), keep = new Set([from, to]);
    const dist = new Map([[from, 0]]), pred = new Map();
    let level = [from];
    while (level.length && !dist.has(to)) {
      const next = [];
      const d = dist.get(level[0]);
      if (d >= maxHops) break;
      for (const id of level) for (const B of (G.adj.get(id) || [])) {
        const o = B.a === id ? B.b : B.a;
        if (dist.has(o) && dist.get(o) <= d) continue;
        if (!passNode(G, o, F, keep) || !viewOf(B)) continue;
        if (!dist.has(o)) { dist.set(o, d + 1); next.push(o); pred.set(o, []); }
        pred.get(o).push([id, B]);
      }
      level = next;
    }
    if (!dist.has(to)) return { none: true, nodes: [], edges: [], hops: null };
    const on = new Set([to]), eids = new Set(), stack = [to];
    while (stack.length) {
      const id = stack.pop();
      for (const [p, B] of (pred.get(id) || [])) {
        eids.add(B.id);
        if (!on.has(p)) { if (on.size >= max) continue; on.add(p); stack.push(p); }
      }
    }
    on.add(from);
    const hop = new Map([...on].map(id => [id, dist.get(id)]));
    const edges = [...eids].map(id => viewOf(G.bundles.get(id))).filter(v => v && on.has(v.a) && on.has(v.b));
    return { nodes: [...on], edges, hop, focus: from, target: to, hops: dist.get(to), path: true };
  }
  function emptyView() { return { nodes: [], hop: new Map(), edges: [], focus: null, total1: 0, shown1: 0, total2: 0, shown2: 0 }; }

  /** Every actor and tie that passes the filter. Returns null (with a count) when it is larger than `max`, so the
      caller can ask for narrower filters instead of drawing an unreadable hairball. */
  function whole(G, F, max) {
    max = max || 600;
    const edges = [], ids = new Set();
    for (const B of G.bundles.values()) {
      if (!F.types.has(B.type)) continue;
      if (!passNode(G, B.a, F) || !passNode(G, B.b, F)) continue;
      const p = passBundle(G, B, F); if (!p) continue;
      const v = Object.assign({ id: B.id, a: B.a, b: B.b, type: B.type, layer: B.layer, all: B.recs.length }, p);
      v.w = edgeWeight(B.type, v.recs, v.nClaims);
      edges.push(v); ids.add(B.a); ids.add(B.b);
    }
    if (ids.size > max) return { tooBig: true, count: ids.size, edgesCount: edges.length };
    return { nodes: [...ids].sort(), hop: new Map(), edges, focus: null };
  }

  /* ------------------------------------------------------------------ metrics (undirected, on the view shown) */
  function simple(nodes, edges) {   // collapse parallel bundles of different types into one undirected link
    const idx = new Map(nodes.map((id, i) => [id, i])), nb = nodes.map(() => new Map());
    for (const e of edges) {
      const i = idx.get(e.a), j = idx.get(e.b); if (i == null || j == null || i === j) continue;
      const w = e.type === "party_alignment" || e.type === "party_divergence" ? Math.max(0, e.w) : 1;
      nb[i].set(j, (nb[i].get(j) || 0) + w); nb[j].set(i, (nb[j].get(i) || 0) + w);
    }
    return { idx, nb, n: nodes.length };
  }
  function components(S) {
    const comp = new Array(S.n).fill(-1); let c = 0; const sizes = [];
    for (let s = 0; s < S.n; s++) { if (comp[s] >= 0) continue; let q = [s]; comp[s] = c; let k = 0;
      while (q.length) { const v = q.pop(); k++; for (const u of S.nb[v].keys()) if (comp[u] < 0) { comp[u] = c; q.push(u); } }
      sizes.push(k); c++; }
    return { comp, sizes };
  }
  /** Brandes (2001) betweenness on the unweighted graph, normalised by (n-1)(n-2)/2. */
  function betweenness(S) {
    const n = S.n, CB = new Float64Array(n);
    for (let s = 0; s < n; s++) {
      const stack = [], P = Array.from({ length: n }, () => []), sigma = new Float64Array(n), d = new Int32Array(n).fill(-1);
      sigma[s] = 1; d[s] = 0; const Q = [s]; let h = 0;
      while (h < Q.length) { const v = Q[h++]; stack.push(v);
        for (const w of S.nb[v].keys()) { if (d[w] < 0) { Q.push(w); d[w] = d[v] + 1; } if (d[w] === d[v] + 1) { sigma[w] += sigma[v]; P[w].push(v); } } }
      const delta = new Float64Array(n);
      while (stack.length) { const w = stack.pop(); for (const v of P[w]) delta[v] += sigma[v] / sigma[w] * (1 + delta[w]); if (w !== s) CB[w] += delta[w]; }
    }
    const norm = n > 2 ? (n - 1) * (n - 2) : 1;   // each unordered pair was counted twice, so divide by (n-1)(n-2)
    return Array.from(CB, x => x / norm);
  }
  /** Harmonic closeness: mean of 1/distance to every other actor (unreachable = 0), so it stays defined when the
      graph is not connected. */
  function harmonic(S) {
    const n = S.n, out = new Array(n).fill(0);
    if (n < 2) return out;
    for (let s = 0; s < n; s++) {
      const d = new Int32Array(n).fill(-1); d[s] = 0; const Q = [s]; let h = 0, sum = 0;
      while (h < Q.length) { const v = Q[h++]; for (const w of S.nb[v].keys()) if (d[w] < 0) { d[w] = d[v] + 1; sum += 1 / d[w]; Q.push(w); } }
      out[s] = sum / (n - 1);
    }
    return out;
  }
  /** Louvain modularity optimisation (Blondel et al. 2008), deterministic: nodes are visited in a fixed order. */
  function louvain(S) {
    let n = S.n;
    if (!n) return { comm: [], Q: 0, count: 0 };
    let nb = S.nb.map(m => new Map(m));
    let member = Array.from({ length: n }, (_, i) => i);   // original node -> current super-node
    let m2 = 0; for (let i = 0; i < n; i++) for (const w of nb[i].values()) m2 += w;   // 2m
    if (m2 === 0) return { comm: member.slice(), Q: 0, count: n };
    for (let level = 0; level < 20; level++) {
      const k = nb.map(mp => { let s = 0; for (const w of mp.values()) s += w; return s; });
      const self = nb.map((mp, i) => mp.get(i) || 0);
      const c = Array.from({ length: n }, (_, i) => i), tot = k.slice();
      let moved = true, any = false, sweeps = 0;
      while (moved && sweeps++ < 50) {
        moved = false;
        for (let i = 0; i < n; i++) {
          const ci = c[i]; const links = new Map();
          for (const [j, w] of nb[i]) { if (j === i) continue; links.set(c[j], (links.get(c[j]) || 0) + w); }
          tot[ci] -= k[i];
          let best = ci, bestGain = (links.get(ci) || 0) - tot[ci] * k[i] / m2;
          const cands = [...links.keys()].sort((x, y) => x - y);
          for (const cj of cands) { const g = links.get(cj) - tot[cj] * k[i] / m2; if (g > bestGain + 1e-12) { bestGain = g; best = cj; } }
          tot[best] += k[i];
          if (best !== ci) { c[i] = best; moved = true; any = true; }
        }
      }
      void self;
      // renumber communities in order of first appearance and aggregate
      const ren = new Map(); c.forEach(x => { if (!ren.has(x)) ren.set(x, ren.size); });
      member = member.map(x => ren.get(c[x]));
      if (!any) break;
      const N2 = ren.size, nb2 = Array.from({ length: N2 }, () => new Map());
      for (let i = 0; i < n; i++) for (const [j, w] of nb[i]) { const a = ren.get(c[i]), b = ren.get(c[j]); nb2[a].set(b, (nb2[a].get(b) || 0) + w); }
      if (N2 === n) break;
      nb = nb2; n = N2;
    }
    // modularity of the final partition on the original graph
    let Q = 0; const kk = S.nb.map(mp => { let s = 0; for (const w of mp.values()) s += w; return s; });
    const totc = new Map(); member.forEach((c, i) => totc.set(c, (totc.get(c) || 0) + kk[i]));
    let inside = 0; for (let i = 0; i < S.n; i++) for (const [j, w] of S.nb[i]) if (member[i] === member[j]) inside += w;
    Q = inside / m2 - [...totc.values()].reduce((s, t) => s + (t / m2) ** 2, 0);
    // order communities by size (largest first) for stable colours
    const size = new Map(); member.forEach(c => size.set(c, (size.get(c) || 0) + 1));
    const order = [...size.keys()].sort((a, b) => size.get(b) - size.get(a) || a - b), rank = new Map(order.map((c, i) => [c, i]));
    return { comm: member.map(c => rank.get(c)), Q, count: order.length };
  }

  /** All structural measures for a view. Mathematical structure only: none of these measures power or influence. */
  function analyse(view) {
    const nodes = view.nodes, S = simple(nodes, view.edges), n = S.n;
    let m = 0; for (const mp of S.nb) m += mp.size; m /= 2;
    const deg = S.nb.map(mp => mp.size);
    const { comp, sizes } = components(S);
    const btw = n <= 1500 ? betweenness(S) : null;
    const clo = n <= 1500 ? harmonic(S) : null;
    const L = louvain(S);
    const comm = L.comm;
    const isolates = nodes.filter((_, i) => deg[i] === 0);
    // bridge actors: ties into at least two communities other than... their own counts as one
    const bridges = [];
    nodes.forEach((id, i) => {
      const cs = new Map(); for (const j of S.nb[i].keys()) cs.set(comm[j], (cs.get(comm[j]) || 0) + 1);
      const others = [...cs.keys()].filter(c => c !== comm[i]);
      if (others.length && deg[i] > 1) {
        const P = 1 - [...cs.values()].reduce((s, x) => s + (x / deg[i]) ** 2, 0);   // participation coefficient (Guimerà & Amaral 2005)
        bridges.push({ id, communities: cs.size, participation: P, betweenness: btw ? btw[i] : null });
      }
    });
    bridges.sort((a, b) => (b.betweenness ?? 0) - (a.betweenness ?? 0) || b.participation - a.participation || (a.id < b.id ? -1 : 1));
    const crossEdges = view.edges.filter(e => { const i = S.idx.get(e.a), j = S.idx.get(e.b); return i != null && j != null && comm[i] !== comm[j]; }).length;
    const by = (arr) => nodes.map((id, i) => ({ id, v: arr[i] })).sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1));
    return {
      n, m, density: n > 1 ? 2 * m / (n * (n - 1)) : 0,
      components: sizes.length, largest: sizes.length ? Math.max(...sizes) : 0,
      isolates, communities: L.count, modularity: L.Q, crossEdges,
      degree: by(deg), betweenness: btw ? by(btw) : null, closeness: clo ? by(clo) : null,
      comm: new Map(nodes.map((id, i) => [id, comm[i]])), compOf: new Map(nodes.map((id, i) => [id, comp[i]])),
      degOf: new Map(nodes.map((id, i) => [id, deg[i]])), bridges
    };
  }

  /* ------------------------------------------------------------------ deterministic layout */
  /** FNV-1a 32-bit hash, so a node's starting place depends only on its id. */
  function hash(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
  const unit = (s, salt) => (hash(salt + "|" + s) % 100000) / 100000;
  const SPRING = { member_of_party: 1.0, votes_alike: 0.7, party_alignment: 0.6, party_divergence: 0.08 };
  /** Fruchterman–Reingold with a fixed cooling schedule and hash-seeded starting positions: the same input always
      gives the same picture. `prev` keeps actors that were already on screen where they were. */
  function layout(view, opt) {
    opt = Object.assign({ iters: 260, prev: null, comm: null, pinned: null, gravity: 0.35 }, opt || {});
    const ids = view.nodes, n = ids.length, idx = new Map(ids.map((id, i) => [id, i]));
    const X = new Float64Array(n), Y = new Float64Array(n);
    if (!n) return new Map();
    const R = 120 * Math.sqrt(n);
    // communities get sectors of the circle, sized by their membership
    const comm = opt.comm, cAngle = new Map();
    if (comm) { const size = new Map(); ids.forEach(id => { const c = comm.get(id) ?? 0; size.set(c, (size.get(c) || 0) + 1); });
      let a = 0; [...size.keys()].sort((x, y) => x - y).forEach(c => { const span = 2 * Math.PI * size.get(c) / n; cAngle.set(c, [a, span]); a += span; }); }
    ids.forEach((id, i) => {
      const p = opt.prev && opt.prev.get(id);
      if (p) { X[i] = p.x; Y[i] = p.y; return; }
      if (id === view.focus) { X[i] = 0; Y[i] = 0; return; }
      const hop = view.hop && view.hop.get(id);
      let ang = 2 * Math.PI * unit(id, "a");
      if (comm && cAngle.has(comm.get(id))) { const [a0, span] = cAngle.get(comm.get(id)); ang = a0 + span * (0.15 + 0.7 * unit(id, "a")); }
      const r = view.focus ? (hop === 2 ? 0.95 : 0.5) * R * (0.85 + 0.3 * unit(id, "r")) : R * (0.3 + 0.7 * Math.sqrt(unit(id, "r")));
      X[i] = r * Math.cos(ang); Y[i] = r * Math.sin(ang);
    });
    const E = [];
    for (const e of view.edges) { const i = idx.get(e.a), j = idx.get(e.b); if (i == null || j == null) continue;
      E.push([i, j, SPRING[e.type] ?? (0.18 + 0.08 * Math.min(4, Math.log2(1 + (e.nClaims || 1))))]); }
    const k = Math.sqrt((4 * R * R) / Math.max(1, n)), k2 = k * k;
    const fixed = new Uint8Array(n);
    if (view.focus && idx.has(view.focus)) fixed[idx.get(view.focus)] = 1;
    if (opt.pinned) for (const id of opt.pinned) if (idx.has(id)) fixed[idx.get(id)] = 1;
    const prevOnly = opt.prev ? ids.every(id => opt.prev.has(id)) : false;
    const iters = prevOnly ? Math.min(40, opt.iters) : opt.iters;
    const dx = new Float64Array(n), dy = new Float64Array(n);
    const cell = 3 * k;
    for (let it = 0; it < iters; it++) {
      const temp = (prevOnly ? 0.15 : 1) * k * 1.5 * (1 - it / iters) + 0.5;
      dx.fill(0); dy.fill(0);
      // repulsion: all pairs when small, otherwise only within neighbouring grid cells
      if (n <= 400) {
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          let ex = X[i] - X[j], ey = Y[i] - Y[j], d2 = ex * ex + ey * ey;
          if (d2 < 1e-4) { ex = unit(ids[i] + ids[j], "x") - 0.5; ey = unit(ids[i] + ids[j], "y") - 0.5; d2 = ex * ex + ey * ey + 1e-4; }
          const f = k2 / d2; dx[i] += ex * f; dy[i] += ey * f; dx[j] -= ex * f; dy[j] -= ey * f;
        }
      } else {
        const grid = new Map();
        for (let i = 0; i < n; i++) { const key = Math.floor(X[i] / cell) + "," + Math.floor(Y[i] / cell); if (!grid.has(key)) grid.set(key, []); grid.get(key).push(i); }
        for (let i = 0; i < n; i++) { const gx = Math.floor(X[i] / cell), gy = Math.floor(Y[i] / cell);
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of (grid.get((gx + a) + "," + (gy + b)) || [])) {
            if (j <= i) continue; let ex = X[i] - X[j], ey = Y[i] - Y[j], d2 = ex * ex + ey * ey; if (d2 < 1e-4) { ex = 0.01; ey = 0.01; d2 = 2e-4; }
            const f = k2 / d2; dx[i] += ex * f; dy[i] += ey * f; dx[j] -= ex * f; dy[j] -= ey * f; } }
      }
      for (const [i, j, s] of E) { const ex = X[i] - X[j], ey = Y[i] - Y[j], d = Math.sqrt(ex * ex + ey * ey) + 1e-6, f = s * d / k;
        dx[i] -= ex * f; dy[i] -= ey * f; dx[j] += ex * f; dy[j] += ey * f; }
      for (let i = 0; i < n; i++) {
        if (fixed[i]) continue;
        const gd = Math.sqrt(X[i] * X[i] + Y[i] * Y[i]) + 1e-9, gf = opt.gravity * k * Math.min(3, gd / k) / gd;   // gravity grows with distance (capped), pulling weakly tied leaves in
        dx[i] -= X[i] * gf * k / 10; dy[i] -= Y[i] * gf * k / 10;
        const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) + 1e-9, s = Math.min(d, temp) / d;
        X[i] += dx[i] * s; Y[i] += dy[i] * s;
      }
    }
    return new Map(ids.map((id, i) => [id, { x: X[i], y: Y[i] }]));
  }

  /* ------------------------------------------------------------------ time: Knesset terms and dated claims */
  /** The Knesset terms present in the file, each with its first and last recorded sitting day (from MK terms). */
  function terms(G) {
    const T = new Map();
    const get = k => { if (!T.has(k)) T.set(k, { term: k, first: null, last: null, mks: new Set(), parties: new Set(), member: 0, votes_alike: 0, agrees: 0 }); return T.get(k); };
    for (const n of G.nodes.values()) for (const tm of (((n.info || {}).terms) || [])) {
      if (tm == null || tm.knesset == null) continue; const x = get(tm.knesset);
      const f = isoDate(tm.first_day), l = isoDate(tm.last_day);
      if (f && (!x.first || f < x.first)) x.first = f; if (l && (!x.last || l > x.last)) x.last = l;
    }
    for (const B of G.bundles.values()) for (const e of B.recs) {
      if (e.knesset == null) continue; const x = get(e.knesset);
      if (e.kind === "member") { x.member++; x.mks.add(e.s); x.parties.add(e.t); }
      else if (e.kind === "votes_like") x.votes_alike++;
      else if (e.kind === "agrees") x.agrees++;
    }
    return [...T.values()].sort((a, b) => b.term - a.term).map(x => Object.assign(x, { mks: x.mks.size, parties: x.parties.size }));
  }
  /** One actor across two terms: recorded faction, and nearest voting neighbours listed in the file for each term.
      "Not listed" in a term is reported as such, never as "stopped voting alike". */
  function compareTerms(G, id, ta, tb) {
    const one = term => {
      const faction = [], nbrs = new Map();
      for (const B of (G.adj.get(id) || [])) for (const e of B.recs) {
        if (String(e.knesset) !== String(term)) continue;
        const o = B.a === id ? B.b : B.a;
        if (e.kind === "member") faction.push(o);
        if (e.kind === "votes_like") nbrs.set(o, { w: e.w, n: e.n, same: e.same_party === true });
      }
      const cross = nbrs.size ? [...nbrs.values()].filter(x => !x.same).length / nbrs.size : null;
      return { term, faction, nbrs, cross };
    };
    const A = one(ta), B = one(tb);
    const both = [...A.nbrs.keys()].filter(x => B.nbrs.has(x));
    return { A, B, both, onlyA: [...A.nbrs.keys()].filter(x => !B.nbrs.has(x)), onlyB: [...B.nbrs.keys()].filter(x => !A.nbrs.has(x)) };
  }
  /** Faction agreement within one term, for one faction. */
  function factionAgreement(G, id, term) {
    const out = [];
    for (const B of (G.adj.get(id) || [])) for (const e of B.recs) if (e.kind === "agrees" && String(e.knesset) === String(term))
      out.push({ o: B.a === id ? B.b : B.a, w: e.w, n: e.n });
    return out.sort((a, b) => b.w - a.w);
  }
  /** Observed news activity by month for a set of view edges: dated claims per month plus the undated count.
      A month with no claims means no claim was found, not that the tie ended. */
  function monthly(G, edges) {
    const by = new Map(); let undated = 0; const seen = new Set();
    for (const e of edges) for (const id of (e.claims || [])) {
      if (seen.has(id)) continue; seen.add(id);
      const c = G.claims && G.claims.get(id); const d = c && c.d;
      if (!d) { undated++; continue; }
      const m = d.slice(0, 7); by.set(m, (by.get(m) || 0) + 1);
    }
    return { months: [...by.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1), undated };
  }
  /** First and last dated claim behind a view edge, or null. */
  function span(G, e) {
    let f = null, l = null;
    for (const id of (e.claims || [])) { const c = G.claims && G.claims.get(id); if (!c || !c.d) continue; if (!f || c.d < f) f = c.d; if (!l || c.d > l) l = c.d; }
    return f ? { first: f, last: l } : null;
  }
  /** Voting communities in each term: Louvain on that term's "votes alike" ties between MKs. */
  function termCommunities(G, term) {
    const F = defaultFilter(); F.types = new Set(["votes_alike"]); F.term = term;
    const v = whole(G, F, 5000); if (v.tooBig || !v.nodes.length) return null;
    const A = analyse(v);
    const cross = v.edges.filter(e => e.recs.some(r => r.same_party === false)).length;
    return { term, mks: v.nodes.length, ties: v.edges.length, communities: A.communities, modularity: A.modularity, crossParty: v.edges.length ? cross / v.edges.length : null, view: v, A };
  }

  /* ------------------------------------------------------------------ evidence for one view edge */
  /** Records behind a view edge, newest first, each with its class and (for news) the claims that passed the filter. */
  function evidenceFor(G, v) {
    const pass = new Set(v.claims || []);
    return v.recs.map(e => {
      const cl = (e.claims || []).filter(id => !pass.size || pass.has(id)).map(id => (G.claims && G.claims.get(id)) || { id, missing: true });
      return { e, type: typeOf(e), cls: recordClass(e, cl), claims: cl.sort((a, b) => (b.d || "") < (a.d || "") ? -1 : 1) };
    }).sort((x, y) => classRank(x.cls) - classRank(y.cls) || (y.e.knesset || 0) - (x.e.knesset || 0));
  }
  const bestClass = v => v.layer === "institutional" ? "official" : v.layer === "legislative" ? "official_derived" : (v.type === "co_mention" ? "co_mention" : "auto");

  return { LAYERS, TYPES, TYPE_ORDER, CLASSES, SOURCE_GROUPS, KINDS, PRED_TYPE, typeOf, layerOf, recordClass, isoDate, claimIndex,
    build, attachEvidence, defaultFilter, passBundle, passNode, kindOf, ego, expand, path, whole, analyse, layout, hash, terms, compareTerms,
    factionAgreement, monthly, span, termCommunities, evidenceFor, bestClass, edgeWeight, _internal: { simple, betweenness, harmonic, louvain, components } };
});
