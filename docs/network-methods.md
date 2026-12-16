# Network: methods and definitions

How the Network workspace (`#network`) and the ego network on actor pages (`#a/…`) turn `data/network.json`,
`data/evidence.json` and `data/sources.json` into a graph. All of it runs in the browser from `js/kg.js`, with no
server and no third-party library. Tests: `node --test tests/kg.test.js` and `python3 tests/ui_check.py`.

## What a node and a tie are

- **Actor (node):** one record of `network.json` `nodes`, identified by its original `id` (`IL:mk:…`, `IL:party:…`,
  `IL:ev:…`, `C:…`). Records are never merged, including records with identical names. A repeated id keeps the
  first record and is counted.
- **Record:** one entry of `network.json` `edges`.
- **Relationship (drawn tie):** all records between the same two actors *of the same relationship type*. Different
  types between the same pair stay separate lines. The direction of every news record (who did what to whom) is
  kept on the record and shown in the evidence panel.
- Dropped and counted, never repaired: self-loops, records naming an actor that does not exist, records whose kind
  cannot be typed, exact duplicates (same ends, kind, term, predicate and claims) and malformed entries.

## Relationship taxonomy

Three layers that never mix. A record's type comes only from its own `kind` and, for news, its predicate `p`.

| Layer | Type | From |
|---|---|---|
| Institutional | Member of faction | `member` (Knesset record) |
| Legislative | MKs who vote alike | `votes_like` (computed from roll-call votes) |
| Legislative | Factions voting together | `agrees` with share ≥ 0.5 |
| Legislative | Factions voting apart | `agrees` with share < 0.5 |
| Publicly reported | Meeting or visit | met_with, visited |
| Publicly reported | Support or cooperation | supports, allied_with, funds, provided, praised, signed, voted_for |
| Publicly reported | Opposition, conflict or enforcement | opposes, criticized, accused, attacked, blocked, rejected, protested, sanctioned, arrested, investigated, denied, voted_against, dismissed |
| Publicly reported | Position or affiliation | holds_position, member_of, leads, employed_by, founded, appointed, elected, resigned |
| Publicly reported | Statement or decision | said, announced, urged, proposed, decided, ordered, approved, filed, warned, expressed_concern |
| Publicly reported | Role in an event | participant, organizer, speaker, target, affected |
| Publicly reported | Other reported link | other, reported, and any predicate not listed |
| Publicly reported | Mentioned together | a future `comention` kind; **no such records exist** in the data today |

A news claim that someone "holds a position" or is a "member of" something stays in the *reported* layer. It never
becomes an institutional fact.

## Evidence classes

1. **Officially recorded** — `member` records from the Knesset's OData.
2. **Computed from official records** (1b) — `votes_like`, `agrees`.
3. **Primary document, human-verified** — a news claim from an official publisher with a verification flag.
4. **Credible secondary source, human-verified** — any other news claim with a verification flag.
5. **Extracted automatically, awaiting human verification** — every news claim today.
6. **Mentioned together** — co-mentions; never evidence of a relationship.

No claim in `evidence.json` carries a verification flag, so classes 2 and 3 are empty and no confidence score is
shown. If a claim gains `"v": true`, it moves to class 2 or 3 by its source type without code changes.

**Source type** of a claim comes from its outlet's `kind` in `sources.json`: *primary* (government, parliament,
judiciary, military, regulators, local government, statistics, parties…), *news media*, *civil society and research*
(NGOs, think tanks, academia, international bodies, media watchdogs), *reference* (datasets, archives), or
*not catalogued* (the outlet id is not in `sources.json`; 14 of 119 outlets at the time of writing).

## What thickness, size and colour mean

- **Line style:** solid = Knesset record; dashed = automatically extracted from news.
- **Thickness:** membership has one fixed width. MKs voting alike and factions voting together: the share of shared
  votes cast the same way, from 0.5 (thin) to 1 (thick). Factions voting apart: the share cast differently. News: the
  number of supporting claims that pass the filters, on a log scale. That number is volume of reporting, **not**
  strength of a relationship.
- **Node size:** number of other actors tied to it in the view (degree in the view).
- **Colour:** the community found in the view (below), or, by choice, the actor type.
- **Shape:** circle person, square party, diamond organisation, wide rectangle country, triangle event, ring place,
  ringed circle group.

When "All terms" is selected, a legislative tie that exists in several terms is drawn with its most recent term's
value; the evidence panel lists every term.

`votes_like` in the file lists only each MK's nearest voting neighbours (6–19 per MK per term), and ~90% have an
agreement share of at least 0.99. A missing pair is therefore not evidence of dissimilar voting.

