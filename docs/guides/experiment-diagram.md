# Experiment drawings

An experiment drawing is a `*.boxspec.json` file with `"diagramKind": "experiment"`. When `diagramKind` is absent, the file is an architecture drawing. `formatVersion` stays `1`. There is no migration.

The worked example is [`examples/smote/smote.boxspec.json`](../../examples/smote/smote.boxspec.json), with the generated [`to-doc.md`](../../examples/smote/export/to-doc.md) and [`experiment-pipeline.md`](../../examples/smote/export/experiment-pipeline.md). Field lists and validation messages are also in the [format guide](../guia-do-formato.md).

Prepare the repository once, from its root, with Node.js 22 or newer:

```sh
npm ci
npm run build
```

## Create an experiment drawing

Write a file with `formatVersion`, `name` and `"diagramKind": "experiment"`. Experiment boxes go in `elements`. A new file created by `open` has no `diagramKind`, so it starts as architecture.

On the screen, **Diagram kind** switches between Architecture and Experiment and writes `diagramKind`. The switch is refused while the drawing still has boxes of the other kind.

```sh
node dist/cli/main.js open examples/smote/smote.boxspec.json
```

The status bar counts the boxes of the experiment, the relations and any shapes, flows or projects. It does not call those boxes shared resources. With nothing selected, the fields hint says to drag a box, the shapes hint says to drag a shape to the drawing, and the quick-text line shows an experiment example such as `baseline: logistic regression`.

On an experiment drawing the palette shows **Generic** first, then the **Experiment** group. The nine types, all in the teal experiment color, are:

| Palette | `type` | Role |
|---|---|---|
| Hypothesis | `hypothesis` | Falsifiable statement, H0, H1 and minimum effect of interest |
| Premises | `premises` | Assumptions, each with how to check it |
| Data | `data` | Source, time window, analysis unit, target, split (`random`, `temporal` or `group`) and leakage rules |
| Baseline | `baseline` | What wins today, with a reference number when there is one |
| Variant | `variant` | One change against the baseline. Variants may repeat |
| Metric | `metric` | One primary metric, secondaries and guardrails, each with a direction and an optional online mark |
| Protocol | `protocol` | Seeds, repetitions, resampling, confidence level and compute budget |
| Decision criterion | `decisionCriterion` | Pre-registered rule. Drawn as a diamond with the label "Decision criterion" |
| Result | `result` | Value, interval and verdict, filled after the run |

There is one experiment per drawing: at most one box of each type, except `variant`. Mixing an architecture box into an experiment drawing, or an experiment box into an architecture drawing, is a validation error.

## Verdict arrows and condition

A branch arrow is a relation with `verdict` (`confirma`, `refuta` or `inconclusivo`) and an optional one-line `condition`. It leaves only the decision criterion or the result. The screen shows the verdict and the condition, for example `confirma: AUC ≥ 0,85`. When the drawing is zoomed out, that label stays readable on the screen. If a label would cover a box, it is hidden and the same text is in the tooltip of the arrow.

| Verdict | Line | Glyph |
|---|---|---|
| `confirma` | solid | ✓ |
| `refuta` | dashed | × |
| `inconclusivo` | dotted | ? |

The SMOTE example draws the three branches from the decision criterion:

```json
{ "id": "yes", "from": "c", "to": "ship", "verdict": "confirma", "condition": "AUC ≥ 0,85" }
```

## Validation rules and open decisions

```sh
node dist/cli/main.js validate examples/smote/smote.boxspec.json
```

`validate` lists open decisions after `is valid.` Open decisions do not block export.

- Hypothesis, Data and Decision criterion missing from the drawing are open decisions. Empty important fields on those boxes, and on the other experiment boxes, are open decisions too. Experiment fields do not accept "not applicable".
- The decision criterion needs exactly one branch arrow per verdict. A missing verdict is an open decision (`branch confirma not defined`, and the same for `refuta` and `inconclusivo`). Two arrows with the same verdict from the same box are a validation error.
- The same branch rule applies to Result when it is filled (`value`, `interval` or `verdict`). An empty or absent Result never raises a missing-branch open decision.
- On the screen, a missing verdict puts the ink open-decision mark on the decision criterion, and on a filled Result, with a tooltip such as `falta: inconclusivo`. A duplicated verdict uses the validation-error style.
- Dataset `pii` on an architecture drawing is `true` or `false` and never accepts N/A.

## Export the to-doc doc and the experiment-pipeline file

```sh
node dist/cli/main.js export examples/smote/smote.boxspec.json
```

The command writes `export/to-doc.md` and `export/experiment-pipeline.md` next to the diagram, plus `export/boxspec-source.json`. `--format agent-compact` writes the same two experiment files.

- The to-doc doc is the pre-registration. Resultado never enters it, and the export never fills Resultado.
- In the pipeline, E1 is the baseline. Each variant is an En with `Blocked by: E1` and `Status: not-implemented`. `Result` appears only when Resultado is already filled; the status is then `completed`.

`Export` on the screen writes the same files.
