// When the help card at a tool appears, grows a clip and goes away. A small state machine without any DOM, so the timing is tested with a fake clock:
//   - the card appears after the pointer (or the keyboard focus) has rested on a tool for CARD_DELAY_MS; right after another card went away (FAST_WITHIN_MS) it
//     appears after FAST_DELAY_MS, so going along a row of tools does not make the reader wait for each one;
//   - a card that has stayed CLIP_DELAY_MS unfolds its clip, but only when there is one for the tool (the window knows that, `clipReady`);
//   - leaving the tool keeps the card for LEAVE_GRACE_MS, so the pointer can cross the gap to the card (its link "Mehr im Handbuch"); resting on the card keeps it;
//   - Esc, and a press on the tool (it is being used), close the card and keep it closed until the pointer has left the tool and come back;
//   - where the card stands beside a list of tools (a menu: `hold`), a card that is shown is not replaced the moment the pointer touches the next entry: the pointer on its way
//     to the card's link crosses the entries between, so the shown card stays for HOLD_SWITCH_MS, and the next entry's card replaces it only if the pointer is still there then.
export const CARD_DELAY_MS = 600;
/** For a control whose card is also where its name is read (a button that shows only its symbol in a narrow window): as soon as a tooltip comes (ui/tip.css). */
export const NAME_DELAY_MS = 450;
export const FAST_DELAY_MS = 120;
export const FAST_WITHIN_MS = 800;
export const CLIP_DELAY_MS = 1400;
export const LEAVE_GRACE_MS = 260;
export const HOLD_SWITCH_MS = 260;

export type CardPhase = "text" | "clip";

/** What is shown: the tool the card belongs to (whatever the window uses to find it) and how far the card has unfolded. */
export interface CardView<T> {
  key: string;
  target: T;
  phase: CardPhase;
}

export interface CardClock {
  now: () => number;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

/** What the window can change while the controller lives (the settings and the language change). */
export interface CardRules {
  /** Whether cards are on at all (the setting), read when the pointer arrives. */
  enabled: () => boolean;
  /** Whether the clip of the tool is known to exist and may unfold (the setting is on and the file is there), read when the time for it comes. */
  clipReady: (key: string) => boolean;
  /** Called when a pointer arrives at a tool, so the window can look for its clip in advance. */
  onArrive?: (key: string) => void;
  /** Whether the card that is shown stays for a moment when the pointer arrives at another tool (the entries of one menu). Absent: it never does. */
  hold?: (shown: unknown, next: unknown) => boolean;
}

export interface CardControllerOptions<T> extends Partial<CardRules> {
  onChange: (view: CardView<T> | null) => void;
  clock?: CardClock;
}

const realClock: CardClock = { now: () => Date.now(), setTimeout: (run, ms) => globalThis.setTimeout(run, ms), clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>) };

export class CardController<T> {
  private readonly onChange: (view: CardView<T> | null) => void;
  private rules: CardRules;
  private readonly clock: CardClock;
  private view: CardView<T> | null = null;
  /** The tool the pointer or focus is on and whose card is pending or shown. */
  private current: { key: string; target: T } | null = null;
  /** The tool whose card was closed by Esc or a press: no card until the pointer has left it. */
  private suppressed: string | null = null;
  private lastClosedAt = Number.NEGATIVE_INFINITY;
  private showTimer: unknown = null;
  /** The tool the pointer arrived at while the card of another one is held, and the timer that lets its card take over. */
  private pending: { key: string; target: T } | null = null;
  private pendingTimer: unknown = null;
  private clipTimer: unknown = null;
  private hideTimer: unknown = null;
  /** The pointer or the keyboard focus is on the tool of the card right now. */
  private onTool = false;
  private onCard = false;

  constructor(options: CardControllerOptions<T>) {
    this.onChange = options.onChange;
    this.rules = { enabled: options.enabled ?? (() => true), clipReady: options.clipReady ?? (() => false), ...(options.onArrive ? { onArrive: options.onArrive } : {}), ...(options.hold ? { hold: options.hold } : {}) };
    this.clock = options.clock ?? realClock;
  }

  /** Replaces the rules (the window calls this whenever its settings change). */
  configure(rules: CardRules): void {
    this.rules = rules;
  }

  /** The card that is shown now, or null. */
  get shown(): CardView<T> | null {
    return this.view;
  }

