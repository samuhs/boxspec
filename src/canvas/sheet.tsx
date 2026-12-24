import { ReactFlowProvider } from "@xyflow/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from "react";
import { isEmpty, isStyleField, isSystem, listOpenDecisions, type Diagram, type EditResult, type OpenDecision, type Operation, type Target } from "../core/index.js";
import { Decisions, DecisionsToggle } from "./decisions.js";
import { Drawing, type Created } from "./drawing.js";
import { changing } from "./frames.js";
import { findPart, isArrow, partOf, THE_DIAGRAM, type Part } from "./fields.js";
import { IconButton } from "./icon-button.js";
import { creating, type Place, type Shape } from "./new-box.js";
import { Notice } from "./notice.js";
import { Palette } from "./palette.js";
import { isCollapsed, placing, systemToOpen } from "./placement.js";
import { Panel, type Wanted } from "./panel.js";
import { QuickLine } from "./quick-line.js";
import { useRemembered } from "./remembered.js";
import { Rename } from "./rename.js";
import { copyingStyle, previewing, styleSource, type StyleSource } from "./restyle.js";
import { whatIsTyped, type Session, type SessionState } from "./session.js";
import { Toolbar, type BoxActions, type MouseMode } from "./toolbar.js";
import { useView } from "./view.js";
import { Zoom } from "./zoom.js";

interface Props {
  diagram: Diagram;
  file: string;
  session: Session;
}

/** The whole screen of a valid diagram. */
export function Sheet(props: Props) {
  return (
    <ReactFlowProvider>
      <OpenSheet {...props} />
    </ReactFlowProvider>
  );
}

/** Both panels fit beside the drawing. */
const isWide = () => innerWidth >= 1000;

