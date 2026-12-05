// The dialog command of the align step: the state machine of steps/move/command-base.ts with what an align adds to it, the two references and the
// direction. Independent of React and of the 3D view.
//
// "from" says what is aligned (a plane, an axis or a point) and "to" must be the same kind: choosing another kind of "from" empties "to" (the engine
// would refuse the pair). A point has no direction, so choosing a point switches the direction off.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { AlignFeature, GeomRef } from "../../document/types.ts";
import { MotionCommandBase, type CommittedStep, type MotionBaseState } from "../move/command-base.ts";
import type { MotionEditor } from "../move/editor.ts";
import type { MotionHost } from "../move/start.ts";
import { defaultAlignDraft, type AlignDraft } from "./draft.ts";
import { alignStep, alignWantOf } from "./feature.ts";
import type { AlignTarget } from "./pick.ts";
import { editAlign, startAlign } from "./start.ts";

export type { CommandFailure, CommittedStep } from "../move/command-base.ts";

export interface AlignState extends MotionBaseState {
  from: GeomRef | null;
  to: GeomRef | null;
  flip: boolean;
  /** The field the user aimed the next click at (its button); null: the first thing still missing. */
  active: AlignTarget | null;
}

export interface AlignCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

export class AlignCommand extends MotionCommandBase<AlignState, AlignDraft, AlignFeature> {
  private readonly host: MotionHost;
  private options: AlignCommandOptions;

  constructor(host: MotionHost, options: AlignCommandOptions, dialogs?: DialogOwner) {
    super(dialogs, "align");
    this.host = host;
    this.options = options;
    this.state = this.idle();
  }

  protected override idle(): AlignState {
    return { phase: "idle", mode: "create", featureId: null, name: null, objects: [], copy: false, from: null, to: null, flip: false, active: null, invalid: null, pending: false, confirming: false, failure: null };
  }

  configure(options: AlignCommandOptions): void {
    this.options = options;
  }

  // ------------------------------------------------------------------------------------------------ start

  /** Starts a new step; with bodies selected beforehand the dialog opens with them chosen. */
  begin(seed: { objects?: readonly string[]; copy?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attachDraft(startAlign(this.host, defaultAlignDraft(seed.objects ?? [], seed.copy ?? false)), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      if (!alignStep(this.host.store.getSnapshot(), featureId)) throw new Error(`The document has no align step "${featureId}".`);
      this.attachDraft(editAlign(this.host, featureId), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
  }

  // ------------------------------------------------------------------------------------------------ changes

  setFrom(from: GeomRef | null): void {
    if (!this.open()) return;
    const doc = this.host.store.getSnapshot();
    const patch: Partial<AlignState> = { from, active: null };
    if (from !== null) {
      const want = alignWantOf(doc, from);
      // "to" has to be of the kind "from" is; a point has no direction.
      if (this.state.to !== null && alignWantOf(doc, this.state.to) !== want) patch.to = null;
      if (want === "point") patch.flip = false;
    }
    this.change(patch);
  }

  setTo(to: GeomRef | null): void {
    if (!this.open()) return;
    this.change({ to, active: null });
  }

  setFlip(flip: boolean): void {
    if (!this.open() || flip === this.state.flip) return;
    this.change({ flip });
  }

  /** The user aimed the next click at a field (its button); null gives the choice back to "the first thing still missing". */
  activate(target: AlignTarget | null): void {
    if (!this.open()) return;
    this.set({ active: target });
  }

  // ------------------------------------------------------------------------------------------------ internals

  protected override committed(step: CommittedStep): void {
    this.options.onCommitted?.(step);
  }

  protected override ready(): boolean {
    const s = this.state;
    return s.objects.length > 0 && s.from !== null && s.to !== null;
  }

  private attachDraft(editor: MotionEditor<AlignDraft, AlignFeature>, mode: "create" | "edit"): void {
    const view = editor.getView();
    const d = view.draft;
    this.attach(editor, { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, objects: d.objects, copy: d.copy, from: d.from, to: d.to, flip: d.flip });
  }

  protected override apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    this.editor.set({ objects: s.objects, copy: s.copy, from: s.from, to: s.to, flip: s.flip });
  }
}
