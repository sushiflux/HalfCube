// The see-through look while the right Alt key (AltGr) is held: the entry of the look table, the opacity rule, and the state of the key
// (on with AltRight, off with its release, never in a text field, off when the window is left or a keyup was lost).
import { describe, expect, it } from "vitest";
import { DEFAULT_DISPLAY_STYLE, displayLook, drawnLook, SEE_THROUGH_LOOK, SEE_THROUGH_OPACITY, seeThroughOpacity } from "../../../app/src/viewport/display-style.ts";
import { attachSeeThroughKey, seeThroughAfter, SEE_THROUGH_CODE, type SeeThroughInput, type WatchedWindow } from "../../../app/src/viewport/see-through-key.ts";
import { displayStyles } from "../../../app/src/viewport/types.ts";

describe("the look table entry of the see-through look", () => {
  it("is a ghost: translucent faces, visible edges, hidden edges and outlines all shown", () => {
    expect(SEE_THROUGH_LOOK).toEqual({ faces: "ghost", edges: true, hiddenEdges: true, silhouettes: true, linesSeeThrough: false });
  });

  it("is drawn whatever the display style is, and only while the key is held", () => {
    for (const style of displayStyles) {
      expect([style, drawnLook(style, true)]).toEqual([style, SEE_THROUGH_LOOK]);
      expect(drawnLook(style, false)).toBe(displayLook(style));
    }
    expect(drawnLook(DEFAULT_DISPLAY_STYLE, false)).toMatchObject({ faces: "shaded", edges: true, hiddenEdges: false });
  });

  it("leaves the looks of the display styles as they were (picking reads those only)", () => {
    expect(displayLook("shadedEdges")).toMatchObject({ faces: "shaded", hiddenEdges: false, linesSeeThrough: false });
    expect(displayLook("wireframe")).toMatchObject({ faces: "none", linesSeeThrough: true });
    expect(displayStyles.map((style) => displayLook(style).faces)).not.toContain("ghost");
  });
});

describe("the opacity of a body in the see-through look", () => {
  it("is 25 % (75 % transparency) for an opaque body", () => {
    expect(SEE_THROUGH_OPACITY).toBe(0.25);
    expect(seeThroughOpacity(1)).toBe(0.25);
  });

  it("is the body's own opacity when it is more transparent than that", () => {
    expect(seeThroughOpacity(0.1)).toBe(0.1);
    expect(seeThroughOpacity(0.25)).toBe(0.25);
    expect(seeThroughOpacity(0.5)).toBe(0.25);
    expect(seeThroughOpacity(0)).toBe(0);
  });
});

interface KeyOver {
  code?: string;
  altKey?: boolean;
  altGraph?: boolean;
  inField?: boolean;
}
const down = (over: KeyOver = {}): SeeThroughInput => ({ kind: "keydown", code: SEE_THROUGH_CODE, altKey: true, altGraph: false, inField: false, ...over });
const up = (over: KeyOver = {}): SeeThroughInput => ({ kind: "keyup", code: SEE_THROUGH_CODE, altKey: false, altGraph: false, inField: false, ...over });

