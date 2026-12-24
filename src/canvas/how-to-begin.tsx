import type { ReactNode } from "react";
import { CloseDialog, Dialog } from "./dialog.js";

const STEPS: [title: string, how: ReactNode][] = [
  [
    "Draw the systems",
    <>
      Drag a shape from the left, or type a system and its stack in the line at the bottom, such as{" "}
      <code>orders-api: Python, FastAPI</code>, and press Enter.
    </>,
  ],
  [
    "Say what is in each one",
    <>
      Select a box and type for it, such as <code>POST /orders</code> for an endpoint. All that can be said about a box is
      in the fields on the right.
    </>,
  ],
  [
    "Link them",
    <>
      Drag the dot at the side of a box to another one, or type where it goes, such as <code>{"-> stock-api"}</code>.
    </>,
  ],
  ["Answer what is open", "The open decisions at the bottom are what the drawing does not say yet. Each one goes to its field."],
  [
    "Take the text",
    "Copy gives the text of each system, ready for a development agent. Export writes all of them beside the diagram. Every change to the drawing is saved without asking.",
  ],
];

/** The way from an empty drawing to the text for an agent. */
export function HowToBegin({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to begin" className="how-to-begin" onClose={onClose}>
      <CloseDialog />
      <ol>
        {STEPS.map(([title, how]) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{how}</p>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
