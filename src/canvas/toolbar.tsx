import { useEffect, useRef } from "react";
import type { Item, SharedResource, System } from "../core/index.js";
import type { Draft, Session, SessionState } from "./session.js";

/** What the author can select. */
export type Box = System | SharedResource | Item | { type: "relation"; id: string; name: string };

export interface BoxActions {
  /** A relation has no name. */
  rename?: () => void;
  remove: () => void;
  /** Collapses or expands a system that has items. */
  toggle?: () => void;
  isClosed?: boolean;
}

interface Props {
  session: Session;
  state: SessionState;
  selected: Box | undefined;
  /** Undefined while nothing can be changed. */
  actions: BoxActions | undefined;
  /** Gives the keyboard back to a box, after its name was typed. */
  onFocusBox: (id: string) => void;
}

/** What can be done to the diagram, and what happened to the last change. */
export function Toolbar({ session, state, selected, actions, onFocusBox }: Props) {
  const undo = useRef<HTMLButtonElement>(null);
  const isStopped = state.trouble !== undefined;
  return (
    <div className="toolbar" role="group" aria-label="Edit">
      <button ref={undo} type="button" disabled={isStopped} onClick={session.undo}>
        Undo
      </button>
      <button type="button" disabled={isStopped} onClick={session.redo}>
        Redo
      </button>
      {state.draft ? (
        <RenameForm session={session} draft={state.draft} onFocusBox={onFocusBox} />
      ) : selected ? (
        <>
          <p className="selected-box" title={selected.name}>
            <span className="kind">{selected.type}</span>
            {selected.name}
          </p>
          {selected.type !== "relation" && (
            <button type="button" disabled={!actions} aria-keyshortcuts="F2" onClick={actions?.rename}>
              Rename <kbd aria-hidden="true">F2</kbd>
            </button>
          )}
          {actions?.toggle && (
            <button type="button" aria-keyshortcuts="Space" onClick={actions.toggle}>
              {actions.isClosed ? "Expand" : "Collapse"} <kbd aria-hidden="true">Space</kbd>
            </button>
          )}
          <button type="button" disabled={!actions} aria-keyshortcuts="Delete" onClick={actions?.remove}>
            Remove <kbd aria-hidden="true">Del</kbd>
          </button>
        </>
      ) : (
        <p className="hint">Select a box or an arrow to change it. Drag a system or shared resource to move it.</p>
      )}
      <p role="status">{isStopped ? "" : state.pending.length > 0 ? "Saving…" : state.done?.summary}</p>
      {state.pending.length === 0 && state.done?.isRemoval && !isStopped && (
        <UndoRemoval
          onUndo={() => {
            session.undo();
            undo.current?.focus(); // This button leaves, and the keyboard needs a place to go on from.
          }}
        />
      )}
    </div>
  );
}

/** The box that had the keyboard is gone, so this takes it, unless the author is already somewhere else. */
function UndoRemoval({ onUndo }: { onUndo: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" onClick={onUndo}>
      Undo removal
    </button>
  );
}

function RenameForm({ session, draft, onFocusBox }: Pick<Props, "session" | "onFocusBox"> & { draft: Draft }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  return (
    <form
      className="rename"
      onSubmit={(event) => {
        event.preventDefault();
        session.finishRename();
        if (!session.getState().draft) onFocusBox(draft.id);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        session.cancelRename();
        onFocusBox(draft.id);
      }}
    >
      <label htmlFor="new-name">
        New name of {draft.type} <b>{draft.oldName}</b>
      </label>
      <input
        id="new-name"
        ref={input}
        aria-label="New name"
        aria-describedby="new-name-problem"
        aria-invalid={draft.messages.length > 0}
        value={draft.name}
        onChange={(event) => session.typeName(event.target.value)}
        // Whoever goes on to something else meant the name to stay.
        onBlur={session.finishRename}
      />
      <p id="new-name-problem" role="alert" className="refusal">
        {draft.messages.join(" ")}
      </p>
    </form>
  );
}
