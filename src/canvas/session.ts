import { applyOperations, type Operation, type Target } from "../core/index.js";
import type { Snapshot } from "../server/diagram-file.js";
import { loadDiagram, save, type Request } from "./api.js";

/** A change that the author made and that is not in the file yet. */
interface Change {
  request: Request;
  /** What it does, with its values, so that it can be copied and done again. */
  summary: string;
}

/** A name being typed. It is kept here so that no reload can lose it. */
export interface Draft {
  id: string;
  /** What the box is, such as "system". */
  type: string;
  oldName: string;
  name: string;
  /** Why the diagram did not accept this name. */
  messages: string[];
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
  /** It is in the file, and stays here because its control still shows more, such as an empty entry of a list. */
  isSaved?: boolean;
}

/** A change that will not reach the file by itself. The author can copy it and do it again. */
export interface Unsaved {
  summary: string;
  /** Why the diagram did not accept it, if that was the reason. */
  messages: string[];
}

export interface SessionState {
  /** The file as last read or saved. */
  snapshot?: Snapshot;
  /** What the page shows: the file with the changes that are on their way to it. */
  source: string;
  /** Not saved, in the order they were made. */
  pending: Change[];
  /** Why the page could not read the file. */
  failure?: string;
  /** Why saving stopped. Until it is solved, the author cannot change anything else. */
  trouble?: { kind: "conflict" } | { kind: "failed"; message: string };
  /** Left behind by a reload or a refusal. They stay until the author discards them. */
  unsaved: Unsaved[];
  /** What the last saved change did. */
  done?: { summary: string; isRemoval: boolean };
  draft?: Draft;
  /** At most one for each field. */
  fields: FieldDraft[];
}

/** The diagram open in this page, and the changes on their way to its file, one at a time. */
export class Session {
  #state: SessionState = { source: "", pending: [], unsaved: [], fields: [] };
  readonly #listeners = new Set<() => void>();
  #isSending = false;

