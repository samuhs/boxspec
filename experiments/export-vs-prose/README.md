# Export vs prose: fidelity pilot

This folder is the reproducible record of a 27-run pilot that asked whether a coding agent implements `examples/orders` more faithfully when it receives the Open BoxSpec export than when it receives a short hand-written description.

The pre-registered protocol and the filled-in results are in [`docs/experiment.md`](docs/experiment.md) (Portuguese). This README is the English reproduction guide.

A follow-up experiment with a revised export is in progress. The numbers below are from this pilot only.

## Question

Starting from the same small architecture drawing (`examples/orders`), does an agent deliver an implementation closer to the requested system when it receives the BoxSpec export instead of a short text description?

The pilot also compared the export with a hand-written prose spec that carries the same information. That comparison is what separates "more complete information" from "BoxSpec syntax".

## Design

Factorial design: 3 specification inputs × 3 Claude Code workflows × 3 repetitions = **27 runs**. Run order was shuffled with seed `20261224` (`results/schedule.json`).

| Input | File | What the agent received |
|---|---|---|
| A | [`inputs/A.md`](inputs/A.md) | Short hand-written description, 117 words. Omits auth, exact error codes, timeouts, SLAs, and other details a ticket often leaves out. |
| B | [`inputs/B.md`](inputs/B.md) | Continuous prose, 737 words, with exactly the same information as C. Equivalence was checked both ways against the 23-item [`inputs/equivalence-checklist.md`](inputs/equivalence-checklist.md). |
| C | [`inputs/C.md`](inputs/C.md) | Verbatim export of [`examples/orders/export`](../../examples/orders/export): `overview.md`, `systems/orders-api.md`, `systems/stock-api.md`, `integration.md`. |

Every run used the same task wrapper, [`inputs/wrapper.md`](inputs/wrapper.md): empty git repo, `./start.sh`, ports, environment variables, SQLite/in-memory storage, and seed SKUs.

Workflows, each isolated in its own `CLAUDE_CONFIG_DIR`:

