"""GEO INT in a real browser: Country brief and Analyst tools, four languages, desktop and phone.

The site is served over HTTP under the GitHub Pages base path (/polyint-israel/), as it is in production; every request
outside that path fails the check. What is checked (numbers match the regression list in HANDOVER.md):

  1  the country index and map load                       8  no 'undefined' / 'NaN' / 'null' in GEO text
  2  country search and quick picks populate              9  no uncaught JavaScript errors
  3  the brief loads for Israel, Iran, Syria, DR Congo    10 every asset resolves under the base path
  4  missing data is said in words (Kosovo: no trade)     11 en, he, ru, ar
  5  several countries: pair and group cards              12 he and ar are right-to-left
  6  Analyst tools: chips, list, map and address agree    13 desktop 1400px and phone 390px, no sideways overflow
  7  missing trade is never shown as $0 (incl. a no-trade  14 Analyst tools features: year range, show toggles,
     country picked first, years without coverage,            trade matrix and flow detail, regions + bloc,
     and a failed data file)                                  indicators, violence, map click, products button

Run from the repository root:  python3 tests/geo_check.py   (needs `pip install playwright` and its Chromium).
SHOTS=<dir> saves screenshots there (default: tests/out/geo, not committed)."""
import asyncio, functools, http.server, os, re, socketserver, sys, threading
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE_PATH = "/polyint-israel/"
SHOTS = os.environ.get("SHOTS") or os.path.join(ROOT, "tests", "out", "geo")
LANGS = ["en", "he", "ru", "ar"]
BRIEF = ["ISR", "IRN", "SYR", "COD"]
KEY = re.compile(r"\b(?:g[234]|geo|loadErr|no_geo)_[a-z0-9_]+\b")
BAD = re.compile(r"\bundefined\b|\bNaN\b|\bnull\b|\[object")
# a currency zero in any of the four locales: $0, 0 $, ‏0 US$ ... (but not $0.5B or 10 $)
ZERO = re.compile(r"(?<![\d.,])(?:US)?\$[ \u00a0]?0(?:[.,]0+)?(?![\d.,])|(?<![\d.,\u00a0 ])0(?:[.,]0+)?(?:[ \u00a0\u202f]?)(?:US)?\$")
IGNORE_CONSOLE = ("Failed to load resource", "fonts.g")
fails, notes = [], []

def fail(msg):
    fails.append(msg); print("FAIL", msg, flush=True)

def serve():
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def translate_path(self, path):
            p = path.split("?", 1)[0].split("#", 1)[0]
            if not p.startswith(BASE_PATH):
                return os.path.join(ROOT, "__outside_base_path__")   # 404, as on Pages
            return super().translate_path("/" + p[len(BASE_PATH):])
    h = functools.partial(H, directory=ROOT)
    s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), h); s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}{BASE_PATH}"

STATE_JS = """()=>{const q=s=>[...document.querySelectorAll(s)];
  return {chips:q('#g2-chips [data-rm]').map(b=>b.dataset.rm).filter(x=>x!=='*').sort(),
          map:q('#g2-map .gc.on').map(e=>e.dataset.iso).sort(),
          list:q('#g2-list input[data-iso]:checked').map(e=>e.dataset.iso).sort(),
          hash:((location.hash.split('/')[1]||'').split(',').filter(Boolean)).sort(),
          mode:(document.querySelector('#g2-mode')||{}).textContent||''}}"""

async def settle(pg, timeout=30000):
    """the GEO view finished loading: the country list has rows (or the search matched none) and the output is not 'Loading…'.
    A view that never finishes is a reported failure, with what the page shows, not a crash of the check."""
    try:
        await pg.wait_for_function("""()=>{const o=document.querySelector('#g2-out'),l=document.querySelector('#g2-list');
          const err=document.querySelector('#geo2 .gerr'),ready=l&&(l.querySelector('[data-iso]')||(document.querySelector('#g2-q').value&&l.textContent.trim()));
          return (err||ready)&&o&&o.textContent.trim().length>0&&!o.textContent.trim().match(/^(Loading|טוען|Загрузка|جارٍ|جار)/)}""", timeout=timeout)
    except Exception:
        got = await pg.evaluate("(document.querySelector('#geo2')||document.body).innerText.slice(0,300)")
        fail(f"{pg.url.split('?',1)[-1]}: GEO view did not finish loading; page shows: {got!r}")
        return False
    await pg.wait_for_timeout(150)
    return True

