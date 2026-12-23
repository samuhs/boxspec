import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from "react";
import {
  isSystem,
  listOpenDecisions,
  relationTitle,
  resolveRelations,
  type Diagram,
  type OpenDecision,
  type Target,
} from "../core/index.js";
import { CopyButtons } from "./copy-buttons.js";
import { Drawing } from "./drawing.js";
import { findPart, partOf, THE_DIAGRAM } from "./fields.js";
import { Notice } from "./notice.js";
import { isCollapsed, placing } from "./placement.js";
import { Panel, type Wanted } from "./panel.js";
import type { Session } from "./session.js";
import { Toolbar, type Box, type BoxActions } from "./toolbar.js";

/** The whole screen of a valid diagram: the drawing, what is still open and what can be taken from it. */
export function Sheet({ diagram, file, session }: { diagram: Diagram; file: string; session: Session }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const decisions = useMemo(() => listOpenDecisions(diagram), [diagram]);
  const [selectedId, setSelectedId] = useState<string>();
  const selected = useMemo(() => findBox(diagram, selectedId), [diagram, selectedId]);
  const part = findPart(diagram, selectedId) ?? partOf(diagram, THE_DIAGRAM)!;
  // The box of an item is not in the drawing while its system is collapsed.
  const isHidden = part.system !== undefined && isCollapsed(diagram, part.system);
  const shownId = isHidden ? part.system!.id : selected?.id;
  const [wanted, setWanted] = useState<Wanted>();
  const open = (target: Target, path: string | undefined) => {
    setSelectedId(target.kind === "diagram" ? undefined : target.id);
    setWanted({ path });
  };
  const actions = selected && !state.trouble ? actionsOn(selected, diagram, session) : undefined;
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
            canMove={!state.trouble}
            onSelect={setSelectedId}
            onMove={(id, position) => session.edit(placing(diagram, id, { position }))}
          />
        ) : (
          <Notice title="This diagram is empty.">
            <p>
              Add systems to <code>{file}</code> and reload this page.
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

function actionsOn(box: Box, diagram: Diagram, session: Session): BoxActions {
  const { id, type, name } = box;
  const isClosed = box.type === "system" && isCollapsed(diagram, box);
  const toggle = () => {
    session.edit(placing(diagram, id, { collapsed: !isClosed }));
  };
  return {
    ...(type !== "relation" && { rename: () => session.startRename(id, type, name) }),
    remove: () => {
      session.edit([{ op: "remove", target: { kind: type === "relation" ? type : "element", id } }]);
    },
    ...(box.type === "system" && box.items?.length && { toggle, isClosed }),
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

/** What has the id. */
function findBox(diagram: Diagram, id: string | undefined): Box | undefined {
  const boxes = diagram.elements.flatMap((element): Box[] => {
    return [element, ...(isSystem(element) ? (element.items ?? []) : [])];
  });
  const relations = resolveRelations(diagram).map((relation): Box => {
    return { type: "relation", id: relation.details.id, name: relationTitle(relation) };
  });
  return [...boxes, ...relations].find((box) => box.id === id);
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
