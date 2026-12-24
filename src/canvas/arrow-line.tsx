import { BaseEdge } from "@xyflow/react";
import type { CSSProperties } from "react";

/** How an arrow is drawn, as the author chose. */
export type ArrowLook = {
  paint: CSSProperties | undefined;
  lineWidth: number | undefined;
  textColor: string | undefined;
  /** When it needs a line of the canvas around it, because it passes over the fill of a system. */
  halo: "always" | "selected" | undefined;
};

/** The line of an arrow, with what makes it stand out from what is behind it. */
export function ArrowLine({ id, d, look: { paint, halo } }: { id: string; d: string; look: ArrowLook }) {
  return (
    <>
      {halo && <path className={`arrow-halo ${halo}`} d={d} />}
      {paint && <path className="arrow-glow" d={d} />}
      <BaseEdge id={id} path={d} interactionWidth={14} />
    </>
  );
}
