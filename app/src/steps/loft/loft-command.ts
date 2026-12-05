// The dialog command of the loft step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; the sections, start points and the guide are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Every change goes to the editor, which previews it through the engine. While the command runs it holds the model preview (claimed from the
// command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { GeomRef, ProfileRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainClick, chainOf, type ChainRef, type ChainRefusal, type ChainWorld } from "../common/chain-pick.ts";
import { draftProblem, type InvalidReason, type LoftEditor } from "./loft-editor.ts";
import { LOFT_MAX_RAILS, loftStep, type LoftGuide, type LoftSection } from "./loft-feature.ts";
import { defaultDraft, editLoft, startLoft, type LoftHost } from "./loft-start.ts";

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CommandFailure =
  /** The engine computed the preview and the step failed. */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer. The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The values cannot become a step (the document check says why). */
  | { kind: "invalid"; message: string };

export interface LoftState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  /** The sections in order, each area with the start point the user set. */
  sections: readonly LoftSection[];
  ruled: boolean;
  closed: boolean;
  guide: LoftGuide;
  /** The rails while the guide is rails: always one or two entries (an empty one is a rail not chosen yet). */
  rails: readonly (readonly ChainRef[])[];
  /** The rail a click on a curve or an edge adds to (0 or 1). */
  activeRail: number;
  centreLine: readonly ChainRef[];
  operation: "newBody" | "join" | "cut" | "intersect";
  targets: readonly string[];
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface LoftCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

/** What a click on an area did to the sections. */
export type SectionResult = "added" | "removed";

/** What a click on a point did: it became the first or the last section, left, or both ends are points already. */
export type PointResult = "added" | "removed" | "endsTaken";

/** What a click on a curve or an edge did to the guide: it joined, left, or was refused for this reason. */
export type GuideResult = "added" | "removed" | ChainRefusal;

const sameProfile = (a: ProfileRef | undefined, b: ProfileRef) => a !== undefined && a.sketch === b.sketch && a.region === b.region;
const sameGeom = (a: GeomRef | undefined, b: GeomRef) => a !== undefined && JSON.stringify(a) === JSON.stringify(b);