async def text_checks(pg, where, lang, zero_ok=False):
    # innerText misses SVG <text> (chart axis labels), so read those as well
    txt = await pg.evaluate("((document.querySelector('#geo2')||document.body).innerText)+'\\n'+[...document.querySelectorAll('#geo2 svg text')].map(e=>e.textContent).join('\\n')")
    k = sorted(set(KEY.findall(txt)))
    if k: fail(f"{lang} {where}: untranslated keys {k[:5]}")
    b = BAD.findall(txt)
    if b: fail(f"{lang} {where}: shows {sorted(set(b))}")
    if not zero_ok:
        z = ZERO.findall(txt)
        if z: fail(f"{lang} {where}: shows a currency zero {z[:3]}")
    if "people" in txt and "Cannot read" in txt: fail(f"{lang} {where}: the gList crash text is shown")
    return txt

async def consistent(pg, where, lang, want):
    s = await pg.evaluate(STATE_JS)
    want = sorted(want)
    for part in ("chips", "map", "list", "hash"):
        if s[part] != want: fail(f"{lang} {where}: {part} shows {s[part]}, selection should be {want}")
    return s

async def shot(pg, name):
    os.makedirs(SHOTS, exist_ok=True)
    await pg.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=True)

async def new_page(b, base, lang, w=1400, h=1000, mode=None, outside=None):
    ctx = await b.new_context(viewport={"width": w, "height": h})
    pg = await ctx.new_page()
    errs, bad_req = [], []
    pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" and not any(x in m.text for x in IGNORE_CONSOLE) else None)
    def on_resp(r):
        u = r.url
        if u.startswith(base.split(BASE_PATH)[0]) and r.status >= 400:
            # pair files are optional (no list of them exists); a 404 there is handled by the page
            if not re.search(r"/data/geoint/pairs/[A-Z]{3}\.json", u): bad_req.append(f"{r.status} {u}")
    pg.on("response", on_resp)
    await pg.route(re.compile(r"fonts\.(googleapis|gstatic)\.com"), lambda r: r.abort())
    await pg.goto(base + f"?lang={lang}#home", wait_until="domcontentloaded")
    await pg.evaluate("m=>{try{localStorage.clear();if(m)localStorage.setItem('geoMode',m)}catch(e){}}", mode)
    pg._errs, pg._bad = errs, bad_req
    return ctx, pg

async def go(pg, base, lang, hash_):
    await pg.goto(base + f"?lang={lang}{hash_}", wait_until="domcontentloaded")
    await settle(pg)

def flush(pg, lang, where):
    for e in pg._errs: fail(f"{lang} {where}: {e}")
    for r in pg._bad: fail(f"{lang} {where}: request failed {r}")
    pg._errs.clear(); pg._bad.clear()

