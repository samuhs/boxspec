import { applyOperations, type Operation } from "../core/index.js";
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
  /** What the last saved change did. */
  done?: { summary: string; isRemoval: boolean };
  draft?: Draft;
}

/** The diagram open in this page, and the changes on their way to its file, one at a time. */
export class Session {
  #state: SessionState = { source: "", pending: [] };
  readonly #listeners = new Set<() => void>();
  #isSending = false;

  readonly getState = () => this.#state;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  readonly load = async () => {
    this.#set({ failure: undefined });
    try {
      const snapshot = await loadDiagram();
      this.#set({ snapshot, source: snapshot.source });
    } catch (error) {
      this.#set({ failure: (error as Error).message });
    }
  };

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

  async #send() {
    if (this.#isSending) return;
    this.#isSending = true;
    while (this.#state.pending[0] && !this.#state.trouble) {
      const change = this.#state.pending[0];
      const answer = await save(this.#state.snapshot!.revision, change.request);
      const rest = this.#state.pending.slice(1);
      if (answer.outcome === "saved") {
        const { snapshot } = answer;
        const source = rest.length > 0 ? this.#state.source : snapshot.source;
        this.#set({ snapshot, source, pending: rest, done: { summary: change.summary, isRemoval: isRemoval(change) } });
      } else if (answer.outcome === "conflict") this.#set({ trouble: { kind: "conflict" } });
      else {
        const message = answer.outcome === "failed" ? answer.message : answer.messages.join(" ");
        this.#set({ trouble: { kind: "failed", message } });
      }
    }
    this.#isSending = false;
  }

  #set(changes: Partial<SessionState>) {
    this.#state = { ...this.#state, ...changes };
    for (const listener of this.#listeners) listener();
  }
}

function isRemoval({ request }: Change): boolean {
  return request.call === "operations" && request.operations.some(({ op }) => op === "remove");
}

function isChanged({ name, oldName }: Draft): boolean {
  return name.trim() !== oldName;
}

function renaming({ id, name }: Draft): Operation {
  return { op: "set", target: { kind: "element", id }, field: "name", value: name.trim() };
}
