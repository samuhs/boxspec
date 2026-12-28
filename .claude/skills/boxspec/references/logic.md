# The logic of an endpoint

For when the author asks how something works inside. Take one endpoint, or one other item, at a time.

- **One step is one idea**, in a few words that the author would use: "in stock?", not the name of a function. Say what is decided or changed, and leave out logging, parsing and plumbing. About 12 steps is the most that reads well. Past that, join steps, or offer the second half as another drawing of logic.
- **The shape says the kind of step**: `rectangle` for an action, `diamond` for a question, `circle` for an end, `triangle` for a reminder or a danger that is not a step.
- **Each way out of a `diamond` has a label**, such as "yes" and "no". Set it on the flow, after the step.
- **`addShape` with `from` also draws the flow** to the new step. Use `connect` only to go back, or to join two paths.
- **The arrows of the overview already say who calls whom.** Name the other system in the text of the step, with no new arrow to its box.
- **A `component`** is for a part that lasts, such as "price calculator", and a step is for something that happens. Draw components when the question is "what is it made of", and steps when it is "what happens".
- **The files** that the logic came from go in the notes of the endpoint, together with the notes that are there.

The id of a step comes from its text. Keep the texts of one edit short and different, or connect in a later edit.

```json
[
  { "op": "addShape", "shape": "diamond", "text": "in stock?", "from": "orders" },
  { "op": "addShape", "shape": "rectangle", "text": "save the order", "from": "in-stock" },
  { "op": "addShape", "shape": "circle", "text": "answer 201", "from": "save-the-order" },
  { "op": "addShape", "shape": "circle", "text": "answer 409", "from": "in-stock" },
  { "op": "set", "target": { "kind": "flow", "id": "in-stock-save-the-order" }, "field": "label", "value": "yes" },
  { "op": "set", "target": { "kind": "flow", "id": "in-stock-answer-409" }, "field": "label", "value": "no" }
]
```

Before you finish, follow every path from the endpoint: each one ends in a `circle`, or goes back to a step.
