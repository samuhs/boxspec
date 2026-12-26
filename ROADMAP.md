# Roadmap

This is the current plan for Open BoxSpec. Items under **Later** are ideas, not commitments.

## Now

What exists on `main` today:

- Draw systems as boxes and arrows on a local canvas, and save a `*.boxspec.json` file.
- CLI commands `open`, `validate` and `export`, run from source with Node.js 22 or newer.
- Markdown export: `overview.md`, one `systems/<system>.md` per system to build or change, and `integration.md` when there is a relation to test.
- JSON Schema and a format guide so a person or an agent can edit the diagram file and then run `validate`.
- Example diagram in `examples/orders`.
- Canvas tested in Chromium. The project is not published to npm. The version in this repository is `0.4.0`.
- Part 1, the ML/MLOps boxes, released in v0.3.0.
- Part 2, the experiment diagram (`diagramKind: "experiment"`) and its export to the mad-science `to-doc` doc and `experiment-pipeline` file, merged on `main`. Release 0.4.0 is pending. The pre-registered premise test of the experiment-diagram export is in [`experiments/experiment-diagram-vs-prose`](experiments/experiment-diagram-vs-prose/README.md).

## Next

These are the next planned steps, as stated in the README and the design docs:

- An MCP server so agents can read and edit the diagram directly. The design also describes live update of the canvas when an agent edits the file, using the same core operations and revision checks as the screen.
- Publish the package to npm.
- Tests of the canvas on Safari, Firefox and touch screens.

## Later

Ideas only. None of these is committed:

- Import from draw.io, generate OpenAPI, or sync with existing code. The first-version design lists these as non-goals.
- Numbered flows as a first-class format, and nested objects in contracts. Also listed as non-goals of the first version.
- Accounts, cloud hosting, or editing by a team. The project is local-only today.
- Export of the drawing as an image, and use on a phone. The canvas design lists these as non-goals of that delivery.
