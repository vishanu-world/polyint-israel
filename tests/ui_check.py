"""Browser checks for the site in all four languages: every view loads without script errors, the network workspace
and the actor ego network draw, evidence opens, no new interface key is left untranslated, Hebrew and Arabic are
right-to-left, and the new panels do not overflow a phone screen.

Run from the repository root:  python3 tests/ui_check.py   (needs `pip install playwright` and a Chromium/Chrome;
set CHROME=/path/to/chrome if Playwright's own browser is not installed)."""
import asyncio, os, re, sys, threading, functools, http.server, socketserver
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGS = ["en", "he", "ru", "ar"]
VIEWS = ["#humint", "#socint", "#geoint", "#eventint", "#prospectint", "#events", "#events/source/bbc", "#world", "#world/ISR", "#sanctions", "#sanctions/Hezbollah", "#inst", "#inst/weo/USA", "#inst/oecd_eo/DEU", "#inst/method/ISR", "#actors", "#actors/USA/o", "#actors/FRA/p", "#profile", "#profile/Q43723", "#profile/Q648464", "#journeys", "#journeys/COD", "#hop/C%3AIRN/C%3AUSA", "#research/How%20is%20Iran%20connected%20to%20Qatar%3F", "#coverage", "#coverage/DEU", "#overview", "#pol", "#pol/people", "#pol/countries/ISR", "#poll", "#poll/groups", "#forecasts", "#news", "#geo", "#method", "#a",
         "#a/IL%3Aparty%3A1113", "#a/IL%3Amk%3A965", "#network/IL%3Amk%3A965", "#/person/IL:mk:965"]
KEY = re.compile(r"\b(kg|nt|pr|lb|dr|tr|gr|pp|dt|cat|sph)_[a-z0-9_]+\b")
IGNORE = ("Failed to load resource", "fonts.g")   # web fonts are blocked in some sandboxes; a 404 for optional files is handled by the site

