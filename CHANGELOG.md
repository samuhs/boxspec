# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### MCP

- `boxspec mcp` serves the diagrams of a project to an agent, with tools to list, create, read, edit, validate, export and open them, and to learn the format. An edit is a list of operations, all or none, over the revision that the agent read. Only `.boxspec.json` files in the folder where it starts can be used. Its instructions say how to draw a project that already exists. New dependency: `@modelcontextprotocol/server`.
- A skill in `.claude/skills/boxspec` teaches an agent to draw well with the MCP: which box to use and when not to, similar external services in one box, tidy arrows, one color for each project, and the overview before the logic. The usage guide says how to install it.

### Canvas

- Boxes without a saved place are arranged in about the shape of the window, near what they are linked to, so big drawings open much larger and with shorter arrows. Before, each project went beside the last one, in one long strip. Drawings where nothing was ever moved look different when opened; what has a saved place stays where it is.
- The steps of a logic are arranged together, beside the endpoint or component where they start. They always read down, with the first branch below and the others at the side. Before, each step looked for its own place, and a long logic spread far to the side.
- `Arrange`, in the View menu, arranges the whole drawing again, also what was placed by hand. Undo brings the places back.
- A box added to a drawing goes near what it is linked to, and no longer below everything. What is on the page stays in place when a box or an arrow is added.
- The arrows of a drawing can be `Curved`, as always, `Elbow` or `Straight`, chosen in the View menu or in the diagram fields. `Elbow` goes around the boxes in horizontal and vertical stretches with round corners, and gives each line a place of its own in a passage. `Straight` goes from end to end, also over boxes. One arrow can have its own shape in `More styles`, which repeating a style takes along. Without a choice, nothing changes. Arrows inside a system stay beside its items.
- The page follows the file. What another program changes, such as an agent, is drawn in about a second, said in the status line and marked for a few seconds, and what is being typed stays. The view shows the boxes that arrive until the author moves it.
- Undo and Redo include what changed outside while the page was open. Before, an outside change cleared the history.
- A change made over an older file goes in when it is about something else. When it is about the same thing, nothing is overwritten and the notice shows as before. A file with an error keeps the drawing on the page until it is put right.
- `Import`, beside `Export` and in the File menu, opens another `.boxspec.json` of this computer on the same page, to go on editing it in its own file. It has the last diagrams opened and the folders of the computer. The current one is saved first; if something cannot be saved, or the chosen file has errors, the page stays where it is and says why. The last ten paths are kept in `~/.boxspec/recent.json`.
- A click on a box or an arrow opens the properties panel when it is closed, so what is already drawn can be changed. The drawing moves if the panel would cover the box. Dragging, linking, repeating a style and Tab leave the panel closed.
- The diagram is in the middle of the header, in the line of the menus: its name, the name of its file, its kind and whether it is saved. In a narrow window it stays over the menus. The objective is no longer written in the header; it shows when the mouse is over the name, and in the diagram fields.
- The Diagram kind selector says why the kind cannot change when the diagram already has boxes of the other kind. Before, nothing happened.
- On an experiment drawing the status bar counts boxes, relations and the other parts of the drawing. It no longer calls those boxes shared resources.
- On an experiment drawing the fields hint says to drag a box, the shapes hint says to drag a shape to the drawing, and the quick-text placeholder uses an experiment example. Architecture drawings keep the previous wording.
- Arrow labels keep a readable size on the screen when the drawing is zoomed out, including below 70%. A label that would cover a box is hidden, and the same text stays in the tooltip of the arrow.

### Format

- Optional `lineShape` in the diagram, and in the `layout` entry of a relation or flow, which prevails: `curved`, `elbow` or `straight`. It is never exported. `formatVersion` stays `1`, and a file with it in the diagram is not readable by 0.5.0.
- Optional `text` in a `prompt`: what the prompt says, in one or more lines. Both export formats write it as `Prompt`. Without it there is no open decision. `formatVersion` stays `1`, and files that use it are not readable by 0.5.0.

## [0.5.0] - 2026-12-26

### Added

- Architecture box `table`, valid only in an architecture drawing. A table has a `name` and optional `columns`. Each column has `name`, and may have `type` and `key` (`PK`, `FK` or `none`). `owner` is optional and, when set, is the id of a data box. A table does not have to belong to a database. Example: [`examples/tables`](examples/tables).
- Optional table `source`: `{ "kind": "database" | "datalake" | "warehouse" | "other", "location"? }`. `location` is free text, for example `bigquery: proj.dataset.table`. A plain string `source` is still accepted and read as `{ "kind": "other", "location": "<text>" }`.

### Validation

- Missing `columns` on a table is an open decision.
- A table with neither `owner` nor `source` is valid; `validate` lists `owner or source not defined` as an open decision.
- An invalid column `key` is a validation error.

### Canvas

