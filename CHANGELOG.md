# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Optional `diagramKind` (`architecture` when absent, or `experiment`) and the experiment boxes `hypothesis`, `premises`, `data`, `baseline`, `variant`, `metric`, `protocol`, `decisionCriterion` and `result`. They are valid only in an experiment drawing. Mixing architecture and experiment boxes is a validation error. `formatVersion` stays `1`; a 0.2.0 file is read as architecture and is not rewritten. The decision criterion type is `decisionCriterion`, matching the camelCase of `modelRegistry`; the #82 asset id is `decision-criterion`.
- Branch arrows on an experiment drawing: a relation with `verdict` (`confirma`, `refuta` or `inconclusivo`) and optional one-line `condition`. A missing verdict on the decision criterion is an open decision; a duplicated verdict is a validation error.
- Experiment export writes `to-doc.md` and `experiment-pipeline.md`. Variants become Experiment Stories; the decision rule goes to Validation Strategy; the Result is never filled by the export. Example: [`examples/smote`](examples/smote).
- Experiment screen: a selector writes `diagramKind`, the palette shows the Experiment group only on an experiment drawing, each box has its icon and the teal family color, the decision criterion is a diamond with its label and two lines of the rule, and branch arrows show the verdict with a line style and a glyph. A missing verdict uses the ink open-decision mark; a duplicate verdict uses the validation-error style.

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

[Unreleased]: https://github.com/samuhs/boxspec/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/samuhs/boxspec/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/samuhs/boxspec/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/samuhs/boxspec/releases/tag/v0.1.0
