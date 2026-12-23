import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from "react";
import { applyOperations, isSystem, listOpenDecisions, type Diagram, type OpenDecision, type Operation, type Target } from "../core/index.js";
import { CopyButtons } from "./copy-buttons.js";
import { Drawing, type Created } from "./drawing.js";
import { findPart, partOf, THE_DIAGRAM, type Part } from "./fields.js";
import { Notice } from "./notice.js";
import { isCollapsed, placing } from "./placement.js";
import { Panel, type Wanted } from "./panel.js";
import { QuickLine } from "./quick-line.js";
import type { Session } from "./session.js";
import { Toolbar, type BoxActions } from "./toolbar.js";

/** The whole screen of a valid diagram: the drawing, what is still open and what can be taken from it. */
export function Sheet({ diagram, file, session }: { diagram: Diagram; file: string; session: Session }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const decisions = useMemo(() => listOpenDecisions(diagram), [diagram]);
  // With its system, because a file changed outside can give the same id to an item of another one.
  const [selection, setSelection] = useState<{ id: string; systemId: string | undefined }>();
  const [created, setCreated] = useState<Created>();
  const selected = useMemo(() => {
    const found = findPart(diagram, selection?.id);
    return found?.system?.id === selection?.systemId ? found : undefined;
  }, [diagram, selection]);
  const setSelectedId = (id: string | undefined, systemId = findPart(diagram, id)?.system?.id) =>
    setSelection(id === undefined ? undefined : { id, systemId });
  const part = selected ?? partOf(diagram, THE_DIAGRAM)!;
  // The box of an item is not in the drawing while its system is collapsed.
  const isHidden = selected?.system !== undefined && isCollapsed(diagram, selected.system);
  const shownId = isHidden ? selected.system!.id : selected && selection!.id;
  const [wanted, setWanted] = useState<Wanted>();
  const open = (target: Target, path: string | undefined) => {
    setSelectedId(target.kind === "diagram" ? undefined : target.id);
    setWanted({ path });
  };
  const actions = selected && !state.trouble ? actionsOn(selected, diagram, session) : undefined;
  const link = (from: string, to: string) => {
    // Saving may have stopped while the line was being dragged.
    const { source, trouble } = session.getState();
    const operations: Operation[] = [{ op: "connect", from, to }];
    const result = applyOperations(source, operations);
    if (trouble || !result.ok || result.selected?.kind !== "relation") return;
    const { id } = result.selected;
    session.edit(operations);
    setSelectedId(id, undefined);
    setCreated({ id, takesFocus: true });
  };
  const drawing = useRef<HTMLElement>(null);
  const focusBox = (id: string) =>
    drawing.current?.querySelector<HTMLElement>(`:is(${SELECTABLE})[data-id="${CSS.escape(id)}"]`)?.focus();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isRedo = key === "y" || (key === "z" && event.shiftKey);
      if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== "z" && !isRedo)) return;
      // In a text, these keys are about the text.
      if ((event.target as HTMLElement).closest?.("input, textarea") || session.getState().trouble) return;
      event.preventDefault();
      if (isRedo) session.redo();
      else session.undo();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [session]);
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

      <Toolbar session={session} state={state} selected={selected} actions={actions} onFocusBox={focusBox} />

      <QuickLine
        session={session}
        state={state}
        diagram={diagram}
        selected={selected}
        isGone={selection !== undefined && !selected}
        onSelect={setSelectedId}
        onCreate={(id, systemId) => {
          setSelectedId(id, systemId);
          setCreated({ id });
        }}
      />

      <main
        aria-label="Diagram"
        ref={drawing}
        // The box with the keyboard is the selected one, so there is never a doubt about which one a key changes.
        onFocus={(event) => {
          const id = boxAt(event);
          if (id !== undefined) setSelectedId(id);
        }}
        onKeyDownCapture={(event) => {
          // React Flow would move the box, and only the mouse does that here.
          if (event.key.startsWith("Arrow") && boxAt(event) !== undefined) event.stopPropagation();
        }}
        onKeyDown={(event) => {
          if (boxAt(event) === undefined || hasModifier(event)) return;
          if (event.key === "Escape") return setSelectedId(undefined);
          const action = actions?.[KEYS[event.key]!];
          if (!action) return;
          event.preventDefault();
          if (!event.repeat) action();
        }}
      >
        {diagram.elements.length > 0 ? (
          <Drawing
            diagram={diagram}
            selected={shownId}
            created={created}
            canChange={!state.trouble}
            onSelect={setSelectedId}
            onMove={(id, position) => session.edit(placing(diagram, id, { position }))}
            onLink={link}
          />
        ) : (
          <Notice title="This diagram is empty.">
            <p>
              Type a system and its stack above, such as <code>orders-api: Python, FastAPI</code>, and press Enter.
            </p>
          </Notice>
        )}
      </main>

      <Panel
        session={session}
        state={state}
        diagram={diagram}
        part={part}
        wanted={wanted}
        onOpen={({ target, field }) => open(target, field)}
        onBack={() => shownId && focusBox(shownId)}
      />

      {showsDecisions && decisions.length > 0 && (
        <div id="open-decisions" className="decisions" tabIndex={0} role="region" aria-label="Open decisions">
          <ul aria-label="Open decisions">
            {decisions.map((decision, index) => (
              <Decision key={index} decision={decision} onOpen={() => open(decision.target, pathOf(decision))} />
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
  if (target.kind !== "element") return { remove }; // A relation has no name.
  const { id } = target;
  const system = diagram.elements.filter(isSystem).find((element) => element === values);
  const isClosed = system !== undefined && isCollapsed(diagram, system);
  const toggle = () => {
    session.edit(placing(diagram, id, { collapsed: !isClosed }));
  };
  return {
    rename: () => session.startRename(id, type, name),
    remove,
    ...(system?.items?.length && { toggle, isClosed }),
  };
}

/** Boxes and arrows. */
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
