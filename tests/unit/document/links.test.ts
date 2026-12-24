// The links of parts to other project files (document/links.ts): what belongs to which part, the names a link may hold, and the rules of the document check against
// the list of documents the engine reads too (tests/fixtures/engine/link-cases.json).
import { describe, expect, it } from "vitest";
import { withoutComponents } from "../../../app/src/document/components.ts";
import { sufficientFormat, withCurrentFormat } from "../../../app/src/document/create.ts";
import { markedId, markOf } from "../../../app/src/document/id-number.ts";
import { directLinks, fileNameFault, folderFault, linkedPartOf, linkedParts, linkOf, linkProblems, linksOf, partMark, settleLinks, withLinks } from "../../../app/src/document/links.ts";
import { renumberDocument } from "../../../app/src/document/renumber.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { LINK_CASES, linkBase, linkDocument } from "../../fixtures/engine/link-cases.ts";
import { animationBase } from "../../fixtures/engine/animation-cases.ts";

describe("the list of documents shared with the engine", () => {
  it.each(LINK_CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const problems = documentProblems(linkDocument(c));
    // The problem the list expects is among them, and none where it expects none.
    expect(c.expected === null ? problems : problems.filter((p) => p.includes(c.expected!)).slice(0, 1)).toHaveLength(c.expected === null ? 0 : 1);
  });

  it("every ownership problem is named, not only the first", () => {
    const doc = linkBase();
    doc.joints!.push({ ...doc.joints![1]!, id: "j98" }, { ...doc.joints![1]!, id: "j99" });
    expect(documentProblems(doc)).toHaveLength(2);
  });
});

