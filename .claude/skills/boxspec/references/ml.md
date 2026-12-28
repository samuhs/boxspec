# Machine learning and LLM boxes

Use the ones that the project really has. An empty box for a stage that does not exist reads as a promise.

| Box | Use it for | Use something else when |
|---|---|---|
| `model` | A model that predicts, ranks or classifies, of the team or called as an API. | It writes text from a prompt: `llm`. |
| `llm` | A language model that a system uses, with the one it chose. | You only need to show that a provider is called: an external `system`. |
| `prompt` | A prompt that is kept and versioned as a part of the project. | It is one line in the code: a note of the `llm`. |
| `training` | What makes a new version of a `model`. | It only prepares data: a `system`, such as a DAG. |
| `evaluation` | The test that a model must pass before it is promoted. | It is an ordinary software test: leave it out. |
| `monitoring` | What is watched in production, with a threshold and an action. | It is a dashboard with no action: a note. |
| `dataset` | Data or features that training or a model reads, shared by systems. | It is the database of an application: `database`. |
| `modelRegistry` | Where versions of models are kept and promoted. | It is one file in the repository: a note of the `model`. |
| `vectorStore` | Embeddings that are searched by similarity. | It is a table that is searched by key: `database`. |

- **Serving** is an ordinary `endpoint` with an arrow to its `model`. Fields such as `serving` are only accepted when that arrow exists, so set them after `connect`.
- **Follow the life of the model** with the arrows: `training` reads the `dataset` and writes to the `modelRegistry`, and `evaluation` judges the `model`.
- **An `llm` and its provider**: the `llm` is inside the system that calls it, and one arrow goes from it to the external system of the provider. That arrow takes the place of the one from the whole system.

```json
[
  { "op": "add", "element": { "type": "system", "name": "ranker", "status": "existing", "project": "store", "kind": "api", "notes": ["Code: ranker/app.py"] } },
  { "op": "add", "parent": "ranker", "element": { "type": "endpoint", "name": "POST /score", "notes": ["Code: ranker/app.py"] } },
  { "op": "add", "parent": "ranker", "element": { "type": "model", "name": "offer-ranker", "task": "rank offers", "modelType": "own", "notes": ["Code: ranker/model.py"] } },
  { "op": "add", "parent": "ranker", "element": { "type": "training", "name": "nightly fit", "trigger": "every night", "notes": ["Code: ranker/fit.py"] } },
  { "op": "add", "element": { "type": "dataset", "name": "offers", "status": "existing", "project": "store", "owner": "ranker", "notes": ["Code: ranker/features.py"] } }
]
```

```json
[
  { "op": "connect", "from": "orders-api", "to": "post-score" },
  { "op": "connect", "from": "post-score", "to": "offer-ranker" },
  { "op": "connect", "from": "nightly-fit", "to": "offers" },
  { "op": "set", "target": { "kind": "element", "id": "post-score" }, "field": "serving", "value": "online" }
]
```