  /** The pointer or the keyboard focus arrived at a tool. */
  enter(key: string, target: T, delayMs: number = CARD_DELAY_MS): void {
    if (!this.rules.enabled()) return;
    this.cancel("hide");
    if (this.suppressed === key) return;
    if (this.current?.key === key && (this.view !== null || this.showTimer !== null)) {
      this.current = { key, target };
      this.onTool = true;
      return;
    }
    // The card of a neighbour in the same menu stays while the pointer may be on its way to it.
    if (this.view !== null && this.current !== null && this.rules.hold?.(this.view.target, target)) {
      this.cancelPending();
      this.pending = { key, target };
      this.rules.onArrive?.(key);
      this.pendingTimer = this.clock.setTimeout(() => {
        this.pendingTimer = null;
        const next = this.pending;
        this.pending = null;
        if (!next || next.key !== key || this.onCard) return;
        this.cancel("clip");
        this.cancel("hide");
        this.current = { key: next.key, target: next.target };
        this.onTool = true;
        this.present(next.key, next.target);
      }, HOLD_SWITCH_MS);
      return;
    }
    // Another tool: its card goes at once, the new one comes after the (short) delay.
    this.close();
    this.current = { key, target };
    this.onTool = true;
    this.rules.onArrive?.(key);
    const fast = this.clock.now() - this.lastClosedAt < FAST_WITHIN_MS;
    this.showTimer = this.clock.setTimeout(() => {
      this.showTimer = null;
      if (this.current?.key !== key) return;
      this.present(key, this.current.target);
    }, fast ? FAST_DELAY_MS : delayMs);
  }

  /** Shows the card of a tool (replacing the one that is shown) and lets its clip unfold after CLIP_DELAY_MS. */
  private present(key: string, target: T): void {
    this.view = { key, target, phase: "text" };
    this.onChange(this.view);
    this.clipTimer = this.clock.setTimeout(() => {
      this.clipTimer = null;
      if (this.view?.key !== key || !this.rules.clipReady(key)) return;
      this.view = { ...this.view, phase: "clip" };
      this.onChange(this.view);
    }, CLIP_DELAY_MS);
  }

  private cancelPending(): void {
    if (this.pendingTimer !== null) this.clock.clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.pending = null;
  }

  /** The pointer or the focus left a tool. */
  leave(key: string): void {
    if (this.suppressed === key) this.suppressed = null;
    // The pointer left the neighbour it had only touched: the held card goes on as if nothing happened (it leaves after its grace time).
    if (this.pending?.key === key) {
      this.cancelPending();
      if (this.view !== null) this.scheduleHide();
      return;
    }
    if (this.current?.key !== key) return;
    this.onTool = false;
    if (this.view === null) {
      this.cancel("show");
      this.current = null;
      return;
    }
    this.scheduleHide();
  }

  /** The pointer arrived on the card (it stays while the pointer rests on it) or left it. */
  cardEnter(): void {
    this.onCard = true;
    this.cancelPending();
    this.cancel("hide");
  }

  cardLeave(): void {
    this.onCard = false;
    if (this.view !== null) this.scheduleHide();
  }

  /** The tool was pressed: it is being used, so no card (until the pointer has left and come back). */
  press(key: string): void {
    if (this.current?.key === key) this.suppressed = key;
    this.close();
  }

  /**
   * Esc: closes the card that is shown or pending. Returns whether the key was meant for the card (the pointer or the focus is on the tool or the card); the window then
   * takes the key. A card that is only waiting out its grace period after the pointer left goes without taking the key: Esc belongs to whatever else is open.
   */
  escape(): boolean {
    if (this.view === null && this.showTimer === null) return false;
    const held = this.onTool || this.onCard;
    if (held && this.current) this.suppressed = this.current.key;
    this.close();
    return held;
  }

  /**
   * Something else is going on (a key was typed, a click landed elsewhere, a command started): the card goes at once and does not come back until the pointer has left
   * the tool and returned.
   */
  dismiss(): void {
    if (this.current) this.suppressed = this.current.key;
    this.close();
  }

  /**
   * The control of a tool is going away (the menu it stood in closed): its card goes at once, with whatever was pending. A card the pointer rests on stays until the pointer has left
   * it, so a press on its link is not lost to the menu closing under it.
   */
  release(key: string): void {
    if (this.current?.key !== key) return;
    this.onTool = false;
    if (this.onCard) return;
    this.close();
  }

  /** The card is gone at once and nothing is pending. */
  close(): void {
    this.cancel("show");
    this.cancel("clip");
    this.cancel("hide");
    this.cancelPending();
    const had = this.view !== null;
    this.view = null;
    this.current = null;
    this.onTool = false;
    this.onCard = false;
    if (had) {
      this.lastClosedAt = this.clock.now();
      this.onChange(null);
    }
  }

  dispose(): void {
    this.close();
  }

  private scheduleHide(): void {
    this.cancel("hide");
    this.hideTimer = this.clock.setTimeout(() => {
      this.hideTimer = null;
      if (!this.onCard) this.close();
    }, LEAVE_GRACE_MS);
  }

  private cancel(which: "show" | "clip" | "hide"): void {
    const handle = which === "show" ? this.showTimer : which === "clip" ? this.clipTimer : this.hideTimer;
    if (handle !== null) this.clock.clearTimeout(handle);
    if (which === "show") this.showTimer = null;
    else if (which === "clip") this.clipTimer = null;
    else this.hideTimer = null;
  }
}
