import { Fragment, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { isStyleField, type Diagram, type Target } from "../core/index.js";
import {
  fieldsOf,
  keyOf,
  labelOf,
  problemsAt,
  saving,
  shownValue,
  typedValue,
  wordsOf,
  type FieldSpec,
  type Option,
  type Part,
  type Row,
} from "./fields.js";
import { IconButton } from "./icon-button.js";
import "./panel.css";
import { Refused } from "./refused.js";
import { ShapeIcon, shapeOfPart } from "./shapes.js";
import { StyleBar, StyleDetails } from "./style-bar.js";
import { isDraftOf, type FieldDraft, type Session, type SessionState } from "./session.js";

/** A field that the author asked for. Each request is another object. */
export interface Wanted {
  /** Such as "stack" or "questions[1]". */
  path: string | undefined;
}

interface Props {
  session: Session;
  state: SessionState;
  diagram: Diagram;
  part: Part;
  /** Closed, it only shows what was typed and is not saved. */
  isOpen: boolean;
  onClose: () => void;
  wanted: Wanted | undefined;
  /** Whether all that can be chosen for the style is there, and not only the colors that take one click. */
  hasStyleDetails: boolean;
  onStyleDetails: (isOpen: boolean) => void;
  /** Goes to a field of something else. */
  onOpen: (field: { target: Target; field?: string }) => void;
  /** Gives the keyboard back to the box or arrow. */
  onBack: () => void;
}

/** All the fields of what is selected. Each one is saved when the author leaves it. */
export function Panel({ session, state, diagram, part, isOpen, onClose, wanted, onOpen, onBack, ...props }: Props) {
  const panel = useRef<HTMLElement>(null);
  const { target, title, type, name, system } = part;
  const key = keyOf(target);
  useEffect(() => (isOpen ? session.closeFields : undefined), [session, key, isOpen]);
  useEffect(() => {
    if (wanted && panel.current) controlAt(panel.current, wanted.path)?.focus();
  }, [wanted]);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "F4" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      if (!panel.current) onOpen({ target });
      else if (panel.current.contains(document.activeElement)) onBack();
      else controlAt(panel.current)?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onBack, onOpen, key]);
  const isShown = (draft: FieldDraft) =>
    isOpen && keyOf(draft.target) === key && (props.hasStyleDetails || !isStyleField(draft.field));
  const elsewhere = state.fields.filter((draft) => !draft.isSaved && !isShown(draft));
  const typedElsewhere = elsewhere.length > 0 && (
    <div className="elsewhere" role="group" aria-label="Typed and not saved">
      <p>Typed and not saved:</p>
      {elsewhere.map((draft) => (
        <button key={`${keyOf(draft.target)} ${draft.field}`} type="button" onClick={() => onOpen(draft)}>
          {wordsOf(draft.field)} of {draft.title}
        </button>
      ))}
    </div>
  );
  if (!isOpen) return typedElsewhere && <div className="closed-panel card">{typedElsewhere}</div>;
  const isDiagram = type === "diagram";
  const shape = shapeOfPart(part);
  const isStopped = state.trouble !== undefined;
  return (
    <aside ref={panel} className="panel card" aria-label={`Fields of ${title}`}>
      <header>
        {shape && <ShapeIcon shape={shape} />}
        <h2>{isDiagram ? "Diagram" : name}</h2>
        <kbd title="F4 goes to these fields and back">F4</kbd>
        <IconButton icon="close" label="Close fields" tip="left" onClick={onClose} />
        <p className="what">
          {isDiagram ? "Nothing selected" : type}
          {system && ` of ${system.name}`}
        </p>
        {!isDiagram && (
          <StyleBar
            {...{ session, diagram, part, isStopped }}
            hasDetails={props.hasStyleDetails}
            onDetails={props.onStyleDetails}
          />
        )}
      </header>
      {!isDiagram && props.hasStyleDetails && (
        <StyleDetails key={key} {...{ session, diagram, part, isStopped }} drafts={state.fields} />
      )}
      {isDiagram && (
        <p className="hint">
          Select a box or an arrow to change it. Drag a system, shared resource or generic shape to move it, or the dot
          on any box to link it.
        </p>
      )}
      {typedElsewhere}
      {fieldsOf(diagram, part).map((spec, index, all) => {
        const heading = index > 0 && headingBefore(spec.field, all);
        const draft = state.fields.find((other) => isDraftOf(other, target, spec.field));
        return (
          // The controls of another part are other controls.
          <Fragment key={`${key} ${spec.field}`}>
            {heading && <h3>{heading}</h3>}
            <Field
              spec={spec}
              part={part}
              draft={draft}
              session={session}
              // What was being typed can still be finished.
              isStopped={isStopped && (!draft || draft.isSaved === true)}
            />
          </Fragment>
        );
      })}
    </aside>
  );
}

