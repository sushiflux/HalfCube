// The running measure tool: what is picked (none, one or two things), what the engine answered for it, and what is shown. Nothing of it is stored in
// the document and it makes no undo step. Pure state with no React and no engine of its own (the window hands it a function that asks), so the rules
// are tested in Node: a pick that is gone from the model is dropped, an answer that was computed for another state of a body is never shown, and
// while the model is being rebuilt no number is shown at all.
import type { InspectMeasureCommand, MeasureRef, MeasureResult } from "../../engine/generated/protocol.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { inputKeyOf, resolvePick, type MeasurePick, type MeasureWorld, type RefusalReason, type Subject } from "./pick.ts";

/** Asks the engine to measure one thing or two (inspect.measure on the bodies of its last model.sync). */
export type AskMeasure = (a: MeasureRef, b: MeasureRef | undefined, places?: MeasurePlaces) => Promise<MeasureResult>;
/** Where the bodies of the two lie (the fields of inspect.measure); absent when neither is at a place of its own. */
export type MeasurePlaces = Pick<InspectMeasureCommand, "aAt" | "bAt">;

export type ResultState =
  /** Nothing is picked. */
  | { kind: "none" }
  /** Asked, or the model is being rebuilt: no number is shown. */
  | { kind: "waiting" }
  | { kind: "ready"; answer: MeasureResult }
  /** The engine could not measure: its error, kept for the text. */
  | { kind: "failed"; code: string; message: string };

/** A remark about the last click or the last model change, shown until the next click. */
export type Notice = { kind: RefusalReason | "dropped" };

/** What comes next: choose the first thing, choose a second one (the first is measured alone meanwhile), or start over with the next click. */
export type Phase = "first" | "second" | "done";

export interface MeasureState {
  active: boolean;
  phase: Phase;
  subjects: readonly Subject[];
  result: ResultState;
  notice: Notice | null;
}

const IDLE: MeasureState = { active: false, phase: "first", subjects: [], result: { kind: "none" }, notice: null };

/** What the window tells the session about the model, at every change. */
export interface ModelFacts {
  world: MeasureWorld;
  /** A rebuild is being computed, a step is previewed, or the last rebuild failed: the shown bodies are not those of the document. Nothing is dropped meanwhile. */
  unsettled: boolean;
  engineReady: boolean;
}

/** An error code of the engine for a body it does not have (any more): the answer is out of date, not a failure. */
const OUT_OF_DATE = "unknown_body";
/** How often one input is asked again when the answer names another state of a body than the window shows. */
const RETRIES = 1;

export class MeasureSession {
  private picks: MeasurePick[] = [];
  private state: MeasureState = IDLE;
  private facts: ModelFacts | null = null;
  private readonly listeners = new Set<() => void>();
  /** The input the shown or in-flight answer belongs to, and the answer itself. */
  private answeredKey: string | null = null;
  private answer: MeasureResult | null = null;
  private inflightKey: string | null = null;
  /** The input of the last refresh. */
  private seenKey: string | null = null;
  private failure: { key: string; code: string; message: string } | null = null;
  private retries = 0;
  private notice: Notice | null = null;
  private running = false;

  private readonly ask: AskMeasure;

