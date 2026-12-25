import { append } from "./append.js";
import type { Diagram, GenericShape } from "./diagram.js";
import {
  endId,
  endName,
  endsIn,
  isShape,
  projectName,
  resolveFlows,
  shapeName,
  type End,
  type FlowEnd,
  type ResolvedFlow,
} from "./resolved-diagram.js";
import { fenced, renderText } from "./text.js";

/**
 * What the shapes and the flows of a diagram say. A shape that some element reaches, through any
 * number of flows, is a step of the logic of that element. The others are notes of the drawing.
 */
export class Logic {
  readonly #diagram: Diagram;
  readonly #shapes: GenericShape[];
  /** The flows that leave each shape or element, by its id. */
  readonly #exits = new Map<string, ResolvedFlow[]>();
  /** The notes that point to each element, by its id. */
  readonly #notes = new Map<string, ResolvedFlow[]>();
  /** For each step, the first element in the diagram whose logic has it. */
  readonly #origins = new Map<GenericShape, End>();
  /** The shapes that some other shape points to. */
  readonly #targets = new Set<GenericShape>();

  constructor(diagram: Diagram) {
    this.#diagram = diagram;
    this.#shapes = diagram.shapes ?? [];
    const flows = resolveFlows(diagram);
    for (const flow of flows) append(this.#exits, idOf(flow.from), flow);
    const steps = new Set<GenericShape>();
    for (const end of endsIn(diagram)) {
      for (const { to } of this.#exitsOf(endId(end))) this.#walk(to, steps, (step) => this.#origins.set(step, end));
    }
    for (const flow of flows) {
      const { from, to } = flow;
      if (!isShape(from)) continue;
      if (isShape(to)) this.#targets.add(to);
      else if (!this.#origins.has(from)) append(this.#notes, idOf(to), flow);
    }
  }

  /** The notes about an element and the steps that start at it. Empty when there are none. */
  of(id: string): string[] {
    const notes = this.drawingNotes(id);
    const exits = this.#exitsOf(id);
    const steps = exits.length > 0 ? ["- Logic:", ...this.#write(exits, "  ", exits[0]!.from as End)] : [];
    return [...notes, ...steps];
  }

  /** Drawing notes that point to this element. */
  drawingNotes(id: string): string[] {
    return (this.#notes.get(id) ?? []).map(({ from, details: { label } }) =>
      renderText(`Drawing note${label ? ` (${label})` : ""}`, (from as GenericShape).text),
    );
  }

  /**
   * The same steps as `of`, on one line: `1. a -> 2. b? yes: c | no: d`.
   * Empty when the element has no logic.
   */
  compactOf(id: string): string | undefined {
    const exits = this.#exitsOf(id);
    if (exits.length === 0) return undefined;
    return this.#compact(exits, exits[0]!.from as End);
  }

  /** The shapes that are about no element, with the flows between them, and with those that only point to one. */
  elsewhere(): string[] {
    const pointsOnlyToElements = (shape: GenericShape) => {
      const exits = this.#exitsOf(shape.id);
      return exits.length > 0 && exits.every(({ to }) => !isShape(to)) && !this.#targets.has(shape);
    };
    const others = this.#shapes.filter((shape) => !this.#origins.has(shape) && !pointsOnlyToElements(shape));
    // Of two that lead to each other, one is enough. Going back from the last one leaves out those that a later one reaches.
    const firstOf = (shapes: GenericShape[]) => {
      const seen = new Set<GenericShape>(this.#origins.keys());
      const firsts: GenericShape[] = [];
      for (const shape of shapes) {
        if (seen.has(shape)) continue;
        firsts.push(shape);
        this.#walk(shape, seen);
      }
      return firsts;
    };
    const starts = firstOf(firstOf(others).reverse()).reverse();
    const branches = starts.map((to): ResolvedFlow => ({ details: { id: "", from: "", to: to.id }, from: to, to }));
    return branches.length > 0 ? this.#write(branches, "") : [];
  }

  /** Goes to every shape that can be reached from one, and that is not in `seen` yet. */
  #walk(start: FlowEnd, seen: Set<GenericShape>, onStep?: (step: GenericShape) => void) {
    const waiting = [start];
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      if (!isShape(next) || seen.has(next)) continue;
      seen.add(next);
      onStep?.(next);
      waiting.push(...this.#exitsOf(next.id).map(({ to }) => to));
    }
  }

  /**
   * A row of steps is a numbered list, and more than one exit is a list of branches below the step.
   * Each step is written once, and cited after that, so that loops and branches that join always end.
   * What is left to write waits in a list of its own, so that a long diagram never runs out of stack.
   */
  #write(start: ResolvedFlow[], indentation: string, origin?: End): string[] {
    const lines: string[] = [];
    /** Where each step was written, such as `2 > "yes" > 1`. */
    const places = new Map<GenericShape, string>();
    const waiting: (() => void)[] = [];

    /** Writes the step that a flow reaches, and gives the exits to go on with. */
    const write = (marker: string, label: string | undefined, to: FlowEnd, place: string, indentation: string) => {
      const start = `${indentation}${marker}${label === undefined ? "" : `${label}: `}`;
      if (!isShape(to) || this.#isOutside(to, origin)) {
        lines.push(`${start}-> ${this.#nameIn(origin, to)}`);
        return [];
      }
      const written = places.get(to);
      if (written !== undefined) {
        lines.push(`${start}${cite(to, written)}`);
        return [];
      }
      places.set(to, place);
      const { reached, next } = this.#after(to, origin);
      const names = reached.map((end) => this.#nameIn(origin, end)).join("; ");
      // The section of an element already says its project.
      const isSaid = origin !== undefined && origin.element.project === to.project;
      const project = isSaid ? undefined : projectName(this.#diagram, to);
      const end = [...(project === undefined ? [] : [`(Project: ${project})`]), ...(names ? [`-> ${names}`] : [])].join(" ");
      lines.push(...writeText(start, to.text, end, indentation + " ".repeat(marker.length)));
      return next;
    };
    const writeRow = (first: ResolvedFlow, place: string, indentation: string, isAfterLabel: boolean) => {
      let next = first;
      for (let number = 1; ; number++) {
        const marker = `${number}. `;
        const label = isAfterLabel && number === 1 ? undefined : labelOf(next);
        const own = `${place}${number}`;
        const exits = write(marker, label, next.to, own, indentation);
        if (exits.length !== 1) return goOn(exits, own, indentation + " ".repeat(marker.length));
        next = exits[0]!;
      }
    };
    const writeBranch = (exit: ResolvedFlow, place: string, indentation: string) => {
      const label = labelOf(exit);
      const inside = `${indentation}  `;
      if (label === undefined || !isShape(exit.to) || this.#isOutside(exit.to, origin) || places.has(exit.to)) {
        return goOn(write("- ", label, exit.to, place, indentation), place, inside);
      }
      lines.push(`${indentation}- ${label}:`);
      writeRow(exit, `${place} > `, inside, true);
    };
    const goOn = (exits: ResolvedFlow[], from: string, indentation: string) => {
      const start = from && `${from} > `;
      // Without an element, each one at the start is on its own.
      if (exits.length === 1 && (origin || from)) return void waiting.push(() => writeRow(exits[0]!, start, indentation, false));
      const labels = exits.map(({ details }) => details.label);
      const branches = exits.map((exit, index) => () => {
        const isUnique = labels[index] !== undefined && labels.indexOf(labels[index]) === labels.lastIndexOf(labels[index]);
        writeBranch(exit, `${start}${isUnique ? `"${labels[index]}"` : `branch ${index + 1}`}`, indentation);
      });
      waiting.push(...branches.reverse());
    };

    goOn(start, "", indentation);
    while (waiting.length > 0) waiting.pop()!();
    return lines;
  }

  /**
   * What is only named, because it is written elsewhere: an element or, for shapes that are about no element,
   * a step of the logic of one.
   */
  #isOutside(end: FlowEnd, origin: End | undefined): boolean {
    return !isShape(end) || (!origin && this.#origins.has(end));
  }

  /** What is outside goes beside the step that points to it. The logic goes on with the others. */
  #after(shape: GenericShape, origin: End | undefined): { reached: FlowEnd[]; next: ResolvedFlow[] } {
    const exits = this.#exitsOf(shape.id);
    const isBeside = ({ to, details }: ResolvedFlow) => details.label === undefined && this.#isOutside(to, origin);
    return { reached: exits.filter(isBeside).map(({ to }) => to), next: exits.filter((exit) => !isBeside(exit)) };
  }

  /** Without the name of the system when it is the one that the logic is about. */
  #nameIn(origin: End | undefined, end: FlowEnd): string {
    if (isShape(end)) return `"${shapeName(end)}", in the logic of ${endName(this.#origins.get(end)!)}`;
    return end.element === origin?.element ? (end.item ?? end.element).name : endName(end);
  }

  #exitsOf(id: string): ResolvedFlow[] {
    return this.#exits.get(id) ?? [];
  }

  /** One line of numbered steps, with branches after `?` joined by `|`. */
  #compact(start: ResolvedFlow[], origin: End): string {
    const places = new Map<GenericShape, string>();

    const describe = (to: FlowEnd, place: string): { text: string; next: ResolvedFlow[] } => {
      if (!isShape(to) || this.#isOutside(to, origin)) return { text: `-> ${this.#nameIn(origin, to)}`, next: [] };
      const written = places.get(to);
      if (written !== undefined) return { text: cite(to, written), next: [] };
      places.set(to, place);
      const { reached, next } = this.#after(to, origin);
      const names = reached.map((end) => this.#nameIn(origin, end)).join("; ");
      const body = to.text.replace(/\s+/g, " ").trim();
      return { text: names ? `${body} -> ${names}` : body, next };
    };

    const row = (first: ResolvedFlow, place: string, numbered: boolean): { text: string; next: ResolvedFlow[]; last: string } => {
      const parts: string[] = [];
      let current = first;
      let number = 1;
      for (;;) {
        const own = numbered ? `${place}${number}` : place;
        const { text, next } = describe(current.to, own);
        parts.push(numbered ? `${number}. ${text}` : text);
        if (next.length !== 1) return { text: parts.join(" -> "), next, last: own };
        current = next[0]!;
        number += 1;
      }
    };

    const branches = (exits: ResolvedFlow[], from: string): string => {
      if (exits.length === 0) return "";
      if (exits.length === 1 && !labelOf(exits[0]!)) {
        const continued = row(exits[0]!, from && `${from} > `, true);
        const rest = branches(continued.next, continued.last);
        return rest ? `${continued.text} -> ${rest}` : continued.text;
      }
      return exits
        .map((exit, index) => {
          const label = labelOf(exit);
          const unique = label !== undefined && exits.filter((other) => labelOf(other) === label).length === 1;
          const name = unique ? label : `branch ${index + 1}`;
          const inner = row(exit, `${from} > `, false);
          const rest = branches(inner.next, inner.last);
          const body = rest ? `${inner.text} -> ${rest}` : inner.text;
          return `${name}: ${body}`;
        })
        .join(" | ");
    };

    const first = row(start[0]!, "", true);
    if (start.length === 1) {
      const rest = branches(first.next, first.last);
      return rest ? `${first.text}${first.text.endsWith("?") ? " " : " -> "}${rest}` : first.text;
    }
    const rest = branches(start, "");
    return rest;
  }
}

function idOf(end: FlowEnd): string {
  return isShape(end) ? end.id : endId(end);
}

function cite(shape: GenericShape, place: string): string {
  return `go to ${/^\d/.test(place) ? "step " : ""}${place}, "${shapeName(shape)}"`;
}

/** What Markdown would take for a heading, a list, a block of code and so on at the start of a line. */
const STRUCTURE = /^(?:#{1,6}(?:\s|$)|[-+*](?:\s|$)|\d{1,9}[.)](?:\s|$)|>|```|~~~|<[a-z!?/]|\[[^\]]*\]:|(?:[-*_]\s*){3,}$)/i;

function labelOf({ details: { label } }: ResolvedFlow): string | undefined {
  return label !== undefined && STRUCTURE.test(label.trim()) ? `"${label.trim()}"` : label?.trim();
}

/** The author's text after `start`, with `end` after it. The next lines of a text stay below its first one. */
function writeText(start: string, text: string, end: string, indentation: string): string[] {
  const line = text.trim();
  const isAtStart = /(?:[-.] )$/.test(start);
  if (!/[\r\n]/.test(text) && !(isAtStart && STRUCTURE.test(line))) return [`${start}${line}${end && ` ${end}`}`];
  const block = [...fenced(/[\r\n]/.test(text) ? text : line), ...(end ? [end] : [])];
  const below = block.map((entry) => entry && `${indentation}${entry}`);
  if (isAtStart) return [`${start}${block[0]}`, ...below.slice(1)];
  return [start.trimEnd(), ...below];
}