describe("what belongs to a linked part", () => {
  const parts = linkedParts(linkBase());

  it("the mark follows from the component and is the one its content got when it was put in", () => {
    expect(partMark("h1")).toBe("bz");
    expect(partMark("hbz4")).toBe("bzez");
    expect(partMark("h26")).toBe("bbz");
    expect(`f${partMark("h1")}7`).toBe(markedId("f7", markOf(1)));
    // Put into another project, the whole part gets one more mark, and what belongs to it still does.
    expect(partMark(markedId("h12", "cz"))).toBe(`cz${partMark("h12")}`);
    expect(["root", "", "h", "h01", "h1x", "hz1", "hbzz1", "H1", "h1234567890123456"].filter((id) => partMark(id) !== null)).toEqual([]);
    expect(partMark("h0")).toBe("az");
  });

  it("the innermost part owns an id, the outermost one is the part of this document", () => {
    expect(["fbz1", "hbz4", "fbzez1", "f4", "h1", "bbbz1", "root", "abz", "@origin"].map((id) => parts.owner(id))).toEqual(["h1", "h1", "hbz4", null, null, null, null, "h1", null]);
    expect(["fbz1", "hbz4", "fbzez1", "h1"].map((id) => parts.outer(id))).toEqual(["h1", "h1", "h1", null]);
    expect(["h1", "hbz2", "hbz4", "hbzez2", "h4", "root"].map((id) => parts.home(id))).toEqual(["h1", "h1", "hbz4", "hbz4", null, null]);
    expect(["h1", "hbz4", "fbzez1", "h4", "f5"].map((id) => linkedPartOf(linkBase(), id))).toEqual(["h1", "h1", "h1", null, null]);
  });

  it("an id of a million letters, which a file of a few kilobytes can hold, is told as fast as any other", () => {
    const doc = linkBase();
    const { id } = doc.occurrences!.find((o) => o.in === "root")!;
    const long = `i${"z".repeat(1_000_000)}1`;
    const made = JSON.parse(JSON.stringify(doc).replaceAll(`"${id}"`, `"${long}"`)) as typeof doc;
    // The time must not grow with the square of the length: that took minutes.
    const start = performance.now();
    expect(documentProblems(made)).toEqual([]);
    expect(parts.owner(long)).toBeNull();
    expect(parts.owner(`fbz${"z".repeat(1_000_000)}1`)).toBe("h1");
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("only links of the document itself are direct; without the outer one the inner one is", () => {
    const doc = linkBase();
    expect(directLinks(doc).map((l) => l.component)).toEqual(["h1"]);
    expect(directLinks(withLinks(doc, linksOf(doc).slice(1))).map((l) => l.component)).toEqual(["hbz4"]);
    expect(linkOf(doc, "hbz4")?.file).toBe("Fuß 2.hcube");
    expect(linkOf(doc, "hbz2")).toBeUndefined();
  });

  it("the part keeps its marks when the document is put into another one", () => {
    const doc = linkBase();
    const inside = renumberDocument(doc, { mark: "mz", top: "h12" });
    expect(inside.links!.map((l) => l.component)).toEqual(["hmz1", "hmzbz4"]);
    expect(inside.links![0]).toEqual({ ...doc.links![0], component: "hmz1" });
    const before = linkedParts(doc);
    const after = linkedParts(inside);
    for (const [i, f] of doc.timeline.entries()) expect(after.owner(inside.timeline[i]!.id)).toBe(before.owner(f.id) === null ? null : markedId(before.owner(f.id)!, "mz"));
  });
});

describe("the stored form", () => {
  it("a document has format 9 exactly when it has links, also with animations", () => {
    const doc = linkBase();
    expect(sufficientFormat(doc)).toBe(9);
    expect(sufficientFormat({ ...animationBase(), links: doc.links! })).toBe(9);
    const none = withLinks(doc, []);
    expect(none.format).toBe(6);
    expect("links" in none).toBe(false);
    expect(withLinks(none, linksOf(doc))).toEqual(doc);
  });

  it("a document without links is written with the same text as ever", () => {
    for (const doc of [animationBase(), withLinks(linkBase(), [])]) {
      expect(withCurrentFormat(doc)).toBe(doc);
      expect(settleLinks(doc)).toBe(doc);
      expect(serializeDocument(withLinks(withLinks(doc, linksOf(linkBase())), []))).toBe(serializeDocument(doc));
      expect(serializeDocument(doc)).not.toContain("links");
    }
  });

  it("survives writing and reading", () => {
    const doc = linkBase();
    expect(JSON.parse(serializeDocument(doc))).toEqual(doc);
  });

  it("a link goes with its component, and the ones in it too", () => {
    const doc = linkBase();
    expect(settleLinks(doc)).toBe(doc);
    const gone = settleLinks({ ...doc, components: doc.components.filter((c) => !["h1", "hbz2", "hbz3", "hbz4", "hbzez2"].includes(c.id)) });
    expect("links" in gone).toBe(false);
  });

  it("the engine is sent the same as without links", () => {
    const doc = linkBase();
    expect(withoutComponents(doc)).toEqual(withoutComponents(withLinks(doc, [])));
  });
});

describe("the name and the folder of a file", () => {
  it("halves of a character are refused", () => {
    expect(fileNameFault("Bein\ud800.hcube")).toBe("it holds a control or direction character");
  });

  it("a name that passes is one part of a path on Windows, whatever it is put together from", () => {
    const pieces = ["..", ".", "/", "\\", ":", "a", "con", "NUL", "COM1", " ", "*", "?", "\u202e", "~$", "ä", ".hcube", "|", "\u0000", "//server"];
    let seed = 7;
    const roll = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 4000; i++) {
      const name = Array.from({ length: 1 + roll(5) }, () => pieces[roll(pieces.length)]).join("");
      if (fileNameFault(name) !== null) continue;
      expect(name).not.toMatch(/[/\\:*?"<>|]|[. ]$/);
      expect(name.split(".")[0]!.trimEnd()).not.toMatch(/^(con|nul|com1)$/i);
      expect(folderFault(name)).toBeNull();
    }
    for (let i = 0; i < 4000; i++) {
      const folder = Array.from({ length: 1 + roll(6) }, () => pieces[roll(pieces.length)]).join(roll(2) === 0 ? "" : "/");
      if (folderFault(folder) !== null) continue;
      const names = folder.split("/");
      expect(names.lastIndexOf("..")).toBeLessThan(2);
      expect(names.findIndex((n) => n !== "..") === -1 || names.indexOf("..", names.findIndex((n) => n !== "..")) === -1).toBe(true);
    }
  });

  it("a long text of marks takes no time", () => {
    const start = performance.now();
    expect(partMark(`h${"bz".repeat(100_000)}`)).toBeNull();
    expect(partMark(`h${"b".repeat(100_000)}`)).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
    expect(linkProblems({ ...linkBase(), links: [{ ...linkBase().links![0]!, component: `h${"bz".repeat(100_000)}1` }] })).toHaveLength(1);
  });
});
