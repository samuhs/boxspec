import { useMemo, useState } from "react";
import { isSystem, listOpenDecisions, type Diagram } from "../core/index.js";
import { CopyButtons } from "./copy-buttons.js";
import { Drawing } from "./drawing.js";
import { Notice } from "./notice.js";
import { readDecision } from "./decision-text.js";

/** The whole screen of a valid diagram: the drawing, what is still open and what can be taken from it. */
export function Sheet({ diagram, file }: { diagram: Diagram; file: string }) {
  const decisions = useMemo(() => listOpenDecisions(diagram).map(({ text }) => text), [diagram]);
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

      <main aria-label="Diagram">
        {diagram.elements.length > 0 ? (
          <Drawing diagram={diagram} />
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
