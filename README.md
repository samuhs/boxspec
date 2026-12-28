English | [Português](README.pt-BR.md)

# Open BoxSpec

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![CI](https://github.com/samuhs/boxspec/actions/workflows/ci.yml/badge.svg)](https://github.com/samuhs/boxspec/actions/workflows/ci.yml)

Draw your systems as boxes and arrows, and hand each coding agent a ready spec of everything you have already decided.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/open-boxspec-dark.png">
  <img src="docs/images/open-boxspec-light.png" alt="Open BoxSpec screen with Generic first in the Shapes palette, two linked APIs, the logic of an endpoint in shapes, a table named events with source warehouse and bigquery: shop.analytics.events, and the diagram fields on the right">
</picture>

![Open BoxSpec demo: Generic first in the palette, a dragged rectangle, widened side panels, a table with PK and FK columns and a BigQuery warehouse source, an experiment diagram, then the orders drawing](docs/images/demo.gif)

Record each decision once, in the drawing. Open BoxSpec writes the Markdown the agent needs: what to build, what is still open, and how the parts connect.

## Why Open BoxSpec

- **Decide once.** One drawing writes every spec.
- **Agents get it right the first time:** 135/135 acceptance tests, 0 questions, 0 correction rounds.
- **More faithful first delivery on experiment docs,** with less back-and-forth.

In our experiments ([#87](experiments/experiment-diagram-vs-prose/results.md)):

| Metric | Prose | BoxSpec export |
|---|---|---|
| First-delivery fidelity | 0.690 | 0.971 |
| Corrections needed | 12.89 | 1.22 |
| Tokens (excl. cache reads) | 21,931 | 15,525 (-29%) |
| Wall time | 44.7 s | 27.9 s (-38%) |

These runs used synthetic scenarios or one example diagram, and the samples are small. The 135/135 result is from C3, the published `--format agent-compact` export, and from C2, a hand-written prototype of that format. In #87 the export scored higher in all 9 pairs, and all four 95% confidence intervals exclude zero. Token savings for system diagrams are not claimed: a warm-cache interval crosses zero. Full studies and limitations: [experiment diagram vs prose](experiments/experiment-diagram-vs-prose/), [C3](experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md), [C2](experiments/export-vs-prose/README.md#experiment-2-revised-export-prototype-c2), [system diagram pilot](experiments/export-vs-prose/README.md), [warm-cache cost](experiments/export-vs-prose/exp4_warm_cache/RESULTS.md).

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer. The project is not on npm yet, so run it from source:

```sh
git clone https://github.com/samuhs/boxspec.git
cd boxspec
npm ci
npm run build
node dist/cli/main.js open examples/orders/orders.boxspec.json
```

The browser opens with the example. If it does not, use the address shown in the terminal. `Ctrl+C` stops the server.

Then export a spec for the agent:

```sh
node dist/cli/main.js export examples/orders/orders.boxspec.json --format agent-compact
```

See the [orders export](examples/orders/export) and the [usage guide](docs/usage.md).

## What you can draw

- **Architecture boxes.** Generic is first in the palette (rectangle, circle, triangle, diamond, project). Then systems (API, worker, DAG, frontend, agent), data, ML / MLOps, and items inside a system (endpoint, tool, component).
- **Data boxes.** Database, queue, and table. A table has columns; `owner` and `source` are optional.
- **ML / MLOps boxes.** Dataset / feature store, model registry, vector store, model, training, evaluation, monitoring, LLM, and prompt.
- **Experiment diagrams.** Hypothesis, premises, data, baseline, variant, metric, protocol, decision criterion, and result. Export writes the mad-science `to-doc` doc and `experiment-pipeline` file. See the [experiment diagram guide](docs/guides/experiment-diagram.md).
- **Resizable panels.** Drag the inner edge of the Shapes palette or the properties panel.
- **Drawn by an agent.** With the MCP server (`boxspec mcp`), Claude Code or another agent reads a project that exists and draws it while you watch. [How to register it](docs/usage.md#by-mcp).
- **A skill for the agent.** [`.claude/skills/boxspec`](.claude/skills/boxspec/SKILL.md) teaches it which box to use, tidy arrows and one color for each project. [How to install it](docs/usage.md#the-skill).
- **Export and validate.** Default export writes `overview.md`, `systems/<system>.md`, and `integration.md`. `--format agent-compact` writes one file for the agent. `validate` checks the file and lists open decisions.

Drawing, typing, tables, commands, and what the agent receives: [docs/usage.md](docs/usage.md). Fields and JSON: [format guide](docs/guia-do-formato.md) (Portuguese) and [JSON Schema](schema/boxspec.schema.json).

## Works with

The export is plain Markdown. Open BoxSpec is designed to sit alongside [superpowers](https://github.com/obra/superpowers), [AI Hero](https://github.com/mattpocock/skills), and pstack. It does not ship plugins or official integrations for those projects. Copy or export the Markdown and give it to the agent in the workflow you already use.

## Docs

- [Usage](docs/usage.md)
- [Format guide](docs/guia-do-formato.md) (Portuguese)
- [Experiment diagrams](docs/guides/experiment-diagram.md)
- [Glossary](GLOSSARY.md)

## Roadmap

See [ROADMAP.md](ROADMAP.md). The project is in development, and the format may still change.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)
