import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { diagramKindOf, isStyleField, TABLE_SOURCE_KINDS, type Diagram, type OpenDecision, type Target } from "../core/index.js";
import {
  keyOf,
  labelOf,
  problemsAt,
  saving,
  sectionsOf,
  shownValue,
  typedValue,
  wordsOf,
  type FieldSpec,
  type Option,
  type Part,
  type Row,
  type Section,
} from "./fields.js";
import { Icon, IconButton } from "./icon-button.js";
import "./panel.css";
import { Refused } from "./refused.js";
import { ResizeHandle } from "./resize-handle.js";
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
  /** Of the whole diagram. */
  decisions: OpenDecision[];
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
  /** Whether a name is being typed in the header, where it can be seen. */
  isNaming: boolean;
  width: number;
  minWidth: number;
  maxWidth: number;
  onWidth: (width: number) => void;
  onResetWidth: () => void;
}

/** All the fields of what is selected. Each one is saved when the author leaves it. */
export function Panel({
  session,
  state,
  diagram,
  part,
  decisions,
  isOpen,
  onClose,
  wanted,
  onOpen,
  onBack,
  width,
  minWidth,
  maxWidth,
  onWidth,
  onResetWidth,
  ...props
}: Props) {
  const panel = useRef<HTMLElement>(null);
  const { target, title, type, name, system } = part;
  const key = keyOf(target);
  const sections = sectionsOf(diagram, part);
  /** By title, so that what the author does not need stays closed for every box. */
  const [closed, setClosed] = useState<string[]>([]);
  const sectionOf = (path: string | undefined) =>
    sections.find(({ fields }) => fields.some(({ field }) => field === path?.split("[")[0])) ?? sections[0]!;
  // What the author goes to is never in a section that is closed.
  const [reached, setReached] = useState(wanted);
  if (wanted !== reached) {
    setReached(wanted);
    const { title } = sectionOf(wanted?.path);
    if (closed.includes(title)) setClosed(closed.filter((other) => other !== title));
  }
  useEffect(() => (isOpen ? session.closeFields : undefined), [session, key, isOpen]);
  useEffect(() => {
    if (wanted && panel.current) controlAt(panel.current, wanted.path)?.focus();
  }, [wanted]);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "F4" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      if (panel.current?.contains(document.activeElement)) onBack();
      else onOpen({ target });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onBack, onOpen, key]);
  const isShown = ({ target, field }: FieldDraft) => {
    if (props.isNaming && target.kind === "diagram" && field === "name") return true;
    if (!isOpen || keyOf(target) !== key) return false;
    return isStyleField(field) ? props.hasStyleDetails : !closed.includes(sectionOf(field).title);
  };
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
          {diagramKindOf(diagram) === "experiment"
            ? "Select a box or an arrow to change it. Drag a box to move it, or the dot on any box to link it."
            : "Select a box or an arrow to change it. Drag a system, shared resource or generic shape to move it, or the dot on any box to link it."}
        </p>
      )}
      {typedElsewhere}
      {sections.map((section) => {
        const { title } = section;
        const isClosed = closed.includes(title);
        const open = decisions.filter(
          (decision) => keyOf(decision.target) === key && section.fields.some(({ field }) => field === decision.field),
        );
        return (
          // The controls of another box are other controls.
          <FieldSection
            key={`${key} ${title}`}
            section={section}
            open={open.length}
            isClosed={isClosed}
            onToggle={() => setClosed(isClosed ? closed.filter((other) => other !== title) : [...closed, title])}
          >
            {section.fields.map((spec) => {
              const draft = state.fields.find((other) => isDraftOf(other, target, spec.field));
              return (
                <Field
                  key={spec.field}
                  spec={spec}
                  part={part}
                  draft={draft}
                  session={session}
                  isAlone={section.fields.length === 1 && labelOf(spec.field) === title}
                  isOpenDecision={open.some(({ field, question }) => field === spec.field && !question)}
                  // What was being typed can still be finished.
                  isStopped={isStopped && (!draft || draft.isSaved === true)}
                />
              );
            })}
          </FieldSection>
        );
      })}
      <ResizeHandle
        side="panel"
        value={width}
        min={minWidth}
        max={maxWidth}
        onChange={onWidth}
        onReset={onResetWidth}
      />
    </aside>
  );
}