/** The drawing, and what floats over it: the shapes, the fields, and what is typed and still open. */
function OpenSheet({ diagram, file, session }: Props) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const decisions = useMemo(() => listOpenDecisions(diagram), [diagram]);
  const [showsDecisions, setShowsDecisions] = useState(false);
  const [hasPalette, setHasPalette] = useRemembered("palette", isWide);
  const [hasPanel, setHasPanel] = useRemembered("panel", isWide);
  // With its system, because a file changed outside can give the same id to an item of another one.
  const [selection, setSelection] = useState<{ id: string; systemId: string | undefined }>();
  const [created, setCreated] = useState<Created>();
  /** Why the last shape was not added. */
  const [refusal, setRefusal] = useState<string>();
  const isStopped = whyStopped(state) !== undefined;
  useEffect(() => {
    if (!isStopped) setRefusal(undefined);
  }, [isStopped]);
  const selected = useMemo(() => {
    const found = findPart(diagram, selection?.id);
    return found?.system?.id === selection?.systemId ? found : undefined;
  }, [diagram, selection]);
  const setSelectedId = (id: string | undefined, now = diagram) => {
    if (id !== selection?.id) setRefusal(undefined);
    setSelection(id === undefined ? undefined : { id, systemId: findPart(now, id)?.system?.id });
  };
  const part = selected ?? partOf(diagram, THE_DIAGRAM)!;
  // The box of an item is not in the drawing while its system is collapsed.
  const isHidden = selected?.system !== undefined && isCollapsed(diagram, selected.system);
  const shownId = isHidden ? selected.system!.id : selected && selection!.id;
  const [wanted, setWanted] = useState<Wanted>();
  const [hasStyleDetails, setHasStyleDetails] = useState(false);
  const previewed = useMemo(() => previewing(diagram, state.fields), [diagram, state.fields]);
  const open = (target: Target, path: string | undefined) => {
    setSelectedId(target.kind === "diagram" ? undefined : target.id);
    setHasPanel(true);
    if (path !== undefined && isStyleField(path)) setHasStyleDetails(true);
    setWanted({ path });
  };
  const actions = selected && !state.trouble ? actionsOn(selected, diagram, session) : undefined;

  /**
   * Does operations that may create something, as one step to undo. This is the only place that opens the system
   * that would hide what is new, selects it and brings it into view.
   */
  const edit = (operations: Operation[], { staysHere, isInSight, takesFocus }: AfterEdit = {}): EditResult => {
    const read = (): Diagram => JSON.parse(session.getState().source);
    const before = read();
    // What is new must be seen.
    const closed = takesFocus ? undefined : systemToOpen(before, operations);
    const result = session.edit([...(closed ? placing(before, closed.id, { collapsed: false }) : []), ...operations]);
    const created = result.ok && !staysHere ? result.created[0] : undefined;
    if (!created) return result;
    setSelectedId(created.id, read());
    if (!isInSight) setCreated({ id: created.id, takesFocus });
    return result;
  };

  const [mode, setMode] = useState<MouseMode>("select");
  /** While two boxes are being linked, the box where the new relation starts. */
  const [linkOriginId, setLinkOrigin] = useState<string>();
  const linkOrigin = findPart(diagram, linkOriginId);
  /** While a style is being copied, what it is and where it came from. */
  const [brush, setBrush] = useState<StyleSource>();
  const changeMode = useCallback((next: MouseMode, source?: StyleSource) => {
    setMode(next);
    setLinkOrigin(undefined);
    setBrush(source);
  }, []);
  const link = (from: string, to: string) => {
    changeMode("select");
    // Saving may have stopped while the line was being dragged.
    if (session.getState().trouble) return;
    const result = edit([{ op: "connect", from, to }], { takesFocus: true });
    if (!result.ok) setRefusal(result.messages.join(" "));
  };
  /** A click on a box or on nothing, or Enter in a box. */
  const pickEnd = (id: string | undefined) => {
    setSelectedId(id);
    const { target } = findPart(diagram, id) ?? {};
    if (isArrow(target) || target?.kind === "project") return;
    if (linkOrigin && id !== undefined && id !== linkOriginId) link(linkOriginId!, id);
    else setLinkOrigin(id);
  };

  /** The first box or arrow gives its style, and each one after it takes it. */
  const repeatStyle = (id: string | undefined) => {
    const part = findPart(diagram, id);
    if (!part) return;
    setSelectedId(id);
    if (!brush) return setBrush(styleSource(diagram, part));
    if (session.getState().trouble) return;
    session.edit([copyingStyle(brush, part.target)]);
  };
  /** What a click on a box, on an arrow or on nothing does, if it does not only select it. */
  const pick = { select: undefined, pan: undefined, link: pickEnd, paint: repeatStyle }[mode];

  const [dropTarget, setDropTarget] = useState<string>();
  const add = (shape: Shape, place: Place = placeBy(selected)) => {
    setRefusal(undefined);
    const now = session.getState();
    const stopped = whyStopped(now);
    if (stopped) {
      setRefusal(stopped);
      return document.querySelector<HTMLElement>("#new-name")?.focus();
    }
    const creation = creating(JSON.parse(now.source), shape, place);
    if ("reason" in creation) return setRefusal(creation.reason);
    const { operations, type, name } = creation;
    // In the drawing, the author has just chosen where it is.
    const result = edit(operations, { isInSight: place.systemId === undefined && place.middle !== undefined });
    if (!result.ok) return setRefusal(result.messages.join(" "));
    const [created] = result.created;
    if (created && !isArrow(created)) session.startRename(created, type, name);
  };

  const drawing = useRef<HTMLElement>(null);
  const { reveal } = useView();
  const focusBox = (id: string) =>
    drawing.current?.querySelector<HTMLElement>(`:is(${SELECTABLE})[data-id="${CSS.escape(id)}"]`)?.focus();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isInText = (event.target as HTMLElement).closest?.('input:not([type="color"]), textarea');
      if (event.key === "Escape" && !isInText) changeMode("select");
      const key = event.key.toLowerCase();
      const isRedo = key === "y" || (key === "z" && event.shiftKey);
      if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== "z" && !isRedo)) return;
      // In a text, these keys are about the text.
      if (isInText || session.getState().trouble) return;
      event.preventDefault();
      session.closeFields(); // A color still in the picker is the last thing that the author did.
      if (isRedo) session.redo();
      else session.undo();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [session, changeMode]);

  return (
    <div className={`sheet ${hasPalette ? "has-palette" : ""} ${hasPanel ? "has-panel" : ""}`}>
      <Toolbar
        session={session}
        state={state}
        diagram={diagram}
        about={`${file} \u00b7 ${describeSize(diagram)}`}
        selected={selected?.type}
        actions={actions}
        mode={mode}
        onMode={(next) => changeMode(next, next === "paint" && selected ? styleSource(diagram, selected) : undefined)}
        hasPalette={hasPalette}
        onPalette={setHasPalette}
        hasPanel={hasPanel}
        onPanel={setHasPanel}
      />

      {hasPalette && (
        <Palette
          diagram={diagram}
          stopped={whyStopped(state)}
          onAdd={add}
          onTarget={setDropTarget}
          onClose={() => setHasPalette(false)}
        />
      )}

      <main
        aria-label="Diagram"
        ref={drawing}
        // The box with the keyboard is the selected one, so there is never a doubt about which one a key changes.
        onFocus={(event) => {
          const id = boxAt(event);
          const isByKeyboard = event.target.matches(":focus-visible");
          // To move the view, the mouse may start anywhere, and that chooses nothing.
          if (id === undefined || (mode === "pan" && !isByKeyboard)) return;
          setSelectedId(id);
          if (isByKeyboard && event.target.matches(".react-flow__node")) reveal(event.target);
        }}
        onKeyDownCapture={(event) => {
          // React Flow would move the box, and only the mouse does that here.
          if (event.key.startsWith("Arrow") && boxAt(event) !== undefined) event.stopPropagation();
        }}
        onKeyDown={(event) => {
          const id = boxAt(event);
          if (id === undefined || hasModifier(event)) return;
          if (event.key === "Enter" && pick) {
            event.preventDefault();
            return pick(id);
          }
          if (event.key === "Escape") return pick ? undefined : setSelectedId(undefined);
          const action = actions?.[KEYS[event.key]!];
          if (!action) return;
          event.preventDefault();
          if (!event.repeat) action();
        }}
      >
        <Drawing
          diagram={previewed}
          selected={shownId}
          created={created}
          canChange={!state.trouble}
          mode={mode}
          linkOrigin={linkOriginId}
          dropTarget={dropTarget}
          onSelect={pick ?? setSelectedId}
          onChange={(change) => session.edit(changing(diagram, change))}
          onLink={link}
        />
        {isEmpty(diagram) && !diagram.projects?.length && (
          <Notice title="This diagram is empty.">
            <p>
              Drag a shape here, or type a system and its stack below, such as <code>orders-api: Python, FastAPI</code>,
              and press Enter.
            </p>
          </Notice>
        )}
      </main>

      {mode === "link" && (
        <p className="mode-hint card" role="status">
          {linkOrigin
            ? `From ${linkOrigin.name}: choose the box where it goes.`
            : "Choose the box where the relation starts, or drag from one box to the other."}{" "}
          <kbd>Esc</kbd> stops.
        </p>
      )}
      {mode === "paint" && !state.trouble && (
        <p className="mode-hint card" role="status">
          {brush
            ? `Style of ${brush.name}: choose each box or arrow that takes it.`
            : "Choose the box or arrow that has the style to copy."}{" "}
          <kbd>Esc</kbd> stops.
        </p>
      )}
      {state.draft && <Rename key={state.draft.target.id} session={session} draft={state.draft} onFocusBox={focusBox} />}

      <Panel
        session={session}
        state={state}
        diagram={diagram}
        part={part}
        isOpen={hasPanel}
        onClose={() => setHasPanel(false)}
        wanted={wanted}
        hasStyleDetails={hasStyleDetails}
        onStyleDetails={setHasStyleDetails}
        onOpen={({ target, field }) => open(target, field)}
        onBack={() => shownId && focusBox(shownId)}
      />

      <div className="dock">
        {showsDecisions && decisions.length > 0 && (
          <Decisions
            decisions={decisions}
            onToggle={setShowsDecisions}
            onOpen={(decision) => open(decision.target, pathOf(decision))}
          />
        )}
        {refusal !== undefined && (
          <div className="shape-refusal card" role="alert" onMouseDown={(event) => event.preventDefault()}>
            <p>{refusal}</p>
            <IconButton icon="close" label="Close message" tip="left" onClick={() => setRefusal(undefined)} />
          </div>
        )}
        <QuickLine
          session={session}
          state={state}
          diagram={diagram}
          selected={selected}
          isGone={selection !== undefined && !selected}
          onSelect={setSelectedId}
          onEdit={edit}
        />
        <div className="dock-end">
          <DecisionsToggle decisions={decisions} isOpen={showsDecisions} onToggle={setShowsDecisions} />
          <Zoom />
        </div>
      </div>
    </div>
  );
}

