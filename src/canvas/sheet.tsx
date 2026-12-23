import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isSystem, listOpenDecisions, type Diagram, type Item, type SharedResource, type System } from "../core/index.js";
import { CopyButtons } from "./copy-buttons.js";
import { Drawing } from "./drawing.js";
import { Notice } from "./notice.js";
import { readDecision } from "./decision-text.js";
import type { Session } from "./session.js";
import { Toolbar } from "./toolbar.js";

/** The whole screen of a valid diagram: the drawing, what is still open and what can be taken from it. */
export function Sheet({ diagram, file, session }: { diagram: Diagram; file: string; session: Session }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const decisions = useMemo(() => listOpenDecisions(diagram).map(({ text }) => text), [diagram]);
  const [selectedId, setSelectedId] = useState<string>();
  const selected = useMemo(() => findBox(diagram, selectedId), [diagram, selectedId]);
  const drawing = useRef<HTMLElement>(null);
  const focusBox = (id: string) =>
    drawing.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.focus();
  const [showsDecisions, setShowsDecisions] = useState(true);

  return (
    <div className="sheet">
      <header className="title-block">
        <h1>{diagram.name}</h1>
        {diagram.objective && (
          <p className="objective" title={diagram.objective}>
            {diagram.objective}
          </p>
        )}
        <p className="file">
          <span>{file}</span>
          <span>{describeSize(diagram)}</span>
        </p>
      </header>

      <Toolbar session={session} state={state} selected={selected} onFocusBox={focusBox} />

      <main aria-label="Diagram" ref={drawing}>
        {diagram.elements.length > 0 ? (
          <Drawing
            diagram={diagram}
            selected={selected?.id}
            canMove={!state.trouble}
            onSelect={setSelectedId}
            onPlace={(layout) => session.edit([{ op: "place", layout }])}
          />
        ) : (
          <Notice title="This diagram is empty.">
            <p>
              Add systems to <code>{file}</code> and reload this page.
            </p>
          </Notice>
        )}
      </main>

      {showsDecisions && decisions.length > 0 && (
        <div id="open-decisions" className="decisions" tabIndex={0} role="region" aria-label="Open decisions">
          <ul aria-label="Open decisions">
            {decisions.map((text, index) => (
              <Decision key={index} text={text} />
            ))}
          </ul>
        </div>
      )}

      <footer className="bar">
        {decisions.length > 0 ? (
          <button
            type="button"
            className="decisions-toggle"
            aria-expanded={showsDecisions}
            aria-controls="open-decisions"
            onClick={() => setShowsDecisions(!showsDecisions)}
          >
            {count(decisions.length, "open decision")}
          </button>
        ) : (
          <p className="all-decided">No open decisions</p>
        )}
        <CopyButtons diagram={diagram} />
      </footer>
    </div>
  );
}

/** What has the id: a system, an item or a shared resource. */
function findBox(diagram: Diagram, id: string | undefined): System | SharedResource | Item | undefined {
  const boxes = diagram.elements.flatMap((element) => [element, ...(isSystem(element) ? (element.items ?? []) : [])]);
  return boxes.find((box) => box.id === id);
}

function Decision({ text }: { text: string }) {
  const { subject, question } = readDecision(text);
  return (
    <li>
      {subject}
      {question !== undefined && <span className="question">{question}</span>}
    </li>
  );
}

function describeSize(diagram: Diagram): string {
  const systems = diagram.elements.filter(isSystem).length;
  const resources = diagram.elements.length - systems;
  return [
    count(systems, "system"),
    ...(resources ? [count(resources, "shared resource")] : []),
    count(diagram.relations?.length ?? 0, "relation"),
  ].join(", ");
}

function count(amount: number, name: string): string {
  return `${amount} ${name}${amount === 1 ? "" : "s"}`;
}
