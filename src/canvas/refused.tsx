import type { ReactNode } from "react";
import type { FieldDraft, Session } from "./session.js";

interface RefusedProps {
  session: Session;
  draft: FieldDraft;
  /** The name of the field. */
  label: string;
  /** Why it was refused. */
  children: ReactNode;
}

/** What the author can do with a value that was not saved. */
export function Refused({ session, draft: { target, field, isOutdated }, label, children }: RefusedProps) {
  return (
    <div className="refused">
      {children}
      {isOutdated && (
        <button type="button" aria-label={`Replace ${label}`} onClick={() => session.replaceField(target, field)}>
          Replace
        </button>
      )}
      <button type="button" aria-label={`Discard ${label}`} onClick={() => session.discardField(target, field)}>
        Discard
      </button>
    </div>
  );
}
