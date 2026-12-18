/* POLYINT global views: Command centre (#world), Multi-hop explorer (#hop), Research (#research), Coverage (#coverage), Sanctions (#sanctions), Institutions (#inst), Actors worldwide (#actors).
   Reads data/intel.json (built by the data pipeline) and data/evidence.json. No dependencies.
   Kinds stay apart everywhere: OBSERVED records, EXTRACTED news claims (verified against their sentence, not facts),
   CALCULATED values. Nothing is generated text: every line shown points to a record. */
(function(){
"use strict";
const PX={};
let H=null,IN=null,EV=null,G=null,IDX=null;
const W={layer:"trade",sel:null};
const HS={from:null,to:null,depth:3,kinds:{x:1,t:1},minOut:1,pred:"",res:null,pick:null};

// ------------------------------------------------------------ helpers
const esc=v=>H.esc(v);
const num=(v,d=0)=>v==null||isNaN(v)?"—":Number(v).toLocaleString("en",{maximumFractionDigits:d});
const usdK=v=>{if(v==null)return "—";const x=v*1000;return x>=1e12?"$"+num(x/1e12,2)+" tn":x>=1e9?"$"+num(x/1e9,1)+" bn":x>=1e6?"$"+num(x/1e6,0)+" m":"$"+num(x)};
const ago=iso=>{if(!iso)return "unknown";const h=(Date.now()-Date.parse(iso))/36e5;return h<48?Math.max(1,Math.round(h))+" h ago":Math.round(h/24)+" days ago"};
const day=iso=>iso?String(iso).slice(0,10):"—";
const loadIntel=()=>IN?Promise.resolve(IN):H.load("intel.json").then(d=>(IN=d));
// ------------------------------------------------------------ canonical counts: data/counts.json is the only source of entity counts
let CNT=null;const loadCounts=()=>CNT?Promise.resolve(CNT):H.load("counts.json").then(d=>(CNT=d));
const asOf=()=>CNT?`Wikidata as of ${CNT.as_of.wikidata}${CNT.as_of.gleif?` · GLEIF ${CNT.as_of.gleif}`:""}${CNT.as_of.ror?` · ROR ${CNT.as_of.ror}`:""}`:"";
const pplLine=p=>p?`${num(p.c)} current · ${num(p.f)} former · ${num(p.d)} deceased${p.n?` · ${num(p.n)} with no role recorded`:""}`:"";
const srcLine=s=>s&&CNT?`national sources: ${num(s.h)} held, ${num(s.a)} open, of ${num(CNT.families)} families`:"";
const lifeTag=(st,by,dy)=>st==="d"?`<span class="px-life" title="deceased">${by!=null?esc(by):"?"}–${dy!=null?esc(dy):"?"}</span>`:st==="f"?`<span class="px-life">former</span>`:st==="n"?`<span class="px-life">no role recorded</span>`:"";
const defsBox=()=>CNT?`<details class="px-method px-defs"><summary>How entities are defined and counted</summary><pre class="px-irules">${esc(CNT.definitions)}</pre><p class="px-src">${esc(asOf())}. Counts follow what the sources record. Wikidata is densest for Europe and North America: a count describes the record, not the country.</p></details>`:"";
let XW=null;const loadXw=()=>XW?Promise.resolve(XW):H.load("crosswalk/knesset.json").then(d=>{d.byQ={};Object.entries(d.links).forEach(([m,v])=>d.byQ[v.qid]=m);return XW=d}).catch(()=>(XW={links:{},byQ:{}}));
window.pxXw=function(){const el=document.getElementById("a-xw");if(!el){return}loadXw().then(x=>{const l=x.links[el.dataset.id];
  el.innerHTML=l?`<a href="#profile/${esc(l.qid)}">${esc(el.dataset.label||"Global profile")} · Wikidata ${esc(l.qid)}</a>`:""})};
const loadEv=()=>H.D.e?Promise.resolve(EV=H.D.e):(EV?Promise.resolve(EV):H.load("evidence.json").then(e=>(H.D.e=EV=e)));
const cname=iso=>((IN&&IN.countries[iso])||{}).n||(((H.D.world||{}).all||{})[iso]||{}).name||iso;
const fail=(el,e)=>{if(el)el.innerHTML=`<div class="px-empty px-err"><b>Could not load this data.</b> ${esc(e&&e.message||e)}<br><button class="px-btn" onclick="location.reload()">Retry</button></div>`};
const skel=n=>`<div class="px-skel">${"<i></i>".repeat(n||3)}</div>`;
const KIND={x:["Extracted","claims from news, verified against the source sentence; reports, not established facts"],
            t:["Calculated","from observed CEPII BACI trade flows; partner ranks and shares computed by rule"],
            i:["Identity","news entity matched to the country by exact English name"]};
const tag=k=>`<span class="px-k px-k-${k}" title="${esc(KIND[k][1])}">${KIND[k][0]}</span>`;

// ------------------------------------------------------------ world map
let WORLD=null;
const loadWorld=()=>WORLD?Promise.resolve(WORLD):(H.D.world?Promise.resolve(WORLD=H.D.world):H.load("world.json").then(w=>(H.D.world=WORLD=w)));
const LAYERS={
  trade:{l:"Trade volume",u:"exports + imports, latest BACI year",v:c=>c.tr?(c.tr.x||0)+(c.tr.m||0):null,f:usdK,k:"Observed · CEPII BACI"},
  conflict:{l:"Conflict deaths",u:"UCDP best estimate, latest year with events",v:c=>c.vi?c.vi.d:null,f:v=>num(v),k:"Observed · UCDP GED 26.1"},
  sources:{l:"National sources",u:"official national data families held or openly available",v:c=>c.src?(c.src.h+c.src.a)||null:null,f:v=>num(v),k:"Source catalogue"}};
function scale(vals){const v=vals.filter(x=>x>0).map(Math.log);const lo=Math.min(...v),hi=Math.max(...v);return x=>!(x>0)?null:hi===lo?1:(Math.log(x)-lo)/(hi-lo)}
const RAMP=["#0f3b40","#13575a","#187370","#2a9088","#4bb0a2","#7fcfbd","#c4ecd9"];
const colour=f=>f==null?null:RAMP[Math.min(RAMP.length-1,Math.floor(f*RAMP.length))];
function mapSvg(){
  const L=LAYERS[W.layer],C=IN.countries,vals=Object.values(C).map(L.v),sc=scale(vals);
  let s=`<path class="px-sph" d="${WORLD.sphere}"/>`;
  for(const [iso,g] of Object.entries(WORLD.countries)){
    const c=C[iso],v=c?L.v(c):null,col=colour(sc(v)),cls="px-c"+(col?"":" px-nd")+(W.sel===iso?" on":"");
    const fill=col?` style="fill:${col}"`:"";
    if(g.d)s+=`<path class="${cls}" data-iso="${iso}" d="${g.d}"${fill}><title>${esc(g.name)}</title></path>`;
    else if(g.c)s+=`<circle class="${cls}" data-iso="${iso}" cx="${g.c[0]}" cy="${g.c[1]}" r="2.4"${fill}><title>${esc(g.name)}</title></circle>`;
  }
  if(W.layer==="trade"&&W.sel&&IN.countries[W.sel]){
    const a=WORLD.countries[W.sel],ca=centre(a);
    IN.trade_edges.filter(e=>e.a===W.sel&&e.d==="x").forEach(e=>{const b=WORLD.countries[e.b];if(!b||!ca)return;const cb=centre(b);if(!cb)return;
      const mx=(ca[0]+cb[0])/2,my=Math.min(ca[1],cb[1])-Math.abs(ca[0]-cb[0])*.18-12;
      s+=`<path class="px-arc" d="M${ca[0]},${ca[1]}Q${mx},${my} ${cb[0]},${cb[1]}" style="stroke-width:${(.8+4*(e.sh||0)).toFixed(2)}"><title>${esc(cname(e.a))} → ${esc(cname(e.b))}: ${usdK(e.v)} (${e.y})</title></path>`});
  }
  return s;
}
function centre(g){if(g.c)return g.c;const m=(g.d||"").match(/-?[\d.]+,-?[\d.]+/g);if(!m)return null;let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  // bounding box of the largest ring keeps arcs inside the country (first ring is the largest in world-atlas order for most)
  const ring=(g.d.split("M").sort((a,b)=>b.length-a.length)[0]||"").match(/-?[\d.]+,-?[\d.]+/g)||m;
  ring.forEach(p=>{const [x,y]=p.split(",").map(Number);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)});return [(x0+x1)/2,(y0+y1)/2]}
function legend(){const L=LAYERS[W.layer],vals=Object.values(IN.countries).map(L.v).filter(x=>x>0);
  return `<div class="px-leg"><span>${esc(L.f(Math.min(...vals)))}</span><i style="background:linear-gradient(90deg,${RAMP.join(",")})"></i><span>${esc(L.f(Math.max(...vals)))}</span><em>log scale · ${esc(L.u)}</em><span class="px-nd-key">no data</span></div>`}

function countryPanel(iso){
  const c=IN.countries[iso];if(!c)return `<div class="px-empty">No GEOINT record for ${esc(iso)}.</div>`;
  const row=(k,v,src)=>`<div class="px-row"><span>${k}</span><b>${v}</b>${src?`<em>${src}</em>`:""}</div>`;
  const part=(a,lab)=>a&&a.length?`<div class="px-row"><span>${lab}</span><b>${a.map(p=>`<a href="#world/${p}" class="px-chip">${esc(cname(p))}</a>`).join(" ")}</b></div>`:"";
  return `<p class="px-eb">${esc(c.r||"Region not recorded")}${c.inc?" · "+esc(c.inc):""}</p><h2>${esc(c.n)}</h2>
   ${c.tr?row("Exports "+c.tr.y,usdK(c.tr.x),"BACI")+row("Imports "+c.tr.y,usdK(c.tr.m),"BACI")+part(c.tx,"Top markets")+part(c.tm,"Top suppliers"):row("Trade","not in BACI")}
   ${c.vi?row("Conflict events "+c.vi.y,num(c.vi.ev),"UCDP")+row("Deaths "+c.vi.y,num(c.vi.d),"UCDP best"):row("Conflict","no UCDP events recorded")}
   ${row("Development indicators",c.ind?c.ind+" series":"none","World Bank")}
   ${c.cn?row("Actors recorded",`${num(c.cn.a)} (${num(c.cn.p.c)} people in office now)`,"Wikidata, ROR"):row("Actors recorded","none recorded")}
   ${c.src?row("National data sources",`${num(c.src.h)} held · ${num(c.src.a)} open · ${num(c.src.n)} of ${num(CNT.families)} families with none listed`,"catalogue"):""}
   <div class="px-acts"><a class="px-btn px-pri" href="#geo/${iso}">Open in GEO INT</a><a class="px-btn" href="#hop/${encodeURIComponent("C:"+iso)}">Investigate ties</a>${c.cn&&c.cn.a?`<a class="px-btn" href="#actors/${iso}">Actors</a>`:""}<a class="px-btn" href="#a/C:${iso}">Profile</a></div>`;
}

PX.world=function(){
  return `<section class="px-cc"><div class="px-wrap">
   <div class="px-hero"><div><p class="px-eb">POLYINT · Global command centre</p><h1>The world's ties, each one traceable to its record.</h1>
   <p class="px-lede">Trade, conflict, political actors and news evidence on one map. Every figure opens on its source; claims from the news are kept apart from official records.</p></div>
   <div class="px-search"><label for="px-q">Find a country</label><input id="px-q" type="search" placeholder="e.g. Israel, Japan, Brazil" autocomplete="off"><div id="px-qs" class="px-sugg" hidden></div></div></div>
   <div id="px-kpi" class="px-kpis">${skel(5)}</div>
   <div class="px-mapgrid"><div class="px-mapbox"><div class="px-tabs" role="tablist">${Object.entries(LAYERS).map(([k,L])=>`<button role="tab" data-layer="${k}" aria-selected="${W.layer===k}">${esc(L.l)}</button>`).join("")}<span id="px-lk" class="px-src"></span></div>
     <svg id="px-map" viewBox="0 0 960 500" role="img" aria-label="World map"></svg><div id="px-leg"></div><div id="px-tip" class="px-tip" hidden></div></div>
     <aside id="px-side" class="px-side"><div class="px-empty">Select a country on the map, or search for one, for its trade, conflict record and actors.</div></aside></div>
  </div></section>
  <section class="band"><div class="wrap px-feedgrid">
   <div><p class="eyebrow">Latest from the official record</p><h2>Laws passed in the Knesset</h2><div id="px-dev">${skel(4)}</div></div>
   <div><p class="eyebrow">Largest trade flows · observed</p><h2>Global trade network</h2><div id="px-flows">${skel(4)}</div></div>
   <div><p class="eyebrow">Conflict · observed</p><h2>Highest death tolls, latest year</h2><div id="px-war">${skel(4)}</div></div>
  </div></section>
  <section class="band px-ws"><div class="wrap"><p class="eyebrow">Workspaces</p><div class="px-wsgrid">
   ${[["#overview","Israel","Parliament, parties, every MK and vote, forecasts."],["#geo","GEO INT","Trade by technology group, integration indices, bilateral and bloc views."],["#hop","Multi-hop explorer","Paths between any two entities across news and trade, each edge with its evidence."],["#research","Research","Ask a question; get the records that bear on it, with citations, contradictions and abstention."],["#network","Network","Who is tied to whom, layered by evidence class."],["#sanctions","Sanctions","Official UN, US and UK sanctions listings: who is listed, by whom, under which regime."],["#coverage","Coverage","What the data covers, how fresh it is, and what is missing."]].map(([h,a,b])=>`<a class="px-wscard" href="${h}"><b>${a}</b><span>${b}</span></a>`).join("")}
  </div></div></section>`;
};
PX.worldBind=function(){
  const sel=decodeURIComponent((location.hash.split("/")[1]||""));if(/^[A-Z]{3}$/.test(sel))W.sel=sel;
  Promise.all([loadIntel(),loadWorld(),loadCounts().catch(()=>null)]).then(()=>{
    if(CNT)Object.entries(IN.countries).forEach(([iso,c])=>{const k=CNT.countries[iso];if(k){c.cn=k;c.src=k.src}});
    const cv=IN.coverage,g=cv.geoint,ev=cv.evidence||{},kn=cv.knesset||{};
    H.$("#px-kpi").innerHTML=[
      [num(g.trade.n),"countries with trade data",`BACI ${g.trade.first}–${g.trade.last}`],
      [num(g.conflict.n),"countries with conflict records",`UCDP ${g.conflict.first}–${g.conflict.last}`],
      [num(ev.claims),"source-checked news claims",`${num(ev.outlets)} outlets · ${Object.keys(ev.by_lang||{}).length} languages`],
      [num(kn.mk_votes),"recorded Knesset votes",`official · updated ${ago(kn.updated)}`],
      CNT?[num(CNT.world.a),"actors recorded worldwide",`people and organisations · ${asOf()}`]:[num(ev.relations),"documented relations","news evidence"]].map(([a,b,c])=>`<div><b>${a}</b><span>${b}</span><em>${esc(c)}</em></div>`).join("");
    const draw=()=>{H.$("#px-map").innerHTML=mapSvg();H.$("#px-leg").innerHTML=legend();H.$("#px-lk").textContent=LAYERS[W.layer].k;
      document.querySelectorAll("[data-layer]").forEach(b=>b.setAttribute("aria-selected",b.dataset.layer===W.layer));
      if(W.sel)H.$("#px-side").innerHTML=countryPanel(W.sel)};
    draw();
    document.querySelectorAll("[data-layer]").forEach(b=>b.onclick=()=>{W.layer=b.dataset.layer;draw()});
    const map=H.$("#px-map"),tip=H.$("#px-tip");
    map.onclick=e=>{const p=e.target.closest("[data-iso]");if(!p)return;W.sel=p.dataset.iso;history.replaceState(null,"","#world/"+W.sel);draw()};
    map.onmousemove=e=>{const p=e.target.closest("[data-iso]");if(!p){tip.hidden=true;return}const c=IN.countries[p.dataset.iso],L=LAYERS[W.layer],v=c?L.v(c):null;
      tip.innerHTML=`<b>${esc(cname(p.dataset.iso))}</b><br>${esc(L.l)}: ${v==null?"no data":esc(L.f(v))}`;tip.hidden=false;
      const r=map.parentNode.getBoundingClientRect();tip.style.left=Math.min(r.width-180,e.clientX-r.left+12)+"px";tip.style.top=(e.clientY-r.top+12)+"px"};
    map.onmouseleave=()=>tip.hidden=true;
    finder(H.$("#px-q"),H.$("#px-qs"),q=>Object.entries(IN.countries).filter(([k,c])=>c.n.toLowerCase().includes(q)||k===q.toUpperCase()).slice(0,8).map(([k,c])=>[k,c.n,c.r||""]),
      iso=>{W.sel=iso;history.replaceState(null,"","#world/"+iso);draw();H.$("#px-side").scrollIntoView({block:"nearest"})});
    const dv=cv.developments||[];
    H.$("#px-dev").innerHTML=dv.length?`<ol class="px-feed">${dv.slice(0,7).map(d=>`<li><time>${esc(day(d.when))}</time><span lang="he" dir="rtl">${esc(d.title)}</span><em>${num(d.for)} of ${num(d.n)} voting MKs for · Knesset vote ${esc(d.vote_id)}</em></li>`).join("")}</ol><a href="#overview">Israel workspace →</a>`:`<div class="px-empty">No recent laws in the published record.</div>`;
    const fl=IN.trade_edges.filter(e=>e.d==="x").sort((a,b)=>b.v-a.v).slice(0,7);
    H.$("#px-flows").innerHTML=`<ol class="px-feed">${fl.map(e=>`<li><time>${e.y}</time><span><a href="#world/${e.a}">${esc(cname(e.a))}</a> → <a href="#world/${e.b}">${esc(cname(e.b))}</a></span><em>${usdK(e.v)} · ${num((e.sh||0)*100,1)}% of ${esc(cname(e.a))}'s exports</em></li>`).join("")}</ol>`;
    const war=Object.entries(IN.countries).filter(([,c])=>c.vi&&c.vi.y===g.conflict.last).sort((a,b)=>b[1].vi.d-a[1].vi.d).slice(0,7);
    H.$("#px-war").innerHTML=war.length?`<ol class="px-feed">${war.map(([k,c])=>`<li><time>${c.vi.y}</time><span><a href="#world/${k}">${esc(c.n)}</a></span><em>${num(c.vi.d)} deaths · ${num(c.vi.ev)} events (UCDP best estimate)</em></li>`).join("")}</ol>`:`<div class="px-empty">No conflict records.</div>`;
  }).catch(e=>fail(H.$("#px-side"),e));
};

function finder(inp,box,search,pick){
  if(!inp)return;let items=[];
  const show=()=>{const q=inp.value.trim().toLowerCase();items=q.length<2?[]:search(q);box.hidden=!items.length;
    box.innerHTML=items.map(([id,n,s],i)=>`<button data-id="${esc(id)}" class="${i?"":"on"}"><b>${esc(n)}</b><em>${esc(s)}</em></button>`).join("")};
  inp.oninput=show;inp.onfocus=show;
  inp.onkeydown=e=>{if(e.key==="Enter"&&items[0]){e.preventDefault();box.hidden=true;inp.value=items[0][1];pick(items[0][0])}if(e.key==="Escape")box.hidden=true};
  box.onclick=e=>{const b=e.target.closest("[data-id]");if(!b)return;box.hidden=true;inp.value=b.querySelector("b").textContent;pick(b.dataset.id)};
  document.addEventListener("click",e=>{if(!box.contains(e.target)&&e.target!==inp)box.hidden=true});
}

// ------------------------------------------------------------ the graph (news relations + trade, one id space)
const OPP=[["supports","opposes"],["approved","rejected"],["met_with","attacked"]];
function graph(){
  if(G)return G;
  const cm=IN.entity_country||{},canon=id=>cm[id]?"C:"+cm[id]:id;
  const N=new Map(),A=new Map(),E=[],claim=new Map();
  EV.claims.forEach(c=>claim.set(c.id,c));
  for(const x of EV.entities){const id=canon(x.id);if(!N.has(id))N.set(id,{id,n:x.n,ty:x.ty,m:x.m||0,al:x.al||[],src:x.id,cl:x.cl||[]});else{const o=N.get(id);o.m+=x.m||0;o.al=o.al.concat(x.al||[]);o.cl=o.cl.concat(x.cl||[])}}
  for(const [iso,c] of Object.entries(IN.countries)){const id="C:"+iso;if(!N.has(id))N.set(id,{id,n:c.n,ty:"country",m:0,al:[c.n]});else{const o=N.get(id);o.ty="country";o.n=c.n}}
  const add=e=>{e.i=E.length;E.push(e);for(const k of [e.a,e.b]){if(!A.has(k))A.set(k,[]);A.get(k).push(e.i)}};
  for(const c of EV.connections){const a=canon(c.f),b=canon(c.t);if(a===b||!N.has(a)||!N.has(b))continue;
    const cl=(c.e||[]).filter(i=>claim.has(i)),out=new Set(cl.map(i=>claim.get(i).s)).size;
    const ys=cl.map(i=>+String(claim.get(i).pub||"").slice(0,4)).filter(Boolean);
    add({a,b,p:c.p,k:"x",cl,out:Math.max(out,cl.length?1:0),s:1-Math.pow(.5,Math.max(1,out)),y0:ys.length?Math.min(...ys):null,y1:ys.length?Math.max(...ys):null})}
  const flows=new Map();
  for(const t of IN.trade_edges){const a="C:"+t.a,b="C:"+t.b;if(!N.has(b))continue;
    const ex=t.d==="x"?a:b,im=t.d==="x"?b:a,key=ex+"|"+im+"|"+t.y,o=flows.get(key);
    const side={rep:t.a,d:t.d,sh:t.sh};
    if(o){o.sides.push(side);continue}
    const e={a:ex,b:im,p:"exports to",k:"t",v:t.v,y:t.y,sides:[side],s:.95};flows.set(key,e);add(e)}
  return G={N,A,E,claim};
}
function index(){
  if(IDX)return IDX;const m=new Map();
  for(const n of graph().N.values())for(const a of [n.n,...n.al]){const k=String(a||"").toLowerCase().trim();if(k.length<2)continue;const o=m.get(k);if(!o||G.N.get(o).m<n.m)m.set(k,n.id)}
  return IDX=m;
}
function entSearch(q){const g=graph(),out=[],seen=new Set();
  for(const [a,id] of index()){if(a.includes(q)&&!seen.has(id)){seen.add(id);out.push(g.N.get(id))}if(out.length>400)break}
  return out.sort((x,y)=>(y.ty==="country")-(x.ty==="country")||(x.n.toLowerCase().startsWith(q)?-1:0)-(y.n.toLowerCase().startsWith(q)?-1:0)||y.m-x.m).slice(0,8).map(n=>[n.id,n.n,(n.ty||"").replace("_"," ")+(n.m?" · "+n.m+" mentions":"")])}
const ok=e=>HS.kinds[e.k]&&(e.k!=="x"||(e.out>=HS.minOut&&(!HS.pred||e.p===HS.pred)&&(!HS.since||(e.y1&&e.y1>=HS.since))));
const span=e=>e.y1?(e.y0===e.y1?String(e.y1):e.y0+"–"+e.y1):"undated";
const chip=e=>e.k==="t"?`${usdK(e.v)} · ${e.y}`:`${e.out} outlet${e.out>1?"s":""} · ${span(e)}`;
function nbrs(u){const g=graph(),out=new Map();for(const i of g.A.get(u)||[]){const e=g.E[i];if(!ok(e))continue;const v=e.a===u?e.b:e.a;const o=out.get(v);if(!o||o.s<e.s)out.set(v,e)}return out}

/* Bounded path search. Distances from the destination (BFS, at most `depth`), then a depth-first walk from the
   start that only steps closer-or-level, never revisits a node (no cycles), and keeps paths up to one hop longer
   than the shortest. Path support = product of edge supports, so every extra uncertain link lowers it. */
function paths(s,t,depth){
  const t0=performance.now(),dt=new Map([[t,0]]);let fr=[t];
  for(let d=1;d<=depth&&fr.length;d++){const nx=[];for(const u of fr)for(const v of nbrs(u).keys())if(!dt.has(v)){dt.set(v,d);nx.push(v)}fr=nx}
  if(!dt.has(s))return {found:[],ms:performance.now()-t0,shortest:null};
  const sh=dt.get(s),lim=Math.min(depth,sh+1),found=[],seen=new Set([s]);let steps=0,cut=false;
  (function walk(u,es){if(found.length>=300||++steps>60000){cut=true;return}
    if(u===t){found.push(es.slice());return}
    const rem=lim-es.length;if(rem<=0)return;
    const nb=[...nbrs(u)].filter(([v])=>!seen.has(v)&&dt.has(v)&&dt.get(v)<=rem-1).sort((a,b)=>b[1].s-a[1].s);
    for(const [v,e] of nb){seen.add(v);es.push(e);walk(v,es);es.pop();seen.delete(v)}})(s,[]);
  const ranked=found.map(es=>{let p=1,w=null;for(const e of es){p*=e.s;if(!w||e.s<w.s)w=e}return {es,p,w}}).sort((a,b)=>b.p-a.p||a.es.length-b.es.length);
  return {found:ranked.slice(0,25),total:found.length,ms:performance.now()-t0,shortest:sh,cut};
}
function contradictions(a,b){const g=graph(),ps=new Set();for(const i of g.A.get(a)||[]){const e=g.E[i];if(e.k==="x"&&(e.a===b||e.b===b))ps.add(e.p)}
  return OPP.filter(([x,y])=>ps.has(x)&&ps.has(y))}
const nm=id=>{const n=graph().N.get(id);return n?n.n:id};
const nlink=id=>id.startsWith("C:")?`#world/${id.slice(2)}`:`#a/${encodeURIComponent("IL:ev:"+id)}`;
const band=p=>p>=.7?["strong","px-s3"]:p>=.35?["moderate","px-s2"]:p>=.15?["weak","px-s1"]:["very weak","px-s0"];
const pl=p=>p==="other"?"linked (unspecified)":p.replace(/_/g," ");
function edgeLabel(e,from){const fwd=e.a===from;return e.k==="t"?(fwd?"exports to →":"← imports from"):(fwd?pl(e.p)+" →":"← "+pl(e.p))}
function chainHtml(r,s,pi){let cur=s,h=`<button class="px-node" data-node="${esc(s)}">${esc(nm(s))}</button>`;
  r.es.forEach((e,j)=>{const nx=e.a===cur?e.b:e.a;h+=`<button class="px-edge px-ek-${e.k}" data-p="${pi}" data-e="${j}" title="Inspect the evidence">${esc(edgeLabel(e,cur))}<i>${chip(e)}</i></button><button class="px-node" data-node="${esc(nx)}">${esc(nm(nx))}</button>`;cur=nx});return h}
function names(id){const n=graph().N.get(id);return [...new Set([n.n,...n.al].map(x=>String(x||"").toLowerCase()).filter(x=>x.length>2))]}
function cdate(c){return c.pub?`published <b>${esc(c.pub)}</b>`:"publication date not found"}
function evidenceHtml(e){
  const g=graph();
  if(e.k==="t")return `<h3>Trade flow ${tag("t")}</h3><table class="px-kv"><tr><th>Direction</th><td><b>${esc(nm(e.a))}</b> → <b>${esc(nm(e.b))}</b> (exporter → importer)</td></tr><tr><th>Year</th><td>${e.y}</td></tr><tr><th>Value</th><td><b>${usdK(e.v)}</b> (current US dollars, goods only)</td></tr>
    ${e.sides.map(sd=>`<tr><th>Share</th><td>${sd.sh!=null?num(sd.sh*100,1)+"%":"—"} of ${esc(nm("C:"+sd.rep))}'s ${sd.d==="x"?"exports":"imports"}: one of its 5 largest ${sd.d==="x"?"markets":"suppliers"}</td></tr>`).join("")}</table>
    <p class="px-src">Observed: CEPII BACI HS92 bilateral flows (reconciled exporter and importer declarations). Calculated by POLYINT: share and rank. Support 0.95 (official statistics, one dataset). A large share means exposure; it is not by itself evidence of dependency or influence.</p><a class="px-btn" href="#geo/${e.a.slice(2)},${e.b.slice(2)}">Compare in GEO INT</a>`;
  const cs=e.cl.map(i=>g.claim.get(i)).filter(Boolean),c2=contradictions(e.a,e.b),na=names(e.a),nb=names(e.b);
  const chk=c=>{const q=String(c.q||"").toLowerCase(),A=na.some(x=>q.includes(x)),B=nb.some(x=>q.includes(x));return A&&B?["both","names both"]:A||B?["one","names "+(A?nm(e.a):nm(e.b))+" only"]:["none","names neither (linked by the extraction's roles)"]};
  const ck=cs.map(chk),both=ck.filter(x=>x[0]==="both").length;
  return `<h3>${esc(nm(e.a))} — ${esc(e.p.replace(/_/g," "))} → ${esc(nm(e.b))} ${tag("x")}</h3>
   <p class="px-src">${cs.length} claim${cs.length===1?"":"s"} from ${e.out} independent outlet${e.out===1?"":"s"}, ${span(e)}. Edge support ${e.s.toFixed(2)} = 1 − 0.5<sup>outlets</sup>. Verification: each quote was located in its source document when extracted; in ${both} of ${cs.length} the quote itself names both ends. ${c2.length?`<b class="px-warn">Contradictory relations recorded between these two: ${c2.map(p=>p.join(" vs ")).join("; ")}.</b>`:""}</p>
   <ol class="px-cites">${cs.slice(0,12).map((c,i)=>`<li><q lang="${esc(c.l)}" dir="auto">${esc(c.q)}</q><div><span class="px-vf px-vf-${ck[i][0]}">${esc(ck[i][1])}</span> <a href="${esc(c.u)}" target="_blank" rel="noopener">${esc(c.s)}</a> · ${esc(c.l)} · ${cdate(c)}${c.st?` · date in text: <span dir="auto">“${esc(c.st)}”</span>`:""}${c.ds?` · doc ${esc(c.ds.slice(0,10))}…`:""}</div></li>`).join("")}</ol>${cs.length>12?`<p class="px-src">and ${cs.length-12} more.</p>`:""}`;
}
function nodeHtml(id){
  const g=graph(),n=g.N.get(id);if(!n)return "";const deg=(g.A.get(id)||[]).length,iso=id.startsWith("C:")?id.slice(2):null,c=iso&&IN.countries[iso];
  const cs=[...new Set(n.cl)].map(i=>g.claim.get(i)).filter(Boolean).sort((a,b)=>String(b.pub||"").localeCompare(String(a.pub||""))).slice(0,6);
  return `<p class="px-eb">${esc((n.ty||"entity").replace("_"," "))}</p><h3>${esc(n.n)}</h3>
   <p class="px-src">${num(n.m)} mentions in the news evidence · ${num(deg)} relations in this graph${n.al.length>1?` · also: <span dir="auto">${esc([...new Set(n.al)].filter(a=>a!==n.n).slice(0,6).join(" · "))}</span>`:""}</p>
   ${c&&c.tr?`<p class="px-src">Trade ${c.tr.y}: exports ${usdK(c.tr.x)}, imports ${usdK(c.tr.m)} (BACI).${c.vi?` Conflict ${c.vi.y}: ${num(c.vi.d)} deaths (UCDP).`:""}</p>`:""}
   ${cs.length?`<h3>Latest claims naming it ${tag("x")}</h3><ol class="px-cites">${cs.map(x=>`<li><q lang="${esc(x.l)}" dir="auto">${esc(x.q)}</q><div><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.s)}</a> · ${cdate(x)}</div></li>`).join("")}</ol>`:""}
   <div class="px-acts"><a class="px-btn px-pri" href="#hop/${encodeURIComponent(id)}">Start from here</a><a class="px-btn" href="${nlink(id)}">Profile</a>${iso?`<a class="px-btn" href="#geo/${iso}">GEO INT</a>`:""}</div>`;
}
function pathSvg(res,s){
  const rs=res.found.slice(0,6);if(!rs.length)return "";
  const cols=new Map(),pos=new Map(),L=Math.max(...rs.map(r=>r.es.length));
  rs.forEach(r=>{let cur=s;r.es.forEach((e,j)=>{cur=e.a===cur?e.b:e.a;const k=j+1===r.es.length?L:j+1;if(!cols.has(k))cols.set(k,[]);if(!cols.get(k).includes(cur))cols.get(k).push(cur)})});
  cols.set(0,[s]);const Wd=900,Hh=Math.max(150,Math.max(...[...cols.values()].map(c=>c.length))*46+30);
  for(const [k,ids] of cols)ids.forEach((id,i)=>{if(!pos.has(id))pos.set(id,[40+k*(Wd-80)/L,(i+1)*Hh/(ids.length+1)])});
  let ed="",nd="";const drawn=new Set();
  rs.forEach((r,ri)=>{let cur=s;r.es.forEach((e,j)=>{const nx=e.a===cur?e.b:e.a,key=cur+"|"+nx;if(!drawn.has(key)){drawn.add(key);const [x1,y1]=pos.get(cur),[x2,y2]=pos.get(nx);
    ed+=`<path data-se="${ri},${j}" class="px-ge px-ek-${e.k}" d="M${x1},${y1}C${(x1+x2)/2},${y1} ${(x1+x2)/2},${y2} ${x2},${y2}" style="stroke-width:${1+3*e.s};opacity:${ri?.55:1}"/>`}cur=nx})});
  for(const [id,[x,y]] of pos)nd+=`<g class="px-gn${id.startsWith("C:")?" ctry":""}" data-node="${esc(id)}" tabindex="0" role="button"><circle cx="${x}" cy="${y}" r="7"/><text x="${x}" y="${y-12}" text-anchor="middle">${esc(nm(id).slice(0,26))}</text></g>`;
  return `<svg class="px-pg" viewBox="0 0 ${Wd} ${Hh}" role="group" aria-label="Paths drawn left to right; click a node or a line for its evidence">${ed}${nd}</svg>`;
}

PX.hop=function(){
  return `<section class="band px-dark"><div class="wrap">${tabs("hop")}
   <p class="eyebrow">Multi-hop explorer</p><h1>How is one thing connected to another?</h1>
   <p class="lede">Paths across news relations and trade flows, one id space for both. Each step can be opened to the records behind it; longer chains of weak links score lower, never higher.</p>
   <div class="px-qbar"><div class="px-search"><label for="hp-a">From</label><input id="hp-a" type="search" placeholder="person, party, body or country" autocomplete="off"><div id="hp-as" class="px-sugg" hidden></div></div>
    <button class="px-btn" id="hp-swap" title="Swap" aria-label="Swap start and destination">⇄</button>
    <div class="px-search"><label for="hp-b">To (optional)</label><input id="hp-b" type="search" placeholder="leave empty to see direct ties" autocomplete="off"><div id="hp-bs" class="px-sugg" hidden></div></div></div>
   <div class="px-filters"><label>Depth <select id="hp-d">${[1,2,3,4,5].map(d=>`<option ${d===HS.depth?"selected":""}>${d}</option>`).join("")}</select></label>
    <label><input type="checkbox" id="hp-kx" ${HS.kinds.x?"checked":""}> News relations</label><label><input type="checkbox" id="hp-kt" ${HS.kinds.t?"checked":""}> Trade flows</label>
    <label>Evidence ≥ <select id="hp-o">${[1,2,3].map(o=>`<option value="${o}" ${o===HS.minOut?"selected":""}>${o} outlet${o>1?"s":""}</option>`).join("")}</select></label>
    <label>Relation <select id="hp-p"><option value="">any</option></select></label>
    <label>News published since <select id="hp-y"><option value="">any year</option>${[2026,2025,2024,2020,2015,2010].map(y=>`<option ${y===HS.since?"selected":""}>${y}</option>`).join("")}</select></label>
    <span class="px-src">Trade flows: latest BACI year. Undated news relations drop out when a year is set.</span></div>
   <div id="hp-out" class="px-out">${skel(3)}</div>
   <details class="px-method"><summary>Method</summary><p>Nodes: entities from the evidence graph and the 233 GEOINT countries; a news entity is the same node as a country only when its name or an alias is exactly that country's English name (${"${n}"} matches). Edges: <b>Extracted</b> relations from news claims, support 1 − 0.5<sup>k</sup> for k independent outlets; <b>Calculated</b> trade ties, each country's five largest export and import partners in the latest BACI year, support 0.95. Path support is the product of its edges, so a five-step chain of single-source links scores at most 0.03. Search: breadth-first distances from the destination, then a bounded depth-first walk without revisits (no cycles), keeping paths up to one step longer than the shortest; at most 300 paths and 60,000 steps.</p></details>
  </div></section>`;
};
PX.hopBind=function(){
  const out=H.$("#hp-out");
  Promise.all([loadIntel(),loadEv()]).then(()=>{
    const g=graph(),pr=[...new Set(g.E.filter(e=>e.k==="x").map(e=>e.p))].sort();
    H.$("#hp-p").innerHTML=`<option value="">any</option>`+pr.map(p=>`<option ${p===HS.pred?"selected":""}>${esc(p)}</option>`).join("");
    const m=H.$(".px-method p");m.innerHTML=m.innerHTML.replace("${n}",num(Object.keys(IN.entity_country||{}).length));
    const hp=H.hashParts();if(hp[1])HS.from=hp[1];HS.to=hp[2]||null;
    if(HS.from&&g.N.has(HS.from))H.$("#hp-a").value=nm(HS.from);if(HS.to&&g.N.has(HS.to))H.$("#hp-b").value=nm(HS.to);
    const go=()=>{history.replaceState(null,"","#hop"+(HS.from?"/"+encodeURIComponent(HS.from)+(HS.to?"/"+encodeURIComponent(HS.to):""):""));run()};
    finder(H.$("#hp-a"),H.$("#hp-as"),entSearch,id=>{HS.from=id;go()});
    finder(H.$("#hp-b"),H.$("#hp-bs"),entSearch,id=>{HS.to=id;go()});
    H.$("#hp-b").addEventListener("search",()=>{if(!H.$("#hp-b").value){HS.to=null;go()}});
    H.$("#hp-swap").onclick=()=>{if(!HS.to)return;[HS.from,HS.to]=[HS.to,HS.from];H.$("#hp-a").value=nm(HS.from);H.$("#hp-b").value=nm(HS.to);go()};
    H.$("#hp-d").onchange=e=>{HS.depth=+e.target.value;run()};H.$("#hp-o").onchange=e=>{HS.minOut=+e.target.value;run()};H.$("#hp-p").onchange=e=>{HS.pred=e.target.value;run()};H.$("#hp-y").onchange=e=>{HS.since=+e.target.value||null;run()};
    H.$("#hp-kx").onchange=e=>{HS.kinds.x=e.target.checked?1:0;run()};H.$("#hp-kt").onchange=e=>{HS.kinds.t=e.target.checked?1:0;run()};
    out.addEventListener("click",ev=>{const P=H.$("#hp-ev");if(!P)return;
      const nd=ev.target.closest("[data-node]");if(nd){P.innerHTML=nodeHtml(nd.dataset.node);return}
      const se=ev.target.closest("[data-se]");if(se&&HS.res){const [i,j]=se.dataset.se.split(",").map(Number);P.innerHTML=evidenceHtml(HS.res.found[i].es[j]);return}
      const pe=ev.target.closest("[data-p]");if(pe&&HS.res){out.querySelectorAll(".px-edge.on").forEach(x=>x.classList.remove("on"));pe.classList.add("on");P.innerHTML=evidenceHtml(HS.res.found[+pe.dataset.p].es[+pe.dataset.e]);return}
      const de=ev.target.closest("[data-d]");if(de&&HS.direct){P.innerHTML=evidenceHtml(HS.direct[+de.dataset.d]);return}
      const nn=ev.target.closest("[data-n]");if(nn&&HS.nb){P.innerHTML=evidenceHtml(HS.nb[+nn.dataset.n][1])}});
    run();
  }).catch(e=>fail(out,e));
  function run(){
    const g=graph();
    if(!HS.from||!g.N.has(HS.from)){out.innerHTML=`<div class="px-empty"><b>Start with an entity.</b> Try one of these real investigations:<div class="px-ex">${EXAMPLES.map(([a,b,l])=>`<a class="px-btn" href="#hop/${encodeURIComponent(a)}${b?"/"+encodeURIComponent(b):""}">${esc(l)}</a>`).join("")}</div></div>`;return}
    if(!HS.to){const nb=[...nbrs(HS.from)].sort((a,b)=>b[1].s-a[1].s||(b[1].v||0)-(a[1].v||0));
      out.innerHTML=`<div class="px-sum"><b>${esc(nm(HS.from))}</b>: ${nb.length} direct ties under these filters. Add a destination to search paths up to ${HS.depth} steps.</div>
       <div class="px-cols"><ol class="px-paths">${nb.slice(0,30).map(([v,e],i)=>`<li><div class="px-chain"><button class="px-node" data-node="${esc(HS.from)}">${esc(nm(HS.from))}</button><button class="px-edge px-ek-${e.k}" data-n="${i}">${esc(edgeLabel(e,HS.from))}<i>${chip(e)}</i></button><a class="px-node" href="#hop/${encodeURIComponent(HS.from)}/${encodeURIComponent(v)}">${esc(nm(v))}</a></div></li>`).join("")}</ol><aside id="hp-ev" class="px-evp"><div class="px-empty">Open any step to see its evidence.</div></aside></div>`;
      HS.nb=nb;return}
    out.innerHTML=skel(3);
    setTimeout(()=>{const r=paths(HS.from,HS.to,HS.depth);HS.res=r;
      if(!r.found.length&&!(graph().A.get(HS.from)||[]).some(i=>{const e=graph().E[i];return ok(e)&&(e.a===HS.to||e.b===HS.to)})){out.innerHTML=`<div class="px-empty px-abst"><b>No chain of up to ${HS.depth} steps connects ${esc(nm(HS.from))} and ${esc(nm(HS.to))} under these filters.</b> POLYINT does not infer a link that is not in the record. Try a greater depth, include trade flows, or lower the evidence threshold.</div>`;return}
      const c=contradictions(HS.from,HS.to),g=graph();
      const direct=HS.direct=(g.A.get(HS.from)||[]).map(i=>g.E[i]).filter(e=>ok(e)&&(e.a===HS.to||e.b===HS.to));
      HS.nInd=r.total-r.found.filter(p=>p.es.length===1).length;r.found=r.found.filter(p=>p.es.length>1);
      const dirHtml=`<h3 class="px-h">Direct relations · 1 step</h3>${direct.length?`<ul class="px-direct">${direct.map((e,i)=>`<li><div class="px-chain"><button class="px-node" data-node="${esc(HS.from)}">${esc(nm(HS.from))}</button><button class="px-edge px-ek-${e.k}" data-d="${i}">${esc(edgeLabel(e,HS.from))}<i>${chip(e)}</i></button><button class="px-node" data-node="${esc(HS.to)}">${esc(nm(HS.to))}</button></div></li>`).join("")}</ul>`:`<p class="px-src">None recorded under these filters: any link below is indirect.</p>`}`;
      out.innerHTML=`<div class="px-sum"><b>${direct.length} direct relation${direct.length===1?"":"s"}</b> and <b>${HS.nInd}${r.cut?"+":""} indirect path${HS.nInd===1?"":"s"}</b>${HS.nInd>r.found.length?` (best ${r.found.length} listed)`:""}; searched in ${num(r.ms,0)} ms.${r.cut?" Search capped: more paths exist.":""}
        <div class="px-score"><b>How paths are scored.</b> Each step has a support: a news relation scores 1 − 0.5<sup>k</sup> for k independent outlets (1 outlet 0.50, 2 → 0.75, 3 → 0.88); a trade flow scores 0.95 (official statistics). A path's support is the product of its steps, so every uncertain step lowers it. Support measures how well documented the links are, not how strong the relationship is. A path shows that records connect two entities; it never shows cause, control or dependency.</div>
        ${c.length?`<br><b class="px-warn">The record holds contradictory direct relations: ${c.map(p=>p.join(" vs ")).join("; ")}.</b>`:""}</div>
        <div class="px-cols"><div>${dirHtml}<h3 class="px-h">Indirect paths · 2+ steps</h3>${r.found.length?pathSvg(r,HS.from):`<p class="px-src">No indirect path within ${HS.depth} steps.</p>`}<ol class="px-paths">${r.found.map((p,i)=>{const b=band(p.p);return `<li><div class="px-pm"><span class="px-bar ${b[1]}"><i style="width:${Math.max(4,p.p*100)}%"></i></span><b>${p.p.toFixed(2)}</b> ${b[0]} · ${p.es.length} step${p.es.length>1?"s":""} · weakest: ${esc(edgeLabel(p.w,p.w.a))} (${p.w.s.toFixed(2)})</div><div class="px-chain">${chainHtml(p,HS.from,i)}</div><p class="px-why">${why(p)}</p></li>`}).join("")}</ol></div>
        <aside id="hp-ev" class="px-evp"><div class="px-empty">Click any entity or step, in the list or the drawing, to see its evidence.</div></aside></div>`;
    },20);
  }
};
function why(p){const kx=p.es.filter(e=>e.k==="x").length,kt=p.es.length-kx;
  return `${kx?`${kx} news relation${kx>1?"s":""} (extracted; ${p.es.filter(e=>e.k==="x"&&e.out===1).length} rest on one outlet)`:""}${kx&&kt?" and ":""}${kt?`${kt} trade flow${kt>1?"s":""} (calculated from observed data)`:""}. A path shows that records link these entities, not that one causes or controls the other.`}
const EXAMPLES=[["C:ISR","C:QAT","Israel → Qatar"],["C:IRN","C:USA","Iran → United States"],["C:ISR",null,"Israel's direct ties"],["C:EGY","C:CHN","Egypt → China"]];
const tabs=v=>`<nav class="px-subnav" aria-label="Investigate"><a href="#hop" ${v==="hop"?'aria-current="page"':""}>Multi-hop explorer</a><a href="#research" ${v==="research"?'aria-current="page"':""}>Research</a></nav>`;

// ------------------------------------------------------------ research
const STOP=new Set("the a an of to in on and or for with by from is are was were be been what who whom which how why when where does did do has have had about between into than that this these those it its their there any all more most over under as at after before vs versus".split(" "));
const toks=s=>(String(s||"").toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(w=>w.length>1&&!STOP.has(w));
let BM=null;
function bm25(){if(BM)return BM;const docs=EV.claims.map(c=>toks(c.q+" "+(c.o||""))),df=new Map(),N=docs.length;let L=0;
  docs.forEach(d=>{L+=d.length;new Set(d).forEach(w=>df.set(w,(df.get(w)||0)+1))});
  return BM={docs,df,N,avg:L/N}}
function retrieve(q,k){const B=bm25(),qt=[...new Set(toks(q))],sc=[];
  B.docs.forEach((d,i)=>{let s=0;for(const w of qt){const f=d.filter(x=>x===w).length;if(!f)continue;const idf=Math.log(1+(B.N-B.df.get(w)+.5)/(B.df.get(w)+.5));s+=idf*f*2.2/(f+1.2*(.25+.75*d.length/B.avg))}if(s>0)sc.push([s,i])});
  return sc.sort((a,b)=>b[0]-a[0]).slice(0,k).map(([s,i])=>({s,c:EV.claims[i]}))}
function mentions(q){const ix=index(),w=String(q).toLowerCase().match(/[\p{L}\p{N}'’-]+/gu)||[],found=[];
  for(let i=0;i<w.length;i++)for(let n=Math.min(5,w.length-i);n>=1;n--){const k=w.slice(i,i+n).join(" ");if((n>1||k.length>3)&&!STOP.has(k)&&ix.has(k)){const id=ix.get(k);if(!found.includes(id))found.push(id);i+=n-1;break}}
  return found}
const RQ=["How is Iran connected to Qatar?","What has been said about hostages?","How is Israel tied to Egypt?","Who criticized the judicial reform?"];
PX.research=function(){
  return `<section class="band px-dark"><div class="wrap">${tabs("research")}
   <p class="eyebrow">Research workspace · experimental</p><h1>Ask the record.</h1>
   <p class="lede">The answer is the evidence: entities recognised in your question, the claims that bear on it with their sources, the paths between entities, contradictions, and an explicit abstention when the record is thin. No text is generated; nothing is said that a record does not show.</p>
   <form id="rs-f" class="px-ask"><textarea id="rs-q" rows="2" placeholder="e.g. How is Iran connected to Qatar?"></textarea><button class="px-btn px-pri">Research</button></form>
   <div class="px-ex">${RQ.map(q=>`<button class="px-btn" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
   <div id="rs-out" class="px-out"></div></div></section>`;
};
PX.researchBind=function(){
  const f=H.$("#rs-f"),q=H.$("#rs-q"),out=H.$("#rs-out");
  const hq=decodeURIComponent(H.hashParts().slice(1).join("/")||"");if(hq)q.value=hq;
  const go=()=>{const s=q.value.trim();if(!s)return;history.replaceState(null,"","#research/"+encodeURIComponent(s));out.innerHTML=skel(4);
    Promise.all([loadIntel(),loadEv()]).then(()=>setTimeout(()=>out.innerHTML=answer(s),10)).catch(e=>fail(out,e))};
  f.onsubmit=e=>{e.preventDefault();go()};q.onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();go()}};
  document.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>{q.value=b.dataset.q;go()});
  out.onclick=e=>{const nd=e.target.closest("[data-node]");if(nd&&H.$("#rs-ev")){H.$("#rs-ev").innerHTML=nodeHtml(nd.dataset.node);return}const b=e.target.closest("[data-rp]");if(b){const [pi,ei]=b.dataset.rp.split(",").map(Number);H.$("#rs-ev").innerHTML=evidenceHtml(HS.rres.found[pi].es[ei])}};
  if(hq)go();
};
function answer(q){
  const t0=performance.now(),g=graph(),ents=mentions(q).filter(id=>g.N.has(id)),hits=retrieve(q,40);
  const strong=hits.filter(h=>h.s>=hits[0]?.s*.5).slice(0,15);
  const outlets=new Set(strong.map(h=>h.c.s)),langs=new Set(strong.map(h=>h.c.l));
  let pr=null;if(ents.length>=2){const save={...HS.kinds};HS.kinds={x:1,t:1};const keep=HS.minOut,kp=HS.pred;HS.minOut=1;HS.pred="";pr=paths(ents[0],ents[1],4);HS.kinds=save;HS.minOut=keep;HS.pred=kp;HS.rres=pr}
  const con=ents.length>=2?contradictions(ents[0],ents[1]):[];
  const abstain=!ents.length&&strong.length<3||(ents.length>=2&&!(pr&&pr.found.length)&&strong.length<3);
  const conf=abstain?["Abstained","px-s0"]:outlets.size>=4?["Corroborated across outlets","px-s3"]:outlets.size>=2?["Limited corroboration","px-s2"]:["Single source","px-s1"];
  const cites=strong.map((h,i)=>`<li id="c${i+1}"><q lang="${esc(h.c.l)}" dir="auto">${esc(h.c.q)}</q><div><span class="px-k px-k-x">${esc(h.c.p.replace(/_/g," "))}</span> <a href="${esc(h.c.u)}" target="_blank" rel="noopener">${esc(h.c.s)}</a> · ${esc(h.c.l)} · ${cdate(h.c)}</div></li>`).join("");
  return `<div class="px-steps">
   <div class="px-verdict ${conf[1]}"><b>${conf[0]}</b><span>${abstain?"The published record does not hold enough evidence to answer this. POLYINT abstains rather than guess.":`${strong.length} relevant claim${strong.length===1?"":"s"} from ${outlets.size} outlet${outlets.size===1?"":"s"} in ${langs.size} language${langs.size===1?"":"s"}${pr&&pr.found.length?`; ${pr.total} path${pr.total===1?"":"s"} between the entities (best support ${pr.found[0].p.toFixed(2)})`:""}. Corroboration counts independent outlets, not truth.`}</span><em>${num(performance.now()-t0,0)} ms over ${num(EV.claims.length)} claims and ${num(g.E.length)} relations</em></div>
   <div class="px-step"><h3>1 · Entities recognised</h3>${ents.length?ents.map(id=>`<a class="px-chip" href="${nlink(id)}">${esc(nm(id))} <em>${esc((g.N.get(id).ty||"").replace("_"," "))}</em></a>`).join(" "):"<p class='px-src'>None of the registry's names or aliases occur in the question.</p>"}</div>
   ${ents.length>=2?`<div class="px-step"><h3>2 · How ${esc(nm(ents[0]))} and ${esc(nm(ents[1]))} are linked</h3>${pr.found.length?`${pathSvg(pr,ents[0])}<div class="px-cols"><ol class="px-paths">${pr.found.slice(0,5).map((p,i)=>`<li><div class="px-pm"><b>${p.p.toFixed(2)}</b> ${band(p.p)[0]} · ${p.es.length} step${p.es.length>1?"s":""}</div><div class="px-chain">${chainHtml(p,ents[0],i).replace(/data-p="(\d+)" data-e="(\d+)"/g,'data-rp="$1,$2"')}</div><p class="px-why">${why(p)}</p></li>`).join("")}</ol><aside id="rs-ev" class="px-evp"><div class="px-empty">Open a step for its evidence.</div></aside></div><a class="px-btn" href="#hop/${encodeURIComponent(ents[0])}/${encodeURIComponent(ents[1])}">Open in the multi-hop explorer</a>`:`<p class="px-abst">No chain of up to 4 steps links them in the record.</p>`}
     ${con.length?`<p class="px-warn"><b>Contradiction:</b> the record holds both ${con.map(p=>p.join(" and ")).join("; ")} between them.</p>`:`<p class="px-src">No directly contradictory relations (supports/opposes, approved/rejected, met with/attacked) between them in the record.</p>`}</div>`:""}
   <div class="px-step"><h3>${ents.length>=2?3:2} · What the record says ${tag("x")}</h3>${strong.length?`<ol class="px-cites">${cites}</ol>`:"<p class='px-abst'>No claim in the published evidence matches the question's words.</p>"}</div>
   <div class="px-step"><h3>Limits</h3><p class="px-src">Claims are extracted automatically from ${num(IN.coverage.evidence.documents)} news documents and checked against their exact source sentence; only some are checked by people. Dates are publication dates where the parser found one; claims without one are marked. Retrieval is keyword-based (BM25) plus exact-name entity matching; reworded questions may miss relevant claims. A model-based research agent is evaluated offline and is not served here.</p></div>
  </div>`;
}