describe("the state of the key", () => {
  it("goes on with AltRight and off when it is released", () => {
    expect(seeThroughAfter(false, down())).toBe(true);
    expect(seeThroughAfter(true, up())).toBe(false);
  });

  it("is the physical key that counts: AltGraph on a German layout and Alt on a US layout are the same AltRight", () => {
    expect(seeThroughAfter(false, down({ altGraph: true }))).toBe(true);
    expect(seeThroughAfter(false, down({ altKey: true, altGraph: false }))).toBe(true);
  });

  it("stays on while the key repeats, and the left Alt key does nothing", () => {
    expect(seeThroughAfter(true, down())).toBe(true);
    expect(seeThroughAfter(false, { kind: "keydown", code: "AltLeft", altKey: true, altGraph: false, inField: false })).toBe(false);
    expect(seeThroughAfter(true, { kind: "keyup", code: "AltLeft", altKey: true, altGraph: false, inField: false })).toBe(true);
  });

  it("never starts in a text field, a text area or an editable element (AltGr types there)", () => {
    expect(seeThroughAfter(false, down({ inField: true }))).toBe(false);
    // The ControlLeft that comes first with AltGr, and the letter typed with it, do nothing either.
    expect(seeThroughAfter(false, { kind: "keydown", code: "ControlLeft", altKey: false, altGraph: false, inField: true })).toBe(false);
    expect(seeThroughAfter(false, { kind: "keydown", code: "KeyQ", altKey: true, altGraph: true, inField: true })).toBe(false);
  });

  it("ends with the release also when the focus is in a field by then", () => {
    expect(seeThroughAfter(true, up({ inField: true }))).toBe(false);
  });

  it("goes off when the window loses the focus or is hidden", () => {
    expect(seeThroughAfter(true, { kind: "away" })).toBe(false);
    expect(seeThroughAfter(false, { kind: "away" })).toBe(false);
  });

  it("goes off when a later event shows that no Alt is down, so a lost keyup cannot leave it on", () => {
    expect(seeThroughAfter(true, { kind: "modifiers", altKey: false, altGraph: false })).toBe(false);
    expect(seeThroughAfter(true, { kind: "keydown", code: "KeyA", altKey: false, altGraph: false, inField: false })).toBe(false);
    expect(seeThroughAfter(true, { kind: "keyup", code: "ControlLeft", altKey: false, altGraph: false, inField: false })).toBe(false);
  });

  it("stays on while an event still shows Alt or AltGraph down (the ControlLeft of AltGr, a pointer move, the wheel)", () => {
    expect(seeThroughAfter(true, { kind: "modifiers", altKey: true, altGraph: false })).toBe(true);
    expect(seeThroughAfter(true, { kind: "modifiers", altKey: false, altGraph: true })).toBe(true);
    expect(seeThroughAfter(true, { kind: "keyup", code: "ControlLeft", altKey: true, altGraph: true, inField: false })).toBe(true);
  });

  it("is never turned on by an event that only carries modifiers", () => {
    expect(seeThroughAfter(false, { kind: "modifiers", altKey: true, altGraph: true })).toBe(false);
  });
});

/** A window that only keeps its listeners: the binder is driven with plain event objects. */
function fakeWindow(): { win: WatchedWindow; fire: (type: string, props?: Record<string, unknown>) => void; visibility: { state: string }; listeners: () => number; touched: string[] } {
  const touched: string[] = [];
  const onWindow = new Map<string, Set<(event: Event) => void>>();
  const onDocument = new Map<string, Set<() => void>>();
  const visibility = { state: "visible" };
  const add = <T>(map: Map<string, Set<T>>, type: string, listener: T) => map.set(type, (map.get(type) ?? new Set()).add(listener));
  const remove = <T>(map: Map<string, Set<T>>, type: string, listener: T) => void map.get(type)?.delete(listener);
  const win: WatchedWindow = {
    addEventListener: (type, listener) => add(onWindow, type, listener),
    removeEventListener: (type, listener) => remove(onWindow, type, listener),
    document: {
      get visibilityState() {
        return visibility.state;
      },
      addEventListener: (type, listener) => add(onDocument, type, listener),
      removeEventListener: (type, listener) => remove(onDocument, type, listener),
    },
  };
  const fire = (type: string, props: Record<string, unknown> = {}) => {
    const event = {
      type,
      code: "",
      altKey: false,
      target: null,
      getModifierState: (key: string) => key === "AltGraph" && props.altGraph === true,
      preventDefault: () => touched.push(`preventDefault ${type}`),
      stopPropagation: () => touched.push(`stopPropagation ${type}`),
      stopImmediatePropagation: () => touched.push(`stopImmediatePropagation ${type}`),
      ...props,
    } as unknown as Event;
    if (type === "visibilitychange") for (const l of onDocument.get(type) ?? []) l();
    else for (const l of onWindow.get(type) ?? []) l(event);
  };
  const listeners = () => [...onWindow.values(), ...onDocument.values()].reduce((n, set) => n + set.size, 0);
  return { win, fire, visibility, listeners, touched };
}

