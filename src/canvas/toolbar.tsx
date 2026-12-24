import { useEffect, useRef, type ReactNode } from "react";
import type { Diagram } from "../core/index.js";
import { CopyButtons } from "./copy-buttons.js";
import { ExportButton } from "./export-button.js";
import { IconButton } from "./icon-button.js";
import type { Session, SessionState } from "./session.js";

export interface BoxActions {
  /** Of a name or, in a shape, of the text. A relation or flow has none. */
  rename?: () => void;
  remove: () => void;
  /** Collapses or expands a system that has items. */
  toggle?: () => void;
  isClosed?: boolean;
}

/** What the mouse does in the drawing. "paint" gives the style of a box to others. */
export type MouseMode = "select" | "pan" | "link" | "paint";

interface Props {
  session: Session;
  state: SessionState;
  diagram: Diagram;
  /** The name of the file and how much there is in it. */
  about: ReactNode;
  /** The type of what is selected, such as "system", "relation" or "shape". */
  selected: string | undefined;
  /** Undefined while nothing can be changed. */
  actions: BoxActions | undefined;
  mode: MouseMode;
  onMode: (mode: MouseMode) => void;
  /** The two panels at the sides, and whether each one is open. */
  hasPalette: boolean;
  onPalette: (isOpen: boolean) => void;
  hasPanel: boolean;
  onPanel: (isOpen: boolean) => void;
}

/** What the diagram is, what can be done to it, and what happened to the last change. */
export function Toolbar(props: Props) {
  const { session, state, diagram, about, selected, actions, mode, onMode } = props;
  const undo = useRef<HTMLButtonElement>(null);
  const isStopped = state.trouble !== undefined;
  const working =
    state.pending.length > 0 ? "Saving…" : state.exported?.outcome === "working" ? "Exporting…" : undefined;
  const status = isStopped ? "" : (working ?? state.done?.summary);
  return (
    <header className="toolbar">
      <div className="toolbar-start">
        <Logo />
        <div className="title-block">
          <h1 title={diagram.name}>{diagram.name}</h1>
          {diagram.objective && (
            <p className="objective" title={diagram.objective}>
              {diagram.objective}
            </p>
          )}
          <p className="file">{about}</p>
        </div>
        <div className="tools" role="group" aria-label="Edit">
          <IconButton
            icon="shapes"
            label="Shapes panel"
            aria-pressed={props.hasPalette}
            onClick={() => props.onPalette(!props.hasPalette)}
          />
          <IconButton ref={undo} icon="undo" label="Undo" shortcut="Ctrl+Z" disabled={isStopped} onClick={session.undo} />
          <IconButton icon="redo" label="Redo" shortcut="Ctrl+Shift+Z" disabled={isStopped} onClick={session.redo} />
        </div>
        {selected && (
          <div className="tools" role="group" aria-label="Selected box">
            {selected !== "relation" && selected !== "flow" && (
              <IconButton
                icon="rename"
                label={selected === "shape" ? "Edit text" : "Rename"}
                shortcut="F2"
                aria-keyshortcuts="F2"
                disabled={!actions}
                onClick={actions?.rename}
              />
            )}
            {actions?.toggle && (
              <IconButton
                icon={actions.isClosed ? "expand" : "collapse"}
                label={actions.isClosed ? "Expand" : "Collapse"}
                shortcut="Space"
                aria-keyshortcuts="Space"
                onClick={actions.toggle}
              />
            )}
            <IconButton
              icon="remove"
              label="Remove"
              shortcut="Del"
              aria-keyshortcuts="Delete"
              disabled={!actions}
              onClick={actions?.remove}
            />
          </div>
        )}
      </div>

      <div className="tools modes" role="group" aria-label="What the mouse does">
        <IconButton icon="select" label="Select and move" text="Select" aria-pressed={mode === "select"} onClick={() => onMode("select")} />
        <IconButton icon="pan" label="Move the view" text="Move" aria-pressed={mode === "pan"} onClick={() => onMode("pan")} />
        <IconButton
          icon="link"
          label="Link two boxes"
          text="Link"
          aria-pressed={mode === "link"}
          disabled={isStopped}
          onClick={() => onMode("link")}
        />
        <IconButton
          icon="paint"
          label="Repeat a style on other boxes"
          text="Style"
          aria-pressed={mode === "paint"}
          disabled={isStopped}
          onClick={() => onMode("paint")}
        />
      </div>

      <div className="toolbar-end">
        <p role="status" title={status}>
          {status}
        </p>
        {state.pending.length === 0 && state.done?.isRemoval && !isStopped && (
          <UndoRemoval
            onUndo={() => {
              session.undoRemoval();
              undo.current?.focus(); // This button leaves, and the keyboard needs a place to go on from.
            }}
          />
        )}
        <IconButton
          icon="fields"
          label="Fields panel"
          aria-pressed={props.hasPanel}
          onClick={() => props.onPanel(!props.hasPanel)}
        />
        <ExportButton session={session} exported={state.exported} />
        <CopyButtons diagram={diagram} />
      </div>
    </header>
  );
}

/** The same drawing as the icon of the page. */
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" role="img" aria-label="boxspec">
      <path d="M4 7h10v8H4zM18 17h10v8H18zM9 15v6h7" />
      <path className="head" d="M15 18l3.500 3-3.500 3z" />
    </svg>
  );
}

/** The box that had the keyboard is gone, so this takes it, unless the author is already somewhere else. */
function UndoRemoval({ onUndo }: { onUndo: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" className="undo-removal" onClick={onUndo}>
      Undo removal
    </button>
  );
}
