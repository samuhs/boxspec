English | [Português](README.pt-BR.md)

# Open BoxSpec

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![CI](https://github.com/samuhs/boxspec/actions/workflows/ci.yml/badge.svg)](https://github.com/samuhs/boxspec/actions/workflows/ci.yml)

Draw your systems as boxes and arrows and give each development agent a ready text with everything you have already decided.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/open-boxspec-dark.png">
  <img src="docs/images/open-boxspec-light.png" alt="Open BoxSpec screen with two linked APIs, the logic of an endpoint in shapes and, on the right, the fields of the POST /orders endpoint">
</picture>

![Open BoxSpec demo: draw, export, Markdown for the agent](docs/images/demo.gif)

People who design a system often describe the drawing several times: once for each project, and again to test the integration between them. In Open BoxSpec you record each decision once, in the drawing, and generate those texts from it.

## Why use it: agents build what you drew

The `--format agent-compact` export got coding agents to a system that passed every acceptance test on the first try, with no clarifying questions and no correction rounds, across three workflows.

The setup used real exporter output (`--format agent-compact`, 622 words) for [`examples/orders`](examples/orders): 3 agent workflows (superpowers, pstack, AI Hero) x 3 repetitions each = 9 runs; model Opus 5.6.

| Measure | Result |
|---|---|
| Fidelity | 135/135 HTTP acceptance tests passed (15/15 in all 9 runs), all on the first attempt |
| Clarifying questions | 0 |
| Correction rounds | 0 |
| Average cost per run | 101,345 tokens excluding cache reads, 5.0 min |
| Versus the current default export | +0.44 acceptance tests [95% CI +0.11; +0.78] and -1.22 questions [-2.44; 0.00] |

Token savings versus a direct prose description are not claimed. The mean is lower, but with a warm cache the interval crosses zero (-64,446 tokens [-151,472; +13,425]).

Limitations: one example diagram, one model, 3 runs per workflow, and token savings are not established.

Generate it with `node dist/cli/main.js export <file> --format agent-compact`.

To reproduce, see [`experiments/export-vs-prose`](experiments/export-vs-prose). The protocol is in [`experiments/export-vs-prose/docs/experiment.md`](experiments/export-vs-prose/docs/experiment.md).

## Why export instead of writing a prompt?

In a 27-run pilot (1 design, [`examples/orders`](examples/orders); 3 Claude Code workflows: superpowers, pstack, AI Hero; model `claude-opus-5-6`; 3 runs per cell), agents given the BoxSpec export passed on average **14.8/15** acceptance tests, against **9.4/15** with a short hand-written description (**+5.3** tests, 95% bootstrap CI **[+4.7, +5.9]**). The gap was consistent in all three workflows (superpowers 15.0 vs 10.0, pstack 14.7 vs 9.3, AI Hero 14.7 vs 9.0).

Every short-description run created orders without requiring JWT auth. The short description did not mention auth.

A hand-written prose spec carrying exactly the same information (737 words, checked against a 23-item checklist) reached **14.6/15**, so the gain comes from complete information. The value of BoxSpec is producing that complete spec from the drawing without writing it by hand.

| Workflow | A short description | B equal-information prose | C BoxSpec export |
|---|---|---|---|
| superpowers | 10.0 ± 1.0 | 14.3 ± 0.6 | 15.0 ± 0 |
| pstack | 9.3 ± 0.6 | 14.7 ± 0.6 | 14.7 ± 0.6 |
| AI Hero | 9.0 ± 1.0 | 14.7 ± 0.6 | 14.7 ± 0.6 |

Values are acceptance tests passed, mean ± sd, out of 15.

A hand-crafted prototype of a revised export reached **15/15** in all 9 runs (135/135 tests) with zero clarifying questions. Against equal-information prose, fidelity was **+0.44** tests (95% CI **[+0.11, +0.78]**; prose B 14.56/15 with 1.22 questions/run). Against the current export, questions fell by **−1.89** (CI **[−3.33, −0.56]**). This is a prototype; the exporter change is proposed. Token cost was not lower: C2−B **−5.7k** tokens, CI **[−84.6k, +65.3k]**; post hoc without the B outlier, C2 costs more.

To reproduce the pilot, see [`experiments/export-vs-prose/README.md`](experiments/export-vs-prose/README.md).

## Works with your agent workflow

The export is plain Markdown meant to be handed to agents. Open BoxSpec is designed to be used alongside [superpowers](https://github.com/obra/superpowers), [AI Hero](https://github.com/mattpocock/skills) and pstack. It does not ship plugins or official integrations for those projects. You copy or export the Markdown and give it to the agent in the workflow you already use.

## What the agent receives

This is an excerpt of the text generated for the `orders-api` in the image:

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

What is still undecided appears under `Open decisions`, so the agent asks only about that. See the [full export of the example](examples/orders/export).

| File | For whom |
|---|---|
| `systems/<system>.md` | The agent that will build or change that system |
| `integration.md` | Whoever will test the integration, with the cases to check |
| `overview.md` | Whoever needs the overview |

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

- **Drag shapes** from the palette: API, worker, DAG, front, agent, database, queue, endpoint and others. Link two boxes by dragging from a point on the edge of one to the other.
- **Or type**, in the field below the drawing:

  ```text
  orders-api: Python, FastAPI        creates the system
  POST /orders                       creates the endpoint on the selected system
  in: sku string*, coupon string?    sets the input: * is required, ? is optional
  step check stock                   adds a step to the logic
  -> stock-api GET /stock/{sku}      links to another box that already exists
  ```

- **Detail the logic** with rectangles, circles, triangles and diamonds linked to an endpoint.
- **Separate projects** with frames: what is inside gets the project name in the text.
- **Choose colors and lines**. They stay on the drawing and are not sent to the agent.
- **Copy** each text with `Copy`, or write every file with `Export`.

The screen saves on its own and supports undo. If the file changes outside the screen, the screen does not overwrite that change. All shortcuts are in `Help`.

## Commands

| Command | What it does |
|---|---|
| `open <file>` | Opens the drawing in the browser. If the file does not exist, creates an empty one |
| `validate <file>` | Checks the file and lists the open decisions |
| `export <file>` | Writes the texts to `export/`, next to the file |

Run each one with `node dist/cli/main.js`, from the repository folder.

## Use with agents

The drawing is a JSON file, `*.boxspec.json`, which an agent can also write or update. Ask it to read the [format guide](docs/guia-do-formato.md) first (in Portuguese) and to run `validate` after editing. The [JSON Schema](schema/boxspec.schema.json) helps editors complete the fields.

## Privacy

Open BoxSpec runs on your computer. The server accepts connections only from `127.0.0.1`, and the page fetches nothing from the internet.

## Status

The project is in development, and the format may still change. The version in this repository is `0.1.0`. The screen has been tested in Chromium; tests on Safari, Firefox and touch screens are still missing. The next planned step is an MCP server, so that agents can read and edit the drawing directly. See [ROADMAP.md](ROADMAP.md).

## Develop

```sh
npx playwright install chromium   # once, for the screen tests
npm run typecheck
npm test
```

- `src/core`: format, validation, editing and generation of the texts, with no disk, network or screen access
- `src/cli`: terminal commands
- `src/server`: local server that opens and saves the drawing
- `src/canvas`: the screen, in React

Project terms are in the [glossary](GLOSSARY.md), and architecture decisions are in [`docs/adr`](docs/adr). If you change the format, run `npm run schema` to update the JSON Schema. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full setup.

## License

[Apache 2.0](LICENSE)
