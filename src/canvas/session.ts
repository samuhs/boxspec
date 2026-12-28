import { applyOperations, entryOf, isStyleField, parseDiagram, shownSet, type Diagram, type EditResult, type Operation, type Target } from "../core/index.js";
import { isSameTarget, partOf, wordsOf } from "./fields.js";
import type { Snapshot } from "../server/diagram-file.js";
import { stepOf, type Intent } from "./intent.js";
import { arrivedIn, fitsOver, type Arrived } from "./outside.js";

/** How a session talks to who has the file. */
export interface Server {
  /** Reads the file. When that is not possible, the message of the error says why to the author. */
  loadDiagram(): Promise<Snapshot>;
  /** Asks for a change to the file, if it is still at `revision`. */
  save(revision: string, request: SaveRequest): Promise<SaveAnswer>;
  /** Asks for the files of the export, if the diagram is still at `revision`. */
  exportFiles(revision: string): Promise<ExportDone | NotDone>;
}

export type SaveRequest = { call: "operations"; operations: Operation[] } | { call: "undo" | "redo" };

export type SaveAnswer = { outcome: "saved"; snapshot: Snapshot } | NotDone;

export interface ExportDone {
  outcome: "exported";
  folder: string;
  written: string[];
  warnings: string[];
}

export type NotDone =
  /** The file changed outside this page, and nothing was written. */
  | { outcome: "conflict"; current: Snapshot }
  /** The diagram does not accept the change. */
  | { outcome: "refused"; messages: string[] }
  /** The change may be fine, but it could not be written, or the answer was lost. */
  | { outcome: "failed"; message: string };

/** A change that the author made and that is not in the file yet. */
interface Change {
  request: SaveRequest;
  /** What it does, with its values, so that it can be copied and done again. */
  summary: string;
}

/** A name, or the text of a shape, being typed. It is kept here so that no reload can lose it. */
export interface Draft {
  target: Extract<Target, { kind: "element" | "shape" | "project" }>;
  /** What the box is, such as "system". */
  type: string;
  oldName: string;
  name: string;
  /** Why the diagram did not accept this name. */
  messages: string[];
  /** The name that came from outside meanwhile, if the author was told of it. */
  toReplace?: string;
}

/** What is being typed in a field of the panel. It is kept here so that nothing on the page can lose it. */
export interface FieldDraft {
  target: Target;
  /** What it is a field of, in words. */
  title: string;
  field: string;
  /** As its control shows it. */
  shown: unknown;
  /** What saves it. */
  operation: Operation;
  /** What the file had, as JSON, when the author started to type. */
  before: string;
  /** Why the diagram did not accept it. */
  messages: string[];
  /** The field got another value in the meantime. Only the author can say which one stays. */
  isOutdated?: boolean;
  /** It is in the file, and stays here because its control still shows more, such as an empty entry of a list. */
  isSaved?: boolean;
}

/** A line of quick text being typed, or several of them. It is kept here for the same reason. */
export interface TypedLine {
  text: string;
  /** The box that it is for, or the drawing. */
  about: string;
  /** Whether the author tried to apply it and it could not be done. */
  isRefused: boolean;
}

/** A change that will not reach the file by itself. The author can copy it and do it again. */
export interface Unsaved {
  summary: string;
  /** Why the diagram did not accept it, if that was the reason. */
  messages: string[];
}

/** What the last click on Export led to. */
export type Exported =
  | { outcome: "working" }
  /**
   * `folder` is where the files are, and `count` how many were written. `isLineLeft` says that there was a
   * line of quick text not applied, which is not part of the diagram. `isBehind` says that the diagram
   * changed, or the author was typing a value, while the files were being written.
   */
  | { outcome: "done"; folder: string; count: number; warnings: string[]; isLineLeft: boolean; isBehind: boolean }
  | { outcome: "refused"; reason: string };

export interface SessionState {
  /** The file as last read or saved. */
  snapshot?: Snapshot;
  /** What the page shows: the file with the changes that are on their way to it. */
  source: string;
  /** Not saved, in the order they were made. */
  pending: Change[];
  /** Why the page could not read the file. */
  failure?: string;
  /** Why saving stopped. Until it is solved no new change is accepted, and only what was already being typed can be finished. */
  trouble?: { kind: "conflict" } | { kind: "failed"; message: string };
  /** Left behind by a reload or a refusal. They stay until the author discards them. */
  unsaved: Unsaved[];
  /** What the last saved change did. */
  done?: { summary: string; isRemoval: boolean };
  /** The last thing that changed outside this page and is shown now. */
  arrived?: Arrived;
  exported?: Exported;
  draft?: Draft;
  /** At most one for each field. */
  fields: FieldDraft[];
  line: TypedLine;
}

