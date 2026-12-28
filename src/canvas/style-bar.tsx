import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  isArrow,
  isContract,
  LINE_SHAPES,
  LINE_TYPES,
  readStyleValue,
  resolveRelation,
  styleOf,
  valueOf,
  type Diagram,
  type LineShape,
  type LineType,
  type Style,
  type StyleChange,
  type StyleField,
} from "../core/index.js";
import { labelOf, type Part } from "./fields.js";
import { IconButton } from "./icon-button.js";
import { DARK, DEFAULT_STYLE, inkOn, PALE, previewing, restyling, warningsOf, type Styled, type Swatch } from "./paint.js";
import { Refused } from "./refused.js";
import { isDraftOf, type FieldDraft, type Session } from "./session.js";
import "./style-bar.css";

interface Props {
  session: Session;
  diagram: Diagram;
  part: Part;
  isStopped: boolean;
}

/** The colors that take one click, and the way back to none. They are always at the top of the panel. */
export function StyleBar({ hasDetails, onDetails, ...props }: Props & { hasDetails: boolean; onDetails: (isOpen: boolean) => void }) {
  return (
    <div className="style-bar" role="group" aria-label="Style">
      <Swatches {...props} swatches={PALE} hasDefault />
      <IconButton
        icon="style"
        label="More styles"
        tip="corner"
        aria-expanded={hasDetails}
        aria-pressed={hasDetails}
        onClick={() => onDetails(!hasDetails)}
      />
    </div>
  );
}

/** One key gets to them and the arrows go from one to another, so that they do not stand before the fields. */
function Swatches({ session, diagram, part, isStopped, swatches, hasDefault }: Props & { swatches: Swatch[]; hasDefault?: true }) {
  const target = part.target as Styled;
  const style = styleOf(diagram, target.id);
  const isLine = isArrow(target);
  const row = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const choices = [
    ...(hasDefault ? [{ name: "Default style", change: DEFAULT_STYLE, swatch: undefined }] : []),
    ...swatches.map((swatch) => {
      // The text goes back to the one that can be read on the new fill.
      const own: StyleChange = { fillColor: swatch.fill, lineColor: swatch.line, textColor: null };
      return { name: swatch.name, change: isLine ? { lineColor: swatch.line } : own, swatch };
    }),
  ];
  const move = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    row.current?.querySelectorAll<HTMLElement>("button")[(current + step + choices.length) % choices.length]?.focus();
  };
  return (
    <div ref={row} className={`swatches ${isLine ? "lines" : ""}`} onKeyDown={move}>
      {choices.map(({ name, change, swatch }, index) => (
        <button
          key={name}
          type="button"
          className={`swatch ${swatch ? "" : "none"}`}
          aria-label={name}
          title={name}
          aria-pressed={isChosen(style, change)}
          tabIndex={index === current ? 0 : -1}
          disabled={isStopped}
          style={swatch && ({ "--fill": swatch.fill, "--line": swatch.line, "--ink": inkOn(swatch.fill) } as CSSProperties)}
          onFocus={() => setCurrent(index)}
          onClick={() => {
            if (!session.edit([restyling(target, change)]).ok) return;
            for (const field of Object.keys(change)) session.discardField(target, field); // This takes its place.
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {!swatch ? <path d="M5 19 19 5" /> : isLine && <path className="line" d="M3 12h18" />}
            <path className="chosen" d="M7.500 12.500l3 3 6-7" />
          </svg>
        </button>
      ))}
    </div>
  );
}

function isChosen(style: Style, change: StyleChange): boolean {
  return Object.entries(change).every(([field, value]) => (style[field as StyleField] ?? null) === value);
}

/** The line widths to choose from. A file can have others. */
const WIDTHS = [1, 2, 3, 4, 6];

/** Any color, for each part of what is selected, and how its line is. */
export function StyleDetails({ drafts, ...props }: Props & { drafts: FieldDraft[] }) {
  const { session, diagram, part, isStopped } = props;
  const target = part.target as Styled;
  const isLine = isArrow(target);
  const shown = styleOf(previewing(diagram, drafts), target.id);
  const { lineType, lineWidth, lineShape } = styleOf(diagram, target.id);
  const edit = (change: StyleChange) => session.edit([restyling(target, change)]);
  const widths = [...new Set([...WIDTHS, ...(lineWidth ? [lineWidth] : [])])].sort((a, b) => a - b);
  const hasTextDraft = drafts.some((draft) => isDraftOf(draft, target, "textColor"));
  const hasText = !isLine || hasTextDraft || shown.textColor !== undefined || isTextShown(diagram, part);
  const fill = shown.fillColor ?? PALE[0]!.fill;
  const color = (name: string, field: StyleField, start: string, hint: string) => (
    <ColorField
      {...{ session, part, name, field, start, hint, isStopped }}
      saved={styleOf(diagram, target.id)[field] as string | undefined}
      draft={drafts.find((draft) => isDraftOf(draft, target, field))}
    />
  );
  return (
    <section className="style-details" aria-label="Style details">
      {!isLine && <Swatches {...props} swatches={DARK} />}
      {!isLine && color("Fill", "fillColor", PALE[0]!.fill, "none")}
      {color("Line", "lineColor", PALE[0]!.line, "default")}
      {hasText && color("Text", "textColor", inkOn(fill), isLine ? "default" : "automatic")}
      <div className="line-choices">
        <div role="group" aria-label="Line type">
          {LINE_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className="line-type"
              aria-label={labelOf(type)}
              title={labelOf(type)}
              aria-pressed={lineType === type}
              disabled={isStopped}
              onClick={() => edit({ lineType: lineType === type ? null : type })}
            >
              <LineSample type={type} />
            </button>
          ))}
        </div>
        <select
          aria-label="Line width"
          value={lineWidth ?? ""}
          disabled={isStopped}
          onChange={({ target: { value } }) => edit({ lineWidth: value === "" ? null : Number(value) })}
        >
          <option value="">default width</option>
          {widths.map((width) => (
            <option key={width} value={width}>
              {width} px
            </option>
          ))}
        </select>
      </div>
      {hasLineShape(diagram, part) && (
        <label className="line-shape">
          <span>Line shape</span>
          <select
            value={lineShape ?? ""}
            disabled={isStopped}
            onChange={({ target: { value } }) => edit({ lineShape: (value || null) as LineShape | null })}
          >
            <option value="">as in the drawing: {diagram.lineShape ?? "curved"}</option>
            {LINE_SHAPES.map((shape) => (
              <option key={shape} value={shape}>
                {shape}
              </option>
            ))}
          </select>
        </label>
      )}
      {warningsOf(shown, isLine).map((warning) => (
        <p key={warning} className="hint">
          {warning}
        </p>
      ))}
    </section>
  );
}

