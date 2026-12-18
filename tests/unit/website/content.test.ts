// What the website says: complete in both languages, true about the published versions, and the sizes of the demonstration are those of the manual.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as ruleModule from "../../../website/client/rule-model.js";
// @ts-expect-error plain ESM script without type declarations
import * as textModule from "../../../website/content/texts.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as dataModule from "../../../website/lib/data.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as downloadModule from "../../../website/pages/download.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as releasesModule from "../../../website/tools/releases.mjs";

interface Release {
  version: string;
  channel: string;
  date: string;
  tag: string;
  setup: { file: string; bytes: number; sha256: string };
  documentFormat: number;
}
interface Releases {
  all: Release[];
  newest: (Release & { label: string; url: string }) | null;
  byChannel: Record<string, Release | null>;
}
interface Model {
  size: string[];
  formula: (name: string) => string;
}
const data = dataModule as unknown as {
  ownerProblems: (owner: Record<string, unknown>) => string[];
  siteProblems: (site: Record<string, unknown>) => string[];
  releaseProblems: (list: unknown[]) => string[];
  releasesOf: (list: Release[], repository: string) => Releases;
  slug: (text: string) => string;
};
const releasesTool = releasesModule as unknown as { fromGitHub: (release: Record<string, unknown>, atTag: (path: string) => string) => Release | null };
const { changeState } = downloadModule as unknown as { changeState: (releases: Releases, id: string) => string };
const rule = ruleModule as unknown as {
  MODELS: Model[];
  resultOf: (model: Model, size: number, lang?: number) => { value: number };
  read: (text: string) => unknown;
  compartments: (width: number, count: number) => [number, number][];
  heights: (width: number) => [number, number];
};
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;

const release = (version: string, channel = "nightly"): Release => ({ version, channel, date: "2026-01-02", tag: `${version}-x`, setup: { file: "Setup.exe", bytes: 5, sha256: "a".repeat(64) }, documentFormat: 1 });

