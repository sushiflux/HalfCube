// What the view draws besides the model while the rollback marker is played or stepped: which sketch or construction step is shown at which position of the marker
// (playbackShown), and the document the view reads for it (withPlaybackEyes). Display only: the rule never touches a document.
import { describe, expect, it } from "vitest";
import { playbackShown, withPlaybackEyes, type PlayShownStep } from "../../../app/src/screens/main/timeline-play-model.ts";

const step = (id: string, shows: boolean, needs: string[] = []): PlayShownStep => ({ id, shows, needs });

/** Skizze1 -> Extrusion1 (uses it) -> Skizze2 -> Extrusion2 (uses it): the sketches are used by the step right after them. */
const chain = [step("s1", true), step("e1", false, ["s1"]), step("s2", true, ["e1"]), step("e2", false, ["s2", "e1"])];
const at = (steps: readonly PlayShownStep[], position: number): string[] => [...playbackShown(steps, position)].sort();

describe("playbackShown: a sketch stays until the first step that uses it is built", () => {
  it("shows nothing at the start and for steps the marker has not passed", () => {
    expect(at(chain, 0)).toEqual([]);
    expect(at([step("s1", true)], 0)).toEqual([]);
  });

  it("shows the sketch once it is built and its extrusion is not", () => {
    expect(at(chain, 1)).toEqual(["s1"]);
  });

  it("takes it away when the extrusion is built", () => {
    expect(at(chain, 2)).toEqual([]);
    expect(at(chain, 3)).toEqual(["s2"]);
    expect(at(chain, 4)).toEqual([]);
  });

  it("keeps a sketch over steps in between, as long as its user is not built", () => {
    const far = [step("s1", true), step("a", false), step("b", false), step("c", false), step("e1", false, ["s1"])];
    expect([1, 2, 3, 4].map((p) => at(far, p))).toEqual([["s1"], ["s1"], ["s1"], ["s1"]]);
    expect(at(far, 5)).toEqual([]);
  });

  it("shows several at once while their users are not built", () => {
    const two = [step("s1", true), step("s2", true), step("e1", false, ["s1"]), step("e2", false, ["s2"])];
    expect(at(two, 2)).toEqual(["s1", "s2"]);
    expect(at(two, 3)).toEqual(["s2"]);
    expect(at(two, 4)).toEqual([]);
  });
});

describe("playbackShown: a step that nothing uses stays for itself and the next step", () => {
  const loose = [step("p", true), step("a", false), step("b", false), step("c", false)];

  it("is shown right after it and one step later, and gone with the second step after it", () => {
    expect([0, 1, 2, 3, 4].map((p) => at(loose, p))).toEqual([[], ["p"], ["p"], [], []]);
  });

  it("covers construction steps the same way as sketches (the caller marks what shows)", () => {
    const steps = [step("s", true), step("plane", true), step("e", false, ["s"])];
    expect(at(steps, 2)).toEqual(["plane", "s"]);
    expect(at(steps, 3)).toEqual(["plane"]);
  });
});

describe("playbackShown: what it never shows", () => {
  it("leaves steps alone that show nothing", () => {
    expect(at([step("e", false), step("f", false)], 2)).toEqual([]);
  });

  it("treats the end like any other place (the caller shows nothing there) and a position beyond it like the end", () => {
    expect(at([step("s", true)], 1)).toEqual(["s"]);
    expect(at([step("s", true)], 5)).toEqual([]);
  });
});

describe("withPlaybackEyes", () => {
  const doc = {
    name: "d",
    timeline: [
      { id: "s1", type: "sketch", visible: false },
      { id: "p1", type: "constructionPlane", visible: false },
      { id: "s2", type: "sketch", visible: true },
      { id: "e1", type: "extrude" },
    ],
  };

  it("opens the eye of the named steps in a copy and leaves the document itself as it was", () => {
    const shown = withPlaybackEyes(doc, new Set(["s1", "p1", "e1"]));
    expect(shown.timeline.map((f) => ("visible" in f ? f.visible : "-"))).toEqual([true, true, true, "-"]);
    expect(doc.timeline.map((f) => ("visible" in f ? f.visible : "-"))).toEqual([false, false, true, "-"]);
    expect(shown).not.toBe(doc);
  });

  it("gives the same document back when nothing changes", () => {
    expect(withPlaybackEyes(doc, new Set())).toBe(doc);
    expect(withPlaybackEyes(doc, new Set(["s2", "e1", "missing"]))).toBe(doc);
  });
});