function LineSample({ type }: { type: LineType }) {
  const dashes = { solid: undefined, dashed: "7 4", dotted: "0 5" }[type];
  return (
    <svg viewBox="0 0 32 12" aria-hidden="true">
      <path d="M2.500 6h27" strokeDasharray={dashes} strokeLinecap={type === "dotted" ? "round" : "butt"} />
    </svg>
  );
}

/** An arrow that stays inside a system always runs beside its items. */
function hasLineShape(diagram: Diagram, { target }: Part): boolean {
  if (target.kind === "flow") return true;
  const relation = target.kind === "relation" ? resolveRelation(diagram, target.id) : undefined;
  return relation !== undefined && isContract(relation);
}

/** An arrow only has a color for its text if the drawing writes one on it. */
function isTextShown(diagram: Diagram, { target, values }: Part): boolean {
  if (target.kind === "flow") return Boolean(values.label);
  const relation = target.kind === "relation" ? resolveRelation(diagram, target.id) : undefined;
  if (!relation || !isContract(relation)) return false;
  return valueOf(relation.details.protocol) !== undefined || relation.details.sync !== undefined;
}

interface ColorProps {
  session: Session;
  part: Part;
  name: string;
  field: StyleField;
  saved: string | undefined;
  draft: FieldDraft | undefined;
  /** Where the picker of the browser starts, without a color. */
  start: string;
  /** What there is without a color. */
  hint: string;
  isStopped: boolean;
}

/** The picker of the browser, and the same color as a text. It is saved once, when the author ends the choice. */
function ColorField({ session, part, name, field, saved, draft, start, hint, isStopped }: ColorProps) {
  const { title } = part;
  const target = part.target as Styled;
  const id = useId();
  const label = labelOf(field);
  const shown = (draft?.shown as string | undefined) ?? saved ?? "";
  const read = readStyleValue(field, shown);
  const color = read.ok ? (read.value as string) : undefined;
  const isWrong = draft !== undefined && draft.messages.length > 0;
  const type = (text: string) =>
    session.typeField({ target, title, field, shown: text, operation: restyling(target, { [field]: text.trim() || null }) });
  const finish = () => session.finishField(target, field);
  /** While the author drags in the picker. Back at the color where it started, there is nothing to save. */
  const drag = (picked: string) => {
    if (saved === undefined && picked === start) session.discardField(target, field);
    else type(picked);
  };
  // React only says that the color is another one. The browser says when the choice ends.
  const end = (picked: string) => {
    type(picked);
    finish();
  };
  const lastEnd = useRef(end);
  useEffect(() => void (lastEnd.current = end));
  const [listen] = useState(() => (picker: HTMLInputElement | null) => {
    if (!picker) return;
    const onEnd = () => lastEnd.current(picker.value);
    picker.addEventListener("change", onEnd);
    return () => picker.removeEventListener("change", onEnd);
  });
  return (
    <div className="color-field">
      <span aria-hidden="true">{name}</span>
      <span className={`well ${color ? "" : "none"}`} style={{ background: color }}>
        <input
          ref={listen}
          type="color"
          aria-label={`Pick ${label.toLowerCase()}`}
          title={`Pick ${label.toLowerCase()}`}
          value={color ?? start}
          disabled={isStopped && !draft}
          onChange={(event) => drag(event.target.value)}
        />
      </span>
      <input
        aria-label={label}
        data-path={field}
        aria-invalid={isWrong}
        aria-describedby={isWrong ? id : undefined}
        placeholder={hint}
        title="Hex, such as #dde8fc, or RGB, such as 10, 20, 30"
        spellCheck={false}
        value={shown}
        readOnly={isStopped && !draft}
        onChange={(event) => type(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") finish();
          if (event.key === "Escape") session.discardField(target, field);
        }}
      />
      {isWrong && (
        <Refused session={session} draft={draft} label={label}>
          <p id={id} role="alert" className="refusal">
            {draft.messages.join(" ")}
          </p>
        </Refused>
      )}
    </div>
  );
}