- **Generic** is the first palette group on both architecture and experiment drawings. The other groups keep their previous order.
- The left Shapes panel and the right properties panel can be widened from their inner edge. The current width is the minimum. Each panel stops at half the viewport, and the drawing keeps about 360px. Widths are stored in `localStorage` and restored on load. A double-click on the handle resets that panel to the minimum. When the handle is focused, the arrow keys change the width by 16px, or by 64px with Shift.
- Table has its own grid icon in the palette, on the canvas box and in the inspector. It sits in the Data group next to Database and Queue.
- The table panel edits `source` with a kind select (`database`, `datalake`, `warehouse`, `other`) and a location line.
- The mode hint over the drawing lets clicks through to the box under it.

### Compatibility

- `formatVersion` stays `1`. Diagrams from 0.4.0 parse and export unchanged. Files that use `table` are not readable by 0.4.0: compatibility is one-way. A string `source` from the first table files is read as kind `other`.

### Documentation

- Format guide, JSON Schema and glossary cover the `table` box, columns, optional `owner` and structured `source`.
- README (English and pt-BR) now includes the pre-registered experiment-diagram premise test result.
- README demo GIF and light and dark hero images were re-recorded.
- README English and pt-BR describe Generic first in the palette, resizable side panels, and the table box.
- README English and pt-BR were rewritten as a concise product page: one-line advantages, a prose versus export table, linked studies, and drawing details moved to [`docs/usage.md`](docs/usage.md) and [`docs/usage.pt-BR.md`](docs/usage.pt-BR.md).

## [0.4.0] - 2026-12-26

### Added

- Optional `diagramKind` (`architecture` when absent, or `experiment`). `formatVersion` stays `1`; there is no migration, and a file without `diagramKind` is read as architecture and is not rewritten.
- Experiment boxes, valid only in an experiment drawing: `hypothesis`, `premises`, `data`, `baseline`, `variant`, `metric`, `protocol`, `decisionCriterion` and `result`. The decision criterion type is `decisionCriterion`, matching the camelCase of `modelRegistry`; the #82 asset id is `decision-criterion`.
- One experiment per drawing: at most one box of each experiment type, except `variant`.
- Branch arrows on an experiment drawing: a relation with `verdict` (`confirma`, `refuta` or `inconclusivo`) and optional one-line `condition`. A branch arrow leaves only the decision criterion or the result.
- Experiment export writes `to-doc.md` and `experiment-pipeline.md`. Variants become Experiment Stories; the decision rule goes to Validation Strategy. The export never fills Resultado, and Resultado does not enter the to-doc doc. In the pipeline, E1 is the baseline and each variant is an En with `Blocked by: E1`. Example: [`examples/smote`](examples/smote).
- Experiment screen: the Diagram kind selector writes `diagramKind`, the palette shows the Experiment group with the nine teal types only on an experiment drawing, the decision criterion is a diamond with the label "Decision criterion", and branch arrows show the verdict with a line style and a glyph (`confirma` solid ✓, `refuta` dashed ×, `inconclusivo` dotted ?). A missing verdict uses the ink open-decision mark; a duplicate verdict uses the validation-error style.

### Validation

- Mixing architecture and experiment boxes is a validation error.
- The decision criterion needs exactly one arrow per verdict. A missing verdict is an open decision; a duplicated verdict is a validation error. The same branch rule applies to Resultado only when it is filled.
- Experiment fields do not accept "not applicable". Dataset `pii` is `true` or `false` and never accepts N/A.

### Compatibility

- `formatVersion` stays `1`. Diagrams from 0.3.x parse and export unchanged. Files that use `diagramKind` or an experiment box are not readable by 0.3.x: compatibility is one-way.

### Documentation

- Format guide, JSON Schema and glossary cover `diagramKind`, every experiment box and the branch arrows.
- Usage guide: [`docs/guides/experiment-diagram.md`](docs/guides/experiment-diagram.md).
- Example [`examples/smote/smote.boxspec.json`](examples/smote/smote.boxspec.json), with the generated export in [`examples/smote/export`](examples/smote/export).
- Pre-registered premise test in [`experiments/experiment-diagram-vs-prose`](experiments/experiment-diagram-vs-prose/README.md): first-delivery fidelity A (prose) 0.690 vs C (export) 0.971, C−A +0.281 [95% CI +0.227; +0.335], 3 synthetic scenarios × 2 conditions × 3 reps. Limitations: in C the export is already in the target format, and the frozen checklist is strict and literal.

## [0.3.0] - 2026-12-26

### Added

- ML/MLOps boxes: `model`, `training`, `evaluation`, `monitoring`, `llm` and `prompt` as items inside a system; `dataset`, `modelRegistry` and `vectorStore` as shared resources with `owner`.
- Palette group `ML / MLOps`, with one color per family (data and registry, model lifecycle, GenAI).
- Endpoint inference fields `serving` (`online` or `batch`), `sla` and `fallback`, valid only when the endpoint has a relation with a `model`.

