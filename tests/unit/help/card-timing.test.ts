// The timing of the help card at a tool, with a fake clock: when it comes, when the clip unfolds, how it goes away.
import { beforeEach, describe, expect, it } from "vitest";
import { CARD_DELAY_MS, CardController, CLIP_DELAY_MS, FAST_DELAY_MS, HOLD_SWITCH_MS, LEAVE_GRACE_MS, NAME_DELAY_MS, type CardClock, type CardView } from "../../../app/src/help/card-timing.ts";

/** A clock that only moves when the test says so. */
class FakeClock implements CardClock {
  time = 0;
  private next = 1;
  private timers = new Map<number, { at: number; run: () => void }>();
  now = () => this.time;
  setTimeout = (run: () => void, ms: number) => {
    const id = this.next++;
    this.timers.set(id, { at: this.time + ms, run });
    return id;
  };
  clearTimeout = (handle: unknown) => void this.timers.delete(handle as number);
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.time = due[1].at;
      due[1].run();
    }
    this.time = end;
  }
}

let clock: FakeClock;
let views: (CardView<string> | null)[];
let clips: Set<string>;
let enabled: boolean;
let arrived: string[];

function make() {
  return new CardController<string>({ clock, onChange: (v) => void views.push(v), enabled: () => enabled, clipReady: (key) => clips.has(key), onArrive: (key) => void arrived.push(key) });
}
const last = () => views[views.length - 1] ?? null;

beforeEach(() => {
  clock = new FakeClock();
  views = [];
  clips = new Set();
  enabled = true;
  arrived = [];
});

describe("the card comes", () => {
  it("after the pointer has rested for 0.6 s, not before", () => {
    const card = make();
    card.enter("body:extrude", "extrude");
    clock.advance(CARD_DELAY_MS - 1);
    expect(last()).toBeNull();
    clock.advance(1);
    expect(last()).toMatchObject({ key: "body:extrude", phase: "text" });
  });

  it("as soon as a tooltip for a control whose card carries its name", () => {
    const card = make();
    card.enter("body:workspace", "workspace", NAME_DELAY_MS);
    clock.advance(NAME_DELAY_MS - 1);
    expect(last()).toBeNull();
    clock.advance(1);
    expect(last()).toMatchObject({ key: "body:workspace", phase: "text" });
  });

  it("not at all when the pointer leaves first", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(300);
    card.leave("a");
    clock.advance(2000);
    expect(views).toEqual([]);
  });

  it("not at all when the cards are off", () => {
    enabled = false;
    const card = make();
    card.enter("a", "a");
    clock.advance(5000);
    expect(views).toEqual([]);
  });

  it("fast at the next tool soon after another card went away", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    card.leave("a");
    clock.advance(LEAVE_GRACE_MS);
    expect(last()).toBeNull();
    clock.advance(100);
    card.enter("b", "b");
    clock.advance(FAST_DELAY_MS);
    expect(last()).toMatchObject({ key: "b" });
  });

  it("slow again after a long pause", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    card.leave("a");
    clock.advance(LEAVE_GRACE_MS + 5000);
    card.enter("b", "b");
    clock.advance(FAST_DELAY_MS);
    expect(last()).toBeNull();
    clock.advance(CARD_DELAY_MS);
    expect(last()).toMatchObject({ key: "b" });
  });

  it("moving straight from one tool to the next replaces the card, and the first never comes back", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    card.enter("b", "b");
    expect(last()).toBeNull();
    clock.advance(FAST_DELAY_MS);
    expect(last()).toMatchObject({ key: "b" });
    clock.advance(5000);
    expect(views.filter((v) => v?.key === "a")).toHaveLength(1);
  });
});

describe("the clip", () => {
  it("unfolds 1.4 s after the card came when there is a clip for the tool", () => {
    clips.add("a");
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    clock.advance(CLIP_DELAY_MS - 1);
    expect(last()?.phase).toBe("text");
    clock.advance(1);
    expect(last()?.phase).toBe("clip");
  });

  it("never unfolds without a clip", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + CLIP_DELAY_MS + 5000);
    expect(last()?.phase).toBe("text");
  });

  it("the window is told when a pointer arrives, so it can look for the clip in advance", () => {
    const card = make();
    card.enter("a", "a");
    expect(arrived).toEqual(["a"]);
  });
});