describe("the texts", () => {
  it("exist in German and English", () => {
    const missing: string[] = [];
    // a pair is an array of two texts; everything else is walked through
    const walk = (value: unknown, path: string) => {
      if (typeof value === "string" && value.trim() === "") missing.push(path);
      else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
    };
    walk({ ...textModule }, "texts");
    expect(missing).toEqual([]);
  });

  it("never call the program open source and contain no emoji", () => {
    const all = JSON.stringify({ ...textModule });
    expect(all).not.toMatch(/open[ -]source/i);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("the owner's data", () => {
  const complete = { name: "Erika Muster", street: "Musterweg 1", postalCode: "12345", city: "Musterstadt", country: "Deutschland", email: "post@example.org", phone: "", hosting: { provider: "Beispiel GmbH", address: "Beispielweg 2, 12345 Musterstadt", accessLog: false, logDays: null } };

  it("are complete without a phone number", () => {
    expect(data.ownerProblems(complete)).toEqual([]);
  });

  it("are reported one by one while they are missing", () => {
    expect(data.ownerProblems({})).toHaveLength(9);
    expect(data.ownerProblems({ ...complete, email: "post" })).toEqual([expect.stringContaining("E-Mail-Adresse ist unvollständig")]);
    expect(data.ownerProblems({ ...complete, hosting: { ...complete.hosting, accessLog: true } })).toEqual([expect.stringContaining("logDays")]);
  });

  it("are not in the repository", () => {
    const owner = readJson("website/config/owner.json");
    expect(["name", "street", "postalCode", "city", "email", "phone"].filter((key) => owner[key] !== "")).toEqual([]);
  });
});

describe("the configuration", () => {
  it("is valid", () => {
    expect(data.siteProblems(readJson("website/config/site.json"))).toEqual([]);
    expect(data.releaseProblems(readJson("website/config/releases.json")["releases"] as unknown[])).toEqual([]);
  });

  it("rejects a tag that would lead to another project or end its place in the page", () => {
    const valid = { ...release("v2026.1.1.1.1"), tag: "v2026.1.1.1.1-nightly" };
    expect(data.releaseProblems([valid])).toEqual([]);
    for (const tag of ["", "v1/../../../../other/project/releases/tag/v1", 'v1.2"><b>', "v1.2.3-x"]) expect(data.releaseProblems([{ ...valid, tag }])).toHaveLength(1);
  });

  it("rejects an address with a slash at the end", () => {
    expect(data.siteProblems({ earlyAccess: true, collection: "X", repository: "https://github.com/a/b", siteUrl: "https://example.org/", demo: true })).toHaveLength(1);
  });

  it("says whether the browser demo is part of the site", () => {
    const site = { earlyAccess: true, collection: "X", repository: "https://github.com/a/b", siteUrl: "" };
    expect(data.siteProblems({ ...site, demo: false })).toEqual([]);
    expect(data.siteProblems(site)).toHaveLength(1);
    expect(data.siteProblems({ ...site, demo: "yes" })).toHaveLength(1);
  });

  it("names the parts collection in one place only", () => {
    const { collection } = readJson("website/config/site.json") as { collection: string };
    expect(JSON.stringify({ ...textModule })).not.toContain(collection);
  });
});

describe("the published versions", () => {
  const repository = "https://github.com/a/b";

  it("offers the most tested channel that has a version", () => {
    const list = [release("v2026.1.1.1.1", "release"), release("v2026.1.2.1.9"), release("v2026.1.1.2.3", "beta"), release("v2026.1.2.1.10")];
    const found = data.releasesOf(list, repository);
    expect(found.newest?.version).toBe("v2026.1.1.1.1");
    expect(found.byChannel["nightly"]?.version).toBe("v2026.1.2.1.10");
    expect(data.releasesOf(list.slice(1), repository).newest?.label).toBe("v2026.1.1.2.3 (β)");
    expect(data.releasesOf([release("v2026.1.2.1.9")], repository).newest?.url).toBe("https://github.com/a/b/releases/download/v2026.1.2.1.9-x/Setup.exe");
  });

  it("reads a full release by its short tag and takes the full id from version.txt", () => {
    const asset = { name: "HalfCube-Setup-v2026.12.5.exe", size: 5, digest: `sha256:${"a".repeat(64)}` };
    const atTag = (path: string) => (path === "version.txt" ? "v2026.12.5\nv2026.12.5.1.77\n" : path.endsWith(".json") && path.startsWith("protocol") ? JSON.stringify({ constants: [{ name: "documentFormat", value: 4 }] }) : "{}");
    const entry = releasesTool.fromGitHub({ tag_name: "v2026.12.5", published_at: "2026-12-18T10:00:00Z", draft: false, assets: [asset] }, atTag) as Release;
    expect(entry).toMatchObject({ version: "v2026.12.5.1.77", channel: "release", tag: "v2026.12.5" });
    expect(data.releaseProblems([entry])).toEqual([]);
    expect(data.releasesOf([entry], repository).newest?.label).toBe("v2026.12.5");
    // the feeds of the updates are releases too, but no versions
    expect(releasesTool.fromGitHub({ tag_name: "feed-release", published_at: "2026-12-18T10:00:00Z", draft: false, assets: [asset] }, atTag)).toBeNull();
  });

  it("is calm without any version", () => {
    expect(data.releasesOf([], repository)).toEqual({ all: [], newest: null, byChannel: { release: null, beta: null, nightly: null } });
  });

  it("marks changes that are not published yet", () => {
    const found = data.releasesOf([release("v2026.1.2.1.9"), release("v2026.1.1.1.5")], repository);
    expect(changeState(found, "v2026.1.2.1.9")).toBe("newest");
    expect(changeState(found, "v2026.1.1.1.5")).toBe("published");
    expect(changeState(found, "v2026.1.3.1.1")).toBe("unpublished");
    expect(changeState(found, "v2026.1.2.1.1")).toBe("unpublished");
    expect(changeState(found, "v2025.1.1.1.1")).toBe("published");
    expect(changeState(data.releasesOf([], repository), "v2026.1.1.1.1")).toBe("unpublished");
  });
});

describe("the demonstration of if", () => {
  it("uses formulas of the manual", () => {
    const [shelf, lid, flange] = rule.MODELS as [Model, Model, Model];
    const manual = readFileSync("docs/handbuch/de/HANDBUCH.md", "utf8");
    const section = manual.slice(manual.indexOf("\n## 7.12 "), manual.indexOf("\n# ", manual.indexOf("\n## 7.12 ")));
    expect([shelf, lid, flange].map((model) => model.formula(model.size[0]!)).filter((formula) => !section.includes(formula))).toEqual([]);
  });

  it("calculates them", () => {
    const results = rule.MODELS.map((m) => [79, 80, 119, 120, 149, 150, 199, 200, 299, 300].map((size) => rule.resultOf(m, size).value));
    expect(results).toEqual([
      [1, 1, 1, 1, 1, 1, 1, 2, 2, 3],
      [2, 2, 2, 3, 3, 3, 3, 4, 4, 4],
      [4, 6, 6, 6, 6, 8, 8, 8, 8, 8],
    ]);
    expect(rule.MODELS.map((m) => rule.resultOf(m, 200, 1).value)).toEqual([2, 4, 8]);
  });

  it("divides the shelf like the manual: frame 10, divider 5", () => {
    expect(rule.compartments(100, 1)).toEqual([[10, 90]]);
    expect(rule.compartments(200, 2)).toEqual([[10, 97.5], [102.5, 190]]);
    expect(rule.compartments(300, 3)).toEqual([[10, 100], [105, 195], [200, 290]]);
  });

  it("refuses formulas that are not finished", () => {
    expect(() => rule.read("if(Breite >= 200 mm; 2")).toThrow("expected ;");
    expect(() => rule.read("if(Breite)")).toThrow("expected a comparison");
    expect(() => rule.read("")).toThrow("expected a number");
    expect(() => rule.read("2 3")).toThrow("text left");
  });

  it("reserves the height it needs in the stylesheet", () => {
    const css = readFileSync("website/styles/site.css", "utf8");
    const [sketch, body] = [...css.matchAll(/height: calc\(\(100cqw - (\d+)px\) \* ([\d.]+) \+ (\d+)px\)/g)].map((m) => m.slice(1).map(Number) as [number, number, number]);
    for (const width of [320, 700, 1200]) {
      const [a, b] = rule.heights(width);
      expect(Math.abs((width - sketch![0]) * sketch![1] + sketch![2] - a)).toBeLessThan(1);
      expect(Math.abs((width - body![0]) * body![1] + body![2] - b)).toBeLessThan(1);
    }
  });
});

describe("addresses", () => {
  it("are readable", () => {
    expect(data.slug("Bürostuhl mit Netzrücken")).toBe("buerostuhl-mit-netzruecken");
    expect(data.slug("Größe, außen")).toBe("groesse-aussen");
    expect(data.slug("Café / Press & Pull")).toBe("cafe-press-pull");
  });
});