interface SectionProps {
  section: Section;
  /** How many decisions are open in it. */
  open: number;
  isClosed: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function FieldSection({ section: { title, icon }, open, isClosed, onToggle, children }: SectionProps) {
  const id = useId();
  const count = open === 1 ? "1 open decision" : `${open} open decisions`;
  return (
    <section className="field-section" aria-label={title}>
      <h3>
        <button
          type="button"
          className="section-toggle"
          aria-label={open > 0 ? `${title}, ${count}` : title}
          aria-expanded={!isClosed}
          aria-controls={id}
          onClick={onToggle}
        >
          <Icon name={icon} />
          <span>{title}</span>
          {open > 0 && (
            <span className="open-count" title={count}>
              {open} open
            </span>
          )}
          <Icon name="arrow" />
        </button>
      </h3>
      <div id={id} hidden={isClosed}>
        {children}
      </div>
    </section>
  );
}

const CONTROLS = "input:enabled, textarea:enabled, select:enabled, button:enabled";

/** The first one, without a path. A list with nothing in it has only the button that adds to it. */
function controlAt(panel: HTMLElement, path: string | undefined): HTMLElement | null {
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
  /** Whether its section has only this, and the same name. */
  isAlone: boolean;
  /** Whether the export asks for it. */
  isOpenDecision: boolean;
  isStopped: boolean;
}

/** The controls that take one short line, which goes beside the name of the field. */
const SHORT = ["line", "choice"];

function Field({ spec, part, draft, session, isAlone, isOpenDecision, isStopped }: FieldProps) {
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

  const isEmpty =
    !isNotApplicable &&
    (shown === undefined ||
      shown === "" ||
      isEmptyList ||
      (spec.kind === "source" && !(shown as { kind?: string; location?: string }).kind && !(shown as { location?: string }).location));
  const isBeside = !isAlone && (isNotApplicable || isEmptyList || SHORT.includes(spec.kind));
  const reason = isNotApplicable ? "Does not apply" : spec.kind === "closed" || spec.kind === "mark" ? spec.reason : undefined;
  return (
    <div
      className={["field", isBeside && "beside", isEmpty && "empty", isAlone && "alone", isOpenDecision && "undecided", `control-${spec.kind}`].filter(Boolean).join(" ")}
      data-field={field}
    >
      <span className="field-name" aria-hidden="true">
        {label}
      </span>
      {isOpenDecision && (
        <span id={`${id}-open`} className="to-decide">
          to decide
        </span>
      )}
      {reason && <p className="reason">{reason}</p>}
      {!reason && (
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
            description={isOpenDecision ? `${id}-open` : undefined}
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
  /** The id of what else is said about it. */
  description?: string | undefined;
}

/** The control of a field, or of a field inside an entry of a list. */
function Value(props: ValueProps) {
  const { spec, label, path, shown, isStopped, hasFocus, onType, onFinish, problems, problemId, description } = props;
  const suggestionsId = useId();
  const isWrong = problems.has(path);
  const common = {
    "aria-label": label,
    "data-path": path,
    "aria-invalid": isWrong,
    "aria-describedby": isWrong ? `${problemId}-${path}` : description,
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
            placeholder={spec.hint ?? "not said"}
            title={(shown as string | undefined) || undefined}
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
      return <LongText {...common} text={(shown as string | undefined) ?? ""} readOnly={isStopped} onType={onType} />;
    case "lines": {
      const text = (shown as string | undefined) ?? "";
      return (
        <div className="line-list">
          <LongText {...common} text={text} placeholder={`${spec.hint}, one per line`} readOnly={isStopped} onType={onType} />
          {text.trim() !== "" && <LinesView text={text} split={spec.split} />}
        </div>
      );
    }
    case "source": {
      const source = (shown as { kind?: string; location?: string } | undefined) ?? { kind: "", location: "" };
      return (
        <div className="source-fields">
          <select
            aria-label={`${label} kind`}
            data-path={`${path}.kind`}
            value={source.kind ?? ""}
            disabled={isStopped}
            onChange={(event) => {
              onType({ ...source, kind: event.target.value });
              onFinish();
            }}
          >
            <option value="">not said</option>
            {TABLE_SOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
          <input
            aria-label={`${label} location`}
            data-path={`${path}.location`}
            value={source.location ?? ""}
            placeholder="such as bigquery: proj.dataset.table"
            readOnly={isStopped}
            onChange={(event) => onType({ ...source, location: event.target.value })}
            onKeyDown={(event) => isEnter(event) && onFinish()}
          />
        </div>
      );
    }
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
    case "flag": {
      const word = shown === true ? spec.words.yes : shown === false ? spec.words.no : spec.words.unknown;
      return (
        <button
          {...common}
          type="button"
          className="flag"
          aria-pressed={shown === undefined ? "mixed" : Boolean(shown)}
          title={`Click to change: ${spec.words.yes}, ${spec.words.no} or not said`}
          disabled={isStopped}
          onClick={(event) => {
            event.currentTarget.focus(); // Safari does not do it, and the list is saved when the keyboard leaves it.
            onType(shown === true ? false : shown === false ? undefined : true);
          }}
        >
          {word}
        </button>
      );
    }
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
          {(row, index, hasFocus, onChange, onNext) => (
            <Cells {...props} columns={spec.columns} {...{ row, index, hasFocus, onChange, onNext }} />
          )}
        </Entries>
      );
    default:
      return null;
  }
}

interface CellsProps extends Omit<ValueProps, "spec"> {
  columns: FieldSpec[];
  row: Row;
  index: number;
  hasFocus: boolean;
  onChange: (row: Row) => void;
  onNext: () => void;
}

/** The fields of one entry of a list, as a line of a table. */
function Cells({ columns, label, path, row, index, isStopped, hasFocus, onChange, onNext, problems, problemId }: CellsProps) {
  /** What the author asked for, or had something when the keyboard got to it. */
  const [asked, setAsked] = useState<{ field: string; isNew: boolean }>();
  return columns.map((column, position) => {
    const { field } = column;
    const name = `${label} ${index + 1} ${wordsOf(field)}`;
    const place = `${path}[${index}].${field}`;
    if (column.isAside && !row[field] && asked?.field !== field && !problems.has(place)) {
      const title = `Add ${wordsOf(field)}`;
      return (
        <button
          key={field}
          type="button"
          className="ask"
          aria-label={`${title} to ${label} ${index + 1}`}
          title={title}
          disabled={isStopped}
          onClick={() => setAsked({ field, isNew: true })}
        >
          <Icon name="noteOf" />
        </button>
      );
    }
    return (
      <div
        key={field}
        className={`cell ${field}`}
        // What does not fit, or what it is for while there is nothing in it.
        title={column.kind === "line" ? (row[field] as string | undefined) || wordsOf(field) : undefined}
        onFocus={() => column.isAside && !asked && setAsked({ field, isNew: false })}
      >
        <Value
          spec={column.kind === "line" ? { ...column, hint: field } : column}
          label={name}
          path={place}
          shown={row[field]}
          isStopped={isStopped}
          hasFocus={(hasFocus && position === 0) || (asked?.field === field && asked.isNew)}
          onType={(value) => onChange({ ...row, [field]: value })}
          onFinish={column.kind === "line" ? onNext : () => {}}
          problems={problems}
          problemId={problemId}
        />
        <Problem id={problemId} path={place} problems={problems} />
      </div>
    );
  });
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
function Entries<Entry>({ list, blank, label, path, isStopped, description, onType, onFinish, children }: EntriesProps<Entry>) {
  const add = useRef<HTMLButtonElement>(null);
  const [added, setAdded] = useState<number>();
  /** Without one of them, each of the others is at another place, and nothing that was open there is for it. */
  const [deleted, setDeleted] = useState(0);
  const addEntry = () => {
    if (isStopped) return;
    setAdded(list.length);
    onType([...list, blank]);
  };
  return (
    <div className="entries" role="group" aria-label={label} onFocus={() => setAdded(undefined)}>
      {list.map((entry, index) => (
        <div key={`${deleted} ${index}`} className="entry">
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
              setDeleted(deleted + 1);
              onType(list.toSpliced(index, 1));
              onFinish();
              add.current?.focus(); // This button leaves, and the keyboard needs a place to go on from.
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button ref={add} type="button" className="add" aria-label={`Add to ${label}`} aria-describedby={description} disabled={isStopped} onClick={addEntry}>
        {path.includes(".") ? `Add ${wordsOf(path.split(".").at(-1)!).replace(/s$/, "")}` : "Add"}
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

/** What each line starts with, in groups: that and the rest. Only for the eyes, because the text stays as it is. */
const SPLITS = {
  code: /^\s*(\d{3}(?=[\s:]|$)|[^\s:]+(?=:\s))[\s:]*(.*)$/,
  case: /^(.+?:)\s+(.*)$/,
};

/** The lines, easier to read than in the control under them, which shows again when it is typed in. */
function LinesView({ text, split }: { text: string; split: "code" | "case" | undefined }) {
  return (
    <div className={`lines-view ${split ?? ""}`} aria-hidden="true">
      {text.split(LINE_BREAK).map((line, index) => {
        const [, start, rest] = (split && SPLITS[split].exec(line)) || [];
        return (
          <p key={index}>
            {start !== undefined && <span className={`line-${split}`}>{start}</span>}
            <span>{start === undefined ? line : rest}</span>
          </p>
        );
      })}
    </div>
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