describe("the card goes", () => {
  it("shortly after the pointer left the tool, and stays while the pointer is on the card", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    card.leave("a");
    clock.advance(LEAVE_GRACE_MS - 10);
    card.cardEnter();
    clock.advance(5000);
    expect(last()).toMatchObject({ key: "a" });
    card.cardLeave();
    clock.advance(LEAVE_GRACE_MS);
    expect(last()).toBeNull();
  });

  it("at once with Esc, and does not come back until the pointer has left and returned", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    expect(card.escape()).toBe(true);
    expect(last()).toBeNull();
    card.enter("a", "a");
    clock.advance(5000);
    expect(last()).toBeNull();
    card.leave("a");
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    expect(last()).toMatchObject({ key: "a" });
  });

  it("Esc while the pointer is away and the card only waits to go is not taken: it belongs to what else is open", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    card.leave("a");
    clock.advance(LEAVE_GRACE_MS - 100);
    expect(card.escape()).toBe(false);
    expect(last()).toBeNull();
  });

  it("Esc while the pointer is on the tool or on the card is taken (a second Esc is then for the rest)", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    expect(card.escape()).toBe(true);
    expect(card.escape()).toBe(false);
    card.leave("a");
    card.enter("b", "b");
    clock.advance(CARD_DELAY_MS);
    card.leave("b");
    card.cardEnter();
    expect(card.escape()).toBe(true);
  });

  it("a pending card (the pointer has not rested long enough) is closed by Esc without taking the key when the pointer is gone", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(200);
    card.leave("a");
    expect(card.escape()).toBe(false);
    clock.advance(5000);
    expect(views).toEqual([]);
  });

  it("dismiss (a key was typed, a click landed elsewhere) closes it at once and it stays away until the pointer has left and returned", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS);
    card.dismiss();
    expect(last()).toBeNull();
    card.enter("a", "a");
    clock.advance(5000);
    expect(last()).toBeNull();
    card.leave("a");
    card.enter("a", "a");
    clock.advance(FAST_DELAY_MS + CARD_DELAY_MS);
    expect(last()).toMatchObject({ key: "a" });
  });

  it("dismiss also stops a card that is only pending", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(300);
    card.dismiss();
    clock.advance(5000);
    expect(views).toEqual([]);
  });

  it("Esc without a card does nothing and says so (the key is not taken)", () => {
    expect(make().escape()).toBe(false);
  });

  it("when the tool is pressed, and with it the pending card", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(200);
    card.press("a");
    clock.advance(5000);
    expect(views).toEqual([]);
  });

  it("no timer is left behind after it closes", () => {
    clips.add("a");
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + 100);
    card.close();
    clock.advance(10_000);
    expect(last()).toBeNull();
    expect(views.filter((v) => v?.phase === "clip")).toEqual([]);
  });

  it("when the control goes away (a menu closes) the card and the pending card go at once", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + 10);
    expect(last()?.key).toBe("a");
    card.release("a");
    expect(last()).toBeNull();
    card.enter("b", "b");
    card.release("b");
    clock.advance(5000);
    expect(last()).toBeNull();
  });

  it("a card the pointer rests on stays when its control goes away, and goes after the pointer left it", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + 10);
    card.cardEnter();
    card.release("a");
    expect(last()?.key).toBe("a");
    card.cardLeave();
    clock.advance(LEAVE_GRACE_MS + 10);
    expect(last()).toBeNull();
  });

  it("release of another tool's key changes nothing", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + 10);
    card.release("b");
    expect(last()?.key).toBe("a");
  });
});

describe("the entries of one menu (hold)", () => {
  const makeMenu = () => new CardController<string>({ clock, onChange: (v) => void views.push(v), enabled: () => enabled, clipReady: (key) => clips.has(key), hold: () => true });
  const showA = (card: CardController<string>) => {
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + 10);
    card.leave("a");
  };

  it("the shown card stays while the pointer crosses the next entry on its way to the card", () => {
    const card = makeMenu();
    showA(card);
    card.enter("b", "b");
    clock.advance(HOLD_SWITCH_MS - 20);
    expect(last()?.key).toBe("a");
    card.leave("b");
    card.cardEnter();
    clock.advance(HOLD_SWITCH_MS * 4);
    expect(last()?.key).toBe("a");
    expect(views.map((v) => v?.key ?? null)).toEqual(["a"]);
  });

  it("a card the pointer is not heading for is replaced by the card of the entry the pointer rests on, with no gap", () => {
    const card = makeMenu();
    showA(card);
    card.enter("b", "b");
    clock.advance(HOLD_SWITCH_MS + 10);
    expect(views.map((v) => v?.key ?? null)).toEqual(["a", "b"]);
    expect(last()?.phase).toBe("text");
  });

  it("an entry that is only touched leaves the held card to go after its grace time", () => {
    const card = makeMenu();
    showA(card);
    card.enter("b", "b");
    clock.advance(100);
    card.leave("b");
    clock.advance(LEAVE_GRACE_MS + 10);
    expect(last()).toBeNull();
    expect(views.map((v) => v?.key ?? null)).toEqual(["a", null]);
  });

  it("the clip of the new card still unfolds after its own delay", () => {
    clips.add("b");
    const card = makeMenu();
    showA(card);
    card.enter("b", "b");
    clock.advance(HOLD_SWITCH_MS + 10);
    clock.advance(CLIP_DELAY_MS + 10);
    expect(last()).toMatchObject({ key: "b", phase: "clip" });
  });

  it("without a menu rule the next tool replaces the card at once, as before", () => {
    const card = make();
    card.enter("a", "a");
    clock.advance(CARD_DELAY_MS + 10);
    card.leave("a");
    card.enter("b", "b");
    expect(last()).toBeNull();
  });
});