async def per_language(b, base, lang):
    ctx, pg = await new_page(b, base, lang)
    rtl = lang in ("he", "ar")
    # 1, 2: index + map load, list, search, quick picks
    await go(pg, base, lang, "#geo")
    d = await pg.evaluate("document.documentElement.dir")
    if d != ("rtl" if rtl else "ltr"): fail(f"{lang} #geo: dir={d}")
    n = await pg.evaluate("document.querySelectorAll('#g2-list [data-iso]').length")
    if n < 200: fail(f"{lang} #geo: country list has {n} countries")
    qp = await pg.evaluate("document.querySelectorAll('#g2-try [data-try]').length")
    if qp != 5: fail(f"{lang} #geo: {qp} quick picks (want 5)")
    reg = await pg.evaluate("document.querySelectorAll('#g2-reg [data-reg]').length")
    if reg < 5: fail(f"{lang} #geo: {reg} region buttons")
    paths = await pg.evaluate("document.querySelectorAll('#g2-map path[data-iso]').length")
    if paths < 150: fail(f"{lang} #geo: map draws {paths} countries")
    if await pg.evaluate("document.querySelector('[data-gmode=brief]').getAttribute('aria-pressed')") != "true": fail(f"{lang} #geo: brief is not the default mode")
    await consistent(pg, "#geo default", lang, ["ISR"])
    for q, iso in (("irn", "IRN"), ("syr", "SYR"), ("cod", "COD")):
        await pg.fill("#g2-q", q); await pg.wait_for_timeout(100)
        got = await pg.evaluate("[...document.querySelectorAll('#g2-list [data-iso]')].map(e=>e.dataset.iso)")
        if iso not in got: fail(f"{lang} search '{q}': {iso} not offered (got {got[:5]})")
    if lang == "en":
        await pg.fill("#g2-q", "Syria"); await pg.wait_for_timeout(100)
        got = await pg.evaluate("[...document.querySelectorAll('#g2-list [data-iso]')].map(e=>e.dataset.iso)")
        if "SYR" not in got: fail(f"en search 'Syria': SYR not offered ({got})")
    await pg.fill("#g2-q", "")
    await text_checks(pg, "#geo", lang)
    flush(pg, lang, "#geo")
    # quick pick: click the GCC button -> six countries, group card
    await pg.click("#g2-try [data-try^='ARE']"); await settle(pg)
    await consistent(pg, "quick pick GCC", lang, ["ARE", "BHR", "KWT", "OMN", "QAT", "SAU"])
    if await pg.evaluate("document.querySelectorAll('#g2-out .bcard').length") < 2: fail(f"{lang} quick pick GCC: group brief did not render")
    await text_checks(pg, "quick pick GCC", lang)
    flush(pg, lang, "quick pick")

    # 3: the brief for each test country
    for iso in BRIEF:
        await go(pg, base, lang, f"#geo/{iso}")
        cards = await pg.evaluate("document.querySelectorAll('#g2-out .bcard').length")
        if cards < 4: fail(f"{lang} brief {iso}: {cards} cards (want trade, partners, technology, violence, economy)")
        if await pg.evaluate("!!document.querySelector('#g2-out .bbar')") is False: fail(f"{lang} brief {iso}: no bars")
        await consistent(pg, f"brief {iso}", lang, [iso])
        await text_checks(pg, f"brief {iso}", lang)
        flush(pg, lang, f"brief {iso}")
        if lang in ("en", "he") or iso == "ISR": await shot(pg, f"brief-{iso}-{lang}")
    # 4: a country without trade data says so in words
    await go(pg, base, lang, "#geo/XKX")
    if not await pg.evaluate("!!document.querySelector('#g2-out [data-na=nodata]')"): fail(f"{lang} brief XKX: no 'no trade data' statement")
    await text_checks(pg, "brief XKX", lang); flush(pg, lang, "brief XKX")
    if lang == "en": await shot(pg, "brief-XKX-missing-en")
    # 5: several countries
    await go(pg, base, lang, "#geo/ISR,IRN")
    t = await pg.evaluate("document.querySelector('#g2-out').innerText")
    if await pg.evaluate("document.querySelectorAll('#g2-out .bcard').length") < 3: fail(f"{lang} brief ISR,IRN: pair brief incomplete")
    await consistent(pg, "brief ISR,IRN", lang, ["ISR", "IRN"]); await text_checks(pg, "brief ISR,IRN", lang)
    await go(pg, base, lang, "#geo/ISR,JOR,EGY")
    await consistent(pg, "brief ISR,JOR,EGY", lang, ["ISR", "JOR", "EGY"]); await text_checks(pg, "brief ISR,JOR,EGY", lang)
    if lang in ("en", "ar"): await shot(pg, f"brief-ISR-JOR-EGY-{lang}")
    # adding a partner from the brief keeps everything in step
    await go(pg, base, lang, "#geo/ISR")
    await pg.click("#g2-out .gnext [data-add]"); await settle(pg)
    s = await pg.evaluate(STATE_JS)
    if len(s["chips"]) != 2: fail(f"{lang} brief compare button: selection {s['chips']}")
    await consistent(pg, "brief compare button", lang, s["chips"])
    flush(pg, lang, "brief group")

    # 6, 7, 14: Analyst tools
    await go(pg, base, lang, "#geo/ISR,COD")
    await pg.click(".gmode [data-gmode=full]"); await settle(pg)
    if await pg.evaluate("localStorage.getItem('geoMode')") != "full": fail(f"{lang} analyst: mode not saved")
    await consistent(pg, "analyst ISR,COD", lang, ["ISR", "COD"])
    yo = await pg.evaluate("[document.querySelectorAll('#g2-year option').length,document.querySelector('#g2-year').value,document.querySelector('#g2-year2').value]")
    if yo[0] < 20 or yo[1] != str(yo[0] - 1) or yo[2] != str(yo[0] - 1): fail(f"{lang} analyst: year controls {yo}")
    cells = await pg.evaluate("[...document.querySelectorAll('#g2-out .gmat td.n')].map(td=>td.innerText.trim())")
    if len(cells) != 4: fail(f"{lang} analyst ISR,COD: trade matrix has {len(cells)} cells")
    if not await pg.evaluate("!!document.querySelector('#g2-flow svg')"): fail(f"{lang} analyst ISR,COD: no flow chart")
    if not await pg.evaluate("!!document.querySelector('#g2-out [data-prodload]')"): fail(f"{lang} analyst ISR,COD: products button missing")
    await text_checks(pg, "analyst ISR,COD", lang)
    await shot(pg, f"analyst-ISR-COD-{lang}")
    # earlier year range: the heading and totals change, still no zeros/undefined
    await pg.select_option("#g2-year", index=10); await pg.wait_for_timeout(300)
    h2 = await pg.evaluate("document.querySelector('#g2-out h2').innerText")
    if not re.search(r"\d{4}", h2): fail(f"{lang} analyst year range: heading '{h2}'")
    await text_checks(pg, "analyst year range", lang)
    # show toggles: indicators and violence
    for k in ("ind", "vio"):
        await pg.check(f"#geo2 [data-show={k}]"); await pg.wait_for_timeout(300)
    if not await pg.evaluate("!!document.querySelector('#g2-ind')"): fail(f"{lang} analyst: indicator selector missing after toggle")
    await text_checks(pg, "analyst toggles", lang)
    # map click adds a country; chips, list, map and address agree
    await pg.evaluate("document.querySelector('#g2-map [data-iso=JOR]').dispatchEvent(new MouseEvent('click',{bubbles:true}))"); await settle(pg)
    await consistent(pg, "analyst map click", lang, ["ISR", "COD", "JOR"])
    if not await pg.evaluate("!!document.querySelector('#g2-out .gcard')"): fail(f"{lang} analyst 3 countries: index cards missing")
    await text_checks(pg, "analyst 3 countries", lang)
    # regions: a whole region, bloc switch shown
    await pg.click("#g2-reg [data-reg='Middle East & North Africa']"); await settle(pg)
    s = await pg.evaluate(STATE_JS)
    if len(s["chips"]) < 10: fail(f"{lang} analyst region: {len(s['chips'])} countries")
    await consistent(pg, "analyst region", lang, s["chips"])
    if await pg.evaluate("document.querySelector('#g2-blocw').hidden"): fail(f"{lang} analyst region: bloc switch hidden")
    await pg.check("#g2-bloc"); await pg.wait_for_timeout(500)
    await text_checks(pg, "analyst region bloc", lang)
    if lang == "en": await shot(pg, "analyst-MENA-bloc-en")
    flush(pg, lang, "analyst")
    # the old failure: a country without trade data first, then one with it (years were stuck at -1: $0, 'Trade, undefined')
    await go(pg, base, lang, "#geo/XKX")
    await text_checks(pg, "analyst XKX", lang)
    await pg.fill("#g2-q", "isr"); await pg.wait_for_timeout(100)
    await pg.check("#g2-list [data-iso=ISR]"); await settle(pg)
    await pg.fill("#g2-q", ""); await pg.wait_for_timeout(150)   # the search filter hides rows; compare against the full list
    await consistent(pg, "analyst XKX then ISR", lang, ["XKX", "ISR"])
    yo = await pg.evaluate("[document.querySelectorAll('#g2-year option').length,document.querySelector('#g2-year').value]")
    if yo[0] < 20 or yo[1] != str(yo[0] - 1): fail(f"{lang} analyst XKX then ISR: year controls {yo}")
    na = await pg.evaluate("[...document.querySelectorAll('#g2-out [data-na]')].map(e=>e.dataset.na)")
    if "nodata" not in na: fail(f"{lang} analyst XKX,ISR: missing trade not marked (got {na})")
    await text_checks(pg, "analyst XKX then ISR", lang)
    if lang == "en": await shot(pg, "analyst-XKX-ISR-missing-en")
    # years without coverage: South Sudan before 2012 is 'not covered', not $0
    await go(pg, base, lang, "#geo/SSD,UGA")
    await pg.select_option("#g2-year2", index=5); await pg.select_option("#g2-year", index=5); await pg.wait_for_timeout(300)
    na = await pg.evaluate("[...document.querySelectorAll('#g2-out [data-na]')].map(e=>e.dataset.na)")
    if "nocov" not in na: fail(f"{lang} analyst SSD,UGA 2000: no 'not covered' cell (got {na})")
    await text_checks(pg, "analyst SSD 2000", lang)
    flush(pg, lang, "analyst missing")
    await ctx.close()

