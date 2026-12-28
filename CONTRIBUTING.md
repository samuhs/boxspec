# Contributing

Thank you for helping with Open BoxSpec. This document describes how to set up the repository, where the code lives, and how changes are proposed.

By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/samuhs/boxspec.git
cd boxspec
npm ci
npx playwright install chromium   # once, for the canvas tests
npm run typecheck
npm test
```

`npm test` builds the project and then runs the suite. The canvas tests use Chromium only.

CI runs `npm run typecheck` and `npm test` on Chromium for every pull request. See [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

The demo GIF and social preview images in `docs/images` can be regenerated from the repository root after `npm ci`, `npx playwright install chromium` and `npm run build`:

```sh
node docs/images/src/generate.mjs
```

That script needs `ffmpeg` on `PATH`. It records the real app with Playwright Chromium and writes `demo.gif`, `demo.mp4`, `social-preview.png` and `social-preview@2x.png`.

To open a diagram while you work:

```sh
npm run build
node dist/cli/main.js open examples/orders/orders.boxspec.json
```

If you change the diagram format, update the JSON Schema and the format guide:

```sh
npm run schema
```

Then edit [`docs/guia-do-formato.md`](docs/guia-do-formato.md) so it still describes every field, type and status.

## Project layout

- `src/core`: format, validation, editing and generation of the texts. No disk, network or screen access.
- `src/cli`: terminal commands (`open`, `validate`, `export`, `mcp`).
- `src/server`: local server that opens and saves the diagram.
- `src/mcp`: the MCP tools for agents, limited to the folder of the project.
- `src/canvas`: the screen, in React.
- `.claude/skills/boxspec`: the skill that teaches agents to draw well. Its JSON examples are run by `tests/skill.test.ts`.
- `schema/boxspec.schema.json`: JSON Schema of `*.boxspec.json`.
- `examples/orders`: complete example and its export.
- `examples/ranking`: example with ML/MLOps boxes and its export.
- `examples/smote`: example experiment drawing and its `to-doc` and `experiment-pipeline` export.
- `tests/`: unit tests, CLI tests and canvas tests.

## Domain docs

Read these before changing behavior:

- [`GLOSSARY.md`](GLOSSARY.md): project terms. Use this vocabulary in issues, tests and docs.
- [`docs/adr/`](docs/adr): architecture decisions.
- [`docs/guia-do-formato.md`](docs/guia-do-formato.md): how to edit a diagram (Portuguese).
- [`AGENTS.md`](AGENTS.md): notes for coding agents working in this repository.

## Issues and pull requests

Issues and specs live as GitHub issues in [samuhs/boxspec](https://github.com/samuhs/boxspec/issues).

1. Search existing issues before opening a new one.
2. For a bug, include the command or screen action, what you expected, and what happened. A small `*.boxspec.json` helps.
3. For a feature, describe the problem and the change you want. The format may still change, so say if the request affects `*.boxspec.json` or the export.
4. Open a pull request against `main`. Keep the change focused. Update docs and tests that the change affects.
5. Run `npm run typecheck` and `npm test` before you ask for review.

Security reports do not go in a public issue. See [SECURITY.md](SECURITY.md).

## Commits

This repository uses [Conventional Commits](https://www.conventionalcommits.org/), as in the git history:

- `feat:` a new behavior
- `fix:` a bug fix
- `docs:` documentation only
- `refactor:` a change that does not alter behavior
- `test:` tests only

A scope is optional, for example `feat(canvas):`. Write the subject in English, in the imperative, as the existing commits do: `feat: export from the canvas`.