/** What is decided about a part comes first, and then what it links or what it is called, and what is said about it. */
function headingBefore(field: string, all: FieldSpec[]): string | undefined {
  if (field === "from") return "Ends";
  if (field === "name") return "Name and notes";
  return field === "notes" && !all.some((other) => other.field === "name") ? "Notes" : undefined;
}

const CONTROLS = "input:enabled, textarea:enabled, select:enabled, button:enabled";

/** The first one, without a path. A list with nothing in it has only the button that adds to it. */
function controlAt(panel: HTMLElement, path?: string): HTMLElement | null {
  if (path === undefined) return panel.querySelector<HTMLElement>(`.field :is(${CONTROLS})`);
  const [field = ""] = path.split("[");
  return (
    panel.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`) ??
    panel.querySelector<HTMLElement>(`[data-field="${CSS.escape(field)}"] .field-value :is(${CONTROLS}):not(.delete)`)
  );
}

interface FieldProps {
  spec: FieldSpec;
  part: Part;
  draft: FieldDraft | undefined;
  session: Session;
  isStopped: boolean;
}

function Field({ spec, part, draft, session, isStopped }: FieldProps) {
  const { target, title, values } = part;
  const { field } = spec;
  const saved = values[field];
  const isNotApplicable = typeof saved === "object" && saved !== null && "notApplicable" in saved;
  const label = labelOf(field);

  const shown = draft ? draft.shown : shownValue(spec, saved);
  const isEmptyList = Array.isArray(shown) && shown.length === 0 && !isNotApplicable;
  const problems = problemsAt(part, spec, draft?.shown, draft?.messages ?? []);
  const id = useId();

  const type = (typed: unknown, value = typedValue(spec, typed, saved)) =>
    session.typeField({ target, title, field, shown: typed, operation: saving(target, field, value) });
  const finish = () => session.finishField(target, field);
  const leave = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) finish();
  };

  return (
    <div className={`field ${isEmptyList ? "empty" : ""} ${field === "customFields" ? "custom-fields" : ""}`} data-field={field}>
      <span className="field-name" aria-hidden="true">
        {label}
      </span>
      {(spec.kind === "closed" || spec.kind === "mark") && <p className="reason">{spec.reason}</p>}
      {!isNotApplicable && spec.kind !== "closed" && spec.kind !== "mark" && (
        <div
          className="field-value"
          onBlur={leave}
          onKeyDown={(event) => {
            // Only one line. More than that would be too much to lose with a key.
            if (spec.kind !== "line" || event.key !== "Escape" || event.nativeEvent.isComposing) return;
            session.discardField(target, field);
          }}
        >
          <Value
            spec={spec}
            label={label}
            path={field}
            shown={shown}
            isStopped={isStopped}
            onType={type}
            onFinish={finish}
            problems={problems}
            problemId={id}
          />
        </div>
      )}
      {problems.size > 0 && (
        <Refused session={session} draft={draft!} label={label}>
          <Problem id={id} path={field} problems={problems} />
        </Refused>
      )}
      {spec.canBeNotApplicable && (
        <label className="not-applicable" title="Does not apply">
          <input
            type="checkbox"
            aria-label={`${label} n/a`}
            checked={isNotApplicable}
            // It would take the place of a text that is only here.
            disabled={isStopped || problems.size > 0}
            onChange={() => {
              type(shownValue(spec, undefined), isNotApplicable ? undefined : { notApplicable: true });
              finish();
            }}
          />
          n/a
        </label>
      )}
    </div>
  );
}

/** Why the diagram does not accept what a control has. */
function Problem({ id, path, problems }: { id: string; path: string; problems: Map<string, string> }) {
  if (!problems.has(path)) return null;
  return (
    <p id={`${id}-${path}`} role="alert" className="refusal">
      {problems.get(path)}
    </p>
  );
}

interface ValueProps {
  spec: FieldSpec;
  /** What a screen reader says, such as "Topics 1 name". */
  label: string;
  /** Where it is in what is selected, such as "topics[0].name". */
  path: string;
  shown: unknown;
  isStopped: boolean;
  hasFocus?: boolean;
  onType: (shown: unknown) => void;
  /** Saves without waiting for the author to leave the field. */
  onFinish: () => void;
  /** By path. */
  problems: Map<string, string>;
  /** Starts the id of what says each problem. */
  problemId: string;
}

/** The control of a field, or of a field inside an entry of a list. */
function Value(props: ValueProps) {
  const { spec, label, path, shown, isStopped, hasFocus, onType, onFinish, problems, problemId } = props;
  const suggestionsId = useId();
  const isWrong = problems.has(path);
  const common = {
    "aria-label": label,
    "data-path": path,
    "aria-invalid": isWrong,
    "aria-describedby": isWrong ? `${problemId}-${path}` : undefined,
    autoFocus: hasFocus,
  };
  switch (spec.kind) {
    case "line":
      return (
        <>
          <input
            {...common}
            list={spec.suggestions && suggestionsId}
            value={(shown as string | undefined) ?? ""}
            placeholder={spec.hint}
            readOnly={isStopped}
            onChange={(event) => onType(event.target.value)}
            onKeyDown={(event) => isEnter(event) && onFinish()}
          />
          {spec.suggestions && (
            <datalist id={suggestionsId}>
              {spec.suggestions.map((suggestion) => (
                <option key={suggestion} value={suggestion} />
              ))}
            </datalist>
          )}
        </>
      );
    case "text":
    case "lines":
      return (
        <LongText
          {...common}
          text={(shown as string | undefined) ?? ""}
          placeholder={spec.kind === "lines" ? `${spec.hint}, one per line` : undefined}
          readOnly={isStopped}
          onType={onType}
        />
      );
    case "choice":
      return (
        <Choice
          {...common}
          options={spec.options}
          chosen={shown}
          disabled={isStopped}
          onChoose={(value) => {
            onType(value);
            onFinish();
          }}
        />
      );
    case "texts":
      return (
        <Entries {...props} list={shown as string[]} blank="">
          {(text, index, hasFocus, onChange) => (
            <LongText
              aria-label={`${label} ${index + 1}`}
              data-path={`${path}[${index}]`}
              autoFocus={hasFocus}
              text={text}
              readOnly={isStopped}
              onType={onChange}
            />
          )}
        </Entries>
      );
    case "rows":
      return (
        <Entries {...props} list={(shown as Row[] | undefined) ?? []} blank={{}}>
          {(row, index, hasFocus, onChange, onNext) =>
            spec.columns.map((column, position) => (
              <div key={column.field} className={`cell ${column.field}`} title={column.field}>
                <Value
                  spec={column.kind === "line" ? { ...column, hint: column.field } : column}
                  label={`${label} ${index + 1} ${wordsOf(column.field)}`}
                  path={`${path}[${index}].${column.field}`}
                  shown={row[column.field]}
                  isStopped={isStopped}
                  hasFocus={hasFocus && position === 0}
                  onType={(value) => onChange({ ...row, [column.field]: value })}
                  onFinish={column.kind === "line" ? onNext : () => {}}
                  problems={problems}
                  problemId={problemId}
                />
                <Problem id={problemId} path={`${path}[${index}].${column.field}`} problems={problems} />
              </div>
            ))
          }
        </Entries>
      );
    default:
      return null;
  }
}

interface EntriesProps<Entry> extends ValueProps {
  list: Entry[];
  blank: Entry;
  children: (
    entry: Entry,
    index: number,
    hasFocus: boolean,
    onChange: (entry: Entry) => void,
    /** Goes on to a new entry. */
    onNext: () => void,
  ) => ReactNode;
}

/** A list that grows with a button and, where Enter does not break the line, with that key. */
function Entries<Entry>({ list, blank, label, isStopped, onType, onFinish, children }: EntriesProps<Entry>) {
  const add = useRef<HTMLButtonElement>(null);
  const [added, setAdded] = useState<number>();
  const addEntry = () => {
    if (isStopped) return;
    setAdded(list.length);
    onType([...list, blank]);
  };
  return (
    <div className="entries" role="group" aria-label={label} onFocus={() => setAdded(undefined)}>
      {list.map((entry, index) => (
        <div key={index} className="entry">
          <div className="entry-fields">
            {children(
              entry,
              index,
              index === added,
              (changed) => onType(list.with(index, changed)),
              addEntry,
            )}
          </div>
          <button
            type="button"
            className="delete"
            aria-label={`Delete ${label} ${index + 1}`}
            disabled={isStopped}
            onClick={() => {
              onType(list.toSpliced(index, 1));
              onFinish();
              add.current?.focus(); // This button leaves, and the keyboard needs a place to go on from.
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button ref={add} type="button" className="add" aria-label={`Add to ${label}`} disabled={isStopped} onClick={addEntry}>
        Add
      </button>
    </div>
  );
}

interface LongTextProps {
  "aria-label": string;
  "data-path": string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string | undefined;
  autoFocus?: boolean | undefined;
  text: string;
  placeholder?: string | undefined;
  readOnly: boolean;
  onType: (text: string) => void;
}

function LongText({ text, onType, ...props }: LongTextProps) {
  const lines = text.split(LINE_BREAK);
  return (
    <textarea
      {...props}
      rows={Math.min(lines.length, 10)}
      value={lines.join("\n")}
      onChange={(event) => onType(retype(text, event.target.value))}
    />
  );
}

const LINE_BREAK = /\r\n?|\n/;

/** The text with what was typed. The browser only knows "\n", so the line breaks of the file are put back. */
function retype(text: string, typed: string): string {
  // One entry for each character that the browser shows.
  const old = text.match(/\r\n|[^]/g) ?? [];
  const isSame = (index: number, other: number) => typed[other] === (LINE_BREAK.test(old[index]!) ? "\n" : old[index]);
  const shortest = Math.min(old.length, typed.length);
  let start = 0;
  while (start < shortest && isSame(start, start)) start++;
  let end = 0;
  while (end < shortest - start && isSame(old.length - 1 - end, typed.length - 1 - end)) end++;
  const lineBreak = LINE_BREAK.exec(text)?.[0] ?? "\n";
  const changed = typed.slice(start, typed.length - end).replaceAll("\n", lineBreak);
  return [...old.slice(0, start), changed, ...old.slice(old.length - end)].join("");
}

interface ChoiceProps {
  "aria-label": string;
  "data-path": string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string | undefined;
  autoFocus?: boolean | undefined;
  options: Option[];
  chosen: unknown;
  disabled: boolean;
  onChoose: (value: unknown) => void;
}

function Choice({ options, chosen, onChoose, ...props }: ChoiceProps) {
  const groups = [...new Set(options.map(({ group }) => group))];
  return (
    <select
      {...props}
      value={options.findIndex(({ value }) => value === chosen)}
      onChange={(event) => onChoose(options[Number(event.target.value)]!.value)}
    >
      {groups.map((group) => {
        const own = options.flatMap((option, index) =>
          option.group === group ? (
            <option key={index} value={index}>
              {option.label}
            </option>
          ) : (
            []
          ),
        );
        return group === undefined ? (
          own
        ) : (
          <optgroup key={group} label={group}>
            {own}
          </optgroup>
        );
      })}
    </select>
  );
}

/** Not the one that accepts what is being composed, such as an accent. */
function isEnter({ key, nativeEvent }: KeyboardEvent): boolean {
  return key === "Enter" && !nativeEvent.isComposing;
}
