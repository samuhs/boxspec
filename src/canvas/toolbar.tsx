import { useEffect, useRef, useState } from "react";
import { diagramKindOf, isExperimentType, type Diagram } from "../core/index.js";
import { CopyButtons, useCopy, useTexts } from "./copy-buttons.js";
import { DiagramName } from "./diagram-name.js";
import { ExportButton } from "./export-button.js";
import { menusOf, themeGroups, type MenuActions } from "./header-menus.js";
import { Icon, IconButton } from "./icon-button.js";
import { Logo } from "./logo.js";
import { MenuBar, MenuButton } from "./menu.js";
import type { Session, SessionState } from "./session.js";
import { useZoom } from "./zoom.js";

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

interface Props extends Omit<MenuActions, "isStopped" | "texts" | "onCopy" | "onNaming" | "zoom"> {
  state: SessionState;
  diagram: Diagram;
  file: string;
  /** How much there is in the file. */
  size: string;
  /** Says why something of the header was not done. */
  onRefused: (why: string | undefined) => void;
  /** Whether the name of the diagram is being typed here. */
  isNaming: boolean;
  onNaming: (isNaming: boolean) => void;
}

/** Whose page this is, what the diagram is, and what can be done to it. */
export function Toolbar({ state, diagram, file, size, isNaming, onNaming, onRefused, ...props }: Props) {
  const { session, settings, selected, actions, mode, onMode } = props;
  const undo = useRef<HTMLButtonElement>(null);
  const isStopped = state.trouble !== undefined;
  const zoom = useZoom();
  const texts = useTexts(diagram);
  const { copy, byHand } = useCopy();
  /** What was copied from the menu, until something else happens. */
  const [copied, setCopied] = useState<{ name: string; after: SessionState["done"] }>();
  const working =
    state.pending.length > 0 ? "Saving…" : state.exported?.outcome === "working" ? "Exporting…" : undefined;
  const last = copied && copied.after === state.done ? `Copied ${copied.name}.` : isStopped ? "" : state.done?.summary;
  const status = isStopped ? last : (working ?? last);
  const menus = menusOf({
    ...props,
    diagram,
    isStopped,
    texts,
    zoom,
    onNaming: () => onNaming(true),
    onCopy: async (text) => {
      setCopied(undefined);
      if (await copy(text)) setCopied({ name: text.name, after: session.getState().done });
    },
  });
  return (
    <header className="toolbar">
      <div className="brand-bar">
        <div className="brand-start">
          <Logo />
          <MenuBar label="Menus" menus={menus} />
        </div>
        <div className="document" role="group" aria-label="Diagram">
          <div className="document-title" title={diagram.objective}>
            <DiagramName {...{ session, state, diagram }} isEditing={isNaming} onEditing={onNaming} />
            <p className="document-file">{file}</p>
          </div>
          <DiagramKind session={session} diagram={diagram} stopped={isStopped} onRefused={onRefused} />
          <SaveState session={session} state={state} />
        </div>
        <div className="brand-actions">
          <MenuButton name="Theme" icon={settings.theme} groups={themeGroups(settings)} />
          <button
            type="button"
            className="bar-button"
            title="Open another project and go on editing it"
            aria-haspopup="dialog"
            onClick={props.onImport}
          >
            <Icon name="import" />
            <span>Import</span>
          </button>
          <ExportButton session={session} exported={state.exported} />
          <CopyButtons texts={texts} />
        </div>
      </div>

      <div className="tool-row">
        <IconButton
          icon="shapes"
          label="Shapes panel"
          aria-pressed={props.hasPalette}
          onClick={() => props.onPalette(!props.hasPalette)}
        />
        <div className="tools" role="group" aria-label="Edit">
          <IconButton ref={undo} icon="undo" label="Undo" shortcut="Mod+Z" disabled={isStopped} onClick={session.undo} />
          <IconButton icon="redo" label="Redo" shortcut="Mod+Shift+Z" disabled={isStopped} onClick={session.redo} />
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
        <div className="tool-row-end">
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
          <p className="file" title={`${file} \u00b7 ${size}`}>
            {size}
          </p>
        </div>
        <IconButton
          icon="fields"
          label="Fields panel"
          tip="left"
          aria-pressed={props.hasPanel}
          onClick={() => props.onPanel(!props.hasPanel)}
        />
      </div>
      {byHand}
    </header>
  );
}

interface DiagramKindProps {
  session: Session;
  diagram: Diagram;
  stopped: boolean;
  /** Says why the kind stays as it is, or nothing when it changed. */
  onRefused: (why: string | undefined) => void;
}

/** Architecture or experiment. Mixing the two kinds of box is refused by the diagram. */
function DiagramKind({ session, diagram, stopped, onRefused }: DiagramKindProps) {
  const kind = diagramKindOf(diagram);
  return (
    <select
      className="diagram-kind"
      aria-label="Diagram kind"
      title="What this diagram is: an architecture or an experiment"
      value={kind}
      disabled={stopped}
      onChange={(event) => {
        const next = event.target.value;
        if (next !== "architecture" && next !== "experiment") return;
        if (next === kind) return;
        const mixed = diagram.elements.some((element) =>
          next === "experiment" ? !isExperimentType(element.type) : isExperimentType(element.type),
        );
        if (mixed) {
          return onRefused(
            `This diagram already has ${kind} boxes, and one diagram cannot have both kinds. To draw an ${next}, open a new file in another folder, or remove these boxes first.`,
          );
        }
        const result = session.edit([{ op: "set", target: { kind: "diagram" }, field: "diagramKind", value: next }]);
        onRefused(result.ok ? undefined : result.messages.join(" "));
      }}
    >
      <option value="architecture">Architecture</option>
      <option value="experiment">Experiment</option>
    </select>
  );
}

/** Whether what the author did is in the file. What the last change was is said apart. */
function SaveState({ session, state: { trouble, pending } }: { session: Session; state: SessionState }) {
  const [look, text] = trouble
    ? (["stopped", "Not saving"] as const)
    : pending.length > 0
      ? (["saving", "Saving"] as const)
      : session.hasUnsaved()
        ? (["typing", "Not saved yet"] as const)
        : (["saved", "Saved"] as const);
  return (
    <p className={`save-state ${look}`} title={SAVE_HINTS[look]}>
      {look === "saved" && <Icon name="done" />}
      {text}
    </p>
  );
}

const SAVE_HINTS = {
  stopped: "The problem at the top has to be solved first",
  saving: "The last change is on its way to the file",
  typing: "Something typed is not in the file yet",
  saved: "Everything is in the file. Each change is saved by itself",
};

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
