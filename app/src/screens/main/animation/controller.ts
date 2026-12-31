// The animation workspace of the window, outside React: which animation is shown, which bar is chosen, where the play head rests, and what is being dragged. It
// feeds the player (app/src/animation) with the document, and while something is dragged with a copy that has the change already, so view and timeline show it
// live; only letting go runs a command, which is one undo step. Writes go one after the other: each is worked out when the document of the one before has arrived.
// Nothing here is stored in the document by itself.
import { AnimationPlayer, stageOf, type AnimationInput, type AnimationTarget, type Picture, type Stage, type StageInput } from "../../../animation/index.ts";
import type { Insertion, TemplateInput } from "../../../animation/templates.ts";
import { animationById, animationsOf, moveById, moveTargetKey, withAnimations } from "../../../document/animations.ts";
import type { Animation, AnimationMove, HalfCubeDocument } from "../../../document/types.ts";
import { nextAnimationName, type NewMove } from "../../../model/animation-edit.ts";
import type { CommandError, CommandResult } from "../../../commands/registry.ts";
import { motionMarks } from "../joint-motion-marks.ts";
import { emptyNames, rememberNames, type Names } from "./move-words.ts";
import { applyEdit, editTargetKey, headOf, moveUnderHead, PREVIEW_ANIMATION, type AnimationEdit, type EditOutcome, type EditResult } from "./edit-model.ts";
import { snapMs } from "./timeline-model.ts";

/** What the window gives: the document it draws and everything the player needs of the view. */
export interface AnimationContext {
  readonly doc: HalfCubeDocument;
  readonly frames: StageInput["frames"];
  readonly boxOf: StageInput["boxOf"];
  readonly target: AnimationTarget | null;
  readonly link: AnimationInput["link"];
  /** The animation workspace is the open one. */
  readonly animating: boolean;
  /** The word a new animation is named with ("Animation 1"). */
  readonly baseName: string;
}

export interface AnimationWindowState {
  /** The id of the animation that is shown; null while the document has none. */
  readonly animation: string | null;
  /** The chosen bar. */
  readonly selected: string | null;
  /** The user chose that bar himself, so moving its part changes it; a bar that is only marked because it was just made does not. */
  readonly picked: boolean;
  /** The animation with what is being dragged or typed; null when nothing is. */
  readonly pending: Animation | null;
  /** The move that is being dragged or typed. */
  readonly pendingMove: string | null;
  /** Where the play head rests, ms; while playing it keeps the value it had. */
  readonly head: number;
  /** Counts the pictures drawn while nothing plays: the picture at the head may be another one (an undo, another document). */
  readonly revision: number;
}

/** What an edit did, for the status line. */
export type CommitOutcome =
  | { readonly kind: "added" | "changed"; readonly move: AnimationMove }
  | { readonly kind: "same" | "full" }
  | { readonly kind: "failed"; readonly message: string };

/** How what was just put in is shown: played once from its beginning to its end, or the play head set to `rest`. */
export interface ShowInserted {
  readonly play: boolean;
  readonly rest: number;
  /** The first of the new movements is chosen. */
  readonly choose?: boolean;
}

/** What a chosen movement's row can change besides its times. */
export interface MoveContent {
  readonly text?: string;
  readonly hidden?: boolean;
}

/** "full": there is no room for it where the play head stands. "failed" with no error: no document is open. */
export type InsertOutcome = { readonly kind: "added"; readonly move: AnimationMove } | { readonly kind: "full" } | { readonly kind: "failed"; readonly error: CommandError | null };

interface Commands {
  run: (id: string, params: Record<string, unknown>, options?: { source: "ui" }) => Promise<CommandResult>;
}

/** A drag or a typed value that is not written yet. */
interface Drag {
  /** The document it began with; a change of the document ends it. */
  readonly doc: HalfCubeDocument;
  /** Where the play head stood and which bar the change is about when it began: what is dragged counts from there. */
  readonly time: number;
  readonly chosen: string | null;
  /** For a value of a joint: what it was at the play head before the drag. */
  readonly current: number | undefined;
  /** The animation with the change; null when nothing would be different, or nothing fits. */
  readonly result: EditResult | null;
}

