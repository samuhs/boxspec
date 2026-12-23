import { useInternalNode, useViewport } from "@xyflow/react";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { Draft, Session } from "./session.js";
import { freeArea } from "./view.js";

interface Props {
  session: Session;
  draft: Draft;
  /** Gives the keyboard back to a box, after its name was typed. */
  onFocusBox: (id: string) => void;
}

/** Where the name of a box is typed: over the box, and always where the author can see it. */
export function Rename({ session, draft, onFocusBox }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const viewport = useViewport();
  const node = useInternalNode(draft.id);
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
  return (
    <form
      ref={form}
      className="rename card"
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
        autoComplete="off"
        spellCheck={false}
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