### Compatibility

- `formatVersion` stays `1`. Diagrams from 0.2.0 parse and export unchanged. Files that use the new types are not readable by 0.2.0: compatibility is one-way.

### Documentation

- Format guide, JSON Schema and glossary cover every new ML type, shared resource and endpoint inference field, each with a short example.
- Example [`examples/ranking/ranking.boxspec.json`](examples/ranking/ranking.boxspec.json), with the generated export in [`examples/ranking/export`](examples/ranking/export).

## [0.2.0] - 2026-12-26

### Export format

- New optional export `--format agent-compact`, targeted at 0.2.0. It writes a single `export/agent-compact.md` for agents: each contract appears once, integrations point to that contract, metadata is compact, endpoints get deterministic examples and Given/When/Then scenarios, and `## Open decisions` ends with a fixed policy to assume the simplest option compatible with the diagram and record the assumption. The default multi-file export is unchanged.

### Documentation

- Flagship README section on why to use the export: the fidelity pilot (14.8/15 versus 9.4/15) and the validated `--format agent-compact` result (135/135 HTTP acceptance tests on the first attempt, with 0 clarifying questions and 0 correction rounds). Token savings versus prose are not claimed.
- Reproducible experiment record in [`experiments/export-vs-prose`](experiments/export-vs-prose/README.md), with inputs, runner, acceptance suite, and the 27-run results.
- Experiment 2 in the same folder: a hand-crafted revised-export prototype reached 15/15 in all 9 runs with zero clarifying questions. Token cost was not lower. The exporter change shipped as `--format agent-compact` in PR #70.

## [0.1.0] - 2026-12-24

First version of Open BoxSpec.

### Canvas

- Local screen to draw a diagram in the browser: systems, items, shared resources, relations, generic shapes, flows and project frames.
- Shape palette, side panel for every field, and a quick-text line to create and edit boxes without opening the JSON.
- Kind of a system or component, shown on the box.
- Colors and lines chosen by the author. They stay in `layout` and do not go to the export.
- Copy of each export text from the screen, and export of the same files the `export` command writes.
- Autosave, undo and redo. A change made outside the screen is not overwritten.
- Brand, menus, light and dark themes, and help with the shortcuts.
- The canvas has been tested in Chromium.

### CLI (`open`, `validate`, `export`)

- `open <file>` starts a local server on `127.0.0.1` and opens the diagram in the browser. If the file does not exist, it creates an empty one.
- `validate <file>` checks the diagram and lists open decisions. Style problems that the drawing ignores are reported as warnings.
- `export <file>` writes the Markdown files to `export/` next to the diagram. It refuses to overwrite the export of another diagram.
- Commands are run from source with Node.js 22 or newer. The package is not published to npm. The version in this repository is `0.1.0`.

### Export format

- `overview.md`: the diagram as a whole.
- `systems/<system>.md`: one file per system with status `build` or `change`, with what to build, what to change, what not to modify, contracts and open decisions.
- `integration.md`: written when a relation links systems or a shared resource, with the contracts and the scenarios to check.
- `boxspec-source.json`: records which diagram file the export came from.
- Headings in English. Author notes are kept as written. Open decisions are listed so an agent asks only about what is missing.
- Logic drawn with generic shapes is exported as numbered steps.

### JSON Schema

- Published schema at [`schema/boxspec.schema.json`](schema/boxspec.schema.json) for `*.boxspec.json`.
- Format guide at [`docs/guia-do-formato.md`](docs/guia-do-formato.md) (Portuguese).
- `npm run schema` regenerates the schema after a format change.

### Examples

- [`examples/orders/orders.boxspec.json`](examples/orders/orders.boxspec.json): orders and stock, with the generated export in [`examples/orders/export`](examples/orders/export).

### CI and release

- GitHub Actions workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs `npm run typecheck` and `npm test` on Chromium for pushes to `main` and for every pull request.
- Tag-triggered workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) creates a GitHub Release from the matching `CHANGELOG.md` section when a `v*` tag is pushed. It does not publish to npm.
- Package version is `0.1.0`. `private: true` remains set.

### Documentation assets

- Demo GIF at [`docs/images/demo.gif`](docs/images/demo.gif), with [`docs/images/demo.mp4`](docs/images/demo.mp4).
- Social preview images at [`docs/images/social-preview.png`](docs/images/social-preview.png) and [`docs/images/social-preview@2x.png`](docs/images/social-preview@2x.png).
- Generator at [`docs/images/src/generate.mjs`](docs/images/src/generate.mjs).

[Unreleased]: https://github.com/samuhs/boxspec/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/samuhs/boxspec/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/samuhs/boxspec/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/samuhs/boxspec/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/samuhs/boxspec/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/samuhs/boxspec/releases/tag/v0.1.0