async def special(b, base):
    lang = "en"
    # invalid saved mode and an invalid address fall back to valid defaults
    ctx, pg = await new_page(b, base, lang, mode="garbage")
    await go(pg, base, lang, "#geo/ZZZ,ISR")
    await consistent(pg, "invalid address", lang, ["ISR"])
    if await pg.evaluate("document.querySelector('[data-gmode=brief]').getAttribute('aria-pressed')") != "true": fail("invalid saved mode: brief not chosen")
    flush(pg, lang, "invalid state"); await ctx.close()
    # a failed trade file is a loading error, not missing data and not $0
    ctx, pg = await new_page(b, base, lang)
    await pg.route(re.compile(r"/data/geoint/imports/ISR\.json"), lambda r: r.fulfill(status=500, body="x"))
    await pg.goto(base + "?lang=en#geo/ISR,JOR", wait_until="domcontentloaded"); await settle(pg)
    if not await pg.evaluate("!!document.querySelector('#g2-out .gerr')"): fail("failed ISR trade file: no loading-error notice")
    na = await pg.evaluate("[...document.querySelectorAll('#g2-out [data-na]')].map(e=>e.dataset.na)")
    if na and "fail" not in na: fail(f"failed ISR trade file: cells say {na}, want 'fail'")
    t_ = await text_checks(pg, "failed trade file", lang)
    if "No trade data for Israel" in t_: fail("failed ISR trade file: described as missing data ('No trade data for Israel')")
    # the same in Analyst tools
    await pg.click(".gmode [data-gmode=full]"); await settle(pg)
    t_ = await text_checks(pg, "failed trade file, analyst", lang)
    if "No trade data for Israel" in t_: fail("failed ISR trade file, analyst: described as missing data")
    await shot(pg, "analyst-load-failure-en")
    pg._errs.clear(); pg._bad.clear(); await ctx.close()
    # the index itself failing: an error is shown, countries are not all marked 'no trade data'
    ctx, pg = await new_page(b, base, lang)
    await pg.route(re.compile(r"/data/geoint/index\.json"), lambda r: r.abort())
    await pg.goto(base + "?lang=en#geo", wait_until="domcontentloaded"); await settle(pg)
    if not await pg.evaluate("!!document.querySelector('#geo2 .gerr')"): fail("index.json failure: no error shown")
    pg._errs.clear(); pg._bad.clear(); await ctx.close()

