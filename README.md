# POLYINT Israel

Evidence-based political intelligence on Israel, from the Knesset's official records: parties and
every MK (POL INT), cohorts and who votes with whom (POLL INT), scored forecasts for bills and MK
votes, and the news sources and sourced claims behind them (NEWS INT).

This repository is the static website: `index.html` and the data it reads in `data/`.
`data/knesset.json` is rebuilt every morning on the HUJI cluster by Polina, the research engine
(`polina/scripts/daily_update.sbatch` in the PolyInt repository), and pushed here; the host redeploys
on every push. Do not edit `data/knesset.json` by hand.

## Hosting

GitHub Pages: Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`.
The site is then at `https://vishanu-world.github.io/polyint-israel/`.

Locally: `python3 -m http.server` in this folder, then open http://localhost:8000
(opening `index.html` straight from disk cannot load the data).
