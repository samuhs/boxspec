import { useRef } from "react";
import { flushSync } from "react-dom";
import type { Diagram } from "../core/index.js";
import { NAME, partOf, problemsAt, saving, THE_DIAGRAM, typedValue } from "./fields.js";
import { Refused } from "./refused.js";
import { isDraftOf, type Session, type SessionState } from "./session.js";

interface Props {
  session: Session;
  state: SessionState;
  diagram: Diagram;
  /** Whether it is being typed here. The same text is in the fields of the diagram. */
  isEditing: boolean;
  onEditing: (isEditing: boolean) => void;
}

const FIELD = NAME.field;

/** The name of the diagram, which a click makes a field. */
export function DiagramName({ session, state, diagram, isEditing, onEditing }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const draft = state.fields.find((other) => isDraftOf(other, THE_DIAGRAM, FIELD));
  const problem = draft && problemsAt(partOf(diagram, THE_DIAGRAM)!, NAME, draft.shown, draft.messages).get(FIELD);
  const isWrong = draft !== undefined && problem !== undefined;
  /** With the keyboard back in the name. */
  const stop = () => {
    flushSync(() => onEditing(false));
    place.current?.querySelector("button")?.focus();
  };
  if (!isEditing) {
    return (
      <div ref={place} className="diagram-name">
        <h1>
          <button type="button" title="Rename the diagram" disabled={state.trouble !== undefined} onClick={() => onEditing(true)}>
            {diagram.name}
          </button>
        </h1>
      </div>
    );
  }
  return (
    <div
      ref={place}
      className="diagram-name"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        // One that is refused stays with the fields, which say so.
        session.finishField(THE_DIAGRAM, FIELD);
        onEditing(false);
      }}
    >
      <input
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        aria-label="Diagram name"
        aria-invalid={isWrong}
        aria-describedby={isWrong ? "diagram-name-problem" : undefined}
        autoComplete="off"
        spellCheck={false}
        readOnly={state.trouble !== undefined}
        value={(draft?.shown as string | undefined) ?? diagram.name}
        onChange={({ target: { value } }) =>
          session.typeField({
            target: THE_DIAGRAM,
            title: "the diagram",
            field: FIELD,
            shown: value,
            operation: saving(THE_DIAGRAM, FIELD, typedValue(NAME, value, diagram.name)),
          })
        }
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") session.discardField(THE_DIAGRAM, FIELD);
          else if (event.key === "Enter") session.finishField(THE_DIAGRAM, FIELD);
          else return;
          event.preventDefault(); // Enter would go on to the button that takes the keyboard.
          if (!session.getState().fields.some((other) => isDraftOf(other, THE_DIAGRAM, FIELD))) stop();
        }}
      />
      {isWrong && (
        // Its buttons leave with the problem, and the keyboard goes back to the name. A press on it does not leave the name.
        <div className="name-problem card" tabIndex={-1} onClick={() => place.current?.querySelector("input")?.focus()}>
          <Refused session={session} draft={draft} label="diagram name">
            <p id="diagram-name-problem" role="alert" className="refusal">
              {problem}
            </p>
          </Refused>
        </div>
      )}
    </div>
  );
}
