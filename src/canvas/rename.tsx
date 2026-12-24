import { useInternalNode, useViewport } from "@xyflow/react";
import { useEffect, useLayoutEffect, useRef, type ChangeEvent, type RefObject } from "react";
import type { Draft, Session } from "./session.js";
import { freeArea } from "./view.js";

interface Props {
  session: Session;
  draft: Draft;
  /** Gives the keyboard back to a box, after its name was typed. */
  onFocusBox: (id: string) => void;
}

/** Where the name of a box, or the text of a shape, is typed: over it, and always where the author can see it. */
export function Rename({ session, draft, onFocusBox }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const viewport = useViewport();
  const { id } = draft.target;
  const isText = draft.target.kind === "shape";
  const node = useInternalNode(id);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  // After each change of the drawing or of the form, because only the page knows how big the form is.
  useLayoutEffect(() => {
    const { left, top, right, bottom } = freeArea();
    const { offsetWidth: width, offsetHeight: height, offsetParent } = form.current!;
    const origin = offsetParent!.getBoundingClientRect();
    const area = document.querySelector("main")!.getBoundingClientRect();
    // Without its box, which may be in a collapsed system, it is in the middle at the top.
    const at = node?.internals.positionAbsolute;
    const x = at ? area.left + viewport.x + at.x * viewport.zoom - 8 : (left + right - width) / 2;
    const y = at ? area.top + viewport.y + at.y * viewport.zoom - 8 : top;
    const inside = (value: number, from: number, to: number) => Math.max(from, Math.min(value, to));
    form.current!.style.translate = `${inside(x, left + 8, right - width - 8) - origin.left}px ${inside(y, top + 8, bottom - height - 8) - origin.top}px`;
  });
  const common = {
    id: "new-name",
    "aria-describedby": "new-name-problem",
    "aria-invalid": draft.messages.length > 0,
    autoComplete: "off",
    spellCheck: false,
    value: draft.name,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => session.typeName(event.target.value),
    // Whoever goes on to something else meant the name to stay.
    onBlur: session.finishRename,
  };
  return (
    <form
      ref={form}
      className="rename card"
      onSubmit={(event) => {
        event.preventDefault();
        session.finishRename();
        if (!session.getState().draft) onFocusBox(id);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        session.cancelRename();
        onFocusBox(id);
      }}
    >
      <label htmlFor="new-name">
        {isText ? "Text" : "New name"} of {draft.type} <b>{draft.oldName}</b>
      </label>
      {isText ? (
        <textarea
          {...common}
          ref={input as RefObject<HTMLTextAreaElement>}
          aria-label="Text"
          rows={Math.min(draft.name.split("\n").length, 8)}
          onKeyDown={(event) => {
            // As in the quick text. While a letter is being composed, the key is about it.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            form.current!.requestSubmit();
          }}
        />
      ) : (
        <input {...common} ref={input as RefObject<HTMLInputElement>} aria-label="New name" />
      )}
      {isText && (
        <p className="hint">
          <kbd>Enter</kbd> saves, <kbd>Shift+Enter</kbd> breaks the line
        </p>
      )}
      <p id="new-name-problem" role="alert" className="refusal">
        {draft.messages.join(" ")}
      </p>
    </form>
  );
}
