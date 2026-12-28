# An experiment

An experiment is a drawing of another kind, with boxes of its own: one drawing for each hypothesis. Set the kind while the drawing is empty, and call `describe_format` with `diagramKind` "experiment".

| Box | What it answers | Take care |
|---|---|---|
| `hypothesis` | What could turn out to be false? | One claim, with the smallest effect that matters. |
| `premises` | What is taken as true? | Each one with a way to check it. |
| `data` | What is it tested on? | Say how leakage is avoided. |
| `baseline` | What has to be beaten? | What wins today, and not a weak version of it. |
| `variant` | What is the one thing that changes? | Two changes are two boxes. Also the action after each verdict. |
| `metric` | How is it measured? | One primary metric. The others do not decide. |
| `protocol` | How is it run? | Seeds, repetitions and how the interval is made. |
| `decisionCriterion` | Which result leads to which action? | Written before the run. |
| `result` | What came out? | Only after a run, with its real numbers. |

The boxes need no arrows between them. **Arrows are for the branches**: three from the `decisionCriterion`, one for each verdict, to the box of what is done then. What the author has not decided, such as the smallest effect, is a question for the author and not a number of yours.

```json
[
  { "op": "set", "target": { "kind": "diagram" }, "field": "diagramKind", "value": "experiment" },
  { "op": "add", "element": { "type": "hypothesis", "name": "Free delivery raises orders", "questions": ["What is the smallest effect that matters?"] } },
  { "op": "add", "element": { "type": "decisionCriterion", "name": "Decision", "rule": "The whole interval is above the smallest effect" } },
  { "op": "add", "element": { "type": "variant", "name": "Launch it", "change": "free delivery for everyone" } },
  { "op": "add", "element": { "type": "variant", "name": "Keep paid", "change": "delivery stays as it is" } },
  { "op": "add", "element": { "type": "variant", "name": "Run longer", "change": "two more weeks" } },
  { "op": "connect", "from": "decision", "to": "launch-it" },
  { "op": "connect", "from": "decision", "to": "keep-paid" },
  { "op": "connect", "from": "decision", "to": "run-longer" }
]
```

```json
[
  { "op": "set", "target": { "kind": "relation", "id": "decision-launch-it" }, "field": "verdict", "value": "confirma" },
  { "op": "set", "target": { "kind": "relation", "id": "decision-keep-paid" }, "field": "verdict", "value": "refuta" },
  { "op": "set", "target": { "kind": "relation", "id": "decision-run-longer" }, "field": "verdict", "value": "inconclusivo" }
]
```