async def phone(b, base):
    for lang in LANGS:
        ctx, pg = await new_page(b, base, lang, w=390, h=844)
        for h_ in ("#geo/ISR", "#geo/ISR,JOR,EGY"):
            await go(pg, base, lang, h_)
            ov = await pg.evaluate("document.scrollingElement.scrollWidth-window.innerWidth")
            if ov > 1: fail(f"{lang} phone {h_}: page {ov}px wider than the screen")
            wide = await pg.evaluate("""()=>[...document.querySelectorAll('#geo2 *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+1||r.left<-1)&&!e.closest('.scroll')}).slice(0,3).map(e=>e.tagName+'.'+e.className)""")
            if wide: fail(f"{lang} phone {h_}: elements outside the screen {wide}")
            await text_checks(pg, f"phone {h_}", lang)
        await shot(pg, f"phone-brief-group-{lang}")
        await pg.click(".gmode [data-gmode=full]"); await settle(pg)
        ov = await pg.evaluate("document.scrollingElement.scrollWidth-window.innerWidth")
        if ov > 1: fail(f"{lang} phone analyst: page {ov}px wider than the screen")
        if lang in ("en", "ar"): await shot(pg, f"phone-analyst-{lang}")
        flush(pg, lang, "phone"); await ctx.close()

async def main():
    srv, base = serve()
    async with async_playwright() as p:
        kw = {"executable_path": os.environ["CHROME"]} if os.environ.get("CHROME") else {}
        b = await p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"], **kw)
        # 10: outside the base path nothing is served (so a root-relative asset would fail here as on Pages)
        ctx = await b.new_context(); pg = await ctx.new_page()
        r = await pg.goto(base.replace(BASE_PATH, "/data/world.json"))
        if r.status != 404: fail(f"test server: root path served ({r.status}); base-path check is void")
        await ctx.close()
        for name, fn in [(f"language {l}", functools.partial(per_language, b, base, l)) for l in LANGS] + [("special states", functools.partial(special, b, base)), ("phone", functools.partial(phone, b, base))]:
            print(name, flush=True)
            try:
                await fn()
            except Exception as e:   # one broken part must not hide the results of the others
                fail(f"{name}: stopped early: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
        await b.close()
    srv.shutdown()
    for f in fails:
        if os.environ.get("GITHUB_ACTIONS"): print(f"::error title=GEO INT check::{f}")
    print("GEO checks:", "FAILED" if fails else "passed", f"({len(fails)} problems); screenshots in {SHOTS}")
    sys.exit(1 if fails else 0)

asyncio.run(main())
