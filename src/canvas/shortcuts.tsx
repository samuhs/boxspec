import { useRef } from "react";
import { BOX_KINDS } from "../core/index.js";
import { IconButton } from "./icon-button.js";

const KEYS: [keys: string[], result: string][] = [
  [["Enter"], "In the drawing or in a box: goes to the line. In the line, or in the text of a shape: applies it"],
  [["Shift+Enter"], "In the line: starts another one. They are applied together. In the text of a shape: breaks the line"],
  [["Esc"], "In the line: goes from an arrow or a step to where it starts, from an item to its system, from there to its project, and then to the drawing"],
  [["Tab"], "Goes to the next box, project, shape or arrow. In the line: goes to the suggestions"],
  [["F4"], "Goes to the fields of what is selected and, from there, to its box"],
  [["F2"], "Renames the box, or edits the text of the shape. Esc keeps what it had"],
  [["←", "↑", "→", "↓"], "In the shapes: go from one to another. Enter adds it to the selected system or, without one, to the drawing. A generic one goes after the selected box"],
  [["←", "→"], "In the colors at the top of the fields: go from one to another. Shift+Tab from the first field gets there"],
  [["Space"], "Collapses or expands a system"],
  [["Delete", "Backspace"], "Removes the box, shape or arrow. Of a project, only the frame"],
  [["Ctrl+Z", "Ctrl+Shift+Z"], "Undoes and redoes (Cmd on a Mac)"],
];

/** The guide has the same lines. */
const LINES: [place: string, lines: string[], result: string][] = [
  ["Drawing or project", ["orders-api: Python, FastAPI"], "System with its stack"],
  ["Drawing or project", ["db rates: PostgreSQL", "queue events: RabbitMQ"], "Shared resource with its technology"],
  ["Drawing", ["project: Loja"], "Project, with an empty frame"],
  ["System", ["POST /orders"], "Endpoint: an HTTP method and a route"],
  ["System", ["endpoint Quote: gRPC"], "Endpoint with its protocol"],
  ["System", ["OrderService: valida estoque"], "Component with its responsibility"],
  ["System", ["tool find_orders: busca pedidos"], "Tool with its description"],
  ["System", ["db orders-db: PostgreSQL", "queue jobs: Redis"], "Database or queue of the system"],
  ["System", ["stack: Python, FastAPI", "repo: orders"], "Field of the system"],
  ["System or component", ["kind: worker"], `What the box is: ${BOX_KINDS.join(", ")} or another text`],
  ["Endpoint or tool", ["in: sku string*, coupon string?"], "Input: * is required, ? is optional, no mark is not decided"],
  ["Endpoint or tool", ["out: order_id string*"], "Output"],
  ["Endpoint", ["err: 409: sem estoque"], "Adds an error"],
  ["Endpoint", ["auth: Bearer JWT"], "Authentication"],
  ["Database", ["entities: orders, coupons"], "Entities"],
  ["Queue", ["topic order.created: order_id string*"], "Adds a topic, or changes the one with that name"],
  ["Shared resource", ["owner: orders-api"], "Owner, by its name"],
  ["System or endpoint", ["req p95: 300 ms"], "Adds a requirement, or changes the one with that name"],
  ["Any box", ["-> stock-api GET /stock/{sku}"], "Relation to another box, by its name"],
  ["Any box or shape", ["step valida estoque"], "Rectangle after it, linked by a flow, to describe the logic"],
  ["Any box or shape", ["-> valida estoque"], "Flow to a shape, by its text"],
  ["System, shared resource or shape", ["project: Loja"], "Puts it in the project, which is created if there is none"],
  ["Flow", ["label: sim"], "What is written on it"],
  ["Relation", ["protocol: gRPC", "sync", "async", "timeout: 1 s", "fail: recusa com 503"], "Data of the relation"],
  ["Relation between systems", ["case: sku sem estoque: pedido recusado"], "Adds a case to verify, with its result"],
  ["Any box", ["status: change"], "Status"],
  ["Anywhere", ["note: …", "? …"], "Business note, question of the author"],
  ["Field that accepts it", ["auth: n/a"], "Does not apply"],
];

/** A button that shows what the keys do and what can be typed in the line. */
export function Shortcuts() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <IconButton icon="keyboard" label="Shortcuts" tip="left" onClick={() => dialog.current?.showModal()} />
      <dialog ref={dialog} className="shortcuts" aria-labelledby="shortcuts-title">
        <h2 id="shortcuts-title">Shortcuts</h2>
        {/* First, because the list opens where the keyboard goes. */}
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <table>
          <caption>Keys</caption>
          <tbody>
            {KEYS.map(([keys, result]) => (
              <tr key={result}>
                <th scope="row">
                  {keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </th>
                <td>{result}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table>
          <caption>Quick text</caption>
          <thead>
            <tr>
              <th scope="col">Where</th>
              <th scope="col">Type</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {LINES.map(([place, lines, result]) => (
              <tr key={`${place} ${lines[0]}`}>
                <td>{place}</td>
                <td>
                  {lines.map((line) => (
                    <code key={line}>{line}</code>
                  ))}
                </td>
                <td>{result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </dialog>
    </>
  );
}