def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    h = functools.partial(Quiet, directory=ROOT)
    s = socketserver.TCPServer(("127.0.0.1", 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, s.server_address[1]

async def main():
    srv, port = serve()
    base = f"http://127.0.0.1:{port}/"
    fails = []
    async with async_playwright() as p:
        kw = {"executable_path": os.environ["CHROME"]} if os.environ.get("CHROME") else {}
        b = await p.chromium.launch(args=["--no-sandbox"], **kw)
        for lang in LANGS:
            pg = await b.new_page(viewport={"width": 1400, "height": 1000})
            errs = []
            pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
            pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" and not any(x in m.text for x in IGNORE) else None)
            for v in VIEWS:
                await pg.goto(base + f"?lang={lang}{v}")
                await pg.wait_for_timeout(2500 if not v.startswith(("#network", "#a/")) else 6000)
                text = await pg.inner_text("main")
                keys = sorted(set(m.group(0) for m in KEY.finditer(text)))
                if keys: fails.append(f"{lang} {v}: untranslated keys {keys[:5]}")
                tabs = await pg.evaluate("[...document.querySelectorAll('header nav a')].map(a=>a.getAttribute('href'))")
                if tabs != ["#humint", "#socint", "#geoint", "#eventint", "#prospectint"]: fails.append(f"{lang} {v}: nav is {tabs}, not the five tabs")
                cur = await pg.evaluate("[...document.querySelectorAll('header nav a[aria-current=page]')].length")
                if cur != 1 and not v.startswith(("#coverage", "#method")): fails.append(f"{lang} {v}: {cur} tabs marked current")
                d = await pg.evaluate("document.documentElement.dir")
                if d != ("rtl" if lang in ("he", "ar") else "ltr"): fails.append(f"{lang} {v}: dir={d}")
                if v.startswith("#events"):
                    rows = await pg.evaluate("document.querySelectorAll('#ev-t tbody tr').length")
                    if rows < 20: fails.append(f"{lang} {v}: only {rows} pages listed")
                    if v.endswith("/bbc") and not await pg.evaluate("!!document.querySelector('#ev-t a[href=\"#profile/Q9531\"]')"):
                        fails.append(f"{lang} {v}: BBC does not link to its actor page")
                if v.startswith("#network"):
                    n = await pg.evaluate("document.querySelectorAll('#kg-c .kn').length")
                    if n < 10: fails.append(f"{lang} network: only {n} actors drawn")
                    await pg.evaluate("document.querySelector('#nt-i [data-kge]').click()")
                    await pg.wait_for_timeout(600)
                    if await pg.evaluate("!document.querySelector('#nt-i .kgrec')"): fails.append(f"{lang} network: evidence panel did not open")
                    for tab in ("struct", "time"):
                        await pg.click(f"[data-tab={tab}]"); await pg.wait_for_timeout(800)
                        t2 = await pg.inner_text("#nt-i")
                        if KEY.search(t2): fails.append(f"{lang} network {tab}: untranslated key")
                    # the toolbar above the drawing must change the view (it once did nothing)
                    await pg.click("[data-dstep='1']"); await pg.wait_for_timeout(2500)
                    if await pg.evaluate("document.querySelector('#kg-depth').value") != "2": fails.append(f"{lang} network: depth + did nothing")
                    n2 = await pg.evaluate("document.querySelectorAll('#kg-c .kn').length")
                    if n2 <= n: fails.append(f"{lang} network: second degree added no actors ({n} -> {n2})")
                    await pg.click("[data-dstep='-1']"); await pg.wait_for_timeout(1500)
                    if await pg.evaluate("!document.querySelector('#kg-dir details')"): fails.append(f"{lang} network: no list of actors on the drawing")
                    await pg.click("[data-pre^=votes]"); await pg.wait_for_timeout(2500)
                    n = await pg.evaluate("document.querySelectorAll('#kg-c .kn').length")
                    if n < 100: fails.append(f"{lang} voting communities: {n} MKs drawn")
                    for lv in ("party", "country", "person"):
                        await pg.select_option("#nt-lv", lv); await pg.wait_for_timeout(2500)
                    if await pg.evaluate("document.querySelectorAll('#kg-c .kn').length") < 10: fails.append(f"{lang} network: level switch broke the graph")
                if v.startswith("#a/"):
                    n = await pg.evaluate("document.querySelectorAll('#a-net .kn').length")
                    if n < 10: fails.append(f"{lang} profile: only {n} actors in the ego network")
                    if not await pg.evaluate("(()=>{const e=document.querySelector('#a-net .kh');if(e)e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));return !!e})()"):
                        fails.append(f"{lang} {v}: no centre node (#a-net .kh) in the ego network")
                    if v.startswith("#a/IL%3Amk"):
                        await pg.evaluate("document.querySelectorAll('#a-body details.asec').forEach(d=>d.open=true)")
                        await pg.wait_for_timeout(500)
                        if await pg.evaluate("document.querySelectorAll('svg.ax').length") < 1: fails.append(f"{lang} profile: no issue spectrum drawn")
                        if not await pg.evaluate("(()=>{const e=document.querySelector('circle.itdot');if(e)e.dispatchEvent(new MouseEvent('click',{bubbles:true}));return !!e})()"):
                            fails.append(f"{lang} {v}: no issue dot (circle.itdot) to click")
                        await pg.wait_for_timeout(800)
                        if await pg.evaluate("!document.querySelector('#drawer') || document.querySelector('#drawer').hidden"): fails.append(f"{lang} profile: evidence drawer did not open")
                        t3 = await pg.inner_text("#drawer")
                        if KEY.search(t3): fails.append(f"{lang} drawer: untranslated key")
                        await pg.keyboard.press("Escape")
                if v.startswith("#hop/"):
                    # every kind of click target opens its evidence: a direct relation, a path step, a drawn node, a list node
                    await pg.wait_for_timeout(2500)
                    for sel, want in (("[data-d]", "outlet"), ("[data-p]", "upport"), (".px-pg [data-node]", "relations in this graph"),
                                      ("[data-se]", "upport"), (".px-chain [data-node]", "relations in this graph")):
                        if not await pg.query_selector(sel): fails.append(f"{lang} hop: nothing to click for {sel}"); continue
                        await pg.evaluate(f"document.querySelector({sel!r}).dispatchEvent(new MouseEvent('click',{{bubbles:true}}))")
                        await pg.wait_for_timeout(400)
                        if want not in await pg.inner_text("#hp-ev"): fails.append(f"{lang} hop: {sel} did not open its evidence")
                if v.startswith("#/person/") and "#a/" not in pg.url: fails.append(f"{lang} old address {v} did not open the profile")
            for e in errs: fails.append(f"{lang}: {e}")
            await pg.close()
            # phone width: the new panels must not push the page sideways
            ph = await b.new_page(viewport={"width": 390, "height": 800})
            for v in ("#network/IL%3Amk%3A965", "#a/IL%3Amk%3A965", "#pol/people", "#poll/groups"):
                await ph.goto(base + f"?lang={lang}{v}"); await ph.wait_for_timeout(5000)
                sw = await ph.evaluate("document.documentElement.scrollWidth")
                if sw > 391: fails.append(f"{lang} {v} (390px): page is {sw}px wide")
                wide = await ph.evaluate("[...document.querySelectorAll('#kg-ws, #kg-ws *, #a-net, #a-net *, #kg-top')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right>window.innerWidth+1||r.left<-1)}).map(e=>e.id||e.className).slice(0,3)")
                if wide: fails.append(f"{lang} {v} (390px): overflows {wide}")
            await ph.close()
        await b.close()
    srv.shutdown()
    print("\n".join(fails) if fails else f"ok: {len(LANGS)} languages x {len(VIEWS)} views, network, profile and phone checks passed")
    if os.environ.get("GITHUB_ACTIONS"):          # annotations are readable without signing in to GitHub; logs are not
        for f in fails[:40]:
            print("::error title=site check::" + f.replace("%", "%25").replace("\r", "").replace("\n", " "))
    sys.exit(1 if fails else 0)

try:
    asyncio.run(main())
except Exception as e:                            # a crash (e.g. a timeout) must say where, in the annotations too
    if os.environ.get("GITHUB_ACTIONS"):
        print("::error title=site check crashed::" + repr(e)[:900].replace("\n", " "))
    raise
