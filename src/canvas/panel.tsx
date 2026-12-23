import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import type { Diagram } from "../core/index.js";
import {
  fieldsOf,
  labelOf,
  saving,
  shownValue,
  typedValue,
  wordsOf,
  type FieldSpec,
  type Option,
  type Part,
  type Row,
} from "./fields.js";
import "./panel.css";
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
  wanted: Wanted | undefined;
}

/** All the fields of what is selected. Each one is saved when the author leaves it. */
export function Panel({ session, state, diagram, part, wanted }: Props) {
  const panel = useRef<HTMLElement>(null);
  const { target, title, type, system } = part;
  const key = JSON.stringify(target);
  useEffect(() => session.closeFields, [session, key]);
  useEffect(() => {
    if (wanted) controlAt(panel.current!, wanted.path)?.focus();
  }, [wanted]);
  return (
    <aside ref={panel} className="panel" aria-label={`Fields of ${title}`}>
      <h2>
        {type === "diagram" ? "Diagram" : title}
        {system && <span className="of-system"> of {system.name}</span>}
      </h2>
      {fieldsOf(diagram, part).map((spec) => {
        const draft = state.fields.find((other) => isDraftOf(other, target, spec.field));
        return (
          <Field
            // The controls of another part are other controls.
            key={`${key} ${spec.field}`}
            spec={spec}
            part={part}
            draft={draft}
            session={session}
            // What was being typed can still be finished.
            isStopped={state.trouble !== undefined && (!draft || draft.isSaved === true)}
          />
        );
      })}
    </aside>
  );
}

/** A list with nothing in it has only the button that adds to it. */
function controlAt(panel: HTMLElement, path = ""): HTMLElement | null {
  const [field = ""] = path.split("[");
  return (
    panel.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`) ??
    panel.querySelector<HTMLElement>(`[data-field="${CSS.escape(field)}"] :is(button, input):enabled:not([type="checkbox"])`)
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

  const type = (shown: unknown, value = typedValue(spec, shown, saved)) =>
    session.typeField({ target, title, field, shown, operation: saving(target, field, value) });
  const finish = () => session.finishField(target, field);
  const leave = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) finish();
  };

  return (
    <div className={`field ${spec.kind}`} data-field={field}>
      <div className="field-heading">
        <span className="field-name" aria-hidden="true">
          {label}
        </span>
        {spec.canBeNotApplicable && (
          <label className="not-applicable" title="Does not apply">
            <input
              type="checkbox"
              aria-label={`${label} n/a`}
              checked={isNotApplicable}
              disabled={isStopped}
              onChange={() => {
                type(shownValue(spec, undefined), isNotApplicable ? undefined : { notApplicable: true });
                finish();
              }}
            />
            n/a
          </label>
        )}
      </div>
      {spec.kind === "closed" && <p className="reason">{spec.reason}</p>}
      {!isNotApplicable && spec.kind !== "closed" && spec.kind !== "mark" && (
        <div onBlur={leave}>
          <Value
            spec={spec}
            label={label}
            path={field}
            shown={draft ? draft.shown : shownValue(spec, saved)}
            isStopped={isStopped}
            onType={type}
            onFinish={finish}
          />
        </div>
      )}
    </div>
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
}

/** The control of a field, or of a field inside an entry of a list. */
function Value(props: ValueProps) {
  const { spec, label, path, shown, isStopped, hasFocus, onType, onFinish } = props;
  const common = { "aria-label": label, "data-path": path, autoFocus: hasFocus };
  switch (spec.kind) {
    case "line":
      return (
        <input
          {...common}
          value={(shown as string | undefined) ?? ""}
          placeholder={spec.hint}
          readOnly={isStopped}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => isEnter(event) && onFinish()}
        />
      );
    case "text":
    case "lines":
      return (
        <LongText
          {...common}
          text={(shown as string | undefined) ?? ""}
          placeholder={spec.kind === "lines" ? `${spec.hint ?? ""} (one per line)` : undefined}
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
                />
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
  autoFocus?: boolean | undefined;
  text: string;
  placeholder?: string | undefined;
  readOnly: boolean;
  onType: (text: string) => void;
}

function LongText({ text, onType, ...props }: LongTextProps) {
  // The browser only knows "\n". What the file has stays as it is.
  const lineBreak = /\r\n?/.exec(text)?.[0] ?? "\n";
  const lines = text.split(/\r\n?|\n/);
  return (
    <textarea
      {...props}
      rows={Math.min(lines.length, 10)}
      value={lines.join("\n")}
      onChange={(event) => onType(event.target.value.replaceAll("\n", lineBreak))}
    />
  );
}

interface ChoiceProps {
  "aria-label": string;
  "data-path": string;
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
