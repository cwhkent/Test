# Sift — visual text pipelines

Reshape messy text by **stacking small transform blocks** and watching the result
change after every step. Paste a blob, chain operations like *extract → lowercase →
dedupe → sort → wrap*, and copy the clean output. No terminal, no `sed`/`awk`/`jq`
incantations, no server — everything runs locally in your browser.

The twist: the transform logic lives in one dependency-free engine that runs
identically in **three places** — the visual web app, Node, and a CLI. So a recipe
you build by hand becomes a portable, deterministic little program that a script or
another AI can run headlessly on new input.

![Sift screenshot](screenshot.png)

---

## Why it exists

Everyone constantly needs to reshape text:

- Pull every email / ID / URL out of a pasted blob and turn it into a `SQL IN (...)` list
- Clean a rough list: trim, drop blanks, dedupe, sort, number it
- Reorder CSV columns or render each row through a template (`- **{0}** — {1}`)
- Extract numbers and compute a running total
- Base64 / URL encode, pretty-print JSON, slugify titles

The usual options are hand-editing (slow, error-prone) or one-off shell one-liners
(opaque, hard to iterate, terminal-only). Sift makes the transformation **visible and
composable**: you see the output after *each* block, so building the right pipeline is
a matter of stacking and tweaking, not guessing.

## What makes it different

- **Live per-step preview.** Each block shows exactly what the text looks like after it
  runs, so you debug the pipeline as you build it.
- **One engine, three surfaces.** The same `sift-engine.js` powers the UI, the CLI, and
  any Node program. A recipe is just JSON.
- **Shareable & portable.** Every recipe serializes into the URL (click **Copy link**)
  and exports to a `.json` file you can commit, share, or feed to automation.
- **Deterministic.** Same recipe + same input → same output, always (even *shuffle* is
  seeded). Great for reproducible data cleaning and for AI/agent use.
- **Zero dependencies, offline, private.** No build step, no network calls, no tracking.
  Your text never leaves the machine.

---

## Use it — the web app

**Easiest — double-click `sift-standalone.html`.** It's one self-contained file
(the engine is inlined), so it works with no server, no terminal, and no other
files next to it. Just open it in any browser. This is the option to use if a
`localhost` URL gives you "site can't be reached" — that error means a server
isn't running, and this file doesn't need one.

**Option A — open `index.html` directly.** Same thing, but this file loads
`sift-engine.js` from the same folder, so keep them together:

```bash
# from this folder
open index.html            # macOS
xdg-open index.html        # Linux
start index.html           # Windows
```

**Option B — run it locally as a server** (handy for reaching it at a stable
`localhost` URL, bookmarking it, or opening it from another device on your
network). Needs only Node — no dependencies to install:

```bash
node serve.js              # serves http://localhost:5173
node serve.js --open       # …and opens your browser
node serve.js 8080         # pick a different port
npm start                  # same as: node serve.js
```

