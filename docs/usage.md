English | [Português](usage.pt-BR.md)

# Using Open BoxSpec

This guide keeps the drawing, command, and export details that used to live in the README. Field-by-field format rules are in the [format guide](guia-do-formato.md) (Portuguese). Experiment drawings are in the [experiment diagram guide](guides/experiment-diagram.md).

People who design a system often describe the drawing several times: once for each project, and again to test the integration between them. In Open BoxSpec you record each decision once, in the drawing, and generate those texts from it.

## What the agent receives

This is an excerpt of the text generated for the `orders-api` in the README image:

```markdown
# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Project: Loja | Kind: api | Stack: FastAPI | Repo: orders-api

## Build
### POST /orders
- Protocol: HTTP
- Input:
  - sku (string, required)
  - quantity (integer, required): mínimo 1
  - coupon (string, optional)
- Output: order_id (string, required)
- Logic:
  1. consulta o estoque do sku
  2. tem estoque?
     - sim:
       1. calcula o total, com o cupom, e grava o pedido
     - não:
       1. responde 409

## Open decisions
- orders-api GET /orders/{order_id}: error responses not defined
```

What is still undecided appears under `Open decisions`, so the agent asks only about that. See the [full export of the example](../examples/orders/export).

| File | For whom |
|---|---|
| `systems/<system>.md` | The agent that will build or change that system |
| `integration.md` | Whoever will test the integration, with the cases to check |
| `overview.md` | Whoever needs the overview |

`--format agent-compact` writes a single `export/agent-compact.md` for one agent. Generate it with `node dist/cli/main.js export <file> --format agent-compact`.

An experiment drawing (`diagramKind: "experiment"`) writes `to-doc.md` and `experiment-pipeline.md`.

## Getting started