const commandMove = (move: NewMove): Record<string, unknown> => {
  if (move.kind === "joint") {
    const { joint, ...rest } = move;
    return { ...rest, target: joint };
  }
  if (move.kind === "place") {
    const { part, ...rest } = move;
    return { ...rest, target: part };
  }
  if (move.kind === "view") {
    const { view, ...rest } = move;
    return { ...rest, target: view };
  }
  return { ...move };
};

export class AnimationController {
  readonly player = new AnimationPlayer();
  /** The names of everything the document had, for moves whose part is gone. */
  readonly names: Names = emptyNames();
  private context: AnimationContext | null = null;
  private readonly commands: Commands;
  private readonly listeners = new Set<() => void>();
  private state: AnimationWindowState = { animation: null, selected: null, picked: false, pending: null, pendingMove: null, head: 0, revision: 0 };
  private drag: Drag | null = null;
  /** Writes that are not done yet, the one that runs included, and the end of the last of them. */
  private writing = 0;
  private turn: Promise<unknown> = Promise.resolve();
  /** The write that runs changed this document; `arrived` is called when the window has handed over the next one. */
  private changedFrom: HalfCubeDocument | null = null;
  private arrived: (() => void) | null = null;
  /** The animation the user looked at last. */
  private wanted: string | null = null;
  /** A time the player is set to, once it has a document with this move (null: at once). */
  private goTo: { time: number; move: string | null } | null = null;
  /** A text that was just put in and is to be typed over. */
  private typing: string | null = null;
  /** What is done once the player has the document with these movements. */
  private inserted: { from: number; to: number; rest: number; play: boolean; move: string } | null = null;
  private stageCache: { doc: HalfCubeDocument; frames: StageInput["frames"]; boxOf: StageInput["boxOf"]; stage: Stage } | null = null;