// Only the server knows what the file had, so the page waits for it.
const TRAVELS = {
  undo: { request: { call: "undo" }, summary: "Undid the last change." },
  redo: { request: { call: "redo" }, summary: "Redid the last undone change." },
} satisfies Record<string, Change>;

const EMPTY_LINE: TypedLine = { text: "", about: "", isRefused: false };

/** The diagram open in this page, and the changes on their way to its file, one at a time. */
export class Session {
  #state: SessionState = { source: "", pending: [], unsaved: [], fields: [], line: EMPTY_LINE };
  readonly #listeners = new Set<() => void>();
  #isSending = false;
  /** Whether to look for changes made outside when nothing is on its way any more. */
  #mustCheck = false;
  /** The last file with an error that was found. Another program may only be in the middle of writing it. */
  #broken: string | undefined;
  readonly #server: Server;

  constructor(server: Server) {
    this.#server = server;
  }

  readonly getState = () => this.#state;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** Shows the file as it is now. What was not saved stays apart, to be copied. */
  readonly load = async () => {
    this.#set({ failure: undefined });
    try {
      const snapshot = await this.#server.loadDiagram();
      if (this.#isSending) return; // The answer to that change is newer than this.
      const { pending, draft, unsaved, line } = this.#state;
      // An undo that did not happen has nothing to copy.
      const left = pending.filter(({ request }) => request.call === "operations");
      const typed = draft && isChanged(draft) ? [{ summary: describeDraft(draft), messages: draft.messages }] : [];
      const inFields = this.#state.fields.filter((field) => isTyped(field, this.#state.source)).map(leftField);
      // Without a drawing there is no place for the line, so it goes where it can be copied.
      const isHidden = line.text.trim() !== "" && !parseDiagram(snapshot.source).ok;
      if (isHidden) typed.push({ summary: `Typed for ${line.about}: ${line.text.trim()}`, messages: [] });
      this.#set({
        snapshot,
        line: isHidden ? EMPTY_LINE : line,
        source: snapshot.source,
        pending: [],
        trouble: undefined,
        done: undefined,
        exported: undefined,
        draft: undefined,
        fields: [],
        unsaved: [...unsaved, ...left.map(({ summary }) => ({ summary, messages: [] })), ...typed, ...inFields],
      });
    } catch (error) {
      const { message } = error as Error;
      // With a diagram on the screen, the failure must not take its place.
      this.#set(this.#state.snapshot ? { trouble: { kind: "failed", message } } : { failure: message });
    }
  };

  /** After the disk or the server failed. */
  readonly retry = async () => {
    this.#set({ trouble: undefined });
    if (this.#state.pending.length > 0) await this.#send();
    else await this.check();
  };

  /** Shows what changed outside. While a change is on its way, it waits for the answer. */
  readonly check = (): Promise<void> => this.#check(true);

  /** The same, to be done all the time: that the file cannot be read is only said when the author needs it. */
  readonly follow = (): Promise<void> => this.#check(false);

  async #check(saysFailure: boolean): Promise<void> {
    const { snapshot, trouble } = this.#state;
    // After a failure, the author repeats the change. After a conflict, the file may still be put right.
    if (!snapshot || trouble?.kind === "failed") return;
    if (this.#isSending) {
      this.#mustCheck = true;
      return;
    }
    let current: Snapshot;
    try {
      current = await this.#server.loadDiagram();
    } catch (error) {
      if (saysFailure && !this.#state.trouble) this.#set({ trouble: { kind: "failed", message: (error as Error).message } });
      return;
    }
    // Something was saved, read or stopped in the meantime, so this was about an older file.
    if (this.#isSending || this.#state.snapshot !== snapshot || this.#state.trouble !== trouble) return this.#check(saysFailure);
    if (this.#state.pending.length > 0) {
      if (current.revision !== snapshot.revision && !this.#carryOver(current)) return;
      this.#set({ trouble: undefined });
      return void this.#send();
    }
    if (current.revision === snapshot.revision) {
      if (trouble) this.#set({ trouble: undefined });
      return;
    }
    // Without a drawing on the page, the errors are what there is to show.
    if (parseDiagram(current.source).ok || !parseDiagram(snapshot.source).ok) return this.#adopt(current);
    this.#seeBroken(current);
  }

  /** Stops only for an error that is there twice. */
  #seeBroken({ revision }: Snapshot) {
    const isSeenAgain = this.#broken === revision;
    this.#broken = revision;
    if (isSeenAgain && !this.#state.trouble) this.#set({ trouble: { kind: "conflict" } });
  }

  /** Goes on from the file as someone else left it, with what the author did and is not saved done over it. */
  #adopt(snapshot: Snapshot) {
    const { source: old, draft, exported } = this.#state;
    const { source } = snapshot;
    this.#broken = undefined;
    const shown = this.#redone(source, this.#state.pending);
    const [wasDrawn, isDrawn] = [parseDiagram(old).ok, parseDiagram(shown).ok];
    const arrived = wasDrawn && isDrawn ? arrivedIn(JSON.parse(old), JSON.parse(shown)) : undefined;
    const isGone = draft !== undefined && (!isDrawn || partOf(JSON.parse(shown), draft.target) === undefined);
    this.#set({
      snapshot,
      source: shown,
      trouble: undefined,
      done: arrived && { summary: arrived.summary, isRemoval: false },
      arrived,
      ...(exported?.outcome !== "working" && { exported: undefined }),
      ...(isDrawn && this.#fieldsWith(shown)),
    });
    if (!isGone) return;
    const lost = isChanged(draft) ? [{ summary: describeDraft(draft), messages: draft.messages }] : [];
    this.#set({ draft: undefined, unsaved: [...this.#state.unsaved, ...lost] });
  }

  /** Whether closing the page would lose something that the author did. */
  hasUnsaved(): boolean {
    const { pending, unsaved, draft, fields, line, source } = this.#state;
    if (pending.length > 0 || unsaved.length > 0 || (draft !== undefined && isChanged(draft))) return true;
    return line.text.trim() !== "" || fields.some((field) => isTyped(field, source));
  }

  /** Saves what is being typed and waits for the file to have it all. Says whether nothing would be lost now. */
  readonly saveAll = async (): Promise<boolean> => {
    this.finishRename();
    this.closeFields();
    await new Promise<void>((resolve) => {
      const isOver = () => {
        const { trouble, pending, exported } = this.#state;
        return trouble !== undefined || (pending.length === 0 && exported?.outcome !== "working");
      };
      if (isOver()) return resolve();
      const stop = this.subscribe(() => {
        if (!isOver()) return;
        stop();
        resolve();
      });
    });
    return !this.hasUnsaved();
  };

  readonly discardUnsaved = () => this.#set({ unsaved: [] });

  /**
   * Shows the change at once and saves it. Says what it created, or the reasons if the diagram does not accept it.
   * While saving has stopped nothing new is accepted, and there are no reasons: `trouble` is the one.
   */
  edit(intent: Intent): EditResult {
    return this.#state.trouble ? { ok: false, messages: [] } : this.#change(intent);
  }

  /** Also while saving has stopped, for what the author was already typing. It waits with what was not saved. */
  #change(intent: Intent): EditResult {
    const operations = stepOf(this.#state.source, intent);
    const result = applyOperations(this.#state.source, operations);
    if (!result.ok || result.source === this.#state.source) return result;
    this.#set({ source: result.source, ...this.#fieldsWith(result.source) });
    this.#add({ request: { call: "operations", operations }, summary: result.summary });
    return result;
  }

  // Both save first what is still being typed in a field, and say if they are accepted.
  readonly undo = () => this.#travel("undo");
  readonly redo = () => this.#travel("redo");

  #travel(call: keyof typeof TRAVELS): boolean {
    if (this.#state.trouble) return false;
    this.closeFields(); // A color still in the picker is the last thing that the author did.
    this.#add(TRAVELS[call]);
    return true;
  }

  /** For when the last change in the file is a removal. Takes back only that, and what is typed since then stays. */
  readonly undoRemoval = () => {
    if (!this.#state.trouble) this.#add(TRAVELS.undo);
  };

  /** Writes the export, after everything that the author did is in the file. */
  readonly exportFiles = () => {
    if (this.#state.exported?.outcome === "working") return;
    this.finishRename();
    this.closeFields();
    this.#set({ exported: { outcome: "working" } });
    void this.#send();
  };

  readonly closeExport = () => this.#set({ exported: undefined });

  async #export() {
    const reason = whyNotExported(this.#state);
    if (reason) return this.#set({ exported: { outcome: "refused", reason: `Nothing was exported. ${reason}` } });
    const isLineLeft = this.#state.line.text.trim() !== "";
    const answer = await this.#server.exportFiles(this.#state.snapshot!.revision);
    switch (answer.outcome) {
      case "exported": {
        const { folder, written, warnings } = answer;
        const { pending, draft, fields, source } = this.#state;
        const isTyping = (draft && isChanged(draft)) || fields.some((field) => isTyped(field, source));
        const isBehind = pending.length > 0 || isTyping;
        return this.#set({
          exported: { outcome: "done", folder, count: written.length, warnings, isLineLeft, isBehind },
        });
      }
      case "refused":
        return this.#set({ exported: { outcome: "refused", reason: answer.messages.join("\n") } });
      case "failed":
        return this.#set({ exported: { outcome: "refused", reason: answer.message } });
      case "conflict":
        // The files are always of what is in the file, which the page shows from now on too.
        if (parseDiagram(answer.current.source).ok) this.#adopt(answer.current);
        else this.#set({ trouble: { kind: "conflict" } }); // The next time around, this is the reason.
    }
  }

  #add(change: Change) {
    const { pending, exported } = this.#state;
    // The files of the last export are not of this diagram any more. One on its way has this change too.
    this.#set({ pending: [...pending, change], ...(exported?.outcome !== "working" && { exported: undefined }) });
    void this.#send();
  }

  typeLine(line: TypedLine) {
    this.#set({ line });
  }

  startRename(target: Draft["target"], type: string, written: string) {
    const name = asTyped(written);
    const { draft, trouble } = this.#state;
    // One that was refused stays until the author solves it.
    if (!draft && !trouble) this.#set({ draft: { target, type, oldName: name, name, messages: [] } });
  }

  typeName(name: string) {
    if (this.#state.draft) this.#set({ draft: { ...this.#state.draft, name, messages: [] } });
  }

  readonly cancelRename = () => this.#set({ draft: undefined });

  /** The author went on to something else. Keeps the name and says why if the diagram does not accept it. */
  readonly finishRename = () => this.#finishRename(false);

  /** The author asked for the name. The second time, it goes over one that came from outside. */
  readonly submitRename = () => this.#finishRename(true);

  #finishRename(isAsked: boolean) {
    const { draft } = this.#state;
    if (!draft) return;
    const now = writtenName(this.#state.source, draft.target);
    const isOutdated = now !== draft.oldName && isChanged(draft) && now !== draft.name.trim();
    if (isOutdated && !(isAsked && draft.toReplace === now)) {
      return this.#set({ draft: { ...draft, toReplace: now, messages: [changedMeanwhile(`changed to ${now}`)] } });
    }
    const result = isChanged(draft) ? this.#change([renaming(draft)]) : undefined;
    this.#set({ draft: result?.ok === false ? { ...draft, messages: result.messages } : undefined });
  }

  /** While saving has stopped, only what was already being typed goes on. */
  typeField(typed: Omit<FieldDraft, "before" | "messages">) {
    const { target, field } = typed;
    const draft = this.#fieldDraft(target, field);
    if (this.#state.trouble && (!draft || draft.isSaved)) return;
    const before = draft && !draft.isSaved ? draft.before : jsonOf(this.#state.source, target, field);
    this.#set({ fields: [...this.#otherFields(target, field), { ...typed, before, messages: [] }] });
  }

  /** Saves what was typed in a field, or keeps it and says why if the diagram does not accept it. */
  finishField(target: Target, field: string) {
    const draft = this.#fieldDraft(target, field);
    if (!draft || draft.isSaved) return;
    const keep = (changes: Partial<FieldDraft>) =>
      this.#set({ fields: [...this.#otherFields(target, field), { ...draft, ...changes }] });
    const current = jsonOf(this.#state.source, target, field);
    if (current !== draft.before && isTyped(draft, this.#state.source)) {
      const now = current === "" ? "cleared" : `changed to ${current.replace(/^"(.*)"$/, "$1")}`;
      return keep({ isOutdated: true, messages: [changedMeanwhile(now)] });
    }
    const result = this.#change([draft.operation]);
    if (!result.ok) {
      // The problems count the entries of a list without the empty ones.
      const { operation } = draft;
      const isList = Array.isArray(draft.shown) && operation.op === "set";
      return keep({ messages: result.messages, ...(isList && { shown: operation.value }) });
    }
    // An empty entry of a list that went away now would move what the author is about to click.
    if (Array.isArray(draft.shown)) return keep({ isSaved: true, messages: [] });
    this.discardField(target, field);
  }

  /** The author chose what was typed over what the field has now. */
  replaceField(target: Target, field: string) {
    const draft = this.#fieldDraft(target, field);
    if (!draft) return;
    const { isOutdated, ...rest } = draft;
    const before = jsonOf(this.#state.source, target, field);
    this.#set({ fields: [...this.#otherFields(target, field), { ...rest, before }] });
    this.finishField(target, field);
  }

  /** The author went on to something else, which can happen without leaving the field first. */
  readonly closeFields = () => {
    // One that was refused waits for the author, even if another change made it acceptable.
    for (const { target, field, messages } of this.#state.fields) {
      if (messages.length === 0) this.finishField(target, field);
    }
    this.#set({ fields: this.#state.fields.filter(({ isSaved }) => !isSaved) });
  };

  discardField(target: Target, field: string) {
    this.#set({ fields: this.#otherFields(target, field) });
  }

  #fieldDraft(target: Target, field: string): FieldDraft | undefined {
    return this.#state.fields.find((draft) => isDraftOf(draft, target, field));
  }

  /** What is left in the fields when the page goes on to another text of the diagram. */
  #fieldsWith(source: string): Partial<SessionState> {
    const { fields, unsaved, source: old } = this.#state;
    if (source === old || fields.length === 0) return {};
    const diagram: Diagram = JSON.parse(source);
    const kept = fields.filter((draft) =>
      // One that is saved gives way to the new value.
      draft.isSaved
        ? jsonOf(source, draft.target, draft.field) === jsonOf(old, draft.target, draft.field)
        : partOf(diagram, draft.target),
    );
    const lost = fields.filter((draft) => !kept.includes(draft) && isTyped(draft, old));
    return { fields: kept, unsaved: [...unsaved, ...lost.map(leftField)] };
  }

  #otherFields(target: Target, field: string): FieldDraft[] {
    return this.#state.fields.filter((draft) => !isDraftOf(draft, target, field));
  }

  async #send() {
    if (this.#isSending) return;
    this.#isSending = true;
    for (;;) {
      const change = this.#state.trouble ? undefined : this.#state.pending[0];
      if (!change) {
        if (this.#state.exported?.outcome !== "working") break;
        await this.#export();
        continue;
      }
      const before = this.#state.snapshot!;
      let answer = await this.#server.save(before.revision, change.request);
      // It was written, but the page did not hear of it, and asked again.
      if (answer.outcome === "conflict" && isDoneIn(answer.current, before, change)) {
        answer = { outcome: "saved", snapshot: answer.current };
      }
      if (answer.outcome === "conflict" && this.#carryOver(answer.current)) continue;
      switch (answer.outcome) {
        case "saved":
          this.#settle(answer.snapshot);
          this.#set({ done: { summary: change.summary, isRemoval: isRemoval(change) } });
          break;
        case "refused":
          this.#settle(this.#state.snapshot!);
          if (change.request.call === "operations") {
            this.#set({ unsaved: [...this.#state.unsaved, { summary: change.summary, messages: answer.messages }] });
          } else this.#set({ done: { summary: answer.messages.join(" "), isRemoval: false } });
          break;
        case "conflict":
          this.#set({ trouble: { kind: "conflict" } });
          break;
        case "failed":
          this.#set({ trouble: { kind: "failed", message: answer.message } });
      }
    }
    this.#isSending = false;
    if (!this.#mustCheck || this.#state.trouble) return;
    this.#mustCheck = false;
    await this.check();
  }

  /** Takes what is waiting to be saved to a file that someone else changed. Says no if it does not fit there. */
  #carryOver(current: Snapshot): boolean {
    const { pending, snapshot } = this.#state;
    if (!parseDiagram(current.source).ok) return false;
    if (pending.every(({ request }) => request.call !== "operations")) {
      this.#dropTravels(current);
      return true;
    }
    const steps = pending.flatMap(({ request }) => (request.call === "operations" ? [request.operations] : []));
    if (steps.length < pending.length || !fitsOver(snapshot!.source, current.source, steps)) return false;
    this.#adopt(current);
    return true;
  }

  /** An undo was about what the author saw. Over another file it would take back something else. */
  #dropTravels(current: Snapshot) {
    const isUndo = this.#state.pending[0]!.request.call === "undo";
    this.#set({ pending: [] });
    this.#adopt(current);
    const summary = `The file changed outside this page before that, so nothing was ${isUndo ? "undone" : "redone"}.`;
    this.#set({ done: { summary, isRemoval: false } });
  }

  /** The text of the diagram with the changes that are on their way to it. */
  #redone(source: string, pending: Change[]): string {
    return pending.reduce((before, { request }) => {
      const result = request.call === "operations" && applyOperations(before, request.operations);
      return result && result.ok ? result.source : before; // If it no longer fits, the server says why in its turn.
    }, source);
  }

  /** The first change is over. The others are shown over what the file has now. */
  #settle(snapshot: Snapshot) {
    const pending = this.#state.pending.slice(1);
    const source = this.#redone(snapshot.source, pending);
    this.#set({ snapshot, source, pending, ...this.#fieldsWith(source) });
  }

  #set(changes: Partial<SessionState>) {
    this.#state = { ...this.#state, ...changes };
    for (const listener of this.#listeners) listener();
  }
}

/** Something that the author did is not in the file, and only the author can solve it. */
function whyNotExported({ trouble, draft, fields, unsaved }: SessionState): string | undefined {
  if (trouble) return "Solve the problem above, and export again.";
  const field = fields.find(({ messages }) => messages.length > 0);
  const refused = draft?.messages.length
    ? `${whatIsTyped(draft)} for ${draft.oldName}`
    : field && `What was typed in ${wordsOf(field.field)} of ${field.title}`;
  if (refused) return `${refused} was not saved. Solve that, and export again.`;
  if (unsaved.length > 0) {
    return "There are changes above that are not in the file. Do them again or discard them, and export again.";
  }
  return undefined;
}

export function isDraftOf(draft: FieldDraft, target: Target, field: string): boolean {
  return draft.field === field && isSameTarget(draft.target, target);
}

/** The value of a field as JSON, or nothing if it is not there. Those of a style are in the layout. */
function jsonOf(source: string, target: Target, field: string): string {
  const diagram: Diagram = JSON.parse(source);
  const entry = isStyleField(field) && target.kind !== "diagram" ? entryOf(diagram, target.id) : partOf(diagram, target)?.values;
  return JSON.stringify((entry as Record<string, unknown> | undefined)?.[field]) ?? "";
}

/** Whether a field has something that the text of the diagram does not. */
function isTyped({ operation }: FieldDraft, source: string): boolean {
  const result = applyOperations(source, [operation]);
  return !result.ok || result.source !== source;
}

function leftField({ operation, title, field, shown, messages }: FieldDraft): Unsaved {
  if (operation.op === "style") {
    const summary = shown === "" ? `Cleared ${wordsOf(field)} of ${title}.` : `Set ${wordsOf(field)} of ${title} to ${shown}.`;
    return { summary, messages };
  }
  if (operation.op !== "set") return { summary: `Cleared ${field} of ${title}.`, messages };
  const { value } = operation;
  return { summary: `Set ${field} of ${title} to ${shownSet(field, value)}.`, messages };
}

function isDoneIn({ source }: Snapshot, before: Snapshot, { request }: Change): boolean {
  if (request.call !== "operations") return false;
  const result = applyOperations(before.source, request.operations);
  return result.ok && result.source === source;
}

function isRemoval({ request }: Change): boolean {
  return request.call === "operations" && request.operations.some(({ op }) => op === "remove");
}

function isChanged({ name, oldName }: Draft): boolean {
  return name !== oldName && name.trim() !== oldName;
}

function describeDraft({ target, type, oldName, name }: Draft): string {
  if (target.kind === "shape") return `Set text of ${type} ${oldName} to ${tidyText(name).trim()}.`;
  return `Renamed ${type} ${oldName} to ${name.trim()}.`;
}

export function whatIsTyped({ target }: Draft): string {
  return target.kind === "shape" ? "The text typed" : "The name typed";
}

function renaming({ target, name }: Draft): Operation {
  return { op: "set", target, field: nameField(target), value: target.kind === "shape" ? tidyText(name) : name.trim() };
}

function nameField({ kind }: Draft["target"]): string {
  return kind === "shape" ? "text" : "name";
}

function writtenName(source: string, target: Draft["target"]): string {
  return asTyped(String(partOf(JSON.parse(source), target)?.values[nameField(target)] ?? ""));
}

/** With the only line break that the browser knows. */
function asTyped(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function changedMeanwhile(how: string): string {
  return `This was ${how} while you were typing.`;
}

/** Without what is empty around it. The spaces before the first line are its indentation, as in the others. */
function tidyText(text: string): string {
  return text.replace(/^(?:[^\S\n]*\n)+/, "").trimEnd();
}