/** How the author goes on after an edit. Without any of these, what is new is selected and brought into view. */
interface AfterEdit {
  /** With what was selected before. */
  staysHere?: boolean;
  /** The author has just chosen where it is, so the view does not move. */
  isInSight?: boolean;
  /** With the keyboard in a new arrow. Its two ends were chosen in the drawing, so no system opens for it. */
  takesFocus?: boolean;
}

const STOPPED = "No shape can be added until the problem above is solved.";

/** Why no shape can be added now, whatever it is. */
function whyStopped({ trouble, draft }: SessionState): string | undefined {
  if (trouble) return STOPPED;
  if (!draft?.messages.length) return undefined;
  return `${whatIsTyped(draft)} for ${draft.oldName} was not accepted. Solve that before adding a shape.`;
}

const KEYS: Record<string, "rename" | "toggle" | "remove"> = {
  F2: "rename",
  " ": "toggle",
  Delete: "remove",
  Backspace: "remove",
};

function actionsOn({ target, type, name, values }: Part, diagram: Diagram, session: Session): BoxActions {
  const remove = () => {
    session.edit([{ op: "remove", target }]);
  };
  if (target.kind === "shape") return { rename: () => session.startRename(target, values.shape as string, values.text as string), remove };
  if (target.kind === "project") return { rename: () => session.startRename(target, type, name), remove };
  if (target.kind !== "element") return { remove }; // An arrow has no name.
  const { id } = target;
  const system = diagram.elements.filter(isSystem).find((element) => element === values);
  const isClosed = system !== undefined && isCollapsed(diagram, system);
  const toggle = () => {
    session.edit(placing(diagram, id, { collapsed: !isClosed }));
  };
  return {
    rename: () => session.startRename(target, type, name),
    remove,
    ...(system?.items?.length && { toggle, isClosed }),
  };
}