export class LoftCommand {
  private state: LoftState;
  private readonly listeners = new Set<() => void>();
  private editor: LoftEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: LoftHost;
  private options: LoftCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: LoftHost, options: LoftCommandOptions = {}, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): LoftState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      sections: [],
      ruled: false,
      closed: false,
      guide: "none",
      rails: [[]],
      activeRail: 0,
      centreLine: [],
      operation: "newBody",
      targets: [],
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: LoftCommandOptions): void {
    this.options = options;
  }

  getState = (): LoftState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /** Starts a new step; with areas chosen beforehand (a selection) the dialog opens with them as the sections, in that order. */
  begin(seed: { profiles?: readonly ProfileRef[] } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startLoft(this.host, defaultDraft((seed.profiles ?? []).map((profile) => ({ profile })))), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      if (!loftStep(this.host.store.getSnapshot(), featureId)) throw new Error(`The document has no loft step "${featureId}".`);
      this.attach(editLoft(this.host, featureId), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
  }

  cancel(): void {
    if (this.state.phase === "idle") return;
    this.editor?.cancel();
    this.detach();
  }

  dispose(): void {
    this.cancel();
    this.listeners.clear();
  }

  /** After an engine restart a preview that did not come is asked for again. */
  engineReady(): void {
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine") this.apply();
  }

  // ------------------------------------------------------------------------------------------------ the sections

  /** A click on a closed area: it becomes the next section (before a point that ends the loft), or leaves when it is one already. */
  toggleProfile(profile: ProfileRef): SectionResult {
    if (!this.open()) return "removed";
    const now = this.state.sections;
    const at = now.findIndex((s) => sameProfile(s.profile, profile));
    if (at >= 0) {
      this.setSections(now.filter((_, i) => i !== at));
      return "removed";
    }
    const endsInPoint = now.length > 1 && now[now.length - 1]!.point !== undefined;
    const next = endsInPoint ? [...now.slice(0, -1), { profile }, now[now.length - 1]!] : [...now, { profile }];
    this.setSections(next);
    return "added";
  }

  /**
   * A click on a point (a corner, a construction point): the loft ends in it. It becomes the last section, or the first one when the last is
   * a point already (or nothing is chosen yet: then it is the start); a click on a chosen point takes it out again.
   */
  togglePoint(point: GeomRef): PointResult {
    if (!this.open()) return "removed";
    const now = this.state.sections;
    const at = now.findIndex((s) => sameGeom(s.point, point));
    if (at >= 0) {
      this.setSections(now.filter((_, i) => i !== at));
      return "removed";
    }
    const firstIsPoint = now[0]?.point !== undefined;
    const lastIsPoint = now.length > 1 && now[now.length - 1]!.point !== undefined;
    if (now.length === 0) this.setSections([{ point }]);
    else if (!lastIsPoint && !(now.length === 1 && firstIsPoint)) this.setSections([...now, { point }]);
    else if (!firstIsPoint) this.setSections([{ point }, ...now]);
    else return "endsTaken";
    return "added";
  }

  /** Sets the start point of the area at this place, or takes it away when it is that point already. */
  toggleStart(section: number, start: GeomRef): "set" | "removed" {
    if (!this.open()) return "removed";
    const s = this.state.sections[section];
    if (!s?.profile) return "removed";
    const same = sameGeom(s.start, start);
    const changed: LoftSection = same ? { profile: s.profile } : { profile: s.profile, start };
    this.setSections(this.state.sections.map((x, i) => (i === section ? changed : x)));
    return same ? "removed" : "set";
  }

  /** The sections in another order: the one at `from` moves to `to` (both in range, else nothing changes). */
  moveSection(from: number, to: number): void {
    const now = this.state.sections;
    if (from === to || from < 0 || to < 0 || from >= now.length || to >= now.length) return;
    const next = [...now];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    this.setSections(next);
  }

  removeSectionAt(index: number): void {
    this.setSections(this.state.sections.filter((_, i) => i !== index));
  }

  clearSections(): void {
    this.setSections([]);
  }

  clearStarts(): void {
    this.setSections(this.state.sections.map((s) => (s.profile ? { profile: s.profile } : s)));
  }

  setSections(sections: readonly LoftSection[]): void {
    if (!this.open()) return;
    // A loft that ends in a point cannot be closed: the switch goes off with it.
    const closed = this.state.closed && sections.every((s) => !s.point);
    this.set({ sections: [...sections], closed, failure: null });
    this.apply();
  }

  // ------------------------------------------------------------------------------------------------ switches and the guide

  setRuled(ruled: boolean): void {
    if (!this.open()) return;
    this.set({ ruled, failure: null });
    this.apply();
  }

  setClosed(closed: boolean): void {
    if (!this.open()) return;
    this.set({ closed, failure: null });
    this.apply();
  }

  setGuide(guide: LoftGuide): void {
    if (!this.open()) return;
    this.set({ guide, failure: null });
    this.apply();
  }

  /** The rail the next click on a curve or an edge goes to; a second rail is offered once the first has curves. */
  setActiveRail(index: number): void {
    if (!this.open() || index < 0 || index >= LOFT_MAX_RAILS) return;
    const rails = index < this.state.rails.length ? this.state.rails : [...this.state.rails, []];
    this.set({ activeRail: index, rails });
  }

  /** A click on a curve of a sketch or an edge of a body: it joins the end of the active rail or of the centre line, or leaves it (chain-pick.ts). */
  clickGuide(ref: EntityRef, world: ChainWorld): GuideResult {
    if (!this.open() || this.state.guide === "none") return "notUsable";
    if (this.state.guide === "centreLine") {
      const click = chainClick(ref, world, this.state.centreLine);
      if ("refusal" in click) return click.refusal;
      this.set({ centreLine: click.chain, failure: null });
      this.apply();
      return click.change;
    }
    const at = this.state.activeRail;
    const click = chainClick(ref, world, this.state.rails[at] ?? []);
    if ("refusal" in click) return click.refusal;
    this.set({ rails: this.state.rails.map((r, i) => (i === at ? click.chain : r)), failure: null });
    this.apply();
    return click.change;
  }

  /** Empties the rail at this place; the second rail goes entirely (the first stays as an empty field). */
  clearRail(index: number): void {
    if (!this.open()) return;
    const rails = index === 0 ? [[], ...this.state.rails.slice(1)] : this.state.rails.slice(0, index);
    this.set({ rails, activeRail: Math.min(this.state.activeRail, rails.length - 1), failure: null });
    this.apply();
  }

  clearCentreLine(): void {
    if (!this.open()) return;
    this.set({ centreLine: [], failure: null });
    this.apply();
  }

  setOperation(operation: LoftState["operation"], offered: readonly string[]): void {
    if (!this.open()) return;
    // What the choice becomes: newBody has no target, a join keeps the first, cut and intersect keep what is chosen (and still offered).
    const kept = this.state.targets.filter((b) => offered.includes(b));
    const targets = operation === "newBody" ? [] : operation === "join" ? kept.slice(0, 1) : kept;
    this.set({ operation, targets });
    this.apply();
  }

  setTargets(targets: readonly string[]): void {
    if (!this.open()) return;
    this.set({ targets });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    if (draftProblem(this.draft()) !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: editor.bodyId, mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private draft() {
    const s = this.state;
    return { sections: s.sections, ruled: s.ruled, closed: s.closed, guide: s.guide, rails: s.rails, centreLine: s.centreLine, choice: { operation: s.operation, targets: s.targets } };
  }

  private attach(editor: LoftEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    const rails = view.draft.rails.map((r) => chainOf(r)).slice(0, LOFT_MAX_RAILS);
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      sections: view.draft.sections,
      ruled: view.draft.ruled,
      closed: view.draft.closed,
      guide: view.draft.guide,
      rails: rails.length > 0 ? rails : [[]],
      centreLine: chainOf(view.draft.centreLine),
      operation: view.draft.choice.operation,
      targets: view.draft.choice.targets,
    };
    this.fromEditor();
  }

  private detach(): void {
    this.off?.();
    this.off = null;
    this.editor = null;
    this.state = this.idle();
    this.unclaim();
    this.emit();
  }

  /** What the editor says (the engine's answer, an invalid reason) becomes state. */
  private fromEditor(): void {
    if (!this.editor || this.state.phase === "idle") return;
    const view = this.editor.getView();
    const problem = view.step?.state === "error" ? view.step.problem : undefined;
    const kept = this.state.failure && (this.state.failure.kind === "rejected" || this.state.failure.kind === "invalid") ? this.state.failure : null;
    const failure: CommandFailure | null = view.error ? { kind: "engine", error: view.error } : problem ? { kind: "preview", problem } : kept;
    this.set({ pending: view.pending, invalid: view.invalid, failure });
  }

  /** The values go to the editor, which previews them. */
  private apply(): void {
    if (!this.editor || this.state.phase === "idle") return;
    this.editor.set(this.draft());
  }

  private set(patch: Partial<LoftState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("loft");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
