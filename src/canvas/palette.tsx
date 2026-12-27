import { useViewport } from "@xyflow/react";
import { useRef, useState, type KeyboardEvent } from "react";
import { diagramKindOf, type Diagram } from "../core/index.js";
import { Icon, IconButton } from "./icon-button.js";
import { shapeGroupsOf, type Place, type Shape } from "./new-box.js";
import "./palette.css";
import { ResizeHandle } from "./resize-handle.js";
import { DropPreview, useShapeDrag } from "./shape-drag.js";
import { SHAPE_NAMES, ShapeIcon } from "./shapes.js";

interface Props {
  diagram: Diagram;
  /** Why nothing can be added now, if that is so. */
  stopped: string | undefined;
  /** The place is undefined for a click or a key, which go to what is selected. */
  onAdd: (shape: Shape, place?: Place) => void;
  /** The system or project that a shape is over, if it can go there. */
  onTarget: (id: string | undefined) => void;
  onClose: () => void;
  width: number;
  minWidth: number;
  maxWidth: number;
  onWidth: (width: number) => void;
  onResetWidth: () => void;
}

/** What can be drawn. Each shape is dragged to its place, or added with a click or a key. */
export function Palette({ diagram, stopped, onAdd, onTarget, onClose, width, minWidth, maxWidth, onWidth, onResetWidth }: Props) {
  const [search, setSearch] = useState("");
  const [closed, setClosed] = useState<string[]>([]);
  /** The one that Tab goes to. The arrows go to the others. */
  const [current, setCurrent] = useState<string>();
  const shapes = useRef<HTMLDivElement>(null);
  const { zoom } = useViewport();
  const { drag, handlersOf } = useShapeDrag({ diagram, stopped, onDrop: onAdd, onTarget });

  const isSearching = search.trim() !== "";
  const groups = shapeGroupsOf(diagram).map(({ title, shapes, families }) => ({
    title,
    shapes: shapes.filter((shape) => matches(shape, search)),
    families: families
      ?.map((family) => ({ ...family, shapes: family.shapes.filter((shape) => matches(shape, search)) }))
      .filter(({ shapes }) => shapes.length > 0),
    isOpen: isSearching || !closed.includes(title),
  })).filter(({ shapes }) => shapes.length > 0);
  const visible = groups.flatMap(({ isOpen, shapes }) => (isOpen ? shapes : []));
  const inTabOrder = visible.find(({ id }) => id === current) ?? visible[0];

  const goTo = (place: "first" | Direction) => {
    const buttons = [...shapes.current!.querySelectorAll<HTMLElement>(".shape")];
    const from = buttons.find((button) => button === document.activeElement);
    const next = place === "first" || !from ? buttons[0] : nearest(from, buttons, place);
    next?.focus();
  };

  return (
    <section className="palette card" aria-label="Shapes">
      <header>
        <h2>Shapes</h2>
        <IconButton icon="close" label="Close shapes" onClick={onClose} />
      </header>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Search shapes"
          placeholder="Search shapes"
          autoComplete="off"
          spellCheck={false}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") setSearch("");
            if (event.key !== "Enter" && event.key !== "ArrowDown") return;
            event.preventDefault();
            goTo("first");
          }}
        />
      </div>
      <div
        ref={shapes}
        className="shape-groups"
        onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
          const direction = DIRECTIONS[event.key];
          if (!direction || !(event.target as HTMLElement).matches(".shape")) return;
          event.preventDefault();
          goTo(direction);
        }}
      >
        {groups.map(({ title, shapes, families, isOpen }) => (
          <section key={title} aria-label={title}>
            <button
              type="button"
              className="group-toggle"
              aria-expanded={isOpen}
              onClick={() => setClosed(isOpen ? [...closed, title] : closed.filter((other) => other !== title))}
            >
              {title}
            </button>
            {isOpen &&
              (families ?? [{ title: "", shapes }]).map((family) => (
                <div key={family.title || title}>
                  {family.title && <p className="family">{family.title}</p>}
                  <div className="shape-grid">
                    {family.shapes.map((shape) => (
                      <button
                        key={shape.id}
                        type="button"
                        className="shape"
                        tabIndex={shape.id === inTabOrder?.id ? 0 : -1}
                        aria-describedby="shapes-hint"
                        onFocus={() => setCurrent(shape.id)}
                        {...handlersOf(shape)}
                      >
                        <ShapeIcon shape={shape.id} />
                        {SHAPE_NAMES[shape.id]}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </section>
        ))}
        <p role="status">{groups.length === 0 && `No shape matches “${search.trim()}”.`}</p>
      </div>
      <p id="shapes-hint" className="hint">
        {diagramKindOf(diagram) === "experiment"
          ? "Drag a shape to the drawing. A click adds it to what is selected."
          : "Drag a shape to the drawing or into a system. A click adds it to what is selected."}
      </p>
      {drag && <DropPreview drag={drag} diagram={diagram} zoom={zoom} />}
      <ResizeHandle
        side="palette"
        value={width}
        min={minWidth}
        max={maxWidth}
        onChange={onWidth}
        onReset={onResetWidth}
      />
    </section>
  );
}

/** By the start of any word, of its name or of what else it may be called. */
function matches({ id, words }: Shape, search: string): boolean {
  const known = `${SHAPE_NAMES[id]} ${words}`.toLowerCase().split(" ");
  const wanted = search.toLowerCase().split(/\s+/).filter(Boolean);
  return wanted.every((start) => known.some((word) => word.startsWith(start)));
}

type Direction = "left" | "right" | "up" | "down";
const DIRECTIONS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

/** The one before or after or, up and down, the closest one of the next row. */
function nearest(from: HTMLElement, all: HTMLElement[], direction: Direction): HTMLElement | undefined {
  if (direction === "left" || direction === "right") return all[all.indexOf(from) + (direction === "left" ? -1 : 1)];
  const { left, top } = from.getBoundingClientRect();
  const distance = (other: HTMLElement) => {
    const box = other.getBoundingClientRect();
    const rows = direction === "down" ? box.top - top : top - box.top;
    return rows > 1 ? rows * 1000 + Math.abs(box.left - left) : Infinity;
  };
  const best = all.reduce((one, other) => (distance(other) < distance(one) ? other : one));
  return distance(best) < Infinity ? best : undefined;
}
