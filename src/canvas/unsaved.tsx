import { useId, useState, type ReactNode } from "react";
import type { Session, SessionState, Unsaved as UnsavedChange } from "./session.js";

/** What the author did and is not in the file, with a way to copy it. Nothing here goes away by itself. */
export function Unsaved({ session, state: { trouble, pending, unsaved } }: { session: Session; state: SessionState }) {
  return (
    <div>
      {trouble && (
        <Changes title={titleOf(trouble.kind, pending.length)} changes={pending}>
          {trouble.kind === "failed" && (
            <button type="button" onClick={session.retry}>
              Try again
            </button>
          )}
          <button type="button" onClick={session.load}>
            Reload
          </button>
          <p>
            {trouble.kind === "failed"
              ? trouble.message
              : pending.length > 0
                ? "Nothing was overwritten, and what is above did not go in. Reload to go on from the file as it is now: this list stays."
                : "Reload to go on from the file as it is now."}
          </p>
        </Changes>
      )}
      {unsaved.length > 0 && (
        <Changes title={`${these(unsaved.length)} not in the file.`} changes={unsaved}>
          <button type="button" onClick={session.discardUnsaved}>
            Discard
          </button>
        </Changes>
      )}
    </div>
  );
}

function titleOf(kind: "conflict" | "failed", changes: number): string {
  if (kind === "conflict") return "The file was changed outside this page.";
  return changes > 0 ? `${these(changes)} not saved.` : "The file could not be read.";
}

function these(changes: number): string {
  return changes === 1 ? "This change is" : "These changes are";
}

interface ChangesProps {
  title: string;
  changes: (Pick<UnsavedChange, "summary"> & Partial<UnsavedChange>)[];
  /** What else can be done. */
  children: ReactNode;
}

function Changes({ title, changes, children }: ChangesProps) {
  const id = useId();
  const text = changes.map(({ summary }) => summary).join("\n");
  // With the text it is about, because another change may come after it.
  const [copied, setCopied] = useState({ text: "", result: "" });
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied({ text, result: "Copied." }),
      () => setCopied({ text, result: "The browser did not allow the copy. Select the text and copy it by hand." }),
    );
  return (
    <section className="unsaved" role="alert" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {changes.length > 0 && (
        <ul>
          {changes.map(({ summary, messages = [] }, index) => (
            <li key={index}>
              {summary}
              {messages.length > 0 && <p className="refusal">{messages.join(" ")}</p>}
            </li>
          ))}
        </ul>
      )}
      {/* Leaving a field saves it, which can add a line above and move the button before the end of a click. */}
      <div
        className="unsaved-actions"
        onMouseDown={(event) => (event.target as HTMLElement).closest("button") && event.preventDefault()}
      >
        {changes.length > 0 && (
          <button type="button" onClick={copy}>
            Copy
          </button>
        )}
        {children}
        {copied.text === text && <p>{copied.result}</p>}
      </div>
    </section>
  );
}
