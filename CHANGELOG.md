# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

There is no tagged release yet. The notes below summarize what is on `main` today, from the git history and merged pull requests.

## [Unreleased]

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
- Commands are run from source with Node.js 22 or newer. The package is not published to npm. The version in this repository is `0.0.0`.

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

[Unreleased]: https://github.com/samuhs/boxspec/commits/main