// ------------------------------------------------------------ coverage
PX.coverage=function(){return `<section class="band px-dark"><div class="wrap"><p class="eyebrow">Data and coverage</p><h1>What POLYINT knows, and what it doesn't yet.</h1><p class="lede">Every figure on this page is counted from the files the site publishes, at build time. Nothing is estimated.</p><div id="cv-out">${skel(6)}</div><div id="cv-src">${skel(4)}</div></div></section>`};
// ------------------------------------------------------------ official sources worldwide (catalogue)
const SRC_ST={h:["ok","held"],a:["mid","open, not yet held"],r:["bad","restricted"],u:["bad","listed, unverified"],n:["","nothing listed"]};
const srcSt=k=>{const[c,l]=SRC_ST[k]||["",k];return `<span class="px-st ${c}">${esc(l)}</span>`};
const famL=f=>f.replace(/_/g," ");
function cvSources(){const out=H.$("#cv-src");if(!out)return;H.load("sources/world.json").then(D=>{
  const S=D.summary,iso=decodeURIComponent(location.hash.split("/")[1]||""),C=D.countries,F=D.families;
  const dsRow=id=>{const d=D.datasets[id];if(!d)return "";return `<tr><td>${d.u?`<a href="${esc(d.u)}" target="_blank" rel="noopener">${esc(d.n)}</a>`:esc(d.n)}</td><td>${esc(d.p)}</td><td>${esc(d.a)}</td><td>${esc(d.l)}</td><td>${esc(d.h)}</td><td>${srcSt(d.s)}</td></tr>`};
  const head=`<thead><tr><th>Source</th><th>Publisher</th><th>Access</th><th>Licence as stated</th><th>Period</th><th>State</th></tr></thead>`;
  let html=`<h2 id="cv-sources">Official sources worldwide</h2>
   <p class="lede">${num(S.datasets)} official and institutional data sources catalogued for ${num(S.countries)} countries and territories. ${num(S.countries_with_any_national_source)} have at least one national source listed; ${num(S.countries_with_a_held_national_source)} ${S.countries_with_a_held_national_source===1?"has":"have"} a national source we hold. Everywhere else, what is shown rests on worldwide sources.</p>
   <p class="px-src">States: ${Object.entries(S.by_state||{}).map(([k,v])=>`${esc(k)} ${num(v)}`).join(" · ")}. "Held" means downloaded, validated and recorded; "open" means our probe reached a public file or API; "restricted" means a key, registration, payment or restrictive licence; "unverified" means listed but our probe failed or was not run. "Nothing listed" is a gap in this catalogue, not proof that no source exists.</p>`;
  if(iso&&C[iso]){const c=C[iso];
    html+=`<h3>${esc(c.n)}: sources by family</h3><p><a href="#coverage">← all countries</a></p>`+F.map(f=>{const[st,nat,ids,reg]=c.f[f]||["n","n",[],[]];const g=(D.global[f]||[]);
      return `<h4>${esc(famL(f))} ${srcSt(st)} <small>national: ${srcSt(nat)}</small></h4>${ids.length||reg.length?`<table class="px-tab">${head}<tbody>${ids.map(dsRow).join("")}${reg.map(dsRow).join("")}</tbody></table>`:`<p class="px-src">No national or regional source listed.</p>`}${g.length?`<p class="px-src">Worldwide: ${g.map(i=>{const d=D.datasets[i];return d?`${esc(d.n)} (${esc((SRC_ST[d.s]||[,""])[1])})`:""}).join("; ")}</p>`:""}`}).join("")}
  else{const rows=Object.entries(C).sort((x,y)=>x[1].n.localeCompare(y[1].n));
    const cnt=(c,k,i)=>F.filter(f=>(c.f[f]||[])[i]===k).length;
    html+=`<h3>Worldwide sources, by family</h3><table class="px-tab"><thead><tr><th>Family</th><th>Held</th><th>Other worldwide sources</th></tr></thead><tbody>${F.filter(f=>(D.global[f]||[]).length).map(f=>{const g=D.global[f];
      return `<tr><td>${esc(famL(f))}</td><td>${g.filter(i=>D.datasets[i].s==="h").map(i=>esc(D.datasets[i].n)).join("<br>")||"—"}</td><td>${g.filter(i=>D.datasets[i].s!=="h").map(i=>`${esc(D.datasets[i].n)} <small>(${esc(SRC_ST[D.datasets[i].s][1])})</small>`).join("<br>")}</td></tr>`}).join("")}</tbody></table>
     <h3>By country: national sources (${F.length} families)</h3><p><input id="cv-q" type="search" placeholder="Filter countries" aria-label="Filter countries"></p>
     <div class="px-scroll"><table class="px-tab" id="cv-ct"><thead><tr><th>Country</th><th>Held</th><th>Open, not yet held</th><th>Restricted</th><th>Unverified</th><th>Nothing listed</th></tr></thead><tbody>${rows.map(([k,c])=>`<tr data-n="${esc(c.n.toLowerCase())} ${k.toLowerCase()}"><td><a href="#coverage/${esc(k)}">${esc(c.n)}</a></td>${["h","a","r","u","n"].map(z=>`<td>${cnt(c,z,1)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`}
  html+=`<p class="px-src">Catalogue built ${esc(day(D.generated_at))}. Licences are copied from each publisher's page; listing a source does not mean we may republish its data.</p>`;
  out.innerHTML=html;
  const q=H.$("#cv-q");if(q)q.oninput=()=>{const v=q.value.trim().toLowerCase();out.querySelectorAll("#cv-ct tbody tr").forEach(r=>{r.hidden=v&&!r.dataset.n.includes(v)})};
  if(iso)H.$("#cv-sources").scrollIntoView()}).catch(e=>fail(out,e))}
PX.coverageBind=function(){const out=H.$("#cv-out");cvSources();Promise.all([loadIntel(),loadCounts().catch(()=>null)]).then(()=>{
  const c=IN.coverage,g=c.geoint,e=c.evidence||{},k=c.knesset||{},s=c.sources||{},n=c.network||{};
  const bars=(o,max)=>{const t=Object.entries(o||{}),m=max||Math.max(...t.map(x=>x[1]),1);return `<div class="px-bars">${t.map(([a,v])=>`<div><span>${esc(a.replace(/_/g," "))}</span><i><b style="width:${100*v/m}%"></b></i><em>${num(v)}</em></div>`).join("")}</div>`};
  const st=(ok,l)=>`<span class="px-st ${ok}">${l}</span>`;
  const fresh=iso=>{if(!iso)return st("bad","unknown");const d=(Date.now()-Date.parse(iso))/864e5;return d<2?st("ok","fresh"):d<10?st("mid",Math.round(d)+" days"):st("bad",Math.round(d)+" days")};
  const allC=Object.keys(IN.countries).length,miss=Object.entries(IN.countries).filter(([,x])=>!x.tr).map(([,x])=>x.n);
  out.innerHTML=`<table class="px-tab"><thead><tr><th>Dataset</th><th>Kind</th><th>Coverage</th><th>Last update</th><th>Freshness</th><th>Validation</th></tr></thead><tbody>
   <tr><td>Knesset roll calls, bills, members</td><td>${tag2("Observed")}</td><td>${num(k.bills)} bills · ${num(k.plenum_votes)} plenum votes · ${num(k.mk_votes)} MK votes · ${esc(k.first_vote)} – ${esc(k.last_vote)}</td><td>${day(k.updated)}</td><td>${fresh(k.updated)}</td><td>daily sanity check: never fewer votes than published</td></tr>
   <tr><td>News claims (NEWS INT)</td><td>${tag("x")}</td><td>${num(e.claims)} claims · ${num(e.documents)} documents · ${num(e.outlets)} outlets · ${Object.keys(e.by_lang||{}).length} languages</td><td>${day(e.updated)}</td><td>${fresh(e.updated)}</td><td>every quote located in its source sentence; ${esc(e.extraction)}; partly human-labelled</td></tr>
   ${CNT?`<tr><td>Actors worldwide (canonical)</td><td>${tag2("Linked")}</td><td>${num(CNT.world.a)} people and organisations · people: ${pplLine(CNT.world.p)} · ${num(CNT.world.f)} offices · ${num(CNT.world.l)} legal entities counted, not listed</td><td>${esc(CNT.as_of.wikidata)}</td><td>${st("ok","dump")}</td><td>one definition for every page; checked across files on every build</td></tr>`:""}
   <tr><td>Israel registry and network</td><td>${tag2("Linked")}</td><td>${(()=>{const r=(CNT||{}).israel_registry;return r?`${num(r.knesset_members)} Knesset members (${num((r.wikidata_links||{}).linked||0)} linked to Wikidata by identifiers) · ${num(r.parties)} parties · ${num(r.news_names_unresolved)} names extracted from news, not resolved to an identity · ${num(r.news_events)} news events`:`${num(c.actors.n)} records`})()} · ${num(n.nodes)} nodes · ${num(n.edges)} ties</td><td>${day(n.updated)}</td><td>${fresh(n.updated)}</td><td>merges only on external ids; 2,539 candidate pairs held for review</td></tr>
   <tr><td>Trade (CEPII BACI HS92)</td><td>${tag2("Observed")}</td><td>${g.trade.n} of ${allC} countries · ${g.trade.first}–${g.trade.last}</td><td>GEOINT build</td><td>${st("ok","annual")}</td><td>CEO GEOINT pipeline output, read as published</td></tr>
   <tr><td>Conflict (UCDP GED 26.1)</td><td>${tag2("Observed")}</td><td>${g.conflict.n} countries · ${g.conflict.first}–${g.conflict.last}</td><td>GEOINT build</td><td>${st("ok","annual")}</td><td>as published by UCDP</td></tr>
   <tr><td>Development indicators (World Bank)</td><td>${tag2("Observed")}</td><td>${g.indicators.n} countries</td><td>GEOINT build</td><td>${st("ok","annual")}</td><td>as published</td></tr>
   <tr><td>Country pairs (gravity, UN votes, trade)</td><td>${tag("t")}</td><td>${g.pairs} countries with pair files</td><td>GEOINT build</td><td>${st("ok","annual")}</td><td>CEPII Gravity V202211</td></tr>
  </tbody></table>
  <div class="px-cvgrid"><div><h3>News claims by language</h3>${bars(e.by_lang)}</div><div><h3>Entities by type</h3>${bars(e.by_type)}</div><div><h3>Sources monitored by kind (${num(s.n)})</h3>${bars(s.by_kind)}</div><div><h3>Sources by country</h3>${bars(Object.fromEntries(Object.entries(s.by_country||{}).slice(0,10)))}</div><div><h3>Relations most often extracted</h3>${bars(e.by_pred)}</div><div><h3>Actors by kind</h3>${bars(c.actors.by_kind)}</div></div>
  <h3>Missing or incomplete</h3><ul class="px-miss"><li>No BACI trade record for ${miss.length} of ${allC} map entries${miss.length?`: ${esc(miss.slice(0,12).join(", "))}${miss.length>12?" …":""}`:""}.</li><li>${num(e.claims-e.dated)} of ${num(e.claims)} news claims have no publication date (the parser found none, often on homepages); they drop out when news is filtered by year.</li><li>News sources are concentrated in Israel and the region; global news collection is not yet running.</li><li>The CEO's newer harmonised GEOINT outputs were not found on the cluster (expected under <code>data_moshe/</code>, which is empty); the site shows the GEOINT build of 2026-12-12.</li><li>New views are in English; Hebrew, Russian and Arabic fall back to English text.</li></ul>
  <p class="px-src">Built ${esc(day(c.generated_at))} from the site's own data files.</p>`}).catch(e=>fail(out,e))};
// ------------------------------------------------------------ sanctions
let SAN=null;const SNOTE={};const SS={q:"",s:"",t:"",g:"",both:false,open:null};
const SAUTH={un_sc:"UN",ofac_sdn:"US OFAC",us_ofac_cons:"US OFAC (non-SDN)",us_csl:"US Commerce/State",uk_fcdo:"UK",eu_fsf:"EU",ca_sema:"Canada",ch_seco:"Switzerland"};
const STYPE={person:"Person",entity:"Entity",vessel:"Vessel",aircraft:"Aircraft"};
const loadSan=()=>SAN?Promise.resolve(SAN):H.load("sanctions/index.json").then(d=>{d.rows.forEach(r=>{r.h=[r.n,r.o,r.r,r.x,...(r.al||[])].filter(Boolean).join(" | ").toLowerCase()});return SAN=d});
PX.sanctions=function(){return `<section class="band px-dark"><div class="wrap"><p class="eyebrow">Sanctions and designations · official lists</p>
  <h1>Who is listed, by whom, and under which regime.</h1>
  <p class="lede">Each row is an official listing exactly as the authority publishes it. A listing is a legal measure by that authority under that sanctions regime, valid in its own jurisdiction. It is not a court finding or a conviction, and one authority's listing is not a classification by any other.</p>
  <div id="sn-auth">${skel(2)}</div>
  <form id="sn-f" class="px-ask" role="search"><div class="px-search"><label for="sn-q">Search names, aliases or reference numbers</label><input id="sn-q" autocomplete="off" placeholder="e.g. Hezbollah, KPe.001, Wagner"></div></form>
  <div class="px-tabs" id="sn-filt"></div>
  <div class="px-cols"><div id="sn-out" class="px-out">${skel(5)}</div><aside id="sn-one" class="px-evp"><div class="px-empty">Open a listing to see the authority's record.</div></aside></div>
  <p class="px-src">Identity documents, addresses, full dates of birth and contact details from the source lists are not shown. No listing here is linked to other people or organisations on this site by name.</p>
  </div></section>`};
function snFilters(){const d=SAN,regs={};d.rows.forEach(r=>{if((!SS.s||r.s===SS.s)&&r.g)r.g.split("; ").forEach(g=>regs[g]=(regs[g]||0)+1)});
  const top=Object.entries(regs).sort((a,b)=>b[1]-a[1]).slice(0,40);
  const btn=(k,v,l)=>`<button type="button" data-k="${k}" data-v="${esc(v)}" aria-selected="${SS[k]===v}">${esc(l)}</button>`;
  H.$("#sn-filt").innerHTML=btn("s","","All authorities")+Object.keys(d.authorities).map(s=>btn("s",s,SAUTH[s]||s)).join("")+
   ` · `+btn("t","","All types")+Object.keys(STYPE).map(t=>btn("t",t,STYPE[t])).join("")+
   ` · <label class="px-src"><input type="checkbox" id="sn-both" ${SS.both?"checked":""}> listed by both the UK and the UN (as the UK record states)</label>`+
   `<div class="px-tabs">${btn("g","","Every regime")}${top.map(([g,n])=>btn("g",g,`${g.length>70?g.slice(0,67)+"…":g} (${num(n)})`)).join("")}</div>`;
  document.querySelectorAll("#sn-filt button").forEach(b=>b.onclick=()=>{SS[b.dataset.k]=b.dataset.v;if(b.dataset.k==="s")SS.g="";snFilters();snList()});
  H.$("#sn-both").onchange=e=>{SS.both=e.target.checked;snList()}}
function snMatch(r){if(SS.s&&r.s!==SS.s)return false;if(SS.t&&r.t!==SS.t)return false;if(SS.g&&!(r.g||"").split("; ").includes(SS.g))return false;
  if(SS.both&&!(r.ds==="UK|UN"||(r.s==="uk_fcdo"&&r.x)))return false;const q=SS.q.trim().toLowerCase();return !q||q.split(/\s+/).every(w=>r.h.includes(w))}
function snList(){const out=H.$("#sn-out"),hits=SAN.rows.filter(snMatch),show=hits.slice(0,200);
  out.innerHTML=`<p class="px-src">${num(hits.length)} listing${hits.length===1?"":"s"}${hits.length>200?" · showing the first 200: narrow the search":""}</p>
  <table class="px-tab px-sntab"><thead><tr><th>Listed name</th><th>Type</th><th>Authority</th><th>Regime</th><th>Listed on</th><th>Nationality</th></tr></thead><tbody>${show.map(r=>
   `<tr><td><button type="button" class="px-node" data-sn="${esc(r.s+"|"+r.r)}">${esc(r.n)}</button>${r.al?` <em class="px-src">+${r.al.length} alias${r.al.length>1?"es":""}</em>`:""}</td><td>${esc(STYPE[r.t]||r.t)}</td><td>${esc(SAUTH[r.s]||r.s)}</td><td>${esc(r.g||"—")}</td><td>${esc(r.l||"—")}</td><td>${esc((r.na||[]).join(", ")||"—")}</td></tr>`).join("")}</tbody></table>`;
  out.querySelectorAll("[data-sn]").forEach(b=>b.onclick=()=>snOpen(b.dataset.sn))}
function snOpen(key){const [s,ref]=key.split("|"),r=SAN.rows.find(x=>x.s===s&&x.r===ref),A=SAN.authorities[s]||{},box=H.$("#sn-one");if(!r)return;SS.open=key;
  const same=r.x?SAN.rows.filter(o=>o!==r&&(o.r===r.x||o.x===r.x)):SAN.rows.filter(o=>o.x===r.r&&o!==r);
  const row=(l,v)=>v?`<div class="px-row"><span>${l}</span><b>${v}</b></div>`:"";
  const draw=note=>box.innerHTML=`<h3>${esc(r.n)}</h3>${r.o?`<p dir="auto">${esc(r.o)}</p>`:""}
   ${row("Authority",esc(A.authority||s))}${row("List",esc(A.list||""))}${row("Regime",esc(r.g||"—"))}${row("Reference",esc(r.r))}
   ${row("Type",esc(STYPE[r.t]||r.t))}${row("Listed on",esc(r.l||(s==="ofac_sdn"?"not stated in the SDN file":"—")))}${row("Last updated",esc(r.u||"—"))}
   ${row("Title",esc(r.ti||""))}${row("Stated role",esc(r.ro||""))}${row("Nationality",esc((r.na||[]).join(", ")))}${row("Year of birth",esc((r.by||[]).join(", ")))}
   ${r.al?`<div class="px-row"><span>Aliases</span><b>${r.al.map(a=>`<span class="px-chip">${esc(a)}</span>`).join(" ")}</b></div>`:""}
   ${same.length?`<div class="px-row"><span>Also listed</span><b>${same.map(o=>`<button type="button" class="px-chip" data-sn="${esc(o.s+"|"+o.r)}">${esc(SAUTH[o.s]||o.s)} ${esc(o.r)}</button>`).join(" ")}</b></div><p class="px-src">Linked only where the UK record states the UN reference number.</p>`:""}
   ${note?`<h4>The authority's narrative</h4><p dir="auto">${esc(note)}</p>`:""}
   <p class="px-src">${esc(SAN.meaning)}</p><p class="px-src">Source: <a href="${esc(A.url||"#")}" rel="noopener">${esc(A.list||s)}</a>, edition ${esc(A.edition||"—")}. ${esc(A.licence||"")}</p>`;
  draw(null);box.querySelectorAll("[data-sn]").forEach(b=>b.onclick=()=>snOpen(b.dataset.sn));
  const ready=SNOTE[s]?Promise.resolve(SNOTE[s]):H.load(`sanctions/notes-${s}.json`).then(n=>SNOTE[s]=n).catch(()=>SNOTE[s]={});
  ready.then(n=>{if(SS.open!==key)return;draw(n[r.r]);box.querySelectorAll("[data-sn]").forEach(b=>b.onclick=()=>snOpen(b.dataset.sn))})}
PX.sanctionsBind=function(){const out=H.$("#sn-out"),q=H.$("#sn-q");SS.q=decodeURIComponent(H.hashParts().slice(1).join("/")||"");q.value=SS.q;
  loadSan().then(d=>{H.$("#sn-auth").innerHTML=`<div class="px-cvgrid">${Object.entries(d.authorities).map(([s,a])=>`<div><h3>${esc(a.authority)}</h3><p>${esc(a.list)} · edition ${esc(a.edition)}</p><p><b>${num(a.n)}</b> listings: ${Object.entries(a.by_type).map(([t,n])=>`${num(n)} ${esc((STYPE[t]||t).toLowerCase())}`).join(", ")}</p><p class="px-src">Valid in: ${esc(a.jurisdiction)}</p>${a.meaning?`<p class="px-src">${esc(a.meaning)}</p>`:""}</div>`).join("")}${Object.values(d.not_available||{}).map(n=>`<div><h3>${esc(n)}</h3><p class="px-src">Not available: the publisher's service did not return the list. Retried daily.</p></div>`).join("")}</div>`;
    snFilters();snList();
    let t=null;q.oninput=()=>{clearTimeout(t);t=setTimeout(()=>{SS.q=q.value;history.replaceState(null,"","#sanctions"+(SS.q?"/"+encodeURIComponent(SS.q):""));snList()},150)};
    H.$("#sn-f").onsubmit=e=>e.preventDefault()}).catch(e=>fail(out,e))};
// ------------------------------------------------------------ institutions: World Bank, IMF, OECD, UN
let INS=null;const IEC={};const IS={tab:"compare",iso:"ISR",concept:"gdp_growth",code:null};
const ICOL={wdi:"#5b9bd5",weo:"#4fbf8f",oecd_eo:"#e0a040",un_wpp:"#b48ee8"};
const ITABS=[["compare","Compare"],["wdi","World Bank"],["weo","IMF"],["oecd_eo","OECD"],["un_wpp","UN"],["method","Method"]];
const ICON={gdp_growth:"GDP growth",gdp_usd:"GDP, US dollars",inflation:"Inflation",unemployment:"Unemployment",gov_debt:"Government debt",
  current_account:"Current account",exports_volume:"Export volume",imports_volume:"Import volume",population:"Population"};
const IOUT={"AGREEMENT":"px-io3","CLOSE AGREEMENT":"px-io2","METHODOLOGICAL DIFFERENCE":"px-io0","ESTIMATE VS ACTUAL":"px-io0","TEMPORAL DIFFERENCE":"px-io0","MATERIAL DISCREPANCY":"px-io1","INSUFFICIENT EVIDENCE":"px-io0"};
const loadIns=()=>INS?Promise.resolve(INS):H.load("institutions/index.json").then(d=>(INS=d));
const loadIec=iso=>IEC[iso]?Promise.resolve(IEC[iso]):H.load(`institutions/econ/${iso}.json`).then(d=>(IEC[iso]=d));
const ifmt=(v,u)=>{if(v==null)return "—";if(u==="persons"){return Math.abs(v)>=1e6?num(v/1e6,2)+" m":num(v)}
  if(u==="thousands")return num(v/1e3,2)+" m";if(u==="current US$"){const a=Math.abs(v);return a>=1e12?"$"+num(v/1e12,2)+" tn":a>=1e9?"$"+num(v/1e9,1)+" bn":a>=1e6?"$"+num(v/1e6,1)+" m":"$"+num(v)}
  return num(v,Math.abs(v)<10?2:1)};
const ibadge=o=>`<span class="px-ib ${IOUT[o]||"px-io0"}" title="${esc((INS.outcomes||{})[o]||"")}">${esc(o.toLowerCase())}</span>`;
const iname=iso=>((INS.economies.find(e=>e.iso3===iso))||{}).n||iso;
function ichart(lines,unit){ // lines: [{src, pts:[[year,value,proj]]}]
  const all=lines.flatMap(l=>l.pts);if(!all.length)return `<div class="px-empty">No values for this economy.</div>`;
  const W=720,Hh=230,L=64,R=12,T=12,B=26,ys=all.map(p=>p[0]),vs=all.map(p=>p[1]);
  let x0=Math.min(...ys),x1=Math.max(...ys),y0=Math.min(...vs),y1=Math.max(...vs);if(x0===x1)x1++;if(y0===y1){y0-=1;y1+=1}
  if(y0>0&&unit.startsWith("%"))y0=0;const pad=(y1-y0)*.06;y0-=pad;y1+=pad;
  const X=y=>L+(y-x0)/(x1-x0)*(W-L-R),Y=v=>T+(1-(v-y0)/(y1-y0))*(Hh-T-B);
  const ticks=[0,1,2,3,4].map(i=>y0+(y1-y0)*i/4);
  let g=ticks.map(t=>`<line x1="${L}" x2="${W-R}" y1="${Y(t)}" y2="${Y(t)}" class="px-ig"/><text x="${L-6}" y="${Y(t)+4}" text-anchor="end" class="px-it">${esc(ifmt(t,unit))}</text>`).join("");
  if(y0<0&&y1>0)g+=`<line x1="${L}" x2="${W-R}" y1="${Y(0)}" y2="${Y(0)}" class="px-i0"/>`;
  const step=Math.max(1,Math.ceil((x1-x0)/8));for(let y=Math.ceil(x0/step)*step;y<=x1;y+=step)g+=`<text x="${X(y)}" y="${Hh-8}" text-anchor="middle" class="px-it">${y}</text>`;
  const seg=(pts,dash)=>pts.length>1?`<polyline points="${pts.map(p=>X(p[0]).toFixed(1)+","+Y(p[1]).toFixed(1)).join(" ")}" ${dash?'stroke-dasharray="4 4"':""}/>`:"";
  const ln=lines.map(l=>{const a=l.pts.filter(p=>!p[2]),b=l.pts.filter(p=>p[2]);if(a.length&&b.length)b.unshift(a[a.length-1]);
    return `<g class="px-il" stroke="${ICOL[l.src]}"><title>${esc(INS.sources[l.src].short)}</title>${seg(a,0)}${seg(b,1)}${l.pts.length===1?`<circle cx="${X(l.pts[0][0])}" cy="${Y(l.pts[0][1])}" r="3" fill="${ICOL[l.src]}"/>`:""}</g>`}).join("");
  return `<svg class="px-ichart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Values by year">${g}${ln}</svg>
   <p class="px-src">${lines.map(l=>`<span class="px-ikey" style="--c:${ICOL[l.src]}"></span>${esc(INS.sources[l.src].short)}`).join(" · ")} · dashed: estimate or projection</p>`}
PX.inst=function(){return `<section class="band px-dark"><div class="wrap"><p class="eyebrow">Institutions · official statistics</p>
  <h1>What the World Bank, IMF, OECD and UN publish, side by side.</h1>
  <p class="lede">Each number is the publisher's own. Where two of them report the same quantity for the same economy and year, the gap is classified by a stated rule. A disagreement is not evidence of error or dishonesty, an agreement is not proof of accuracy, and nothing here decides which publisher is right.</p>
  <div id="in-src">${skel(2)}</div>
  <div class="px-tabs" id="in-tabs" role="tablist"></div>
  <div class="px-ipick"><label for="in-e">Economy</label><select id="in-e"></select></div>
  <div id="in-out" class="px-out">${skel(5)}</div>
  </div></section>`};
function inSrc(){const d=INS;H.$("#in-src").innerHTML=`<div class="px-cvgrid px-i4">${d.order.map(s=>{const a=d.sources[s];
  return `<div><h3><span class="px-ikey" style="--c:${ICOL[s]}"></span>${esc(a.publisher)}</h3><p>${esc(a.dataset)}</p><p><b>${num(a.economies)}</b> economies · ${num(a.indicators.length)} indicators</p><p class="px-src">Edition ${esc(a.edition||"—")}</p></div>`}).join("")}</div>
  <p class="px-src">${num(d.comparisons)} comparisons across ${num(d.economies.length)} economies and ${Object.keys(d.concepts).length} quantities.</p>`}
function inTabs(){H.$("#in-tabs").innerHTML=ITABS.map(([k,l])=>`<button type="button" role="tab" data-it="${k}" aria-selected="${IS.tab===k}">${esc(l)}</button>`).join("");
  document.querySelectorAll("#in-tabs [data-it]").forEach(b=>b.onclick=()=>{IS.tab=b.dataset.it;IS.code=null;inGo()})}
function inGo(){history.replaceState(null,"",`#inst/${IS.tab}/${IS.iso}`);inTabs();H.$(".px-ipick").hidden=IS.tab==="method";const out=H.$("#in-out");
  if(IS.tab==="method")return inMethod(out);out.innerHTML=skel(4);
  loadIec(IS.iso).then(e=>IS.tab==="compare"?inCompare(out,e):inPub(out,e,IS.tab)).catch(err=>fail(out,err))}
function inCompare(out,e){const d=INS,c=d.concepts[IS.concept],unit=c.unit;
  const st={};e.cmp.forEach(r=>{if(r[0]!==IS.concept)return;if(r[11])st[r[1]+"|"+r[3]]=r[11];if(r[12])st[r[2]+"|"+r[3]]=r[12]});
  const proj=s=>/project|estimat|forecast/.test(s||"");
  const lines=d.order.filter(s=>c.by[s]).map(s=>{const b=c.by[s],pts=((e.series[s]||{})[b.code]||[]).map(p=>[p[0],p[1]*b.scale,proj(p[2]||st[s+"|"+p[0]])]);return {src:s,pts}}).filter(l=>l.pts.length);
  const rows=e.cmp.filter(r=>r[0]===IS.concept),years=[...new Set(rows.map(r=>r[3]))].sort((a,b)=>b-a);
  const oc={};rows.forEach(r=>oc[r[6]]=(oc[r[6]]||0)+1);
  const pairs=[...new Set(rows.map(r=>r[1]+"|"+r[2]))];
  const val=(s,y)=>{const b=c.by[s];if(!b)return null;const p=((e.series[s]||{})[b.code]||[]).find(p=>p[0]===y);return p?p[1]*b.scale:null};
  const srcs=d.order.filter(s=>c.by[s]&&lines.some(l=>l.src===s));
  out.innerHTML=`<div class="px-tabs" id="in-c">${Object.keys(d.concepts).map(k=>`<button type="button" data-ic="${k}" aria-selected="${IS.concept===k}">${esc(ICON[k]||k)}</button>`).join("")}</div>
   <h2>${esc(e.name)}: ${esc(ICON[IS.concept]||IS.concept)} <span class="px-src">(${esc(unit)})</span></h2>
   ${ichart(lines,unit)}
   <p>${Object.entries(oc).sort((a,b)=>b[1]-a[1]).map(([o,n])=>`${ibadge(o)} ${num(n)}`).join(" &nbsp; ")||"No pair of publishers reports this quantity for this economy."}</p>
   ${pairs.map(p=>{const [a,b]=p.split("|"),dep=d.dependence[`${a}|${b}|${IS.concept}`];return dep&&dep!=="independent"?`<p class="px-src">${esc(d.sources[a].short)} and ${esc(d.sources[b].short)}: ${esc(dep)}. Agreement between them is not independent corroboration.</p>`:""}).join("")}
   <details class="px-method"><summary>What each publisher measures</summary><table class="px-tab"><thead><tr><th>Publisher</th><th>Series</th><th>Coverage</th><th>Method</th><th>Built from</th></tr></thead><tbody>
   ${d.order.filter(s=>c.by[s]).map(s=>{const b=c.by[s];return `<tr><td>${esc(d.sources[s].short)}</td><td>${esc(b.code)}</td><td>${esc(b.coverage)}</td><td>${esc(b.method)}</td><td>${esc(b.upstream)}</td></tr>`}).join("")}</tbody></table></details>
   ${years.length?`<table class="px-tab px-itab"><thead><tr><th>Year</th>${srcs.map(s=>`<th>${esc(d.sources[s].short)}</th>`).join("")}<th>Comparison</th></tr></thead><tbody>${years.map(y=>{
     const rs=rows.filter(r=>r[3]===y);return `<tr><td>${y}</td>${srcs.map(s=>`<td>${esc(ifmt(val(s,y),unit))}</td>`).join("")}<td>${rs.map(r=>`<div class="px-icmp"><b>${esc(d.sources[r[1]].short)}–${esc(d.sources[r[2]].short)}</b> ${ibadge(r[6])}${unit==="persons"||unit==="current US$"?(r[8]!=null?` gap ${esc(num(Math.abs(r[8])*100,1))} %`:""):(r[7]!=null?` gap ${esc(num(Math.abs(r[7]),2))} pts`:"")} <span class="px-src">${esc(e.why[r[10]]||"")}${r[9]?` · confidence ${esc(r[9])}`:""}</span></div>`).join("")}</td></tr>`}).join("")}</tbody></table>`:""}`;
  document.querySelectorAll("#in-c [data-ic]").forEach(b=>b.onclick=()=>{IS.concept=b.dataset.ic;inCompare(out,e)})}
function inPub(out,e,s){const d=INS,a=d.sources[s],ser=e.series[s]||{};
  const rows=a.indicators.filter(i=>ser[i.code]&&ser[i.code].length);
  if(!IS.code||!ser[IS.code])IS.code=rows.length?rows[0].code:null;
  const cur=a.indicators.find(i=>i.code===IS.code);
  const proj=p=>/project|estimat|forecast/i.test(p[2]||"");
  const spark=pts=>{if(pts.length<2)return "";const vs=pts.map(p=>p[1]),lo=Math.min(...vs),hi=Math.max(...vs)||1,x0=pts[0][0],x1=pts[pts.length-1][0]||x0+1;
    return `<svg class="px-isp" viewBox="0 0 100 24" aria-hidden="true"><polyline stroke="${ICOL[s]}" points="${pts.map(p=>((p[0]-x0)/(x1-x0||1)*100).toFixed(1)+","+(22-(p[1]-lo)/((hi-lo)||1)*20).toFixed(1)).join(" ")}"/></svg>`};
  const rev=s==="weo"?e.rev.filter(r=>r[0]===IS.code):[];
  out.innerHTML=`<div class="px-iabout"><p><b>${esc(a.name)}</b>. ${esc(a.publisher)}, edition ${esc(a.edition||"—")}. ${esc(a.licence||"")}</p>
    <p class="px-src">Source endpoint: <code>${esc(a.api)}</code>. Quantities compared with the other publishers: ${a.compared.map(k=>esc(ICON[k]||k)).join(", ")}.${s==="wdi"?" Shown: a fixed set of headline indicators out of the 1,498 in World Development Indicators.":""}</p></div>
   ${rows.length?`<div class="px-cols px-icols"><div><table class="px-tab px-itab"><thead><tr><th>Indicator</th><th>Latest</th><th>Year</th><th></th></tr></thead><tbody>${rows.map(i=>{const pts=ser[i.code],l=[...pts].reverse().find(p=>!proj(p))||pts[pts.length-1];
     return `<tr class="${i.code===IS.code?"px-isel":""}"><td><button type="button" class="px-node" data-ii="${esc(i.code)}">${esc(i.name)}</button><div class="px-src">${esc(i.code)}${i.unit?` · ${esc(i.unit)}`:""}</div></td><td>${esc(ifmt(l[1],i.unit))}</td><td>${l[0]}</td><td>${spark(pts)}</td></tr>`}).join("")}</tbody></table></div>
    <div>${cur?`<h3>${esc(e.name)}: ${esc(cur.name)}</h3>${ichart([{src:s,pts:ser[cur.code].map(p=>[p[0],p[1],proj(p)])}],cur.unit||"")}
     <table class="px-tab px-itab"><thead><tr><th>Year</th><th>Value</th><th>Status</th></tr></thead><tbody>${[...ser[cur.code]].reverse().map(p=>`<tr><td>${p[0]}</td><td>${esc(ifmt(p[1],cur.unit))}</td><td class="px-src">${esc(p[2]||(s==="wdi"?"as published":s==="un_wpp"?"":"no status in the data"))}</td></tr>`).join("")}</tbody></table>
     ${rev.length?`<h4>Revisions between IMF editions</h4><table class="px-tab px-itab"><thead><tr><th>Year</th><th>First</th><th>Latest</th><th></th></tr></thead><tbody>${rev.map(r=>`<tr><td>${r[1]}</td><td>${esc(ifmt(r[2],cur.unit))} <span class="px-src">${esc(r[4])}</span></td><td>${esc(ifmt(r[3],cur.unit))} <span class="px-src">${esc(r[5])}</span></td><td>${r[6]?'<span class="px-ib px-io1">large</span>':""}</td></tr>`).join("")}</tbody></table>`:""}`:""}</div></div>`
    :`<div class="px-empty">${esc(a.publisher)} publishes none of these indicators for ${esc(e.name)}.${s==="oecd_eo"?" The OECD Economic Outlook covers OECD members and a few partner economies.":""}</div>`}`;
  out.querySelectorAll("[data-ii]").forEach(b=>b.onclick=()=>{IS.code=b.dataset.ii;inPub(out,e,s)})}
function inMethod(out){const d=INS,P=Object.entries(d.pairs);
  const tot=o=>Object.values(o).reduce((s,x)=>s+Object.values(x).reduce((a,b)=>a+b,0),0);
  out.innerHTML=`<h2>How the comparison works</h2><table class="px-tab"><thead><tr><th>Outcome</th><th>Meaning</th></tr></thead><tbody>${Object.entries(d.outcomes).map(([o,m])=>`<tr><td>${ibadge(o)}</td><td>${esc(m)}</td></tr>`).join("")}</tbody></table>
   <h3>Rules</h3><pre class="px-irules">${esc((d.rules||"").replace(/^\(stated[^)]*\):\s*/,""))}</pre>
   <h3>Known limits</h3><ul>${d.limits.map(l=>`<li>${esc(l)}</li>`).join("")}</ul>
   <h3>Outcomes by pair of publishers (all economies)</h3><table class="px-tab"><thead><tr><th>Pair</th><th>Comparisons</th>${Object.keys(d.outcomes).map(o=>`<th>${esc(o.toLowerCase())}</th>`).join("")}</tr></thead><tbody>${P.map(([k,v])=>{const [a,b]=k.split("|"),sum={};Object.values(v).forEach(x=>Object.entries(x).forEach(([o,n])=>sum[o]=(sum[o]||0)+n));
     return `<tr><td>${esc(d.sources[a].short)}–${esc(d.sources[b].short)}</td><td>${num(tot(v))}</td>${Object.keys(d.outcomes).map(o=>`<td>${num(sum[o]||0)}</td>`).join("")}</tr>`}).join("")}</tbody></table>
   <h3>Sources</h3><ul>${d.order.map(s=>{const a=d.sources[s];return `<li><b>${esc(a.name)}</b>, edition ${esc(a.edition||"—")}. ${esc(a.licence||"")}</li>`}).join("")}</ul>`}
PX.instBind=function(){const out=H.$("#in-out"),hp=H.hashParts();if(hp[1]&&ITABS.some(t=>t[0]===hp[1]))IS.tab=hp[1];if(hp[2])IS.iso=hp[2].toUpperCase();
  loadIns().then(d=>{inSrc();if(!d.economies.some(e=>e.iso3===IS.iso))IS.iso="ISR";
    const sel=H.$("#in-e"),reg={};d.economies.forEach(e=>(reg[e.region||"Other economies and territories"]=reg[e.region||"Other economies and territories"]||[]).push(e));
    sel.innerHTML=Object.keys(reg).sort().map(r=>`<optgroup label="${esc(r)}">${reg[r].sort((a,b)=>a.n.localeCompare(b.n)).map(e=>`<option value="${e.iso3}" ${e.iso3===IS.iso?"selected":""}>${esc(e.n)}</option>`).join("")}</optgroup>`).join("");
    sel.onchange=()=>{IS.iso=sel.value;IS.code=null;inGo()};inGo()}).catch(e=>fail(out,e))};
// ------------------------------------------------------------ actors worldwide (Wikidata, GLEIF, ROR)
let AW=null;const AWF={};const AS={c:"ISR",k:"p",q:"",sub:-1,n:200,st:"c"};
const AWK=["p","n","o","y","f","i","s","e"];
const loadAw=()=>AW?Promise.resolve(AW):H.load("actors_world/index.json").then(d=>(AW=d));
const loadAwf=(c,k)=>AWF[c+k]?Promise.resolve(AWF[c+k]):H.load(`actors_world/c/${c}-${k}.json`).then(d=>{d.forEach(r=>r.h=(r[1]+" "+r[3]).toLowerCase());return AWF[c+k]=d});
PX.actors=function(){return `<section class="band px-dark"><div class="wrap"><p class="eyebrow">Actors worldwide · Wikidata, GLEIF, ROR</p>
  <h1>Who acts, where: people in public roles, organisations, parties and offices.</h1>
  <p class="lede">One index built from open registers. Records from different registers are joined only when they share an exact identifier (a Wikidata item stating an LEI, ROR stating a Wikidata item), never by name. Artworks, patents, post offices, roads, ships, journals and fictional people are removed by stated rules, each with its reason.</p>
  <div id="aw-k">${skel(2)}</div><p class="px-src" id="aw-cs"></p>
  <div class="px-ipick"><label for="aw-c">Country</label><select id="aw-c"></select></div>
  <div class="px-tabs" id="aw-t" role="tablist"></div>
  <form id="aw-f" class="px-ask" role="search"><div class="px-search"><label for="aw-q">Filter names and descriptions</label><input id="aw-q" autocomplete="off" placeholder="e.g. minister, central bank, university"></div></form>
  <div id="aw-out" class="px-out">${skel(5)}</div>
  </div></section>`};
function awHead(){const w=CNT.world;H.$("#aw-k").innerHTML=`<div class="px-kpis px-awk">${[[num(w.a),"actors","people and organisations, named, anchored in Wikidata or ROR"],
   [num(w.p.c),"people in office now","a recorded role with no end date, alive at the snapshot"],[num(w.f),"offices","positions, kept apart from their holders"],
   [num(w.l),"legal entities (GLEIF)","counted per country, not listed; searchable at GLEIF"]].map(([a,b,c])=>`<div><b>${a}</b><span>${b}</span><em>${c}</em></div>`).join("")}</div>
   <p class="px-src">People worldwide: ${pplLine(w.p)}. ${esc(asOf())}.</p>${defsBox()}`}
function awTabs(){const c=AW.countries.find(x=>x.iso3===AS.c)||{k:{}};
  H.$("#aw-t").innerHTML=AWK.filter(k=>c.k[k]).map(k=>`<button type="button" role="tab" data-ak="${k}" aria-selected="${AS.k===k}">${esc(AW.kinds[k])} (${num(c.k[k])})</button>`).join("")||`<span class="px-src">No actors listed for this country.</span>`;
  document.querySelectorAll("#aw-t [data-ak]").forEach(b=>b.onclick=()=>{AS.k=b.dataset.ak;AS.sub=-1;AS.n=200;awGo()})}
function awGo(){const c=AW.countries.find(x=>x.iso3===AS.c);if(!c)return;if(!c.k[AS.k])AS.k=AWK.find(k=>c.k[k])||"p";
  history.replaceState(null,"",`#actors/${AS.c}/${AS.k}`);awTabs();const out=H.$("#aw-out");
  const k=CNT.countries[AS.c];H.$("#aw-cs").innerHTML=k?`<b>${esc(c.n)}</b>: ${num(k.a)} actors (${num(k.p.c+k.p.f+k.p.d+k.p.n)} people: ${pplLine(k.p)}${k.p.x?`, of whom ${num(k.p.x)} attributed through an office held here only`:""}; ${num(k.o.o+k.o.y+k.o.n+k.o.i)} organisations) · ${num(k.f)} offices · ${srcLine(k.src)}.`:"";
  if(!c.k[AS.k]){out.innerHTML="";return}out.innerHTML=skel(5);loadAwf(AS.c,AS.k).then(rows=>awList(out,rows,c)).catch(e=>fail(out,e))}
function awList(out,rows,c){const q=AS.q.trim().toLowerCase(),ws=q?q.split(/\s+/):[];
  const isP=AS.k==="p",stc={};if(isP){rows.forEach(r=>{stc[r[7]]=(stc[r[7]]||0)+1;if(r[8])stc.h=(stc.h||0)+1});if(AS.st&&!stc[AS.st])AS.st=""}
  const stOk=r=>!isP||!AS.st||(AS.st==="h"?r[8]===1:r[7]===AS.st);
  const hit=rows.filter(r=>(AS.sub<0||r[2]===AS.sub)&&stOk(r)&&ws.every(w=>r.h.includes(w)));
  const stTabs=isP?`<div class="px-tabs px-sttabs" id="aw-st" aria-label="Status">${[["","All"],["c","Current"],["f","Former"],["d","Deceased"],["n","No role recorded"],["h","Historical"]].filter(([k])=>!k||stc[k]).map(([k,l])=>`<button type="button" data-st="${k}" aria-selected="${AS.st===k}">${l}${k?` (${num(stc[k])})`:""}</button>`).join("")}</div>`:"";
  const subs={};rows.forEach(r=>subs[r[2]]=(subs[r[2]]||0)+1);
  const link=r=>{const L=[];if(/^Q\d+$/.test(r[0]))L.push(`<a href="https://www.wikidata.org/wiki/${r[0]}" rel="noopener">Wikidata</a>`);
    if(r[5])L.push(`<a href="https://search.gleif.org/#/record/${encodeURIComponent(r[5])}" rel="noopener">LEI</a>`);
    const ror=r[6]||(r[0].startsWith("R:")?"https://ror.org/"+r[0].slice(2):"");if(ror)L.push(`<a href="${esc(ror)}" rel="noopener">ROR</a>`);return L.join(" · ")};
  out.innerHTML=`${stTabs}${Object.keys(subs).length>1?`<div class="px-tabs" id="aw-s"><button type="button" data-as="-1" aria-selected="${AS.sub<0}">All types</button>${Object.entries(subs).sort((a,b)=>b[1]-a[1]).map(([s,n])=>`<button type="button" data-as="${s}" aria-selected="${AS.sub===+s}">${esc(AW.subkinds[s])} (${num(n)})</button>`).join("")}</div>`:""}
   <p class="px-src">${num(hit.length)} of ${num(rows.length)} ${esc(AW.kinds[AS.k].toLowerCase())} in ${esc(c.n)}${isP&&AS.st?` (${esc({c:"current",f:"former",d:"deceased",n:"no role recorded",h:"historical"}[AS.st])})`:""}${hit.length>AS.n?` · showing ${num(AS.n)}, most referenced first: filter to narrow`:""}.${AS.k==="o"&&c.gleif?` GLEIF also lists ${num(c.gleif)} legal entities here; those not linked to Wikidata are searchable at <a href="https://search.gleif.org/" rel="noopener">GLEIF</a>.`:""}</p>
   <table class="px-tab px-awtab"><thead><tr><th>Name</th><th>Type</th><th>Description</th><th>Records</th></tr></thead><tbody>${hit.slice(0,AS.n).map(r=>`<tr><td>${PI&&PI.set.has(r[0])?`<a href="#profile/${esc(r[0])}" dir="auto">${esc(r[1])}</a>`:`<span dir="auto">${esc(r[1])}</span>`}${isP?" "+lifeTag(r[7],r[9],r[10]):""}</td><td>${esc(AW.subkinds[r[2]])}</td><td dir="auto" class="px-src">${esc(r[3]||"")}</td><td>${link(r)}</td></tr>`).join("")}</tbody></table>
   ${hit.length>AS.n?`<button type="button" class="px-btn" id="aw-more">Show ${num(Math.min(1000,hit.length-AS.n))} more</button>`:""}
   <details class="px-method"><summary>How this list is made</summary><pre class="px-irules">${esc(AW.rules)}</pre><p class="px-src">Licences: Wikidata, GLEIF and ROR data are CC0. Excluded from Wikidata: ${Object.entries(AW.excluded.wikidata).map(([k,n])=>`${esc(k)} ${num(n)}`).join("; ")}. Excluded from GLEIF: ${Object.entries(AW.excluded.gleif).map(([k,n])=>`${esc(k)} ${num(n)}`).join("; ")}.</p></details>`;
  out.querySelectorAll("#aw-s [data-as]").forEach(b=>b.onclick=()=>{AS.sub=+b.dataset.as;AS.n=200;awList(out,rows,c)});
  out.querySelectorAll("#aw-st [data-st]").forEach(b=>b.onclick=()=>{AS.st=b.dataset.st;AS.n=200;awList(out,rows,c)});
  const m=H.$("#aw-more");if(m)m.onclick=()=>{AS.n+=1000;awList(out,rows,c)}}
PX.actorsBind=function(){const out=H.$("#aw-out"),hp=H.hashParts();if(hp[1])AS.c=hp[1].toUpperCase();if(hp[2]&&AWK.includes(hp[2]))AS.k=hp[2];
  Promise.all([loadAw(),loadPi(),loadCounts()]).then(([d])=>{awHead();if(!d.countries.some(c=>c.iso3===AS.c))AS.c="ISR";const sel=H.$("#aw-c");
    sel.innerHTML=d.countries.map(c=>`<option value="${esc(c.iso3)}" ${c.iso3===AS.c?"selected":""}>${esc(c.n)}</option>`).join("");
    sel.onchange=()=>{AS.c=sel.value;AS.sub=-1;AS.n=200;AS.st="c";awGo()};
    let t=null;const q=H.$("#aw-q");q.oninput=()=>{clearTimeout(t);t=setTimeout(()=>{AS.q=q.value;AS.n=200;const c=AW.countries.find(x=>x.iso3===AS.c);loadAwf(AS.c,AS.k).then(r=>awList(out,r,c))},200)};
    H.$("#aw-f").onsubmit=e=>e.preventDefault();awGo()}).catch(e=>fail(out,e))};
const tag2=l=>`<span class="px-k px-k-o">${l}</span>`;
// ------------------------------------------------------------ investigation journeys (#journeys/<ISO3>)
let JR=null;
PX.journeys=function(){return `<section class="band px-dark"><div class="wrap"><p class="eyebrow">Investigations · five countries in depth</p>
  <h1>Follow one question through people, institutions, trade and evidence.</h1>
  <p class="lede">Each journey links profiles and views that already exist on this site. Every fact in a step is read from the published data when the site is built; each step names the kind of evidence it shows.</p>
  <div class="px-tabs" id="jr-t" role="tablist"></div><div id="jr-out" class="px-out">${skel(5)}</div></div></section>`};
function jrShow(iso){const j=JR.journeys.find(x=>x.iso3===iso)||JR.journeys[0];history.replaceState(null,"",`#journeys/${j.iso3}`);
  H.$("#jr-t").innerHTML=JR.journeys.map(x=>`<button type="button" role="tab" data-j="${x.iso3}" aria-selected="${x.iso3===j.iso3}">${esc(x.iso3)}</button>`).join("");
  document.querySelectorAll("#jr-t [data-j]").forEach(b=>b.onclick=()=>jrShow(b.dataset.j));
  H.$("#jr-out").innerHTML=`<h2>${esc(j.title)}</h2><p class="lede">${esc(j.question)}</p>
   <ol class="px-journey">${j.steps.map(s=>`<li><a href="${esc(s.link)}"><b dir="auto">${esc(s.label||s.link)}</b></a>${s.kind?` <span class="px-k px-k-o">${esc(s.kind)}</span>`:""}<p>${esc(s.what)}</p><p class="px-src">Evidence: ${esc(s.evidence)}</p></li>`).join("")}</ol>
   <p class="px-src px-method">${esc(JR.note)}</p>`}
PX.journeysBind=function(){const out=H.$("#jr-out");H.load("journeys.json").then(d=>{JR=d;jrShow((H.hashParts()[1]||"ISR").toUpperCase())}).catch(e=>fail(out,e))};
// ------------------------------------------------------------ actor profiles (#profile/<QID>): people, offices, organisations
let PI=null;const PF={};
const loadPi=()=>PI?Promise.resolve(PI):H.load("profiles/index.json").then(d=>{d.set=new Set(d.rows.map(r=>r[0]));d.rows.forEach(r=>r.h=(r[1]+" "+r[4]).toLowerCase());return PI=d}).catch(()=>(PI={rows:[],set:new Set(),kinds:{},deep:[]}));
const loadPf=id=>PF[id]?Promise.resolve(PF[id]):H.load(`profiles/e/${id}.json`).then(d=>PF[id]=d);
const wdUrl=(id,st)=>`https://www.wikidata.org/wiki/${encodeURIComponent(id)}${st?"#"+encodeURIComponent(st):""}`;
const pLink=(id,label,pub)=>id&&(pub||PI&&PI.set.has(id))?`<a href="#profile/${esc(id)}" dir="auto">${esc(label||id)}</a>`:`<span dir="auto">${esc(label||id||"—")}</span>${id&&/^Q\d+$/.test(id)?` <a class="px-src" href="${wdUrl(id)}" rel="noopener" title="Wikidata">↗</a>`:""}`;
const yr=(s,e,cur)=>`${s?esc(s.slice(0,4)):"?"}–${cur?"now":e?esc(e.slice(0,4)):""}`;
const evid=(sub,st,ref)=>`<a href="${wdUrl(sub,st)}" rel="noopener" title="${esc(st||"")}">statement</a>${ref?` · <a href="${esc(ref)}" rel="noopener">reference</a>`:` · <span class="px-src">no reference</span>`}`;
const cchips=cs=>(cs||[]).map(c=>`<a class="px-k px-k-o" href="#world/${esc(c)}">${esc(c)}</a>`).join(" ");
PX.profile=function(){return `<section class="band px-dark"><div class="wrap"><p class="eyebrow">Profile · evidence from Wikidata statements and official registers</p>
  <form id="pf-f" class="px-ask" role="search"><div class="px-search"><label for="pf-q">Find a person, office, organisation or party</label><input id="pf-q" autocomplete="off" placeholder="e.g. Bundestag, Central Bank of Iran, Tshisekedi"></div><div id="pf-hits"></div></form>
  <div id="pf-out" class="px-out">${skel(6)}</div></div></section>`};
function pfImg(im){if(!im)return "";const src=im.asset||im.thumb_url;if(!src)return "";
  return `<figure class="px-pimg"><img src="${esc(src)}" alt="" loading="lazy"><figcaption class="px-src">${esc(im.kind||"image")}: <a href="${esc(im.page_url||"")}" rel="noopener">${esc((im.file||"").slice(0,60))}</a>${im.author?`, ${esc(String(im.author).slice(0,80))}`:""}, ${esc(im.licence||"licence on file page")}. Linked from the entity's own Wikidata item (${esc(im.verification||"not verified")}).</figcaption></figure>`}
function pfRel(d){const rs=d.relations||[];if(!rs.length)return "";const g={};rs.forEach(r=>{const k=(r.dir==="in"?"← ":"")+r.relation;(g[k]=g[k]||[]).push(r)});
  const xb=rs.filter(r=>r.cross_border).length;
  return `<h3>Relationships <span class="px-src">${num(rs.length)} statements${xb?`, ${num(xb)} cross-border`:""}</span></h3>
   <p class="px-src">Each row is one Wikidata statement. "Cross-border" only means the two ends share no stated country; it is not a finding about influence or control. "←" marks statements made on the other entity's item.</p>
   ${Object.entries(g).sort((a,b)=>b[1].length-a[1].length).map(([k,v])=>`<details ${v.length<=12?"open":""}><summary><b>${esc(k)}</b> (${num(v.length)})</summary><table class="px-tab"><tbody>${v.map(r=>`<tr><td>${pLink(r.id,r.label,r.published)}${r.cross_border?` ${tag2("cross-border")}`:""}</td><td>${r.start||r.end?yr(r.start,r.end):""}</td><td class="px-src">${evid(r.dir==="in"?r.id:d.id,r.statement,r.ref_url)}</td></tr>`).join("")}</tbody></table></details>`).join("")}`}
function pfPerson(d){const P=d.positions||[];const cur=P.filter(p=>p.current);
  return `<h3>Positions <span class="px-src">${num(P.length)} recorded, ${num(cur.length)} current</span></h3>
   <table class="px-tab"><thead><tr><th>Office</th><th>Country</th><th>Period</th><th>Succession</th><th>Evidence</th></tr></thead><tbody>${P.map(p=>`<tr${p.current?' class="px-cur"':""}><td>${pLink(p.office,p.label,p.published)}</td><td>${cchips(p.iso3?[p.iso3]:[])}</td><td>${yr(p.start,p.end,p.current)}</td><td class="px-src">${p.replaces?`after ${pLink(p.replaces,p.replaces)}`:""}${p.replaced_by?` · before ${pLink(p.replaced_by,p.replaced_by)}`:""}</td><td class="px-src">${evid(d.id,p.statement,p.ref_url)}</td></tr>`).join("")}</tbody></table>
   ${(d.parties||[]).length?`<h3>Parties</h3><ul>${d.parties.map(y=>`<li>${pLink(y.id,y.label,y.published)} ${y.start||y.end?`<span class="px-src">${yr(y.start,y.end)}</span>`:""} <span class="px-src">${evid(d.id,y.statement)}</span></li>`).join("")}</ul>`:""}`}
function pfOffice(d){const Hs=d.holders||[];
  return `<p class="px-src">${d.generic_role?"A generic role (no jurisdiction stated): holders are not counted under any country.":`Jurisdiction: ${cchips([d.iso3])}`}${(d.institutions||[]).length?` · Institution: ${d.institutions.map(i=>pLink(i.institution,i.label)).join(", ")}`:""}${(d.appointed_by||[]).length?` · Appointed by: ${d.appointed_by.map(a=>pLink(a.authority,a.label)).join(", ")}`:""}</p>
   <h3>Holders <span class="px-src">${num(d.n_holders)} recorded, ${num(d.n_current)} current${d.holders_truncated?`; the ${num(d.holders_truncated)} oldest not shown`:""}</span></h3>
   <table class="px-tab"><thead><tr><th>Holder</th><th>Period</th><th>Evidence</th></tr></thead><tbody>${Hs.map(h=>`<tr${h.current?' class="px-cur"':""}><td>${pLink(h.id,h.label,h.published)}</td><td>${yr(h.start,h.end,h.current)}</td><td class="px-src"><a href="${wdUrl(h.id,h.statement)}" rel="noopener">statement</a></td></tr>`).join("")}</tbody></table>`}
function pfOrg(d){const L=d.legal_records||[];
  return L.length?`<h3>Legal records <span class="px-src">official register (GLEIF), joined by exact LEI on the Wikidata item</span></h3><table class="px-tab"><thead><tr><th>Legal name</th><th>LEI</th><th>Jurisdiction</th><th>Status</th><th>Updated</th></tr></thead><tbody>${L.map(x=>`<tr><td dir="auto">${esc(x.legal_name)}</td><td><a href="https://search.gleif.org/#/record/${encodeURIComponent(x.lei)}" rel="noopener">${esc(x.lei)}</a></td><td>${esc(x.jurisdiction||"")}</td><td>${esc(x.entity_status||"")} · ${esc(x.registration_status||"")}</td><td>${esc((x.last_update||"").slice(0,10))}</td></tr>`).join("")}</tbody></table>`:""}
function pfStatus(d){const st=d.status||(d.deceased?"deceased":"");const L=d.lifespan;
  return st==="deceased"?` · deceased${L?`, <span class="px-life">${L.born!=null?esc(L.born):"?"}–${L.died!=null?esc(L.died):"?"}</span>`:""}`:st==="current"?" · in office now":st==="former"?` · former officeholder${d.historical?", historical":""}`:st==="no_role"?" · no public role recorded":""}
function pfShow(out,d){const kind=d.kind||"";
  out.innerHTML=`<div class="px-phead">${pfImg(d.image)}<div><p class="eyebrow">${esc(kind)}${kind==="person"?pfStatus(d):""}</p><h1 dir="auto">${esc(d.label||d.id)}</h1>${d.description?`<p class="lede" dir="auto">${esc(d.description)}</p>`:""}
   <p>${cchips(d.countries||(d.iso3?[d.iso3]:[]))} <a class="px-src" href="${wdUrl(d.id)}" rel="noopener">Wikidata ${esc(d.id)}</a> ${(d.countries||[]).length?`· <a class="px-src" href="#actors/${esc((d.countries||[])[0])}">more actors in ${esc((d.countries||[])[0])}</a>`:""}</p></div></div>
   <p class="px-src" id="pf-xw"></p>
   ${kind==="person"?pfPerson(d):kind==="office"?pfOffice(d):pfOrg(d)}${pfRel(d)}
   <p class="px-src px-method">${esc(d.caveat||"")} Evidence labels: a referenced statement cites a source on Wikidata; an unreferenced one is Wikidata's own claim. Possible sanctions matches are not shown on profiles: they are unreviewed name matches. See <a href="#sanctions">Sanctions</a> for the listings themselves.</p>`}
function pfSearch(){const q=H.$("#pf-q"),hits=H.$("#pf-hits");let t=null;
  q.oninput=()=>{clearTimeout(t);t=setTimeout(()=>{const ws=q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);if(!ws.length){hits.innerHTML="";return}
    const r=PI.rows.filter(x=>ws.every(w=>x.h.includes(w))).slice(0,30);
    hits.innerHTML=r.length?`<ul class="px-hits">${r.map(x=>`<li><a href="#profile/${esc(x[0])}" dir="auto">${esc(x[1])}</a> ${x[2]==="p"?lifeTag(x[6]):""} <span class="px-src">${esc(PI.kinds[x[2]]||"")} ${esc((x[3]||[]).join(" "))} · ${esc(x[4])}</span></li>`).join("")}</ul>`:`<p class="px-src">No published profile matches. Profiles cover the five demo countries in depth and leading actors elsewhere; try <a href="#actors">Actors worldwide</a>.</p>`},150)};
  H.$("#pf-f").onsubmit=e=>{e.preventDefault();const a=hits.querySelector("a");if(a)location.hash=a.getAttribute("href")}}
PX.profileBind=function(){const out=H.$("#pf-out"),id=(H.hashParts()[1]||"").toUpperCase();
  loadPi().then(()=>{pfSearch();if(!id){pfHome(out);return}
    if(!/^Q\d+$/.test(id)){out.innerHTML=`<div class="px-empty">Not a profile id.</div>`;return}
    loadPf(id).then(d=>{pfShow(out,d);if(d.kind==="person")loadXw().then(x=>{const m=x.byQ[d.id],el=H.$("#pf-xw");
      if(m&&el)el.innerHTML=`Same person in the Israel record: <a href="#a/${encodeURIComponent(m)}">Knesset member ${esc(m.split(":")[2])}</a> (linked by ${esc(x.links[m].method)})`})}).catch(()=>{out.innerHTML=`<div class="px-empty">No published profile for ${esc(id)}. <a href="${wdUrl(id)}" rel="noopener">Open it on Wikidata</a>.</div>`})})};
function pfCov(){if(!CNT)return "";const deep=PI.deep,pub={};PI.rows.forEach(r=>(r[3]||[]).forEach(c=>pub[c]=(pub[c]||0)+1));
  const rows=Object.entries(CNT.countries).filter(([k])=>k!=="_").sort((a,b)=>(deep.includes(b[0])-deep.includes(a[0]))||a[1].name.localeCompare(b[1].name));
  const rec=k=>!k.src?"not in catalogue":k.src.h+k.src.a===0?"worldwide sources only":`${num(k.src.h)} held · ${num(k.src.a)} open`;
  return `<h3>Coverage by country, one definition for all</h3>
   <p class="px-src">Every number below comes from the same canonical entity table and the same rules (see the definitions). Countries are not ranked: the five countries covered in depth come first, then the rest alphabetically. A low count usually means a thin record, not few actors; "worldwide sources only" means no national source of the country's own is listed or held, so what we show rests on global registers. ${esc(asOf())}.</p>
   ${defsBox()}
   <div class="px-scroll"><table class="px-tab"><thead><tr><th>Country</th><th>Actors</th><th>In office now</th><th>Former</th><th>Deceased</th><th>Organisations</th><th>Offices</th><th>National sources</th><th>Profiles here</th></tr></thead><tbody>${rows.map(([iso,k])=>`<tr${deep.includes(iso)?' class="px-cur"':""}><td><a href="#actors/${esc(iso)}">${esc(k.name)}</a></td><td>${num(k.a)}</td><td>${num(k.p.c)}</td><td>${num(k.p.f)}</td><td>${num(k.p.d)}</td><td>${num(k.o.o+k.o.y+k.o.n+k.o.i)}</td><td>${num(k.f)}</td><td>${esc(rec(k))}</td><td>${num(pub[iso]||0)}</td></tr>`).join("")}</tbody></table></div>`}
function pfHome(out){Promise.all([H.load("profiles/countries.json"),loadCounts().catch(()=>null)]).then(([C])=>{
  out.innerHTML=`<p class="px-src">${num(PI.rows.length)} published profiles. Deep coverage: ${PI.deep.map(c=>`<a href="#world/${c}">${c}</a>`).join(", ")}; leading actors and international organisations worldwide.</p>
   ${PI.deep.map(c=>{const x=C[c]||{offices:[]};return `<h3><a href="#world/${c}">${c}</a> · key offices</h3><table class="px-tab"><thead><tr><th>Office</th><th>Current holder(s)</th><th>Recorded holders</th></tr></thead><tbody>${x.offices.slice(0,12).map(o=>`<tr><td>${pLink(o.id,o.label,true)}</td><td>${o.current.map(h=>pLink(h.id,h.label,h.published)).join(", ")||'<span class="px-src">none current in Wikidata</span>'}</td><td>${num(o.n_holders)}</td></tr>`).join("")}</tbody></table>`}).join("")}${pfCov()}`}).catch(e=>fail(out,e))}

window.POLYINT_X=function(helpers){H=helpers;return {
  world:[PX.world,PX.worldBind],hop:[PX.hop,PX.hopBind],research:[PX.research,PX.researchBind],coverage:[PX.coverage,PX.coverageBind],sanctions:[PX.sanctions,PX.sanctionsBind],inst:[PX.inst,PX.instBind],actors:[PX.actors,PX.actorsBind],profile:[PX.profile,PX.profileBind],journeys:[PX.journeys,PX.journeysBind]}};
})();