  constructor(commands: Commands) {
    this.commands = commands;
    this.player.onTime((_picture, time) => {
      if (!this.player.get().playing) this.set({ head: time, revision: this.state.revision + 1 });
    });
    // Playing ends at the last picture, which is drawn while it still counts as playing.
    this.player.subscribe(() => {
      if (!this.player.get().playing && this.state.animation !== null) this.set({ head: this.player.time() });
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly get = (): AnimationWindowState => this.state;

  private set(change: Partial<AnimationWindowState>): void {
    if ((Object.keys(change) as (keyof AnimationWindowState)[]).every((k) => this.state[k] === change[k])) return;
    this.state = { ...this.state, ...change };
    for (const listener of [...this.listeners]) listener();
  }

  /** Also after the view got other bodies: they lie where the model has them until the player draws again. */
  setContext(context: AnimationContext): void {
    const before = this.context?.doc;
    this.context = context;
    rememberNames(this.names, context.doc);
    this.push();
    if (context.doc !== before) this.arrive();
  }

  /** The window goes away: everything goes back to where the model has it. */
  release(): void {
    if (this.context) this.context = { ...this.context, animating: false };
    this.push();
    this.arrive();
  }

  private arrive(): void {
    const arrived = this.arrived;
    this.arrived = null;
    arrived?.();
  }

  /** Runs a write after those before it: at once when there is none, else when the last one's document is here. */
  private inTurn<T>(write: () => Promise<T>): Promise<T> {
    const result = this.writing === 0 ? write() : this.turn.then(write);
    this.writing++;
    const done = (): void => {
      this.writing--;
    };
    this.turn = result
      .then(() => {
        const from = this.changedFrom;
        this.changedFrom = null;
        if (from === null || this.context?.doc !== from) return undefined;
        return new Promise<void>((resolve) => {
          this.arrived = resolve;
        });
      })
      .then(done, done);
    return result;
  }

  /** Runs a command of a write and notes that its document is to come, when it changes one. */
  private async write(id: string, params: Record<string, unknown>): Promise<CommandResult> {
    const before = this.context?.doc ?? null;
    const answer = await this.commands.run(id, params, { source: "ui" });
    if (answer.ok && (answer.result as { changed?: boolean }).changed !== false) this.changedFrom = before;
    return answer;
  }

  /** The animation that is shown, as the document has it. */
  private current(): Animation | undefined {
    const { context, state } = this;
    return context && state.animation !== null ? animationById(context.doc, state.animation) : undefined;
  }

  private push(): void {
    const { context } = this;
    if (!context) return;
    const { doc, animating } = context;
    if (this.drag && (this.drag.doc !== doc || !animating)) this.drag = null;
    const list = animationsOf(doc);
    const id = list.some((a) => a.id === this.wanted) ? this.wanted : (list[0]?.id ?? null);
    const selected = this.state.selected !== null && moveById(doc, this.state.selected)?.animation.id === id && animating ? this.state.selected : null;
    const result = this.drag?.result ?? null;
    const pending = result?.animation ?? null;
    // A bar chosen by a command whose document is still on the way stays chosen.
    const keep = this.goTo?.move !== null && this.goTo?.move === this.state.selected;
    this.set({ animation: id, selected: keep ? this.state.selected : selected, picked: this.state.picked && (keep || selected !== null), pending, pendingMove: result?.move.id ?? null, ...(animating ? {} : { head: 0 }) });

    const shownDoc = pending ? withAnimations(doc, list.some((a) => a.id === pending.id) ? list.map((a) => (a.id === pending.id ? pending : a)) : [...list, pending]) : doc;
    this.player.update({
      doc: shownDoc,
      frames: context.frames,
      boxOf: context.boxOf,
      animation: animating ? (pending?.id ?? id) : null,
      target: context.target,
      link: context.link,
    });
    this.showInserted();
    const goTo = this.goTo;
    if (!goTo) return;
    if (!animating) this.goTo = null;
    else if (goTo.move === null || goTo.move === result?.move.id || moveById(doc, goTo.move)) {
      this.goTo = null;
      this.player.seek(goTo.time, { keepCamera: true });
    }
  }

  private showInserted(): void {
    const { context, inserted } = this;
    if (!inserted || !context) return;
    if (!context.animating) {
      this.inserted = null;
      return;
    }
    if (!moveById(context.doc, inserted.move)) return;
    this.inserted = null;
    if (!inserted.play) return this.player.seek(inserted.rest);
    this.player.seek(inserted.from);
    this.player.play(inserted.to);
  }

  /** Shows another animation, at its beginning, with nothing chosen. */
  choose(id: string): void {
    this.wanted = id;
    if (this.state.animation === id) return;
    this.pause();
    this.drag = null;
    this.goTo = null;
    this.inserted = null;
    this.set({ selected: null, picked: false });
    this.push();
  }

  /** True once for a text that was just put in. */
  takeTyping(move: string): boolean {
    if (this.typing !== move) return false;
    this.typing = null;
    return true;
  }

  /** What a ready-made movement is built from: the shown animation (empty while there is none) and the play head. */
  templateInput(): TemplateInput | null {
    const { context } = this;
    if (!context) return null;
    return { doc: context.doc, animation: this.current() ?? { moves: [] }, head: this.player.get().playing ? snapMs(this.player.time()) : this.state.head };
  }

  /** The document as it is shown now and what the pictures of its animations are worked out from, for what makes pictures of its own (a video). */
  source(): Pick<AnimationInput, "doc" | "frames" | "boxOf" | "link"> | null {
    const { context } = this;
    return context && { doc: context.doc, frames: context.frames, boxOf: context.boxOf, link: context.link };
  }

  /** How long the moving part of a connection is along the way of one of its sliding values, mm; null when that cannot be told. */
  slideExtent(joint: string, index: number): number | null {
    const { context } = this;
    if (!context) return null;
    return motionMarks(context.doc, context.frames, joint, "", context.boxOf).find((m) => m.index === index)?.extent ?? null;
  }

  /**
   * Puts ready-made movements into the shown animation, one command and so one undo step (also with the first animation), then shows them. They are built when it is
   * their turn, from the animation and the play head of that moment; `build` answers null when they do not fit.
   */
  insert(build: (input: TemplateInput) => Insertion | null, show: (insertion: Insertion) => ShowInserted): Promise<InsertOutcome> {
    return this.inTurn(() => this.writeInserted(build, show));
  }

  private async writeInserted(build: (input: TemplateInput) => Insertion | null, shows: (insertion: Insertion) => ShowInserted): Promise<InsertOutcome> {
    const { context } = this;
    if (!context) return { kind: "failed", error: null };
    this.pause();
    this.cancel();
    const input = this.templateInput();
    const insertion = input && build(input);
    if (!insertion) return { kind: "full" };
    const show = shows(insertion);
    const existing = this.current();
    const moves = insertion.moves.map(commandMove);
    this.player.releaseCamera();
    const answer = existing
      ? await this.write("animation.addMoves", { id: existing.id, moves })
      : await this.write("animation.create", { name: nextAnimationName(context.doc, context.baseName), moves });
    if (!answer.ok) return { kind: "failed", error: answer.error };
    const { animation } = answer.result as { animation: Animation };
    const first = animation.moves[animation.moves.length - moves.length]!;
    this.wanted = animation.id;
    this.inserted = { from: insertion.from, to: insertion.to, rest: show.rest, play: show.play, move: first.id };
    this.state = { ...this.state, selected: show.choose ? first.id : null, picked: false };
    this.typing = show.choose && first.kind === "text" ? first.id : null;
    // Keeps the choice until the document with the new movement is here.
    if (show.choose) this.goTo = { time: show.rest, move: first.id };
    if (this.context && this.context.doc !== context.doc) this.push();
    else for (const listener of [...this.listeners]) listener();
    return { kind: "added", move: first };
  }

  /** The stage of the model as it is, for what has to know it without an animation (which parts can be moved by hand). */
  stage(): Stage | null {
    const { context } = this;
    if (!context) return null;
    const { doc, frames, boxOf } = context;
    const known = this.stageCache;
    if (known && known.doc === doc && known.frames === frames && known.boxOf === boxOf) return known.stage;
    const stage = stageOf({ doc, frames, boxOf });
    this.stageCache = { doc, frames, boxOf, stage };
    return stage;
  }

  /** The picture at the play head; null without an animation. */
  picture(): Picture | null {
    return this.player.pictureAt(this.player.time());
  }

  // ---- the play head -----------------------------------------------------------------------------------------------------------------

  /** Sets the play head by hand; the chosen bar is let go and the camera follows the animation again. */
  seek(time: number): void {
    this.set({ selected: null, picked: false });
    this.player.seek(snapMs(time));
  }

  step(by: number): void {
    this.seek(this.state.head + by);
  }

  toggle(): void {
    if (this.player.get().playing || this.player.get().waiting) this.pause();
    else {
      this.set({ selected: null, picked: false });
      this.player.play();
    }
  }

  /** Stops on the grid, without moving the camera. */
  pause(): void {
    const { playing } = this.player.get();
    this.player.pause();
    if (playing) this.player.seek(snapMs(this.player.time()), { keepCamera: true });
  }

  // ---- the chosen bar -----------------------------------------------------------------------------------------------------------------

  /** The user chooses a bar: the play head goes to its end, so the view shows what the move does. */
  select(move: string | null): void {
    if (move === null) return this.set({ selected: null, picked: false });
    const found = this.current()?.moves.find((m) => m.id === move);
    if (!found) return;
    this.player.pause();
    this.set({ selected: move, picked: true });
    this.player.seek(headOf(found));
  }

  /** A bar the user took hold of (dragged) is chosen as by a click; the play head is where the drag left it. */
  pick(move: string): void {
    this.set({ selected: move, picked: true });
  }

  // ---- edits --------------------------------------------------------------------------------------------------------------------------

  /** The bar a change is about: one the user chose, or with `again` the marked one, which is being fine-tuned (a typed value after a drag, a run of arrow keys). */
  private chosen(again: boolean): string | null {
    return this.state.picked || again ? this.state.selected : null;
  }

  /** The value of a joint as the picture at the play head has it, before anything of this edit is shown. */
  private valueAtHead(edit: AnimationEdit): number | undefined {
    if (edit.kind !== "joint") return undefined;
    return this.picture()?.joints.get(edit.joint)?.[edit.index] ?? this.context?.doc.joints?.find((j) => j.id === edit.joint)?.values[edit.index];
  }

  private base(context: AnimationContext): Animation {
    return this.current() ?? { id: PREVIEW_ANIMATION, name: nextAnimationName(context.doc, context.baseName), moves: [] };
  }

  private apply(edit: AnimationEdit, drag: Drag | null, again: boolean): EditOutcome {
    const { context } = this;
    if (!context) return { kind: "same" };
    const current = drag ? drag.current : this.valueAtHead(edit);
    return applyEdit(context.doc, this.base(context), edit, drag?.time ?? this.state.head, drag ? drag.chosen : this.chosen(again), current);
  }

  /** Shows the edit without writing it. `again`: see `chosen`. While a write is on its way nothing is shown: the document it starts from is not here yet. */
  preview(edit: AnimationEdit, again = false): EditOutcome {
    const { context } = this;
    if (!context || this.writing > 0) return { kind: "same" };
    this.player.pause();
    const drag = this.drag ?? { doc: context.doc, time: this.state.head, chosen: this.chosen(again), current: this.valueAtHead(edit), result: null };
    const outcome = this.apply(edit, drag, again);
    const result = "animation" in outcome ? outcome : null;
    this.drag = { ...drag, result };
    // The camera stays with the user while something is moved.
    this.player.releaseCamera();
    this.goTo = { time: result ? headOf(result.move) : drag.time, move: null };
    this.push();
    return outcome;
  }

  /** Puts back what was dragged; nothing was written. */
  cancel(): void {
    if (!this.drag) return;
    const { time } = this.drag;
    this.drag = null;
    this.goTo = { time, move: null };
    this.push();
  }

  /** Writes the edit: one command, one undo step (also the first move of the first animation). */
  commit(edit: AnimationEdit, again = false): Promise<CommitOutcome> {
    if (!this.context) return Promise.resolve({ kind: "same" });
    this.player.pause();
    const held = this.drag;
    return this.inTurn(() => this.writeEdit(edit, held, again));
  }

  private async writeEdit(edit: AnimationEdit, held: Drag | null, again: boolean): Promise<CommitOutcome> {
    const { context } = this;
    if (!context) return { kind: "same" };
    this.player.pause();
    // What was shown while dragging counts only for the document it was shown on.
    const outcome = this.apply(edit, held && held.doc === context.doc ? held : null, again);
    if (!("animation" in outcome)) {
      this.cancel();
      return outcome;
    }
    const at = headOf(outcome.move);
    const existing = this.current();
    this.player.releaseCamera();
    const answer = outcome.create
      ? existing
        ? await this.write("animation.addMoves", { id: existing.id, moves: [commandMove(outcome.create)] })
        : await this.write("animation.create", { name: outcome.animation.name, moves: [commandMove(outcome.create)] })
      : await this.write("animation.changeMove", { move: outcome.move.id, ...outcome.patch });
    const unchanged = answer.ok && (answer.result as { changed?: boolean }).changed === false;
    if (!answer.ok || unchanged) {
      this.cancel();
      return answer.ok ? { kind: "same" } : { kind: "failed", message: answer.error.message };
    }
    let move = outcome.move;
    if (outcome.create) {
      const result = answer.result as { animation: Animation };
      move = result.animation.moves[result.animation.moves.length - 1]!;
      this.wanted = result.animation.id;
    }
    this.marked(context.doc, move.id, at);
    return { kind: outcome.create ? "added" : "changed", move };
  }

  /** After a write: the play head goes to `at` and the new or changed bar is marked; it counts as chosen only when the user had chosen this one before. */
  private marked(before: HalfCubeDocument, move: string, at: number): void {
    // The new document may be here already or still on its way; until it is, the preview stays, so nothing jumps back.
    this.goTo = { time: at, move };
    this.state = { ...this.state, selected: move, picked: this.state.picked && this.state.selected === move };
    if (this.context && this.context.doc !== before) this.push();
    else for (const listener of [...this.listeners]) listener();
  }

  /**
   * "Ruhelage": every value of a connection goes to `values`, all at the same moment and as one undo step. A movement the play head stands in gets another end;
   * with a chosen movement of this connection, what moves up to the play head is that moment too. Else a new movement begins here for each value that differs.
   */
  rest(joint: string, values: readonly number[]): Promise<CommitOutcome> {
    this.player.pause();
    this.cancel();
    return this.inTurn(() => this.writeRest(joint, values));
  }

  private async writeRest(joint: string, values: readonly number[]): Promise<CommitOutcome> {
    const { context } = this;
    if (!context) return { kind: "same" };
    this.player.pause();
    const { doc } = context;
    const base = this.base(context);
    const time = this.state.head;
    const chosen = this.chosen(false);
    const picked = base.moves.find((m) => m.id === chosen && m.kind === "joint" && m.joint === joint);
    const outcomes: EditResult[] = [];
    let full = false;
    for (const [index, value] of values.entries()) {
      const edit: AnimationEdit = { kind: "joint", joint, index, value };
      const now = this.valueAtHead(edit);
      if (now === undefined || Math.abs(now - value) < 1e-9) continue;
      const key = editTargetKey(doc, edit);
      const upTo = picked && base.moves.filter((m) => moveTargetKey(doc, m) === key && m.start < time && time <= m.start + m.duration).sort((a, b) => b.start - a.start)[0];
      const under = moveUnderHead(doc, base, key, time, chosen) ?? upTo;
      const outcome = applyEdit(doc, base, edit, time, under?.id ?? null, now);
      if ("animation" in outcome) outcomes.push(outcome);
      else if (outcome.kind === "full") full = true;
    }
    if (outcomes.length === 0) return { kind: full ? "full" : "same" };
    const add = outcomes.flatMap((o) => (o.create ? [commandMove(o.create)] : []));
    const ends = outcomes.flatMap((o) => (o.create ? [] : [{ move: o.move.id, to: o.patch!.to! }]));
    const existing = this.current();
    this.player.releaseCamera();
    const answer = existing
      ? await this.write("animation.editMoves", { id: existing.id, add, ends })
      : await this.write("animation.create", { name: nextAnimationName(doc, context.baseName), moves: add });
    if (!answer.ok) return { kind: "failed", message: answer.error.message };
    const { animation, changed } = answer.result as { animation: Animation; changed?: boolean };
    if (changed === false) return { kind: "same" };
    this.wanted = animation.id;
    const first = outcomes[0]!;
    const move = first.create ? animation.moves[animation.moves.length - add.length]! : first.move;
    this.marked(doc, move.id, Math.max(...outcomes.map((o) => headOf(o.move))));
    return { kind: first.create ? "added" : "changed", move };
  }

  remove(move: string): Promise<boolean> {
    this.player.pause();
    return this.inTurn(async () => {
      const answer = await this.write("animation.deleteMove", { move });
      if (answer.ok) this.set({ selected: null, picked: false });
      return answer.ok;
    });
  }

  /**
   * The view as it is now becomes the beginning of the camera of the shown animation. The camera stays where the user has it, so nothing jumps. "same": it began
   * with this view already.
   */
  async setStartView(): Promise<"set" | "same" | "failed"> {
    const id = this.state.animation;
    if (id === null) return "failed";
    this.player.releaseCamera();
    const answer = await this.commands.run("animation.setStartView", { id }, { source: "ui" });
    if (!answer.ok) return "failed";
    return (answer.result as { changed?: boolean }).changed === false ? "same" : "set";
  }

  setEven(move: string, even: boolean): Promise<boolean> {
    return this.inTurn(async () => (await this.write("animation.changeMove", { move, even })).ok);
  }

  /** Changes what a movement shows: its text, or whether it fades out or in. */
  change(move: string, patch: MoveContent): Promise<boolean> {
    return this.inTurn(async () => (await this.write("animation.changeMove", { move, ...patch })).ok);
  }

  retarget(move: string, target: string, index?: number): Promise<boolean> {
    return this.inTurn(async () => (await this.write("animation.retargetMove", { move, target, ...(index === undefined ? {} : { index }) })).ok);
  }
}
