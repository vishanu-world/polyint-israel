# POLYINT site status

Last updated: 2026-12-17 · Live: https://vishanu-world.github.io/polyint-israel/ · Branch `main` (deploys on push)

This file tracks the public website only. The research engine that produces the data is private and is not
described here.

## Views

| View | Address | State | What it shows |
| --- | --- | --- | --- |
| World command centre | `#world` (landing) | Production | World map (trade volume, conflict deaths, recorded actors), country panel, latest Knesset laws, largest trade flows, highest conflict tolls |
| Israel | `#overview`, `#pol`, `#poll`, `#forecasts`, `#news` | Production | Parliament, parties, every MK and vote, scored forecasts, news sources and sourced claims |
| GEO INT | `#geo` | Production | Trade by technology group, integration indices, bilateral and bloc views (CEO-owned GEOINT outputs, read as published) |
| Network | `#network`, `#a/…` | Production | Actors and ties by evidence class; actor profiles |
| **Intelligence: multi-hop explorer** | `#hop/<from>/<to>` | Production | Direct relations and indirect paths (1–5 steps) across news relations and trade flows; every node and step opens its evidence; path support = product of step supports; filters by relation, outlets, publication year |
| **Research** | `#research/<question>` | Experimental | Entities recognised in a question, matching claims with citations and publication dates, paths between entities, contradictions, and abstention when evidence is thin. No generated text |
| Coverage | `#coverage` | Production | Every dataset with kind, coverage, last update, freshness, validation, and what is missing |
| Sanctions | `#sanctions` | Production | Official sanctions and export-control listings from the UN, US (OFAC; Commerce and State), UK, Canada and Switzerland: search names, aliases and references; filter by authority, type and regime; each authority's own narrative; cross-references where an authority's record states the UN reference |
| Institutions | `#inst` | Production | World Bank, IMF, OECD and UN statistics in separate tabs (headline indicators per economy, with the publisher's status and IMF revisions between editions), and a Compare tab classifying every gap between two publishers for nine quantities by stated rules; Method tab with outcomes, rules and known limits |
| Actors worldwide | `#actors` | Production | People in public roles, organisations, parties, offices, international organisations, states, elections, conflicts and treaties by country, from Wikidata and ROR (cleaned by stated class rules, joined to GLEIF and ROR only by exact identifiers); filter, types, links to each register's record |

Intelligence answers "how are these connected, and on what record"; Research answers "what does the record say
about this question, and how sure can we be". They share the published data, not their logic.

## Data on the site

| File | Content | Source and licence | Refreshed |
| --- | --- | --- | --- |
| `data/knesset.json` | Bills, plenum votes, MK votes, factions | Knesset OData (official) | Daily |
| `data/network.json`, `data/actors/` | Actors and ties | Knesset records, Wikidata (CC0), news claims | Daily |
| `data/evidence.json` | 10,364 news claims from 716 documents, 119 outlets, 4 languages; 9,533 with a publication date; document hash and offsets | Extracted from news and checked against the exact source sentence; partly human-checked. Claims are reports, not facts | With each published graph build |
| `data/geoint/` | Trade (BACI 1995–2024), conflict (UCDP GED 1989–2025), World Bank indicators, country pairs | CEPII (Etalab 2.0), UCDP (CC BY 4.0), World Bank (CC BY 4.0) | Per GEOINT build |
| `data/intel.json` | Country summaries, 2,240 calculated trade edges, news-entity ↔ country identities (exact name only), coverage counts | Computed from the files above | Daily |
| `data/sanctions/` | 48,701 listings (UN 1,008 · US OFAC SDN 19,618 · US OFAC non-SDN 489 · US Commerce/State 6,218 · UK 6,479 · Canada 5,830 · Switzerland 9,059), aliases, regimes, listing dates, the authorities' narratives; no identity documents, addresses, full birth dates or contact details; no name-based links to other actors | UN Security Council, US Treasury OFAC (US public domain), UK FCDO (OGL v3.0), US Consolidated Screening List (US public domain), Global Affairs Canada, Swiss SECO; EU list not yet available (publisher service down) | Daily, 06:15 Israel time; a day's update is held back if any authority's count falls by more than a fifth |
| `data/institutions/` | 238 economies: World Bank WDI (32 headline indicators), IMF WEO (11), OECD Economic Outlook (8, 51 economies), UN World Population Prospects (4); 99,924 pairwise comparisons with outcome, gap, confidence and reason | World Bank (CC BY 4.0), IMF, OECD (CC BY 4.0), UN DESA (CC BY 3.0 IGO) | With each new edition |
| `data/actors/` | 1,861,398 actors listed (of 5,088,963 in the index), one file per country and kind; 3,128,874 GLEIF legal entities counted per country, not listed; no birth dates, addresses or family details | Wikidata, GLEIF, ROR (all CC0) | With each Wikidata dump and GLEIF refresh |

Kinds are never mixed: **observed** (official records, statistics), **extracted** (news claims), **calculated**
(shares, ranks, path support).

## Quality

* CI (`.github/workflows/site-checks.yml`) on every push: `tests/kg.test.js` and `tests/ui_check.py` (every view
  in en/he/ru/ar, no script errors, no untranslated keys, right-to-left, phone width; clicks every kind of
  evidence target in the multi-hop explorer). Last green: commit 956b96a.
* Nothing reaches `main` before CI passes on the `global-views` branch.

## Known limitations

* New views (World, Investigate, Research, Coverage) are in English; other languages fall back to English.
* 831 news claims have no publication date; they drop out when news is filtered by year.
* Research uses keyword retrieval plus exact-name entity matching; reworded questions can miss evidence.
* News sources are concentrated in Israel and the region.
* A path between two entities shows that records connect them; it never shows cause, control or dependency.

## Deployment and rollback

* Deploy: commit on `global-views` → CI green → fast-forward `main` → GitHub Pages rebuilds.
* Roll back a change: `git revert <commit>` on `main`. Full restore point: branch `baseline-2026-12-16`.

## Next

1. Global actors and organisations for every country (in preparation; not yet on the site).
2. Cross-institution consistency of economic figures (experimental; not yet on the site).
3. Translations of the new views.