  constructor(ask: AskMeasure) {
    this.ask = ask;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getState = (): MeasureState => this.state;

  /** Starts the tool with nothing picked. */
  begin(facts: ModelFacts): void {
    this.running = true;
    this.picks = [];
    this.forget();
    this.notice = null;
    this.facts = facts;
    this.refresh();
  }

  /** Ends the tool: whatever is picked and measured is forgotten. */
  end(): void {
    this.running = false;
    this.picks = [];
    this.forget();
    this.notice = null;
    this.state = IDLE;
    this.emit();
  }

  /** The model or the engine changed: picks that are gone are dropped, the rest are measured again when what they read changed. */
  update(facts: ModelFacts): void {
    this.facts = facts;
    if (this.running) this.refresh();
  }

  /**
   * A left click in the view: the thing under the pointer (null: nothing) as the next pick. The first and the second click choose, a click after that
   * starts a new measurement with the thing clicked. A thing the tool cannot measure changes nothing but says so (notice). `whole` (Shift) means the
   * body of a face, edge or corner. `path`: the place it was clicked at.
   */
  click(ref: EntityRef | null, whole: boolean, path = ""): void {
    if (!this.running || !this.facts || ref === null) return;
    const resolved = resolvePick({ ref, whole, ...(path === "" ? {} : { path }) }, this.facts.world);
    if (!resolved.ok) {
      this.notice = { kind: resolved.reason };
      this.refresh();
      return;
    }
    this.notice = null;
    this.picks = this.picks.length >= 2 ? [resolved.subject.pick] : [...this.picks, resolved.subject.pick];
    this.refresh();
  }

  /** Right-click: the picks are cleared. Nothing picked: nothing changes. Returns whether anything was cleared. */
  clear(): boolean {
    if (!this.running || (this.picks.length === 0 && this.notice === null)) return false;
    const had = this.picks.length > 0;
    this.picks = [];
    this.notice = null;
    this.forget();
    this.refresh();
    return had;
  }

  /** Whether something is picked (Esc clears it first and leaves the tool with the next press). */
  get hasPicks(): boolean {
    return this.picks.length > 0;
  }

  private forget(): void {
    this.answeredKey = null;
    this.answer = null;
    this.inflightKey = null;
    this.seenKey = null;
    this.failure = null;
    this.retries = 0;
  }

  /**
   * The picks as the model has them now. One that is gone is dropped, but only when the model is settled: while a command previews a step, the body it
   * changes is shown as a preview and is back a moment later, with the same names.
   */
  private resolveAll({ world, unsettled }: ModelFacts): Subject[] {
    const subjects: Subject[] = [];
    const kept: MeasurePick[] = [];
    for (const pick of this.picks) {
      const resolved = resolvePick(pick, world);
      const before = unsettled && !resolved.ok ? this.state.subjects.find((s) => s.pick === pick) : undefined;
      if (before) {
        subjects.push(before);
        kept.push(pick);
        continue;
      }
      if (!resolved.ok) {
        this.notice = { kind: "dropped" };
        continue;
      }
      subjects.push(resolved.subject);
      kept.push(resolved.subject.pick);
    }
    this.picks = kept;
    return subjects;
  }

  private refresh(): void {
    const facts = this.facts;
    if (!this.running || !facts) return;
    const subjects = this.resolveAll(facts);
    const key = inputKeyOf(subjects);
    if (key !== this.seenKey) {
      // Another input than the last one: what was answered or failed for the old input is not shown any more.
      this.seenKey = key;
      this.answer = null;
      this.answeredKey = null;
      this.failure = null;
      this.retries = 0;
    }
    let result: ResultState;
    if (subjects.length === 0) {
      result = { kind: "none" };
      this.inflightKey = null;
    } else if (facts.unsettled || !facts.engineReady) {
      result = { kind: "waiting" };
    } else if (this.answer && this.answeredKey === key) {
      result = { kind: "ready", answer: this.answer };
    } else if (this.failure && this.failure.key === key) {
      result = { kind: "failed", code: this.failure.code, message: this.failure.message };
    } else {
      result = { kind: "waiting" };
      if (this.inflightKey !== key) this.request(key, subjects);
    }
    this.state = { active: true, phase: this.picks.length === 0 ? "first" : this.picks.length === 1 ? "second" : "done", subjects, result, notice: this.notice };
    this.emit();
  }

  private request(key: string, subjects: readonly Subject[]): void {
    this.inflightKey = key;
    const [a, b] = subjects;
    if (!a) return;
    const places: MeasurePlaces = { ...(a.at ? { aAt: a.at } : {}), ...(b?.at ? { bAt: b.at } : {}) };
    this.ask(a.ref, b?.ref, ...(a.at || b?.at ? [places] : [])).then(
      (answer) => this.arrived(key, answer),
      (error: unknown) => this.failed(key, error),
    );
  }

  /** Whether an answer names the state of every body the window shows now (meshKey of the body as the subject was made). */
  private matches(subjects: readonly Subject[], answer: MeasureResult): boolean {
    const items = [answer.a, answer.b];
    return subjects.every((s, i) => s.bodyId === null || items[i]?.meshKey === s.meshKey);
  }

  private arrived(key: string, answer: MeasureResult): void {
    if (!this.running || this.inflightKey !== key) return;
    this.inflightKey = null;
    const subjects = this.state.subjects;
    // The state moved on while the engine measured: this answer is for something else. refresh() asks for the current one.
    if (inputKeyOf(subjects) !== key) {
      this.refresh();
      return;
    }
    if (!this.matches(subjects, answer)) {
      if (this.retries < RETRIES) {
        this.retries += 1;
        this.refresh();
        return;
      }
      // Still not the state the window shows: nothing is shown until the model changes again (that asks anew).
      this.answeredKey = null;
      this.answer = null;
      this.state = { ...this.state, result: { kind: "waiting" } };
      this.emit();
      return;
    }
    this.answer = answer;
    this.answeredKey = key;
    this.refresh();
  }

  private failed(key: string, error: unknown): void {
    if (!this.running || this.inflightKey !== key) return;
    this.inflightKey = null;
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === OUT_OF_DATE && this.retries < RETRIES) {
      this.retries += 1;
      this.refresh();
      return;
    }
    if (code === OUT_OF_DATE) {
      this.state = { ...this.state, result: { kind: "waiting" } };
      this.emit();
      return;
    }
    this.failure = { key, code, message: error instanceof Error ? error.message : String(error) };
    this.refresh();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