Then open the printed URL (default <http://localhost:5173>). Stop with `Ctrl+C`.
To use it from your phone or another computer on the same Wi-Fi, visit
`http://<your-computer-ip>:5173` instead of `localhost`.

> **"This site can't be reached"?** That's the browser saying nothing is
> serving that URL. The server runs only while `node serve.js` is open in a
> terminal — if you closed it, the command errored, or Node isn't installed,
> the URL won't load. Just use `sift-standalone.html` instead (no server needed),
> or re-run `node serve.js` and keep that terminal open.

Either way, once it's open:

1. Paste text into **Input** (or click **Sample**).
2. Pick an operation and press **+ Add step**. Repeat to build a pipeline.
3. Tweak each block's parameters — the **Output** and every step's preview update live.
4. Reorder (↑/↓), disable (●/○), or remove (✕) any step.
5. **Copy** the output, **Copy link** to share the recipe, or **Export** it to JSON.
6. Load a ready-made pipeline from the **Examples…** menu.

## Use it — the CLI

Run any recipe against text, straight from a shell pipeline:

```bash
# recipe + input file
node sift.js recipes/emails-to-sql.json contacts.txt

# read input from a pipe (stdin)
cat contacts.txt | node sift.js recipes/emails-to-sql.json

# see the output after every step (goes to stderr)
node sift.js --trace recipes/tidy-list.json messy.txt

# list every available operation and its parameters
node sift.js --list
```

Output goes to stdout and errors to stderr, so Sift drops into normal shell pipelines.
Exit code is `0` on success, `1` if a step errored.

Try it right now:

```bash
printf 'Bob@Example.com, alice@ex.com; BOB@example.com, dan@z.io' \
  | node sift.js recipes/emails-to-sql.json
# -> ('alice@ex.com', 'bob@example.com', 'dan@z.io')
```

## Use it — from your own code (or an AI agent)

```js
const Sift = require('./sift-engine.js');

const recipe = {
  name: 'ids to array',
  steps: [
    { op: 'extract', pattern: 'user_\\w+' },
    { op: 'dedupe' },
    { op: 'wrap_list', quote: '"double"', open: '[', close: ']' }
  ]
};

const { output, trace, error } = Sift.run(recipe, someMessyText);
// `output` is the final text; `trace` is the per-step input/output; `error` is null or a message.
```

`Sift.run()` never throws — a bad step reports its error in `trace[i].error` and in the
top-level `error`, and the pipeline continues with the last good text. That makes it safe
to run untrusted or generated recipes.

---

## Recipe format

A recipe is plain JSON:

```json
{
  "name": "Messy text → clean SQL email list",
  "steps": [
    { "op": "extract", "pattern": "[\\w.+-]+@[\\w.-]+\\.[a-zA-Z]{2,}" },
    { "op": "lower" },
    { "op": "dedupe" },
    { "op": "sort" },
    { "op": "wrap_list", "quote": "'single'", "sep": ", ", "open": "(", "close": ")" }
  ]
}
```

Each step is `{ "op": "<name>", ...params }`. Add `"disabled": true` to skip a step
without deleting it. Omitted params fall back to sensible defaults. See
[`recipes/`](recipes) for ready-to-run examples.

## Operations

Run `node sift.js --list` for the authoritative list with parameters. Summary:

| Group | Ops |
|-------|-----|
| **Clean** | `trim`, `collapse_spaces`, `remove_empty` |
| **Case** | `lower`, `upper`, `title_case`, `slugify` |
| **Match** | `replace` (literal or regex), `filter` (keep/drop), `extract` (regex + capture group) |
| **Lines** | `dedupe`, `tally` (count occurrences), `sort` (alpha/numeric), `reverse_lines`, `shuffle` (seeded), `number`, `head`, `tail` |
| **Wrap** | `affix` (prefix/suffix) |
| **Table** | `columns` (select/reorder), `template` (per-row rendering), `math` (per-line arithmetic / running sum) |
| **Structure** | `split`, `join`, `wrap_list` (SQL/JSON/array lists) |
| **Encode** | `encode` (base64 / URL), `json_format` (pretty / minify) |

## Files

```
sift-standalone.html  Single self-contained web app — double-click, no server
index.html        The visual web app (loads sift-engine.js from the same folder)
build-standalone.js   Rebuilds sift-standalone.html after editing the engine/UI
sift-engine.js    The transform engine — runs in browser, Node, and the CLI
sift.js           CLI wrapper around the engine
serve.js          Zero-dependency local server (node serve.js / npm start)
test.js           Test suite (37 assertions, no framework)
recipes/          Example recipes you can run or import
```

## Develop / verify

```bash
node test.js       # runs the engine test suite
```

No dependencies are required to use Sift. (`playwright-core` is only pulled in ad hoc
for the optional browser smoke test and is git-ignored.)

## License

MIT — do whatever you like.