  readonly getState = () => this.#state;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** Shows the file as it is now. What was not saved stays apart, to be copied. */
  readonly load = async () => {
    this.#set({ failure: undefined });
    try {
      const snapshot = await loadDiagram();
      if (this.#isSending) return; // The answer to that change is newer than this.
      const { pending, draft, unsaved } = this.#state;
      // An undo that did not happen has nothing to copy.
      const left = pending.filter(({ request }) => request.call === "operations");
      const typed = draft && isChanged(draft) ? [{ summary: describeDraft(draft), messages: draft.messages }] : [];
      this.#set({
        snapshot,
        source: snapshot.source,
        pending: [],
        trouble: undefined,
        done: undefined,
        draft: undefined,
        unsaved: [...unsaved, ...left.map(({ summary }) => ({ summary, messages: [] })), ...typed],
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

  /** Finds out if the file changed outside. Saving checks it too, so there is no hurry while something is on its way. */
  readonly check = async () => {
    const { snapshot } = this.#state;
    const isBusy = () => this.#state.pending.length > 0 || this.#state.trouble || this.#state.snapshot !== snapshot;
    if (!snapshot || isBusy()) return;
    let trouble: SessionState["trouble"];
    try {
      const { revision } = await loadDiagram();
      if (revision !== snapshot.revision) trouble = { kind: "conflict" };
    } catch (error) {
      trouble = { kind: "failed", message: (error as Error).message };
    }
    if (trouble && !isBusy()) this.#set({ trouble });
  };

  /** Whether closing the page would lose something that the author did. */
  hasUnsaved(): boolean {
    const { pending, unsaved, draft } = this.#state;
    return pending.length > 0 || unsaved.length > 0 || (draft !== undefined && isChanged(draft));
  }

  readonly discardUnsaved = () => this.#set({ unsaved: [] });

  /** Shows the change at once and saves it. Gives the reasons if the diagram does not accept it. */
  edit(operations: Operation[]): string[] {
    const result = applyOperations(this.#state.source, operations);
    if (!result.ok) return result.messages;
    if (result.source === this.#state.source) return [];
    this.#set({ source: result.source });
    this.#add({ request: { call: "operations", operations }, summary: result.summary });
    return [];
  }

  // Only the server knows what the file had, so the page waits for it.
  readonly undo = () => this.#add({ request: { call: "undo" }, summary: "Undid the last change." });
  readonly redo = () => this.#add({ request: { call: "redo" }, summary: "Redid the last undone change." });

  #add(change: Change) {
    this.#set({ pending: [...this.#state.pending, change] });
    void this.#send();
  }

  startRename(id: string, type: string, name: string) {
    // One that was refused stays until the author solves it.
    if (!this.#state.draft) this.#set({ draft: { id, type, oldName: name, name, messages: [] } });
  }

  typeName(name: string) {
    if (this.#state.draft) this.#set({ draft: { ...this.#state.draft, name, messages: [] } });
  }

  readonly cancelRename = () => this.#set({ draft: undefined });

  /** Keeps the name and says why if the diagram does not accept it. */
  readonly finishRename = () => {
    const { draft } = this.#state;
    if (!draft) return;
    const messages = isChanged(draft) ? this.edit([renaming(draft)]) : [];
    this.#set({ draft: messages.length > 0 ? { ...draft, messages } : undefined });
  };

  typeField(draft: FieldDraft) {
    this.#set({ fields: [...this.#otherFields(draft.target, draft.field), draft] });
  }

  finishField(target: Target, field: string) {
    const draft = this.#state.fields.find((other) => isDraftOf(other, target, field));
    if (!draft) return;
    this.edit([draft.operation]);
    // An empty entry of a list that went away now would move what the author is about to click.
    const stays = Array.isArray(draft.shown) ? [{ ...draft, isSaved: true }] : [];
    this.#set({ fields: [...this.#otherFields(target, field), ...stays] });
  }

  /** The author went on to something else. */
  readonly closeFields = () => this.#set({ fields: this.#state.fields.filter(({ isSaved }) => !isSaved) });

  #otherFields(target: Target, field: string): FieldDraft[] {
    return this.#state.fields.filter((draft) => !isDraftOf(draft, target, field));
  }

  async #send() {
    if (this.#isSending) return;
    this.#isSending = true;
    while (this.#state.pending[0] && !this.#state.trouble) {
      const change = this.#state.pending[0];
      const before = this.#state.snapshot!;
      let answer = await save(before.revision, change.request);
      // It was written, but the page did not hear of it, and asked again.
      if (answer.outcome === "conflict" && isDoneIn(answer.current, before, change)) {
        answer = { outcome: "saved", snapshot: answer.current };
      }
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
  }

  /** The first change is over. The others are shown over what the file has now. */
  #settle(snapshot: Snapshot) {
    const pending = this.#state.pending.slice(1);
    const source = pending.reduce((before, { request }) => {
      const result = request.call === "operations" && applyOperations(before, request.operations);
      return result && result.ok ? result.source : before; // If it no longer fits, the server says why in its turn.
    }, snapshot.source);
    this.#set({ snapshot, source, pending });
  }

  #set(changes: Partial<SessionState>) {
    this.#state = { ...this.#state, ...changes };
    for (const listener of this.#listeners) listener();
  }
}

export function isDraftOf(draft: FieldDraft, target: Target, field: string): boolean {
  return draft.field === field && JSON.stringify(draft.target) === JSON.stringify(target);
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
  return name.trim() !== oldName;
}

function describeDraft({ type, oldName, name }: Draft): string {
  return `Renamed ${type} ${oldName} to ${name.trim()}.`;
}

function renaming({ id, name }: Draft): Operation {
  return { op: "set", target: { kind: "element", id }, field: "name", value: name.trim() };
}
