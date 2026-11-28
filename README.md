# Pikkujoulu-Rashomon

**Eight conflicting stories, one missing scarf, and a graph database that runs in your browser tab.**

Live demo: **https://panualaluusua.fi/relate-pikkujoulu-rashomon/** (English; [Finnish](https://panualaluusua.fi/relate-pikkujoulu-rashomon/?lang=fi))

It's Sunday morning after the Finnish pre-Christmas office party (*pikkujoulut*) at a made-up company, Fiktio Ltd.
Nobody remembers Friday night the same way. The CEO's red scarf is missing, three people swear they went home early,
the fire brigade visited the office sauna at 01:52, and someone promised the whole company a pay rise on Slack at 3 a.m.
in the sales director's name.

The page loads every receipt, photo, door-access log and chat message into [Relate](https://github.com/relatedb/relate),
compiled to WebAssembly and running in the tab, and then reconstructs the night **one relationship at a time**.
All people, places and events are fictional.

![The graph after solving "Who posted in Make's name?"](docs/screenshot.jpg)

## Why it is useful

The party is a light wrapper around a real, recurring problem: **reconciling conflicting accounts against evidence.**
Each question in the demo is a pattern that shows up in serious work:

| Demo question | Graph pattern | Where the same pattern shows up |
|---|---|---|
| Where is the CEO's scarf? | Time-ordered `HANDED` chain, each hop backed by evidence | Chain of custody, asset tracking, supply-chain provenance |
| Who is lying about going home? | A claim contradicted by evidence with a later timestamp | Audits, expense review, insurance claims, compliance checks |
| Why did the fire brigade come? | Timeline around an event from people's evidence trail | Incident postmortems, security investigations |
| Whose after-party idea was it? | Root-cause walk up `REPLY_TO` / `INSPIRED_BY` | Decision lineage, "why do we do this?" in long threads |
| Who posted in Make's name? | Message → device → container → who held it at that time | Account misuse, device forensics |
| How would an AI agent use this? | `get_schema` + `read_cypher` over the same graph | Agent memory that cites its sources instead of guessing |

Because Relate is embedded, all of this runs **locally, with zero network requests after the page loads**
(the page counts them and shows the number). That fits data that must not leave the machine:
HR matters, internal audit, public-sector records.

## What you can do on the page

1. **Load the party.** Eleven Cypher statements run against `new RelateDb()` (`:memory:`). The graph is then drawn by
   querying nodes and relationships *back out of the database*, not from a JavaScript array.
2. **Pick a question and press "Remember harder!"** Every press runs one small single-hop query, for example
   `MATCH (cur)-[h:HANDED {item: 'scarf'}]->(next) …`. A glowing cursor travels along the relationship Relate just
   walked, the caption shows the matched pattern, row count and time, and the trail on the left grows one memory at a time.
3. **"Let Relate solve it in one query"** runs the equivalent multi-hop query (variable-length paths, temporal
   predicates, pattern comprehension) and lights up the whole answer.
4. **"How would an AI agent use this?"** plays a scripted agent that calls `get_schema` and `read_cypher` on the same
   graph and writes a memo for HR in which every point comes from a query result.
5. **Engine room** (the strip under the graph): every statement with its parameters, parse/plan/execute timings,
   plan-cache status, write stats, an optional `PROFILE` operator tree, WASM memory, the Relate version from
   `dbms.components()`, and a box for your own Cypher. One preset adds a new clue and changes an answer.

## Setup for judges

**No install, no account, no API key.** Open the live demo in a recent Chrome, Edge, Firefox or Safari and press
**🎄 Load Fiktio Ltd's office party**.

To run it locally, serve the repository root with any static file server (WASM needs `http://`, not `file://`):

```bash
git clone https://github.com/panualaluusua/relate-pikkujoulu-rashomon.git
cd relate-pikkujoulu-rashomon
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000/    (add ?lang=fi for Finnish)
```

There is no build step. All dependencies are vendored in [`vendor/`](vendor/).

### The saved graph

[`graph/`](graph/) holds the party graph in two forms, in English and Finnish:

- `pikkujoulut.en.cypher`: the exact statements the page runs, with parameters inlined. Run them in order in any Relate.
- `pikkujoulut.en.json`: every node and relationship with its properties, read back from Relate.

Regenerate and verify them with Node 20+ (no `npm install`; it uses the vendored WASM):

```bash
node tools/export-graph.mjs
# en: 54 nodes, 86 relationships, all 5 questions answered
```

The script loads the graph into Relate, checks that all five multi-hop questions return an answer, and writes the files.

## How it uses Relate

**Mode: in memory.** The page creates `new RelateDb()` with `:memory:` storage inside the browser via `@relate/relate-wasm`,
and loads the party on every visit by running the Cypher statements in `data.js` (the same statements are saved in
[`graph/pikkujoulut.en.cypher`](graph/pikkujoulut.en.cypher)).

**Why:** everything stays on the user's machine with zero network requests and no server to run, which fits data that must
not leave the device. The saved store in [`graph/`](graph/) (Cypher script + JSON dump) is what judges can inspect or reload
into any Relate.

## Relate capabilities used

- **`@relate/relate-wasm` 1.4.0** in the browser: `init()`, `new RelateDb()` with `:memory:` storage, `db.execute(cypher, params)`.
- **Cypher**: `UNWIND $rows … CREATE`, `MATCH`/`OPTIONAL MATCH`, variable-length paths (`[:HANDED*1..8]`, `[:REPLY_TO|INSPIRED_BY*1..10]`),
  list predicates (`all(…)`), pattern comprehension, `CALL (…) { … }` subqueries, `collect`, `ORDER BY … LIMIT`.
- **Temporal types**: `datetime()` and `duration('PT30M')` arithmetic for contradiction checks and timelines.
- **Result envelope**: `elapsed_ms`, `parse_ms`, `plan_ms`, `execute_ms`, `plan_cache`, write `stats`, typed columns.
- **`PROFILE`** operator trees (rows, db hits, time per operator).
- **Procedures**: `dbms.components()`, `db.labels()`, `db.relationshipTypes()`.

## Third-party tools

- [graphology](https://graphology.github.io/) 0.26.0 and graphology-layout-forceatlas2 0.10.1 (MIT): graph structure and force layout.
  Rendering is a small hand-written SVG layer in `app.js`.
- [esbuild](https://esbuild.github.io/) 0.24.2 to bundle those two into `vendor/graph.js`.
- Hosting: GitHub Pages.

No LLM or other paid service is used at runtime. The agent demo is scripted: its tool calls are real queries, its wording is pre-written.

## AI tools used

This project was built with substantial help from **Claude Code** (Anthropic, Claude Opus models): code, fictional data,
copy in both languages and this README were written in collaboration with it, then reviewed and directed by the author.
The idea, story, feedback rounds and final decisions are the author's.

## Repository layout

```
index.html, style.css     the page
app.js                    rendering, tasks, engine room, scripted agent
data.js                   the fictional party as Cypher statements (bilingual)
graph/                    saved graph: Cypher script + JSON dump (en, fi)
tools/export-graph.mjs    regenerates and verifies graph/
vendor/                   relate-wasm 1.4.0 and the graphology bundle
docs/video-script.md      script for the 2-minute demo video
```

## Licence

MIT, see [LICENSE](LICENSE). Relate (`vendor/relate/`) is Apache-2.0. The Relate name belongs to its owners; this project
does not use or modify the Relate logo or mascot.
