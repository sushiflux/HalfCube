// What a panel for lights works with: a live preview while a value is dragged or a lamp is aimed, and one undo step at the end. The preview never touches the
// document: the views are drawn from `shown(document)`, which has the change in it, made by the same function that stores it (light-edit.ts). It works like the
// editor of the surfaces (materials/surface-editor.ts), whose preview can be laid over this one.
import type { CommandResult } from "../commands/registry.ts";
import { componentOfBody } from "../document/components.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { LampBody } from "./lamp-geometry.ts";
import { withLightChange, type LightChange, type LightRefusal } from "./light-edit.ts";

export interface LightEditorState {
  /** What is being dragged. */
  readonly current: LightChange | null;
  /** What was let go of and is not stored yet, in that order. */
  readonly waiting: readonly LightChange[];
}

const NOTHING: LightEditorState = { current: null, waiting: [] };

export class LightEditor {
  private readonly store: DocumentStore;
  private readonly bodies: () => ReadonlyMap<string, LampBody>;
  private readonly run: (id: string, params: object) => Promise<CommandResult>;
  private state = NOTHING;
  /** The project the state belongs to. */
  private project: string;
  private last: { doc: HalfCubeDocument; bodies: ReadonlyMap<string, LampBody>; state: LightEditorState; shown: HalfCubeDocument } | null = null;
  private readonly listeners = new Set<() => void>();

  /** `bodies`: of the shown model, the same object until it changes. `run`: executes a command. */
  constructor(store: DocumentStore, bodies: () => ReadonlyMap<string, LampBody>, run: (id: string, params: object) => Promise<CommandResult>) {
    this.store = store;
    this.bodies = bodies;
    this.run = run;
    this.project = store.getSnapshot().documentId;
    store.subscribe(() => {
      const doc = store.getSnapshot();
      if (doc.documentId !== this.project) {
        this.project = doc.documentId;
        if (this.state !== NOTHING) this.set(NOTHING);
      } else if (this.state.current && this.gone(doc, this.state.current)) this.cancel();
    });
  }

  /** The same object until something of it changes. */
  getState = (): LightEditorState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Shows the change in place of what was dragged before. A refusal shows nothing new and says why. A new lamp (lamp.create) can be dragged along the model like this too. */
  preview(change: LightChange): LightRefusal | null {
    const edit = laid(withAll(this.store.getSnapshot(), this.state.waiting, this.bodies()), change, this.bodies());
    if (!edit.ok) return edit;
    this.set({ ...this.state, current: change });
    return null;
  }

  /** The end of a drag: stores what is shown as one undo step, none when nothing changed. Null without a drag, and when another project was opened meanwhile. */
  async commit(): Promise<CommandResult | null> {
    const { current } = this.state;
    if (!current) return null;
    this.set({ current: null, waiting: [...this.state.waiting, current] });
    try {
      return await this.run(current.command, current.params);
    } finally {
      if (this.state.waiting.includes(current)) this.set({ ...this.state, waiting: this.state.waiting.filter((w) => w !== current) });
    }
  }

  /** Takes the drag back. What was let go of before stays. */
  cancel(): void {
    if (this.state.current) this.set({ ...this.state, current: null });
  }

  /** The document with the drag and what waits in it: for drawing only. */
  shown = (doc: HalfCubeDocument): HalfCubeDocument => {
    const { state } = this, bodies = this.bodies();
    if (state === NOTHING || doc.documentId !== this.project) return doc;
    if (this.last?.doc !== doc || this.last.state !== state || this.last.bodies !== bodies) this.last = { doc, bodies, state, shown: withAll(doc, state.current ? [...state.waiting, state.current] : state.waiting, bodies) };
    return this.last.shown;
  };

  /** What is dragged is not in the document any more. Without this the change would be back with the lamp, when that is brought back. */
  private gone(doc: HalfCubeDocument, change: LightChange): boolean {
    const bodies = this.bodies(), edit = laid(withAll(doc, this.state.waiting, bodies), change, bodies);
    // The model can be behind the document: a body it does not show yet is no body that is gone.
    return !edit.ok && edit.reason === "not_found" && (edit.kind !== "body" || !componentOfBody(doc, edit.id));
  }

  private set({ current, waiting }: LightEditorState): void {
    this.state = current === null && waiting.length === 0 ? NOTHING : { current, waiting };
    if (this.state === NOTHING) this.last = null;
    for (const listener of [...this.listeners]) listener();
  }
}

function laid(doc: HalfCubeDocument, change: LightChange, bodies: ReadonlyMap<string, LampBody>): ReturnType<typeof withLightChange> {
  let next = doc.nextId;
  const edit = withLightChange(doc, bodies, change, (letter) => `${letter}${next++}`);
  // The next change needs ids of its own.
  return edit.ok && next !== doc.nextId ? { ...edit, doc: { ...edit.doc, nextId: next } } : edit;
}

/** One change after the other. One whose target is gone, because the document changed under it, shows nothing. */
function withAll(doc: HalfCubeDocument, changes: readonly LightChange[], bodies: ReadonlyMap<string, LampBody>): HalfCubeDocument {
  return changes.reduce((now, change) => {
    const edit = laid(now, change, bodies);
    return edit.ok ? edit.doc : now;
  }, doc);
}