## Views

- **Around one actor (ego network):** the actor, its direct ties that pass the filters, and every tie among those
  actors. Direct ties are ranked official → computed → reported, then by evidence, and the top 90 are shown (40 on
  a profile, 120 enlarged). **Second degree:** actors tied to the shown direct neighbours, ranked by how many shown
  neighbours connect to them, then by evidence; the top 120 are shown (50 on a profile). The caption always states
  how many were shown out of how many exist.
- **Depth 3 and 4** (the old app's connection depth): each further degree adds the actors tied to the ones shown at
  the degree before, ranked the same way (how many shown actors connect to them, then evidence), at most 120 per
  degree. **Maximum actors** caps the drawing (2–350; empty = the caps above). **Ties per actor** follows at most
  that many ties from each actor to actors not yet shown, strongest first (1–50; empty = all).
- **Shift-click an actor** adds its neighbours (at most the ties-per-actor setting, else 12) to the drawing around
  one actor; the added actors are cleared when the focus changes.
- **Destination ("find a connection to…"):** every shortest chain of ties that pass the filters from the focus to
  the chosen actor, up to 6 ties long and at most 80 actors (or the maximum actors setting). Found by breadth-first
  search over the filtered ties; ties are not weighted, so "shortest" means fewest ties, not strongest.
- **Actors on the drawing:** a list of every actor drawn, linked to its profile when it has one.
- **Whole filtered network:** every tie that passes the filters. Above 700 actors it is not drawn; the page asks for
  narrower filters.
- **Parties and organisations level:** each actor's records are drawn on the party or organisation named in its
  record (`g`, one per actor, the latest), as before this change. Evidence lists the individual records.
- **Countries level:** the existing world map, unchanged.

## Layout

Fruchterman–Reingold force layout with a fixed cooling schedule and 260 iterations. Start positions come from an
FNV-1a hash of each id, grouped into sectors by community, so the same data always gives the same picture (no
random numbers). The focus actor is pinned at the centre. When filters change, actors already on screen start from
where they were. Above 400 actors, repulsion is computed only between neighbouring grid cells.

## Structural measures

Computed on the view on screen, treating ties as undirected and unweighted (parallel types between one pair count
once), except community detection on faction agreement, which weights by the agreement share. **These are positions
in this network, not power, influence or control.** Around one actor that actor is central by construction.

- **Degree:** number of other actors directly tied.
- **Betweenness:** Brandes (2001); share of shortest paths between other pairs that pass through the actor,
  normalised by (n−1)(n−2)/2. Skipped above 1,500 actors.
- **Harmonic closeness:** mean of 1/distance to every other actor, unreachable = 0, so it is defined on
  disconnected graphs. Skipped above 1,500 actors.
- **Density:** 2m / (n(n−1)).
- **Connected components, isolated actors.**
- **Communities:** Louvain modularity optimisation (Blondel et al. 2008), deterministic node order; modularity Q is
  reported. Communities are numbered by size.
- **Bridge actors:** actors with ties into at least one community other than their own and more than one tie,
  ranked by betweenness. The second number is the participation coefficient (Guimerà & Amaral 2005):
  1 − Σ_c (k_ic / k_i)².
- **Cross-faction share (per term):** of the listed vote-alike pairs, the share whose `same_party` flag is false.

## Time

- **Knesset terms** (20, 22–26 in the data) are snapshots. A term's dates are the earliest first sitting day and
  latest last sitting day recorded on any MK's term.
- **Term comparison** for an MK: recorded faction in each term, and the voting neighbours listed in each term's file.
  "Listed only in term X" means listed there and not in the other term's file — never "stopped voting alike".
- **Faction agreement** for a faction: `agrees` values within its term.
- **News activity:** dated claims per month on the ties shown, counted once each; undated claims are counted apart.
  Only ISO dates (`YYYY-MM-DD`) count; other strings in the date field are treated as undated, never guessed.
- A tie that stops appearing in the news is not marked as ended.

## Not implemented because the data does not support it

- Committee participation, offices held, government roles as official ties (no such records).
- Human-verification status, confidence scores, article titles (not in `evidence.json`).
- "Votes differently" between individual MKs (only nearest neighbours are listed).
- Co-mention ties (none extracted).
- Party alignment *across* terms (factions get new ids each term; matching them by name would merge actors).
- Snapshots of news ties before the earliest claims, and any claim that a relationship ended.
- The old app's "show former ties", "include unreviewed", evidence-status minimum, node size by offices held and
  photos (no end dates on news ties, no review status or confidence on public records, no offices or photos on
  network nodes); the evidence minimum here counts independent claims instead.
