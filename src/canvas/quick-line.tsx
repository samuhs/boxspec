import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  diagramKindOf,
  interpretQuickText,
  isEmpty,
  projectOf,
  type Diagram,
  type EditResult,
  type Operation,
  type Target,
} from "../core/index.js";
import { THE_DIAGRAM, type Part } from "./fields.js";
import { IconButton } from "./icon-button.js";
import type { Session, SessionState } from "./session.js";
import { lookClass, ShapeIcon, shapeOfPart } from "./shapes.js";

interface Props {
  session: Session;
  state: SessionState;
  diagram: Diagram;
  /** What the line is about. Without it, the line is about the drawing. */
  selected: Part | undefined;
  /** Whether the box that was selected is no longer in the drawing. */
  isGone: boolean;
  onSelect: (id: string | undefined) => void;
  /** Does what was typed. With `staysHere`, the author goes on with what the line is about, and not with what is new. */
  onEdit: (operations: Operation[], options: { staysHere: boolean }) => EditResult;
  onShortcuts: () => void;
}

/** Where the author creates and describes boxes by typing. */
export function QuickLine({ session, state, diagram, selected, isGone, onSelect, onEdit, onShortcuts }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { source, trouble } = state;
  const { text } = state.line;
  const target = selected?.target ?? THE_DIAGRAM;
  const plan = useMemo(() => planLines(source, target, text), [source, target, text]);
  const suggestions = useMemo(
    () => (text.includes("\n") ? [] : interpretQuickText(source, target, text).suggestions),
    [source, target, text],
  );
  /** What Escape goes to: the system of an item, where a relation or flow starts, or the project of a box, to type another one. */
  const parent = selected?.system ?? selected?.origin ?? (selected && projectOf(diagram, selected.values));
  const about = selected ? `${selected.title}${selected.system ? ` of ${selected.system.name}` : ""}` : "the drawing";
  // What was typed for one box must not go to another place without the author saying so.
  const isLost = isGone && text.trim() !== "";
  const cannot = trouble ? STOPPED : isLost ? LOST : plan.problem;
  const shape = selected && shapeOfPart(selected);
  const isRefused = state.line.isRefused && cannot !== undefined;

  // The line goes along with the selection, unless the box is gone.
  useEffect(() => {
    const { line } = session.getState();
    if (!isLost && line.text && line.about !== about) session.typeLine({ ...line, about });
  }, [session, isLost, about]);

  // There is nothing else to do in an empty drawing.
  const hasNothing = isEmpty(diagram) && !diagram.projects?.length;
  useEffect(() => {
    if (hasNothing && document.activeElement === document.body) input.current?.focus();
  }, [hasNothing]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const place = event.target as HTMLElement;
      const isInDrawing = place === document.body || place.closest(".react-flow__node, .react-flow__edge");
      if (!isInDrawing || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const type = (newText: string) => {
    // Nothing was typed for the box that is gone, so this is for the drawing.
    if (isGone && !isLost) onSelect(undefined);
    session.typeLine({ text: newText, about: isLost ? state.line.about : about, isRefused: false });
  };

  const apply = () => {
    if (!text.trim()) return;
    // After several lines, or a project that a box goes to, the author goes on where they were.
    const isForBox = target.kind !== "diagram" && plan.operations.some(({ op }) => op === "addProject");
    const staysHere = plan.summaries.length > 1 || plan.problem !== undefined || isForBox;
    const isDone = !isLost && plan.operations.length > 0 && onEdit(plan.operations, { staysHere }).ok;
    session.typeLine({ text: isDone ? plan.rest : text, about: isLost ? state.line.about : about, isRefused: cannot !== undefined });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const isEnter = event.key === "Enter" && !event.shiftKey;
    if (isEnter) event.preventDefault(); // Never a line break.
    // While a letter is being composed, these keys are about it. Safari only says so with the code 229.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (isEnter && !event.repeat) apply();
    if (event.key === "Escape") {
      if (selected || isLost) onSelect(parent?.id);
      else input.current?.blur();
    }
  };

  return (
    <div className={`quick-line card ${text.trim() ? "has-text" : ""}`}>
      <label htmlFor="quick-text" className={shape && lookClass(shape)} title={`What is typed here is for ${about}`}>
        {shape && <ShapeIcon shape={shape} />}
        <span className="for-screen-readers">Quick text for</span> <b>{isLost ? "a box that is not there" : about}</b>
      </label>
      <textarea
        id="quick-text"
        ref={input}
        rows={Math.min(text.split("\n").length, 6)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={`Quick text, such as ${placeholderOf(diagram, selected?.type)}`}
        aria-describedby="quick-text-preview"
        aria-invalid={isRefused}
        value={text}
        onChange={(event) => type(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="quick-help">
        {/* A line that is not finished yet is not a mistake. It only becomes one with Enter. */}
        <div id="quick-text-preview" role={isRefused ? "alert" : undefined} aria-live={isRefused ? undefined : "polite"}>
          {(trouble || isLost ? [] : plan.summaries).map((summary, index) => (
            <p key={index}>{summary}</p>
          ))}
          {text.trim() && cannot && <p className={isRefused ? "refusal" : "unfinished"}>{cannot}</p>}
        </div>
        <div className="suggestions" role="group" aria-label="Suggestions">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              // The keyboard stays in the line, where the suggestion goes on.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                type(suggestion);
                input.current?.focus();
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
        {selected && <p className="hint">Esc goes to {parent ? parent.name : "the drawing"}</p>}
      </div>
      <IconButton icon="keyboard" label="Shortcuts" tip="left" onClick={onShortcuts} />
    </div>
  );
}

const STOPPED = "Nothing can be changed until the problem above is solved. This text stays here.";
const LOST =
  "What this line was about is not in the drawing now. Select what it is for, or press Esc for the drawing.";

function placeholderOf(diagram: Diagram, type: string | undefined): string {
  const kind = type ?? "drawing";
  if (diagramKindOf(diagram) === "experiment" && (kind === "drawing" || kind === "project")) {
    return "baseline: logistic regression";
  }
  return PLACEHOLDERS[kind] ?? "note: …";
}

const PLACEHOLDERS: Record<string, string> = {
  drawing: "orders-api: Python, FastAPI",
  system: "POST /orders",
  endpoint: "in: sku string*, coupon string?",
  component: "-> stock-api GET /stock/{sku}",
  tool: "in: sku string*, coupon string?",
  model: "-> ranker",
  training: "-> ranker",
  evaluation: "-> ranker",
  monitoring: "-> ranker",
  llm: "-> ranker",
  prompt: "-> ranker",
  database: "entities: orders, coupons",
  queue: "topic order.created: order_id string*",
  relation: "timeout: 1 s",
  shape: "step grava pedido",
  flow: "label: sim",
  project: "orders-api: Python, FastAPI",
};

interface Plan {
  /** Of all the lines before the first problem. */
  operations: Operation[];
  summaries: string[];
  problem?: string;
  /** The line with the problem and those after it. */
  rest: string;
}

/** Each line is about the same target, and is read over what the ones before it did. */
function planLines(source: string, target: Target, text: string): Plan {
  const plan: Plan = { operations: [], summaries: [], rest: "" };
  const lines = text.split("\n");
  let current = source;
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const result = interpretQuickText(current, target, line);
    if (!result.ok) return { ...plan, problem: result.message, rest: lines.slice(index).join("\n") };
    current = result.source;
    plan.operations.push(...result.operations);
    plan.summaries.push(result.summary);
  }
  return plan;
}