You need [Node.js](https://nodejs.org) 22 or newer. The project is not on npm yet, so run it from source:

```sh
git clone https://github.com/samuhs/boxspec.git
cd boxspec
npm ci
npm run build
node dist/cli/main.js open examples/orders/orders.boxspec.json
```

The browser opens with the example. If it does not, use the address shown in the terminal. `Ctrl+C` stops the server.

To start a drawing of your own, pass the path of a new file in a folder that already exists. Use one folder per drawing, because the export is written to `export/` next to the file:

```sh
node dist/cli/main.js open ../my-project/project.boxspec.json
```

## Draw

- **Drag shapes** from the palette. In both architecture and experiment drawings, **Generic** is the first group: rectangle, circle, triangle, diamond and project. An architecture drawing then lists systems, data (database, queue and table), ML / MLOps, and the items that go inside a system. An experiment drawing lists the experiment boxes after Generic. Link two boxes by dragging from a point on the edge of one to the other.
- **Widen a side panel** by dragging its inner edge: the Shapes palette on the left, or the properties panel on the right. The default width is the minimum. A panel can grow to half the screen, and the drawing keeps about 360px. The width is saved in `localStorage` and restored the next time the page opens. A double-click on the handle returns that panel to the minimum. When the handle is focused, the arrow keys change the width by 16px, or by 64px with Shift.
- **Or type**, in the field below the drawing:

  ```text
  orders-api: Python, FastAPI        creates the system
  POST /orders                       creates the endpoint on the selected system
  in: sku string*, coupon string?    sets the input: * is required, ? is optional
  step check stock                   adds a step to the logic
  -> stock-api GET /stock/{sku}      links to another box that already exists
  ```

- **Detail the logic** with rectangles, circles, triangles and diamonds linked to an endpoint.
- **Describe a table** with a name and columns. Each column has a name, and may have a type and a key (`PK`, `FK` or `none`). A table does not have to belong to a database: `owner` is optional and, when set, is the id of a data box. Optional `source` is `{ "kind": "database" | "datalake" | "warehouse" | "other", "location"? }`, for example warehouse and `bigquery: shop.analytics.events`. A plain string `source` is read as kind `other`. A table with neither `owner` nor `source` is valid; `validate` lists `owner or source not defined` as an open decision. Table is an architecture box.

  ```json
  {
    "formatVersion": 1,
    "name": "Shop tables",
    "elements": [
      {
        "id": "events",
        "type": "table",
        "name": "events",
        "columns": [
          { "name": "event_id", "type": "string", "key": "PK" },
          { "name": "order_id", "type": "string", "key": "FK" }
        ],
        "source": { "kind": "warehouse", "location": "bigquery: shop.analytics.events" }
      }
    ]
  }
  ```

  A fuller drawing is in [`examples/tables`](../examples/tables).
- **Separate projects** with frames: what is inside gets the project name in the text.
- **Choose colors and lines**. They stay on the drawing and are not sent to the agent.
- **Choose how the arrows go** in `View`, or in `Line shape` of the diagram fields: `Curved`, the default; `Elbow`, in horizontal and vertical stretches that go around the boxes; or `Straight`, from end to end, also over boxes. With many boxes, `Elbow` is the easiest to read. One arrow can have its own in `More styles`, `Line shape`. Arrows between two items of the same system always run beside them.
- **Arrange the drawing** with `View`, `Arrange`: the page puts all the boxes near what they are linked to, in about the shape of the window. It never does that by itself to what you placed, and `Undo` brings your places back.
- **Go on with another project** in `Import`: choose a `.boxspec.json` from the recent ones or from your folders. The current project is saved first, and the chosen one is edited in its own file. The `export/` folder cannot be imported, because it does not keep the drawing. The last paths are kept in `~/.boxspec/recent.json`.
- **Copy** each text with `Copy`, or write every file with `Export`.

The screen saves on its own and supports undo. If another program changes the file, such as an agent, the screen shows the change in about a second, and `Undo` takes it back too. If both change the same thing, nothing is overwritten and the screen says so. All shortcuts are in `Help`.

## Commands

| Command | What it does |
|---|---|
| `open <file>` | Opens the drawing in the browser. If the file does not exist, creates an empty one |
| `validate <file>` | Checks the file and lists the open decisions |
| `export <file>` | Writes the texts to `export/`, next to the file |
| `export <file> --format agent-compact` | Writes one `agent-compact.md` for the agent |
| `mcp` | Serves the drawings of the current folder to an agent, by the Model Context Protocol. The agent's program starts it |

Run each one with `node dist/cli/main.js`, from the repository folder.

## Use with agents

### By MCP

An agent can read a project that already exists and draw it while you watch. Register the server once, with the full path of this repository after `npm run build`. In Claude Code:

```sh
claude mcp add --scope user boxspec -- node /path/to/boxspec/dist/cli/main.js mcp
```

Then open the agent in the folder of the project and ask, for example: "Read this project and draw it in boxspec, so that I can study it".

- **Where:** the drawing goes to `boxspec/<name>.boxspec.json` in that project, and the screen opens in the browser.
- **What comes in:** systems, endpoints, databases, queues and relations, with the status `existing` and a note that says which file each one comes from. Ask for the logic of an endpoint when you want it.
- **What is not certain:** the agent is told to write it as a question, which shows in `Open decisions`. Check what matters to you against the code.
- **Together:** you can edit on the screen while the agent draws. `Undo` takes back what it did too.
- **Limits:** the agent's tools only open `.boxspec.json` files in the folder where the agent was started, and write only them and the `export/` beside them. The code is read by the agent, not by this server.
- **After:** the screen that the agent opened works while its session goes on. Later, use `open <file>`.

#### The skill

The MCP works on its own. The skill in [`.claude/skills/boxspec`](../.claude/skills/boxspec/SKILL.md) also teaches the agent to draw well: which box to use, how to keep the arrows tidy, one color for each project, and the overview before the logic. Who opens Claude Code in this repository already has it. For another project, copy the folder to that project, from the root of this repository:

```sh
mkdir -p /path/to/project/.claude/skills
cp -R .claude/skills/boxspec /path/to/project/.claude/skills/
```

To have it in every project of your computer, copy it to `~/.claude/skills/` instead. Then open a new session and type `/boxspec` before what you want, such as "/boxspec read this project and draw it". To update it, copy it again.

### By the file

The drawing is a JSON file, `*.boxspec.json`, which an agent can also write or update. Ask it to read the [format guide](guia-do-formato.md) first (in Portuguese) and to run `validate` after editing. The [JSON Schema](../schema/boxspec.schema.json) helps editors complete the fields.

## Privacy

Open BoxSpec runs on your computer. The server accepts connections only from `127.0.0.1`, and the page fetches nothing from the internet. With the MCP, what the agent reads from a drawing goes to the service that the agent uses.

## Status

The project is in development, and the format may still change. The version in this repository is `0.5.0`. The screen has been tested in Chromium; tests on Safari, Firefox and touch screens are still missing. See [ROADMAP.md](../ROADMAP.md).

## Develop

```sh
npx playwright install chromium   # once, for the screen tests
npm run typecheck
npm test
```

- `src/core`: format, validation, editing and generation of the texts, with no disk, network or screen access
- `src/cli`: terminal commands
- `src/server`: local server that opens and saves the drawing
- `src/mcp`: the tools for agents
- `src/canvas`: the screen, in React

Project terms are in the [glossary](../GLOSSARY.md), and architecture decisions are in [`docs/adr`](adr). If you change the format, run `npm run schema` to update the JSON Schema. See [CONTRIBUTING.md](../CONTRIBUTING.md) for the full setup.

## Measured results

The README summarizes the studies. The full records stay in the experiment folders:

- Experiment diagram vs prose (#87): [`experiments/experiment-diagram-vs-prose/results.md`](../experiments/experiment-diagram-vs-prose/results.md)
- System diagram pilot, C2 and C3: [`experiments/export-vs-prose/README.md`](../experiments/export-vs-prose/README.md)
- C3 shipped `agent-compact` export: [`experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md`](../experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md)
- Warm-cache cost: [`experiments/export-vs-prose/exp4_warm_cache/RESULTS.md`](../experiments/export-vs-prose/exp4_warm_cache/RESULTS.md)

The previous README text for those studies is kept below so the published tables and limitations stay in the repository.

### System diagram: why the export was tested

The shipped export v2 (`--format agent-compact`) got coding agents to a system that passed every acceptance test on the first try, with no clarifying questions and no correction rounds, across three workflows.

In a 27-run pilot (1 design, [`examples/orders`](../examples/orders); 3 Claude Code workflows: superpowers, pstack, AI Hero; model `claude-opus-5-6`; 3 runs per cell), agents given the BoxSpec export passed on average **14.8/15** acceptance tests, against **9.4/15** with a short hand-written description (**+5.3** tests, 95% bootstrap CI **[+4.7, +5.9]**). The gap was consistent in all three workflows (superpowers 15.0 vs 10.0, pstack 14.7 vs 9.3, AI Hero 14.7 vs 9.0).

Every short-description run created orders without requiring JWT auth. The short description did not mention auth.

A hand-written prose spec carrying exactly the same information (737 words, checked against a 23-item checklist) reached **14.6/15**, so the gain comes from complete information. The value of BoxSpec is producing that complete spec from the drawing without writing it by hand.

| Workflow | A short description | B equal-information prose | C BoxSpec export |
|---|---|---|---|
| superpowers | 10.0 ± 1.0 | 14.3 ± 0.6 | 15.0 ± 0 |
| pstack | 9.3 ± 0.6 | 14.7 ± 0.6 | 14.7 ± 0.6 |
| AI Hero | 9.0 ± 1.0 | 14.7 ± 0.6 | 14.7 ± 0.6 |

Values are acceptance tests passed, mean ± sd, out of 15.

The shipped export v2 (`--format agent-compact`) used real exporter output (622 words) for [`examples/orders`](../examples/orders): 3 agent workflows (superpowers, pstack, AI Hero) x 3 repetitions each = 9 runs; model Opus 5.6. C3 results: [`experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md`](../experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md).

| Measure | Result |
|---|---|
| Fidelity | 135/135 HTTP acceptance tests passed (15/15 in all 9 runs), all on the first attempt |
| Clarifying questions | 0 |
| Correction rounds | 0 |
| Average cost per run | 101,345 tokens excluding cache reads, 5.0 min |
| Versus the current default export | +0.44 acceptance tests [95% CI +0.11; +0.78] and -1.22 questions [-2.44; 0.00] |

Token savings versus a direct prose description are not claimed. The mean is lower, but with a warm cache the interval crosses zero (-64,446 tokens [-151,472; +13,425]). See [`experiments/export-vs-prose/exp4_warm_cache/RESULTS.md`](../experiments/export-vs-prose/exp4_warm_cache/RESULTS.md).

Limitations: one example diagram, one model, 3 runs per workflow, and token savings are not established. Published aggregates can be checked, but the analysis cannot be recomputed from the repo because raw run logs are not published.

To reproduce, see [`experiments/export-vs-prose/README.md`](../experiments/export-vs-prose/README.md).

### Experiment diagram: export versus prose

Part 2 adds a drawing of experiments (`diagramKind: "experiment"`) and an export that writes the mad-science `to-doc` doc and `experiment-pipeline` file. A pre-registered premise test (#87, [PR #101](https://github.com/samuhs/boxspec/pull/101)) compared that export with a prose description. The [protocol](../experiments/experiment-diagram-vs-prose/protocol.md) was committed before the first run and was not changed afterwards.

The design was 3 synthetic scenarios x 2 conditions x 3 repetitions = 18 runs, with model `claude-opus-5-6`. In each run, the agent produced the `to-doc` doc and the `experiment-pipeline` file from prose (A) or from the experiment-diagram export (C).

The primary metric was first-delivery fidelity on a frozen checklist: **0.690** for A and **0.971** for C. C - A = **+0.281**, 95% CI **[+0.227; +0.335]**. The pre-registered rule called the result positive only if the lower bound of that interval was greater than 0, so the result is positive. C scored higher than A in all 9 pairs.

| Measure | A prose | C experiment-diagram export | C - A (95% CI) |
|---|---|---|---|
| First-delivery fidelity (primary) | 0.690 | 0.971 | +0.281 [+0.227; +0.335] |
| Corrections needed | 12.89 | 1.22 | -11.67 [-14.00; -9.33] |
| Tokens excluding cache reads | 21,931 | 15,525 | -6,406 [-9,830; -2,535] |
| Wall time | 44.7 s | 27.9 s | -16.9 s [-24.0; -8.2] |
| Blocking questions | 0 | 0 | 0 |

Values are means over 9 runs per condition. Neither condition asked a blocking question.

Limitations:

- The agent could browse the disk of the machine where the runs happened. It read copies of the skills and listed the paths of the reference docs, but opened none of them. The calls are logged in [`audit/tool_calls.json`](../experiments/experiment-diagram-vs-prose/audit/tool_calls.json).
- The export given to C is already in the target format, so the test measures content and structure together.
- The checklist is strict and penalizes paraphrase.
- The analysis ran with `python3` because Docker was not available. The [`Dockerfile`](../experiments/experiment-diagram-vs-prose/analysis/Dockerfile) is in the package.

These results cover the 3 synthetic scenarios only. The sanitized raw logs are published in [`raw/`](../experiments/experiment-diagram-vs-prose/raw), so anyone can recompute the analysis. Results: [`results.md`](../experiments/experiment-diagram-vs-prose/results.md). To reproduce, see [`experiments/experiment-diagram-vs-prose/README.md`](../experiments/experiment-diagram-vs-prose/README.md).