/** Where a shape goes when the author does not say it: the selected system, or the one of the selected item. */
function systemIdOf(selected: Part | undefined): string | undefined {
  if (selected?.type === "system") return selected.values.id as string;
  return selected?.system?.id;
}

/** Where a shape goes when the author does not say it: with what is selected. */
function placeBy(selected: Part | undefined): Place {
  const { target, system, values } = selected ?? {};
  if (!target || target.kind === "diagram" || isArrow(target)) return {};
  if (target.kind === "project") return { projectId: target.id };
  const member = system ?? values;
  return {
    systemId: systemIdOf(selected),
    after: target.id,
    // One that is in a project stays there. A new project is empty then.
    wrapped: member!.project === undefined ? (member!.id as string) : undefined,
  };
}

/** Boxes, shapes and arrows. */
const SELECTABLE = ".react-flow__node, .react-flow__edge";

/** The id of the box or arrow where an event of the keyboard happened, if it was in one. */
function boxAt({ target }: SyntheticEvent): string | undefined {
  return (target as HTMLElement).closest<HTMLElement>(SELECTABLE)?.dataset.id;
}

function hasModifier({ ctrlKey, metaKey, altKey }: KeyboardEvent | ReactKeyboardEvent): boolean {
  return ctrlKey || metaKey || altKey;
}

/** Its field or, for a question of the author, the entry that has it. */
function pathOf({ field, question }: OpenDecision): string | undefined {
  return question ? `questions[${question.index}]` : field;
}

function describeSize(diagram: Diagram): string {
  const systems = diagram.elements.filter(isSystem).length;
  const resources = diagram.elements.length - systems;
  return [
    count(systems, "system"),
    ...(resources ? [count(resources, "shared resource")] : []),
    ...(diagram.projects?.length ? [count(diagram.projects.length, "project")] : []),
    count(diagram.relations?.length ?? 0, "relation"),
    ...(diagram.shapes?.length ? [count(diagram.shapes.length, "shape")] : []),
    ...(diagram.flows?.length ? [count(diagram.flows.length, "flow")] : []),
  ].join(", ");
}

function count(amount: number, name: string): string {
  return `${amount} ${name}${amount === 1 ? "" : "s"}`;
}
