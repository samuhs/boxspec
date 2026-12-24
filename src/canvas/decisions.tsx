import type { OpenDecision } from "../core/index.js";
import { Icon, IconButton } from "./icon-button.js";

interface Props {
  decisions: OpenDecision[];
  isOpen: boolean;
  onToggle: (isOpen: boolean) => void;
}

/** How many there are, in one line. It opens the list. */
export function DecisionsToggle({ decisions, isOpen, onToggle }: Props) {
  const { length } = decisions;
  if (length === 0) {
    return (
      <p className="all-decided">
        <Icon name="done" />
        No open decisions
      </p>
    );
  }
  return (
    <button
      type="button"
      className="decisions-toggle"
      aria-expanded={isOpen}
      aria-controls="open-decisions"
      onClick={() => onToggle(!isOpen)}
    >
      {length === 1 ? "1 open decision" : `${length} open decisions`}
    </button>
  );
}

/** It stays open while the author answers one after the other. */
export function Decisions({ decisions, onToggle, onOpen }: Omit<Props, "isOpen"> & { onOpen: (decision: OpenDecision) => void }) {
  const close = () => {
    onToggle(false);
    document.querySelector<HTMLElement>(".decisions-toggle")?.focus();
  };
  return (
    <section
      id="open-decisions"
      className="decisions card"
      aria-label="Open decisions"
      onKeyDown={(event) => event.key === "Escape" && close()}
      // Leaving the quick text makes it smaller, which would move this before the end of a click.
      onMouseDown={(event) => (event.target as HTMLElement).closest("button") && event.preventDefault()}
    >
      <header>
        <h2>Open decisions</h2>
        <p>Choose one to fill it in.</p>
        <IconButton icon="close" label="Close open decisions" tip="left" onClick={close} />
      </header>
      <ul aria-label="Open decisions">
        {decisions.map((decision, index) => (
          <Decision key={index} decision={decision} onOpen={() => onOpen(decision)} />
        ))}
      </ul>
    </section>
  );
}

function Decision({ decision: { text, question }, onOpen }: { decision: OpenDecision; onOpen: () => void }) {
  // It is an entry of a Markdown list. A question with several lines has them in a code fence, below the first line.
  const [subject, ...fenced] = text.slice(2).split("\n");
  return (
    <li>
      <button
        type="button"
        // Leaving a field saves it, which can take a decision out of this list. That would move
        // the others before the end of a click, so this does not wait for it.
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          onOpen();
        }}
        onClick={(event) => event.detail === 0 && onOpen()}
      >
        {subject}
        {fenced.length > 0 && <span className="question">{question!.text}</span>}
      </button>
    </li>
  );
}
