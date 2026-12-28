---
name: boxspec
description: Draw systems as boxes and arrows with the boxspec MCP. Use when asked to draw, map or diagram a project, to study an existing codebase by its drawing, to detail the logic of an endpoint, to sketch an experiment, or to edit or tidy a .boxspec.json file.
---

# Drawing with boxspec

A drawing is good when the author understands the project from it at a glance. Every box and arrow has to earn its place.

The server's own instructions say how an edit works, and `describe_format` has the fields. This skill says what to draw. If the boxspec tools are missing, tell the author to register the server, as in "By MCP" of `docs/usage.md` in github.com/samuhs/boxspec, and stop.

## Steps

1. **Look.** Call `list_diagrams`. If the project already has a drawing, read it and go on in it, as in [A drawing that exists](#a-drawing-that-exists).
2. **Plan before the first edit.** From the code, list the projects, the boxes of each one, the external services, and every arrow as `from -> to: why`. Then cut the list to the **budget**: about 12 boxes outside systems, and about 6 arrows on each. Group until it fits. The plan is done when every box has an arrow or a reason to be alone, and every arrow has a reason of its own.
3. **Draw the overview**, in this order: projects, boxes, arrows, colors, line shape. Add boxes in the order of the main path, from who starts it to where it ends, because the page follows that order.
4. **Check.** Call `validate_diagram`, which only knows the format, and then `read_diagram`, to go through [the check](#the-check) on what was really saved. Fix what fails. The fields that you left empty show as open decisions, and that is fine in an overview.
5. **Stop at the overview** and offer the next step, such as the logic of the endpoint that matters most. Draw logic only when the author asks, with [references/logic.md](references/logic.md).

## Which box

| Box | Use it for | Use something else when |
|---|---|---|
| `system` | What runs on its own: an API, a worker, a front end, a command line tool. Also a third-party service. | It is a folder, a library or a class: that is a `component`, or nothing. |
| `endpoint` | A way into a system: a route, a socket, a webhook. | It is a function that only the system itself calls. |
| `database` in a system | Data that only this system reads and writes, files on disk too. | A second system reads it: put it outside. |
| `database`, `queue` outside | Data or messages that two or more systems share. Set the `owner` of a database. | One system uses it alone: put it inside. |
| `queue` | Messages that wait for a consumer: a topic, a stream, a job queue. | It is a list in memory, or a direct call. |
| `tool` | A function that a system offers to an AI agent. | People or programs call it: `endpoint`. |
| `component` | A part inside a system, when the author asks how it works inside. | You are drawing the overview. |
| `table` | Columns, when the author wants to study the data. | The names are enough: `entities` of the `database`. |

- **Endpoints of a big API**: in an overview of what exists, make one box for each resource or purpose, such as "Orders: list, create, cancel", with the routes in a note. An endpoint that is still to be built gets a box of its own, because its input and output will be exported.
- **Models, training, LLMs, prompts, datasets**: read [references/ml.md](references/ml.md) when the project trains, serves or judges a model, or when its use of an LLM is what the author wants to study. A call to an LLM service is otherwise an arrow to an external system.
- **A hypothesis to test**, instead of software: read [references/experiment.md](references/experiment.md).
- **`rectangle`, `circle`, `triangle`, `diamond`** are generic shapes, for steps of logic and reminders. A part of the software is always one of the boxes above.

## Group similar external services

Services that play the same role for the same system are **one box**, such as "Carriers (3)" or "Public data sources (8)". A box of its own is for a service that the author would name when explaining the project, such as the payment provider. Keep every name: one note for each service, with what comes from it and the file that calls it.

## Tidy arrows

- **One arrow for each reason.** Between the same two ends there is one arrow, and what else it carries goes in its notes. Two arrows between the same two systems must reach different endpoints for different reasons.
- **Point at the endpoint** that is called. Point at a whole system only when it has no endpoint in the drawing, as with an external service.
- **From who starts to who answers.** Data that comes back is part of the same arrow. A queue is the exception: `producer -> queue` and `queue -> consumer`.
- **In an overview, an arrow starts at the system**, not at one of its items.
- **Leave out what the place already says.** A database inside a system is used by that system, with no arrow.
- **Too many arrows on one box** means that its neighbours should be grouped. Do that before you reach for colors or line shapes.
- **Short words on an arrow**: `protocol` such as "HTTPS" or "WebSocket". The explanation goes in `notes`.

## Projects and colors

A **project** is what the author builds and names as one thing, often with several systems: "Store", "Back office". It is a frame around its boxes. Put every box that the author's team runs in a project. External services stay outside all of them. Give a project a name that none of its systems has, or the two compete for the same id.

**A color means a project**, the same in the whole drawing. Style the frame with the fill and the line, and its systems with the line only. Take the colors in this order:

| Project | `fillColor` | `lineColor` |
|---|---|---|
| 1, blue | `#dde8fc` | `#487cd4` |
| 2, green | `#d2eedc` | `#398d55` |
| 3, orange | `#fce3d1` | `#c6601c` |
| 4, purple | `#eee3fb` | `#9567ca` |
| 5, yellow | `#faecc0` | `#9b780d` |
| 6, red | `#fce0e3` | `#d64e5c` |
| External services, grey | `#e4e8ef` | `#757e8e` |

They can be read in light and in dark mode. With more than six projects, offer the author one drawing for each group of them. Arrows keep the color of the page, except for one path that the author asks you to highlight. The page already writes the status on each box, so it needs no color.

## Example

A store with two projects, three carriers in one box, and the colors. Each block is one edit. In a real drawing, names, `kind` and notes are in the language of the author.

```json
[
  { "op": "addProject", "name": "Store" },
  { "op": "addProject", "name": "Back office" },
  { "op": "add", "element": { "type": "system", "name": "web", "status": "existing", "project": "store", "kind": "frontend", "stack": "React", "notes": ["Code: web/src/main.tsx"] } },
  { "op": "add", "element": { "type": "system", "name": "orders-api", "status": "existing", "project": "store", "kind": "api", "notes": ["Code: api/main.py"] } },
  { "op": "add", "parent": "orders-api", "element": { "type": "endpoint", "name": "Orders", "notes": ["Routes: GET /orders, POST /orders, DELETE /orders/{id}", "Code: api/routes/orders.py"] } },
  { "op": "add", "parent": "orders-api", "element": { "type": "database", "name": "sessions", "technology": "Redis", "notes": ["Code: api/sessions.py"] } }
]
```

```json
[
  { "op": "add", "element": { "type": "system", "name": "stock-worker", "status": "existing", "project": "back-office", "kind": "worker", "notes": ["Code: worker/main.py"] } },
  { "op": "add", "element": { "type": "queue", "name": "order-events", "status": "existing", "project": "store", "technology": "RabbitMQ", "owner": "orders-api", "topics": [{ "name": "order.created" }], "notes": ["Code: api/events.py"] } },
  { "op": "add", "element": { "type": "database", "name": "shop-db", "status": "existing", "project": "store", "technology": "PostgreSQL", "owner": "orders-api", "entities": ["orders", "stock"], "notes": ["Code: api/db.py"] } },
  { "op": "add", "element": { "type": "system", "name": "Carriers (3)", "status": "existing", "kind": "external service", "notes": ["FastShip: prices and labels. Code: worker/fastship.py", "PostNow: prices. Code: worker/postnow.py", "BikeGo: same-day delivery. Code: worker/bikego.py"] } }
]
```

```json
[
  { "op": "connect", "from": "web", "to": "orders" },
  { "op": "connect", "from": "orders-api", "to": "shop-db" },
  { "op": "connect", "from": "orders-api", "to": "order-events" },
  { "op": "connect", "from": "order-events", "to": "stock-worker" },
  { "op": "connect", "from": "stock-worker", "to": "shop-db" },
  { "op": "connect", "from": "stock-worker", "to": "carriers-3" },
  { "op": "set", "target": { "kind": "relation", "id": "web-orders" }, "field": "protocol", "value": "HTTPS" }
]
```

```json
[
  { "op": "style", "target": { "kind": "project", "id": "store" }, "style": { "fillColor": "#dde8fc", "lineColor": "#487cd4" } },
  { "op": "style", "target": { "kind": "element", "id": "web" }, "style": { "lineColor": "#487cd4" } },
  { "op": "style", "target": { "kind": "element", "id": "orders-api" }, "style": { "lineColor": "#487cd4" } },
  { "op": "style", "target": { "kind": "project", "id": "back-office" }, "style": { "fillColor": "#d2eedc", "lineColor": "#398d55" } },
  { "op": "style", "target": { "kind": "element", "id": "stock-worker" }, "style": { "lineColor": "#398d55" } },
  { "op": "style", "target": { "kind": "element", "id": "carriers-3" }, "style": { "fillColor": "#e4e8ef", "lineColor": "#757e8e" } }
]
```

## The line shape

`elbow` lines turn around the boxes, and `curved` ones, the default, can pass over them. In a drawing that you created, ask for `elbow` **in an edit of its own**, after the arrows:

```json
[{ "op": "set", "target": { "kind": "diagram" }, "field": "lineShape", "value": "elbow" }]
```

An older boxspec does not know this field and refuses the edit. Then go on without it: the drawing is complete, and there is nothing to retry or to tell. If it was accepted, one arrow can still have another shape, such as a `straight` one between two neighbours of the example:

```json
[{ "op": "style", "target": { "kind": "relation", "id": "web-orders" }, "style": { "lineShape": "straight" } }]
```

## A drawing that exists

It belongs to the author. Change what was asked, and keep the rest: names, notes, questions, places, colors and line shape.

- Rename or correct a box with `set`. Removing it and adding it again loses its place, its colors and its arrows.
- Color only the boxes that you add, and with the color that their project already has.
- A question of the author stays until the author answers it. When the code answers it, add what you found to `notes` and say so in your reply.
- When the drawing is untidy, say what you would group or remove, and do it once the author agrees.

## The check

Read the drawing back and go through each box and each arrow:

- Each box outside systems is in one project with its color, or is external and grey.
- No box is over the budget of arrows, or you can say why.
- No two arrows have the same two ends, and none points at a system that has the right endpoint.
- Similar external services are in one box, with all their names in its notes.
- Each file named in a note is one that you opened, written in full from the root, also in the middle of a sentence: `src/orders/service.ts`, and not `service.ts`.