describe("the binder", () => {
  const field = { field: true } as unknown as EventTarget;
  const typing = (target: EventTarget | null) => target === field;

  it("tells the host when the look starts and ends, once per change", () => {
    const { win, fire } = fakeWindow();
    const log: boolean[] = [];
    attachSeeThroughKey((on) => log.push(on), win, typing);
    fire("keydown", { code: "ControlLeft", altKey: false });
    expect(log).toEqual([]);
    fire("keydown", { code: "AltRight", altKey: true, altGraph: true });
    fire("keydown", { code: "AltRight", altKey: true, altGraph: true });
    expect(log).toEqual([true]);
    fire("keyup", { code: "AltRight", altKey: false });
    fire("keyup", { code: "ControlLeft", altKey: false });
    expect(log).toEqual([true, false]);
  });

  it("does not start while the focus is in a text field, and does not flash while AltGr characters are typed", () => {
    const { win, fire } = fakeWindow();
    const log: boolean[] = [];
    attachSeeThroughKey((on) => log.push(on), win, typing);
    fire("keydown", { code: "ControlLeft", target: field, altKey: false });
    fire("keydown", { code: "AltRight", target: field, altKey: true, altGraph: true });
    fire("keydown", { code: "KeyQ", target: field, altKey: true, altGraph: true });
    fire("keyup", { code: "KeyQ", target: field, altKey: true, altGraph: true });
    fire("keyup", { code: "AltRight", target: field, altKey: false });
    fire("keyup", { code: "ControlLeft", target: field, altKey: false });
    expect(log).toEqual([]);
  });

  it("goes off when the window loses the focus", () => {
    const { win, fire } = fakeWindow();
    const log: boolean[] = [];
    attachSeeThroughKey((on) => log.push(on), win, typing);
    fire("keydown", { code: "AltRight", altKey: true });
    fire("blur");
    expect(log).toEqual([true, false]);
  });

  it("goes off when the page is hidden, not when it becomes visible", () => {
    const { win, fire, visibility } = fakeWindow();
    const log: boolean[] = [];
    attachSeeThroughKey((on) => log.push(on), win, typing);
    fire("keydown", { code: "AltRight", altKey: true });
    visibility.state = "visible";
    fire("visibilitychange");
    expect(log).toEqual([true]);
    visibility.state = "hidden";
    fire("visibilitychange");
    expect(log).toEqual([true, false]);
  });

  it("goes off at the next pointer move or key that shows no Alt is down, after a lost keyup", () => {
    const { win, fire } = fakeWindow();
    const log: boolean[] = [];
    attachSeeThroughKey((on) => log.push(on), win, typing);
    fire("keydown", { code: "AltRight", altKey: true });
    // The pointer still shows Alt down: nothing changes.
    fire("pointermove", { altKey: true });
    expect(log).toEqual([true]);
    // The keyup was lost; the next event says no Alt is down.
    fire("pointermove", { altKey: false });
    expect(log).toEqual([true, false]);
    fire("keydown", { code: "AltRight", altKey: true });
    fire("keydown", { code: "KeyA", altKey: false });
    expect(log).toEqual([true, false, true, false]);
    fire("keydown", { code: "AltRight", altKey: true });
    fire("wheel", { altKey: false });
    expect(log).toEqual([true, false, true, false, true, false]);
  });

  it("never prevents or stops an event: left Alt + drag, Alt + wheel and AltGr + 8 or 9 (the brush size) work as before", () => {
    const { win, fire, touched } = fakeWindow();
    attachSeeThroughKey(() => undefined, win, typing);
    fire("keydown", { code: "ControlLeft", altKey: false });
    fire("keydown", { code: "AltRight", altKey: true, altGraph: true });
    fire("keydown", { code: "Digit8", key: "[", altKey: true, altGraph: true });
    fire("pointerdown", { altKey: true });
    fire("pointermove", { altKey: true });
    fire("wheel", { altKey: true });
    fire("keyup", { code: "AltRight", altKey: false });
    fire("blur");
    expect(touched).toEqual([]);
  });

  it("ends a look that is still on when it stops watching, and removes every listener", () => {
    const { win, fire, listeners } = fakeWindow();
    const log: boolean[] = [];
    const stop = attachSeeThroughKey((on) => log.push(on), win, typing);
    expect(listeners()).toBeGreaterThan(0);
    fire("keydown", { code: "AltRight", altKey: true });
    stop();
    expect(log).toEqual([true, false]);
    expect(listeners()).toBe(0);
    fire("keydown", { code: "AltRight", altKey: true });
    expect(log).toEqual([true, false]);
  });
});
