// What the list of lights and the handles on the model share, outside React and outside the document: which rows are chosen, which groups are unfolded, the lamp that is
// being put onto the model, and what went wrong. Rows are named by the key of their light ("lamp:z1", "body:b1") or, a group, by "group:z2".
import type { LampKind } from "../../../../document/lights.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { SurfaceFailure } from "../../surfaces/surface-failure.ts";
import { rangeOf, toggledKey } from "./light-model.ts";

/** A click on the model puts a new lamp there, or the lamp that is named. */
export interface Placing {
  readonly kind: LampKind;
  /** The lamp that gets another place; null: a new one. */
  readonly lamp: string | null;
  /** The place of its part whose handles were shown, when it is the chosen lamp (LampSign.place); null: no certain one. */
  readonly place: string | null;
  /** Of a part that is there several times: only at the place that is clicked. */
  readonly onlyHere: boolean;
}

export interface LightDeskState {
  readonly chosen: ReadonlySet<string>;
  /** Of the one chosen lamp: at which place of its part its handles stand (LampSign.place); null: the first. */
  readonly place: string | null;
  /** The groups whose lights are listed. */
  readonly open: ReadonlySet<string>;
  readonly placing: Placing | null;
  /** The lamp that was just put down: its ring waits to be pulled to where it shall shine. */
  readonly aiming: string | null;
  /** The row whose name is typed. */
  readonly renaming: string | null;
  /** The light under the pointer in the list: the model shows which one it is. */
  readonly pointed: string | null;
  readonly failure: SurfaceFailure | null;
}

const NONE: ReadonlySet<string> = new Set();
const START: LightDeskState = { chosen: NONE, place: null, open: NONE, placing: null, aiming: null, renaming: null, pointed: null, failure: null };

export class LightDesk {
  private state = START;
  /** Where a range of rows begins. */
  private anchor: string | null = null;
  private readonly listeners = new Set<() => void>();

  private line: (message: StatusMessage) => void = () => {};
  /** The window gives its status bar. */
  sayWith(line: (message: StatusMessage) => void): void {
    this.line = line;
  }
  say(message: StatusMessage): void {
    this.line(message);
  }

  getState = (): LightDeskState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** A click on a row. `add`: one more, or one less; `range`: everything from the last clicked row to this one. `rows`: the rows as they are listed. */
  choose(key: string, how: { add?: boolean; range?: boolean; rows?: readonly string[]; place?: string } = {}): void {
    const { chosen } = this.state;
    const next = how.range && how.rows && this.anchor !== null ? new Set([...(how.add ? chosen : []), ...rangeOf(how.rows, this.anchor, key)]) : how.add ? toggledKey(chosen, key) : new Set([key]);
    if (!how.range || this.anchor === null) this.anchor = key;
    this.set({ chosen: next, place: how.place ?? null, renaming: null, aiming: next.size === 1 && next.has(`lamp:${this.state.aiming}`) ? this.state.aiming : null });
  }
  chooseAll(keys: Iterable<string>): void {
    this.set({ chosen: new Set(keys), place: null, aiming: null, renaming: null });
  }
  /** Lets go of everything. */
  clear(): void {
    this.anchor = null;
    if (this.state.chosen.size > 0 || this.state.aiming !== null || this.state.renaming !== null) this.set({ chosen: NONE, place: null, aiming: null, renaming: null });
  }

  toggleOpen(group: string, on = !this.state.open.has(group)): void {
    const open = new Set(this.state.open);
    if (on) open.add(group);
    else open.delete(group);
    this.set({ open });
  }

  startPlacing(kind: LampKind, lamp: string | null = null): void {
    const { chosen, place } = this.state;
    this.set({ placing: { kind, lamp, place: chosen.size === 1 && chosen.has(`lamp:${lamp}`) ? place : null, onlyHere: false }, aiming: null, renaming: null, ...(lamp === null ? { chosen: NONE, place: null } : {}) });
  }
  setOnlyHere(onlyHere: boolean): void {
    if (this.state.placing) this.set({ placing: { ...this.state.placing, onlyHere } });
  }
  endPlacing(): void {
    if (this.state.placing) this.set({ placing: null });
  }
  /** The lamp was put down: it is the chosen one, and one that has a target can be aimed at once. */
  placed(lamp: string, place: string, aim: boolean): void {
    this.anchor = `lamp:${lamp}`;
    this.set({ placing: null, chosen: new Set([`lamp:${lamp}`]), place, aiming: aim ? lamp : null });
  }
  aimed(): void {
    if (this.state.aiming !== null) this.set({ aiming: null });
  }

  rename(key: string | null): void {
    if (key !== this.state.renaming) this.set({ renaming: key });
  }
  point(key: string | null): void {
    if (key !== this.state.pointed) this.set({ pointed: key });
  }
  fail(failure: SurfaceFailure | null): void {
    if (failure !== this.state.failure) this.set({ failure });
  }

  /** What Esc does at rest: it lets go of the chosen lights. False: there was nothing to do. */
  escape(): boolean {
    if (this.state.chosen.size === 0) return false;
    this.clear();
    return true;
  }
  /** The workspace or the tab was left. */
  leave(): void {
    this.set({ placing: null, aiming: null, renaming: null, pointed: null, failure: null });
  }
  /** Another project. */
  reset(): void {
    this.anchor = null;
    this.set(START);
  }

  private set(patch: Partial<LightDeskState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
