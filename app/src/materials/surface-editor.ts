// What a panel for surfaces works with: a live preview while a value is dragged, and one undo step at the end. The preview never touches the document: the views
// are drawn from `shown(document)`, which has the change in it, made by the same function that stores it (surface-edit.ts).
//
// Storing may have to wait for a surface that is still loading. So the end of a drag fixes what is stored and for which part (release()); from then on the change is
// one of those that wait, shown together with the others, and no later drag can change it or take it away.
import type { CommandResult } from "../commands/registry.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { AppearanceTarget } from "./assign-appearance.ts";
import type { PictureTaken, SurfacePictures } from "./surface-pictures.ts";
import { withSurface, type GlowChange, type SurfaceEdit, type SurfaceRefusal, type SurfaceSettings } from "./surface-edit.ts";

export interface SurfacePreview {
  readonly target: AppearanceTarget;
  readonly settings: Partial<SurfaceSettings>;
  /** A change of the light instead of the pattern. */
  readonly glow?: Extract<GlowChange, { on: true }>;
}

export interface SurfaceEditorState {
  /** What is being dragged. */
  readonly current: SurfacePreview | null;
  /** What was let go of and is not stored yet, in that order. */
  readonly waiting: readonly SurfacePreview[];
}

const NOTHING: SurfaceEditorState = { current: null, waiting: [] };

/** The parameters of a target for the command body.setSurface. */
export const targetParams = (target: AppearanceTarget): { bodies?: readonly string[]; components?: readonly string[]; faces?: readonly string[] } =>
  target.kind === "faces" ? { bodies: [target.body], faces: target.faces } : { ...target.targets };

export class SurfaceEditor {
  private readonly store: DocumentStore;
  private readonly pictures: Pick<SurfacePictures, "take">;
  private readonly run: (id: string, params: object) => Promise<CommandResult>;
  private state = NOTHING;
  /** The project the state belongs to. */
  private project: string;
  private last: { doc: HalfCubeDocument; state: SurfaceEditorState; shown: HalfCubeDocument } | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(store: DocumentStore, pictures: Pick<SurfacePictures, "take">, run: (id: string, params: object) => Promise<CommandResult>) {
    this.store = store;
    this.pictures = pictures;
    this.run = run;
    this.project = this.openProject();
    store.subscribe(() => {
      if (this.openProject() === this.project) return;
      this.project = this.openProject();
      if (this.state !== NOTHING) this.set(NOTHING);
    });
  }

  /** What is dragged now, or null. The same object until it changes. */
  getPreview = (): SurfacePreview | null => this.state.current;
  /** The same object until something of it changes. */
  getState = (): SurfaceEditorState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Shows the surfaces of the target with these settings, in place of what was dragged before. A refusal shows nothing new and says why. */
  preview(target: AppearanceTarget, settings: Partial<SurfaceSettings>): SurfaceRefusal | null {
    return this.show({ target, settings });
  }

  /** Shows the target with another brightness or colour of its light, in place of what was dragged before. */
  previewGlow(target: AppearanceTarget, glow: Extract<GlowChange, { on: true }>): SurfaceRefusal | null {
    return this.show({ target, settings: {}, glow });
  }

  private show(current: SurfacePreview): SurfaceRefusal | null {
    const edit = laid(withAll(this.store.getSnapshot(), this.state.waiting), current);
    if (!edit.ok) return edit;
    this.set({ ...this.state, current });
    return null;
  }

  /**
   * The drag has ended. Returns what stores exactly these values for exactly this target as one undo step (none when nothing changed); null without a drag. The change
   * is shown until that has run, so nothing flashes back in between. Call it once, also later; in another project it does nothing and answers null.
   */
  release(): (() => Promise<CommandResult | null>) | null {
    const { current } = this.state;
    if (!current) return null;
    this.set({ current: null, waiting: [...this.state.waiting, current] });
    return async () => {
      if (!this.state.waiting.includes(current)) return null;
      try {
        const { target, settings, glow } = current;
        return glow ? await this.run("body.setGlow", { ...targetParams(target), ...glow }) : await this.run("body.setSurface", { ...targetParams(target), ...settings });
      } finally {
        if (this.state.waiting.includes(current)) this.set({ ...this.state, waiting: this.state.waiting.filter((w) => w !== current) });
      }
    };
  }

  /** The end of a drag that can be stored at once. */
  commit(): Promise<CommandResult | null> {
    return this.release()?.() ?? Promise.resolve(null);
  }

  /** Takes the drag back. What was let go of before stays. */
  cancel(): void {
    if (this.state.current) this.set({ ...this.state, current: null });
  }

  /** The document with the drag and everything that waits in it: for drawing only. */
  shown = (doc: HalfCubeDocument): HalfCubeDocument => {
    const { state } = this;
    if (state === NOTHING || doc.documentId !== this.project) return doc;
    if (this.last?.doc !== doc || this.last.state !== state) this.last = { doc, state, shown: withAll(doc, state.current ? [...state.waiting, state.current] : state.waiting) };
    return this.last.shown;
  };

  /** Puts a file of the user on the target as its colour, as one undo step. Null: another project was opened meanwhile, which gets nothing of it. */
  async useOwnPicture(target: AppearanceTarget, file: Uint8Array, name: string, settings: Partial<SurfaceSettings> = {}): Promise<{ taken: Extract<PictureTaken, { ok: false }> } | { taken: null; result: CommandResult } | null> {
    const project = this.openProject(), answer = await this.pictures.take(file);
    if (this.openProject() !== project) {
      if (answer.ok) answer.release();
      return null;
    }
    if (!answer.ok) return { taken: answer };
    try {
      return { taken: null, result: await this.run("body.setSurface", { ...targetParams(target), color: answer.picture.checksum, name, ...settings }) };
    } finally {
      answer.release();
    }
  }

  private openProject(): string {
    return this.store.getSnapshot().documentId;
  }

  private set({ current, waiting }: SurfaceEditorState): void {
    this.state = current === null && waiting.length === 0 ? NOTHING : { current, waiting };
    if (this.state === NOTHING) this.last = null;
    for (const listener of [...this.listeners]) listener();
  }
}

function laid(doc: HalfCubeDocument, { target, settings, glow }: SurfacePreview): SurfaceEdit {
  let next = doc.nextId;
  const edit = withSurface(doc, target, glow ? { kind: "glow", glow } : { kind: "settings", settings }, () => `y${next++}`);
  // The next change needs ids of its own.
  return edit.ok && next !== doc.nextId ? { ...edit, doc: { ...edit.doc, nextId: next } } : edit;
}

/** One change after the other. One whose target is gone, because the document changed under it, shows nothing. */
function withAll(doc: HalfCubeDocument, changes: readonly SurfacePreview[]): HalfCubeDocument {
  return changes.reduce((now, change) => {
    const edit = laid(now, change);
    return edit.ok ? edit.doc : now;
  }, doc);
}