| Flow | Plugin | Pin |
|---|---|---|
| superpowers | [obra/superpowers](https://github.com/obra/superpowers) | `522986dabe61efd8bee711a6ffe30df679cf6195` (v7.1.0) |
| pstack | [PickleBoxer/pstack](https://github.com/PickleBoxer/pstack), the community Claude Code port | `01a302959b3b1645687ed8692d24945daf7b031a` |
| AI Hero | [mattpocock/skills](https://github.com/mattpocock/skills) | `688f28b1fffc493a91d0d92f4a41ec1a8a853194` (v1.3.2) |

pstack was **not** the original Cursor plugin (`cursor/plugins/pstack`). The Claude Code port was configured with `poteto_default=true` and `search_model=code_model=judgment_model=inherit`.

Controlled settings:

- Model: `claude-opus-5-6`
- CLI: Claude Code `2.1.358`, headless `claude -p --output-format json --permission-mode bypassPermissions`
- BoxSpec commit: `6136c444885ae9ed8dbe90e7cf0df481074ed02a`
- Limits: `--max-turns 60`, wall timeout 1800 s
- Simulated responder: a separate `claude -p` call, same model, no plugins. It answers **only** from that arm's specification file. If the spec does not contain the fact, it replies `não especificado, decida você`. The agent session is resumed with `--resume`, at most 5 times.

## Prerequisites

- Claude Code `2.1.358` on `PATH` as `claude`
- A Claude subscription OAuth token **or** an Anthropic API key, exported in the environment. Never commit either value.

```sh
export CLAUDE_CODE_OAUTH_TOKEN=...   # or: export ANTHROPIC_API_KEY=...
```

- Python 3.11+ with `httpx` and `PyJWT` for the acceptance suite
- Git, and `fuser` (from `psmisc`) to free the test ports
- Network access to clone the three plugin repositories at the pins above

Optional path overrides:

- `BOXSPEC_EXP_ROOT`: experiment root (default: this folder)
- `BOXSPEC_ACCEPTANCE_PYTHON`: Python used to run `acceptance/run_acceptance.py`

## Reproduce the published analysis

The raw Claude Code JSON for all 27 runs is already in `results/raw/`. You can recompute the tables without calling the API:

```sh
cd experiments/export-vs-prose
python3 runner/analyze.py
```

That writes `results/runs.csv`, `results/summary.csv`, and `results/analysis.json`. Bootstrap 95% confidence intervals use 10,000 resamples and the fixed integer seeds stored in `runner/analyze.py` (base seed `20261224`). Running the command twice must print the same intervals.

## Reproduce the 27 agent runs

Work from this folder. Install the acceptance dependencies:

```sh
cd experiments/export-vs-prose
python3 -m venv acceptance/.venv
acceptance/.venv/bin/pip install -r acceptance/requirements.txt
```

Check out each plugin at the pinned commit and install it into an isolated Claude config directory. superpowers and AI Hero ship a marketplace manifest; pstack is installed from the local checkout.

```sh
mkdir -p plugins claude-configs/{superpowers,pstack,aihero}

git clone https://github.com/obra/superpowers.git plugins/superpowers
git -C plugins/superpowers checkout 522986dabe61efd8bee711a6ffe30df679cf6195

git clone https://github.com/PickleBoxer/pstack.git plugins/pstack
git -C plugins/pstack checkout 01a302959b3b1645687ed8692d24945daf7b031a

git clone https://github.com/mattpocock/skills.git plugins/aihero
git -C plugins/aihero checkout 688f28b1fffc493a91d0d92f4a41ec1a8a853194

CLAUDE_CONFIG_DIR="$PWD/claude-configs/superpowers" claude plugin marketplace add "$PWD/plugins/superpowers"
CLAUDE_CONFIG_DIR="$PWD/claude-configs/superpowers" claude plugin install superpowers@superpowers-dev

CLAUDE_CONFIG_DIR="$PWD/claude-configs/aihero" claude plugin marketplace add "$PWD/plugins/aihero"
CLAUDE_CONFIG_DIR="$PWD/claude-configs/aihero" claude plugin install mattpocock-skills@mattpocock

# pstack has no marketplace.json; load the pinned checkout as a local plugin.
CLAUDE_CONFIG_DIR="$PWD/claude-configs/pstack" claude plugin marketplace add "$PWD/plugins/pstack" || true
```

If `claude plugin marketplace add` rejects the pstack checkout, copy `plugins/pstack` into `$PWD/claude-configs/pstack/plugins/pstack` and enable it in that config's settings. Then set pstack user config to `poteto_default=true` and `search_model`, `code_model`, and `judgment_model` to `inherit`.

Write the randomized schedule, then run:

```sh
python3 runner/run_experiment.py --schedule-only
python3 runner/run_experiment.py
```

The sequential runner skips a run whose `results/raw/<run_id>.json` and `results/acceptance/<run_id>.json` already exist. To finish remaining runs with three workers:

```sh
python3 runner/run_parallel.py --workers 3
```

Then recompute the tables:

```sh
python3 runner/analyze.py
```

A full replication spends Claude quota for 27 long coding sessions plus the responder calls. Rate-limit events are appended to `results/rate_limits.log`.

Score one implementation by hand:

```sh
acceptance/.venv/bin/python acceptance/run_acceptance.py /path/to/implementation --out /tmp/acc.json
```

## How the metrics are computed

`runner/analyze.py` reads each `results/raw/<run_id>.json`.

**Tokens.** Claude Code 2.1.358 reports two usage objects:

- `payload.usage` is incremental per CLI invocation and counts only the parent agent.
- `payload.modelUsage` includes parent **and** subagents, and is **cumulative** across `--resume` rounds of the same session.

Primary token counts therefore come from the **last** `modelUsage` in that run's `agent_rounds`. For each model entry the script sums `inputTokens + outputTokens + cacheCreationInputTokens` (cache reads excluded) and also reports the same total including `cacheReadInputTokens`. Responder tokens are summed across responder rounds and kept separate; they are not added to the agent's tokens.

**Fidelity.** After the agent finishes, `acceptance/run_acceptance.py` starts `./start.sh` and runs 15 black-box HTTP tests (T01–T15). Fidelity is `tests_passed / 15`. The suite is listed in [`docs/experiment.md`](docs/experiment.md).

**Questions.** Counted when the simulated responder decides the agent stopped to ask a clarifying question, up to 5 resume rounds.

Means use the sample standard deviation (`ddof=1`). Differences `C − B` and `C − A` use a percentile bootstrap of the difference of means.

## Results

All 27 runs finished. None hit an error, timeout, or turn limit.

### Tests passed, mean ± sd (n = 3 per cell)

| Workflow | A short description | B equal-information prose | C BoxSpec export |
|---|---|---|---|
| superpowers | 10.0 ± 1.0 | 14.3 ± 0.6 | 15.0 ± 0 |
| pstack | 9.3 ± 0.6 | 14.7 ± 0.6 | 14.7 ± 0.6 |
| AI Hero | 9.0 ± 1.0 | 14.7 ± 0.6 | 14.7 ± 0.6 |
| Pooled (n = 9) | 9.4 ± 0.9 | 14.6 ± 0.5 | 14.8 ± 0.4 |

Pooled C − A fidelity: **+5.3 tests**, 95% bootstrap CI **[+4.7, +5.9]**. The same direction holds in every workflow (superpowers 15.0 vs 10.0, pstack 14.7 vs 9.3, AI Hero 14.7 vs 9.0).

Every A run created orders without requiring JWT auth (`POST /orders` and `GET /orders/{order_id}` succeeded with no Bearer token). Input A never mentioned authentication.

Pooled B reached 14.6/15, close to C. The fidelity gain over A is the extra information, not a unique property of the export syntax. The BoxSpec export is how that complete spec is produced from the drawing without writing the 737-word prose by hand.

### What the data does not support

- **Token savings.** Pooled C − B tokens excluding cache reads: −15.8k, 95% CI [−91.2k, +40.0k]. The interval crosses zero. The pre-registered token win for C over B is not a stable finding.
- **Fewer clarifying questions.** Mean questions: C 1.9, B 1.2, A 0. C asked more questions than A.

Full per-metric tables are in [`docs/experiment.md`](docs/experiment.md) and `results/summary.csv`. Per-run rows are in `results/runs.csv`.

## Caveats

- One design (`examples/orders`), one model (`claude-opus-5-6`), n = 3 per cell. Treat the intervals as a pilot signal.
- Runs 1–9 were sequential. Runs 10–27 used 3 workers. Wall-clock minutes are not strictly comparable across that split. Token, turn, question, and fidelity metrics are unaffected.
- pstack was tested through the community Claude Code port [PickleBoxer/pstack](https://github.com/PickleBoxer/pstack), not the original Cursor plugin.
- C is longer than B (~57% more words) because the real BoxSpec export repeats contracts across files.
- The runtime contract uses SQLite or in-memory storage. The suite scores HTTP contract fidelity, not production database migrations.
