// The job that keeps the fixed update feeds (scripts/ci/update-feeds*.ts), against a GitHub in memory. The rule behind most tests: after
// every single change to a feed release, its feed file names only packages that are completely there.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  belongsTo,
  checkPublicFeeds,
  comparePackVersions,
  feedChannels,
  feedFileName,
  FEED_LIMIT,
  feedTag,
  formatFeed,
  mergeEntries,
  packVersionOfTag,
  parseFeed,
  parsePackVersion,
  prunePackages,
  updateAllFeeds,
  updateFeed,
  type AssetInfo,
  type FeedChannel,
  type FeedEntry,
  type FeedStore,
  type ReleaseInfo,
} from "../../../scripts/ci/update-feeds-lib.ts";
import { githubFeedStore } from "../../../scripts/ci/update-feeds-store.ts";
import { compareSemVer } from "../../../desktop/src/updates/service.ts";

const ID = "HalfCube";
let work: string;
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "halfcube-feeds-"));
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

interface StoredAsset {
  id: number;
  name: string;
  content: string;
  state: string;
}

const sha = (content: string): string => createHash("sha256").update(content).digest("hex");

class FakeGitHub implements FeedStore {
  data = new Map<string, { draft: boolean; assets: StoredAsset[] }>();
  /** Every change, in order, e.g. "upload feed-nightly/releases.nightly.json". */
  changes: string[] = [];
  /** Called before each change; may throw (the change then does not happen) or change the data like another run would. */
  before: (change: string) => void = () => undefined;
  withDigest = true;
  /** Off for a test that starts from a feed someone damaged by hand. */
  ruleHolds = true;
  private nextId = 1;

  private change(what: string, apply: () => void): void {
    this.before(what);
    apply();
    this.changes.push(what);
    this.holdRule(what);
  }

  /** No feed file in use ever names a package that is missing, incomplete or another one. */
  private holdRule(after: string): void {
    if (!this.ruleHolds) return;
    for (const channel of feedChannels) {
      const release = this.data.get(feedTag(channel));
      const file = release?.assets.find((a) => a.name === feedFileName(channel));
      if (!release || !file || file.state !== "uploaded") continue;
      for (const e of parseFeed(file.content, channel, ID).entries) {
        const pack = release.assets.find((a) => a.name === e.FileName);
        if (!pack || pack.state !== "uploaded" || sha(pack.content) !== e.SHA256) throw new Error(`RULE BROKEN after "${after}": ${feedTag(channel)} names ${e.FileName}`);
      }
    }
  }

  put(tag: string, name: string, content: string, state = "uploaded"): void {
    const release = this.data.get(tag) ?? { draft: false, assets: [] };
    this.data.set(tag, release);
    release.assets = release.assets.filter((a) => a.name !== name);
    release.assets.push({ id: this.nextId++, name, content, state });
  }
  take(tag: string, name: string): void {
    const release = this.data.get(tag);
    if (release) release.assets = release.assets.filter((a) => a.name !== name);
  }
  names = (tag: string): string[] => (this.data.get(tag)?.assets ?? []).map((a) => a.name).sort();
  versions = (channel: FeedChannel): string[] | null => {
    const file = this.data.get(feedTag(channel))?.assets.find((a) => a.name === feedFileName(channel));
    return file ? parseFeed(file.content, channel, ID).entries.map((e) => e.Version) : null;
  };

  releases = (): ReleaseInfo[] =>
    [...this.data].map(([tag, r]) => ({
      tag,
      draft: r.draft,
      assets: r.assets.map((a) => ({ id: a.id, name: a.name, size: a.content.length, state: a.state, digest: this.withDigest ? `sha256:${sha(a.content)}` : null })),
    }));
  private find(asset: AssetInfo): StoredAsset {
    for (const r of this.data.values()) for (const a of r.assets) if (a.id === asset.id) return a;
    throw new Error(`HTTP 404: asset ${asset.id}`);
  }
  readText = (asset: AssetInfo): string => this.find(asset).content;
  createFeedRelease = (tag: string): void => this.change(`create ${tag}`, () => void this.data.set(tag, { draft: false, assets: [] }));
  download = (tag: string, name: string): string => {
    const found = this.data.get(tag)?.assets.find((a) => a.name === name);
    if (!found) throw new Error(`no asset ${tag}/${name}`);
    const path = join(work, name);
    writeFileSync(path, found.content);
    return path;
  };
  private add(tag: string, name: string, content: string): void {
    if (this.data.get(tag)?.assets.some((a) => a.name === name)) throw new Error(`HTTP 422: ${name} already exists`);
    this.change(`upload ${tag}/${name}`, () => this.put(tag, name, content));
  }
  upload = (tag: string, file: string): void => this.add(tag, basename(file), readFileSync(file, "utf8"));
  uploadText = (tag: string, name: string, text: string): void => this.add(tag, name, text);
  rename = (asset: AssetInfo, name: string): void => {
    const found = this.find(asset);
    const owner = [...this.data.values()].find((r) => r.assets.includes(found));
    if (owner?.assets.some((a) => a.name === name)) throw new Error(`HTTP 422: ${name} already exists`);
    this.change(`rename ${found.name} to ${name}`, () => {
      found.name = name;
    });
  };
  remove = (asset: AssetInfo): void => {
    const found = this.find(asset);
    const [tag, owner] = [...this.data].find(([, r]) => r.assets.includes(found)) ?? [];
    this.change(`remove ${tag}/${found.name}`, () => {
      if (owner) owner.assets = owner.assets.filter((a) => a !== found);
    });
  };
}

const packed = (tag: string): string => packVersionOfTag(tag) ?? "";
function entryOf(version: string, content: string, notes = `notes ${version}`): FeedEntry {
  const channel = parsePackVersion(version)?.channel ?? "release";
  return { PackageId: ID, Version: version, Type: "Full", FileName: `${ID}-${version}-${channel}-full.nupkg`, SHA1: "AA", SHA256: sha(content), Size: content.length, NotesMarkdown: notes, NotesHTML: "" };
}

/** What release-publish leaves behind for a tag: package, setup and the small feed file. */
function publish(github: FakeGitHub, tag: string, build = "first build"): void {
  const entry = entryOf(packed(tag), `${tag} ${build}`);
  const channel = parsePackVersion(entry.Version)?.channel ?? "release";
  github.put(tag, entry.FileName, `${tag} ${build}`);
  github.put(tag, `${ID}-Setup-${tag}.exe`, "setup");
  github.put(tag, feedFileName(channel), JSON.stringify({ Assets: [entry] }));
}

const N1 = "v2026.12.1.1.10-nightly";
const N2 = "v2026.12.2.1.10-nightly";
const B1 = "v2026.12.2.1.10-beta";
const R1 = "v2026.12.2";

let github: FakeGitHub;
let logs: string[];
const options = (tag: string) => ({ packageId: ID, tag, log: (l: string) => void logs.push(l), warn: (l: string) => void logs.push(`WARN ${l}`) });
const run = (tag: string): void => updateAllFeeds(github, options(tag));
beforeEach(() => {
  github = new FakeGitHub();
  logs = [];
});

describe("versions", () => {
  it("a tag means the package version the installer script packs", () => {
    expect([N1, B1, R1, "feed-nightly", "v1.2", "v2026.12.2.1.10"].map(packVersionOfTag)).toEqual(["2026.12.1-alpha.1.10", "2026.12.2-beta.1.10", "2026.12.2", null, null, null]);
  });

  it("sorts newest first, exactly like the program compares versions", () => {
    const sorted = ["2026.12.10-alpha.1.1", "2026.12.2", "2026.12.2-beta.9.1", "2026.12.2-alpha.10.2", "2026.12.2-alpha.9.99", "2026.11.99"];
    expect([...sorted].reverse().sort(comparePackVersions)).toEqual(sorted);
    for (let i = 1; i < sorted.length; i++) expect(compareSemVer(sorted[i - 1] ?? "", sorted[i] ?? "")).toBeGreaterThan(0);
  });

  it("a release belongs to every feed, a pre-release to its own", () => {
    const of = (v: string) => feedChannels.filter((c) => belongsTo(c, v));
    expect([of("2026.12.2"), of("2026.12.2-beta.1.1"), of("2026.12.2-alpha.1.1")]).toEqual([["nightly", "beta", "release"], ["beta"], ["nightly"]]);
  });
});

describe("the feed file", () => {
  it("lists a limited number, newest first, and only the newest entry carries its notes", () => {
    const entries = Array.from({ length: 14 }, (_, i) => entryOf(`2026.12.${i + 1}-alpha.1.1`, `p${i}`));
    const merged = mergeEntries(entries.slice(0, 7), entries.slice(7));
    expect(merged.map((e) => e.Version)).toEqual(Array.from({ length: FEED_LIMIT }, (_, i) => `2026.12.${14 - i}-alpha.1.1`));
    const notes = parseFeed(formatFeed(merged), "nightly", ID).entries.map((e) => e.NotesMarkdown);
    expect(notes[0]).toBe("notes 2026.12.14-alpha.1.1");
    expect(notes.slice(1).every((n) => n === "")).toBe(true);
  });

  it("leaves out what is not a complete full package of this product", () => {
    const good = entryOf("2026.12.1-alpha.1.1", "x");
    const bad = [{ ...good, Type: "Delta" }, { ...good, PackageId: "Other" }, { ...good, FileName: "../evil.nupkg" }, { ...good, SHA256: "AA" }, { ...good, Size: 0 }, { ...good, Version: "1.0.0-rc.1" }, null, 7, entryOf("2026.12.1-beta.1.1", "x")];
    expect(parseFeed(JSON.stringify({ Assets: [...bad, good] }), "nightly", ID)).toEqual({ entries: [good], damaged: false });
  });

  it.each(["", "<html>", "[]", "null", '{"Assets":{}}', '{"Assets":[{"Pack'])("calls %j damaged", (text) => {
    expect(parseFeed(text, "nightly", ID)).toEqual({ entries: [], damaged: true });
  });
});

describe("a run of the job", () => {
  it("the first run creates the three feeds; those without a version are empty, not missing", () => {
    publish(github, N1);
    run(N1);
    expect(feedChannels.map((c) => github.versions(c))).toEqual([["2026.12.1-alpha.1.10"], [], []]);
    expect(github.names("feed-nightly")).toEqual([`${ID}-2026.12.1-alpha.1.10-nightly-full.nupkg`, "releases.nightly.json"]);
  });

  it("uploads the package before the feed file that names it", () => {
    publish(github, N1);
    run(N1);
    const of = github.changes.filter((c) => c.includes("feed-nightly") || c.startsWith("rename"));
    expect(of.slice(0, 4)).toEqual(["create feed-nightly", `upload feed-nightly/${ID}-2026.12.1-alpha.1.10-nightly-full.nupkg`, "upload feed-nightly/next.releases.nightly.json", "rename next.releases.nightly.json to releases.nightly.json"]);
  });

  it("a full release goes into every feed, a nightly and a beta only into their own", () => {
    for (const tag of [N1, B1, R1, N2]) {
      publish(github, tag);
      run(tag);
    }
    expect(github.versions("nightly")).toEqual(["2026.12.2", "2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"]);
    expect(github.versions("beta")).toEqual(["2026.12.2", "2026.12.2-beta.1.10"]);
    expect(github.versions("release")).toEqual(["2026.12.2"]);
  });

  it("the same tag again changes nothing", () => {
    publish(github, N1);
    run(N1);
    const before = github.changes.length;
    run(N1);
    expect(github.changes).toHaveLength(before);
  });

  it("the same tag built again exchanges the package, and the feed never names the wrong one meanwhile", () => {
    publish(github, N1);
    publish(github, N2);
    run(N2);
    publish(github, N2, "second build");
    run(N2);
    expect(github.versions("nightly")).toEqual(["2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"]);
    const pack = github.data.get("feed-nightly")?.assets.find((a) => a.name.includes("2026.12.2"));
    expect(pack?.content).toContain("second build");
  });

  it("notices a package built again with the same size when GitHub states no checksum", () => {
    github.withDigest = false;
    publish(github, N1, "build A");
    run(N1);
    publish(github, N1, "build B");
    run(N1);
    expect(github.data.get("feed-nightly")?.assets.find((a) => a.name.endsWith(".nupkg"))?.content).toContain("build B");
  });

  it.each([["damaged", (g: FakeGitHub) => g.put("feed-nightly", "releases.nightly.json", '{"Assets":[{"Pa')], ["missing", (g: FakeGitHub) => g.take("feed-nightly", "releases.nightly.json")]])(
    "a %s old feed file is rebuilt from the published versions",
    (_name, harm) => {
      publish(github, N1);
      run(N1);
      harm(github);
      publish(github, N2);
      run(N2);
      expect(github.versions("nightly")).toEqual(["2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"]);
    },
  );

  it("keeps a version whose own release is gone, as long as its package is in the feed", () => {
    publish(github, N1);
    run(N1);
    github.data.delete(N1);
    publish(github, N2);
    run(N2);
    expect(github.versions("nightly")).toEqual(["2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"]);
    github.take("feed-nightly", `${ID}-2026.12.1-alpha.1.10-nightly-full.nupkg`);
    // The feed file now names a package someone removed by hand; the next run puts that right.
    github.ruleHolds = false;
    run(N2);
    expect(github.versions("nightly")).toEqual(["2026.12.2-alpha.1.10"]);
  });

  it("never touches a version release or a tag", () => {
    for (const tag of [N1, N2, B1, R1]) publish(github, tag);
    const before = JSON.stringify([N1, N2, B1, R1].map((t) => github.data.get(t)));
    for (const tag of [N1, N2, B1, R1]) run(tag);
    expect(JSON.stringify([N1, N2, B1, R1].map((t) => github.data.get(t)))).toBe(before);
    expect(github.changes.every((c) => c.includes("feed-") || c.startsWith("rename "))).toBe(true);
  });

  it("refuses a tag that is not published, is a draft, or has no readable feed file", () => {
    expect(() => run(N1)).toThrow("is not published");
    expect(() => run("feed-nightly")).toThrow("is not a version tag");
    publish(github, N1);
    const release = github.data.get(N1);
    if (release) release.draft = true;
    expect(() => run(N1)).toThrow("is not published");
    if (release) release.draft = false;
    github.take(N1, "releases.nightly.json");
    expect(() => run(N1)).toThrow("has no readable releases.nightly.json");
    expect(github.versions("nightly")).toBeNull();
  });

  it("an unreadable older release is passed over with a warning", () => {
    publish(github, N1);
    github.put(N1, "releases.nightly.json", "broken");
    publish(github, N2);
    run(N2);
    expect(github.versions("nightly")).toEqual(["2026.12.2-alpha.1.10"]);
    expect(logs.some((l) => l.startsWith("WARN") && l.includes(N1))).toBe(true);
  });

  it("refuses a package that is not the one its release names", () => {
    publish(github, N1);
    github.put(N1, `${ID}-2026.12.1-alpha.1.10-nightly-full.nupkg`, "something else");
    expect(() => run(N1)).toThrow("does not match its feed entry");
    expect(github.versions("nightly")).toBeNull();
  });
});

describe("a run that breaks off", () => {
  it("at any step leaves a feed that names only packages that are there, and the next run completes it", () => {
    const prepare = (): FakeGitHub => {
      const g = new FakeGitHub();
      for (const tag of [N1, B1]) {
        publish(g, tag);
        updateAllFeeds(g, options(tag));
      }
      publish(g, N2);
      publish(g, R1);
      // One version built again as well, the longest path through the job.
      publish(g, N1, "second build");
      return g;
    };
    const complete = prepare();
    const start = complete.changes.length;
    updateAllFeeds(complete, options(R1));
    const steps = complete.changes.length - start;
    expect(steps).toBeGreaterThan(15);

    for (let failAt = 1; failAt <= steps; failAt++) {
      const g = prepare();
      let count = 0;
      g.before = (change) => {
        // The runner dies here: this change and everything after it does not happen.
        if (++count >= failAt) throw new Error(`broken off at "${change}"`);
      };
      expect(() => updateAllFeeds(g, options(R1)), `step ${failAt}`).toThrow("broken off");
      g.before = () => undefined;
      updateAllFeeds(g, options(R1));
      for (const channel of feedChannels) expect(g.versions(channel), `${channel}, broken off at step ${failAt}`).toEqual(complete.versions(channel));
      expect(feedChannels.flatMap((c) => g.names(feedTag(c))).filter((n) => /^(next|previous)\./.test(n)), `left over after step ${failAt}`).toEqual([]);
    }
  });

  it("a package upload that stopped halfway is done again", () => {
    publish(github, N1);
    github.put("feed-nightly", `${ID}-2026.12.1-alpha.1.10-nightly-full.nupkg`, "v2026", "starter");
    run(N1);
    expect(github.versions("nightly")).toEqual(["2026.12.1-alpha.1.10"]);
  });

  it("one refused rename puts the old feed file back", () => {
    publish(github, N1);
    run(N1);
    publish(github, N2);
    github.before = (change) => {
      if (change === "rename next.releases.nightly.json to releases.nightly.json") throw new Error("HTTP 502");
    };
    expect(() => run(N2)).toThrow("HTTP 502");
    expect(github.versions("nightly")).toEqual(["2026.12.1-alpha.1.10"]);
  });

  it("one failing feed does not stop the others", () => {
    publish(github, R1);
    github.before = (change) => {
      if (change.startsWith("upload feed-nightly/")) throw new Error("HTTP 500");
    };
    expect(() => run(R1)).toThrow("feed-nightly: HTTP 500");
    expect([github.versions("beta"), github.versions("release")]).toEqual([["2026.12.2"], ["2026.12.2"]]);
  });
});

describe("runs at the same time", () => {
  it("a run whose feed was changed by another one starts over and keeps both versions", () => {
    publish(github, N1);
    run(N1);
    publish(github, N2);
    publish(github, R1);
    let other = false;
    github.before = (change) => {
      if (other || !change.startsWith("upload feed-nightly/")) return;
      other = true;
      updateFeed(github, "nightly", options(N2));
      // The other run worked from a state before this release was published.
      const file = github.data.get("feed-nightly")?.assets.find((a) => a.name === "releases.nightly.json");
      if (file) file.content = formatFeed(parseFeed(file.content, "nightly", ID).entries.filter((e) => e.Version !== "2026.12.2"));
    };
    // Both upload the same package: GitHub refuses the second one. "Re-run failed jobs" then finds everything there.
    expect(() => run(R1)).toThrow("already exists");
    run(R1);
    expect(github.versions("nightly")).toEqual(["2026.12.2", "2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"]);
  });

  it("starts over when only the feed file changed, and gives up when it never stops changing", () => {
    publish(github, N1);
    run(N1);
    publish(github, N2);
    const foreign = (): void => github.put("feed-nightly", "releases.nightly.json", formatFeed([entryOf("2026.12.1-alpha.1.10", `${N1} first build`)]));
    let times = 0;
    const releases = github.releases;
    github.releases = () => {
      // Every second listing inside an attempt is the check before the feed file is replaced.
      if (times > 0 && github.changes.some((c) => c.includes("2026.12.2-alpha"))) {
        times--;
        foreign();
      }
      return releases();
    };
    times = 1;
    run(N2);
    expect(github.versions("nightly")).toEqual(["2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"]);
    expect(logs.some((l) => l.includes("starting over"))).toBe(true);
    foreign();
    times = 100;
    expect(() => updateFeed(github, "nightly", options(N2))).toThrow("kept changing");
  });

  it("a run GitHub dropped from the waiting line is caught up by the next one, in either order", () => {
    for (const last of [N1, N2, B1, R1]) {
      const g = new FakeGitHub();
      for (const tag of [N1, N2, B1, R1]) publish(g, tag);
      updateAllFeeds(g, options(last));
      expect([g.versions("nightly"), g.versions("beta"), g.versions("release")], `last run ${last}`).toEqual([["2026.12.2", "2026.12.2-alpha.1.10", "2026.12.1-alpha.1.10"], ["2026.12.2", "2026.12.2-beta.1.10"], ["2026.12.2"]]);
    }
  });
});

describe("removing old packages (its own command, off in the workflow)", () => {
  const fill = (count: number): void => {
    for (let i = 1; i <= count; i++) {
      publish(github, `v2026.12.${i}.1.10-nightly`);
      run(`v2026.12.${i}.1.10-nightly`);
    }
  };

  it("an update run leaves packages alone that the feed no longer names", () => {
    fill(FEED_LIMIT + 2);
    expect(github.versions("nightly")).toHaveLength(FEED_LIMIT);
    expect(github.names("feed-nightly").filter((n) => n.endsWith(".nupkg"))).toHaveLength(FEED_LIMIT + 2);
  });

  it("removes exactly those from the feed release and nothing anywhere else", () => {
    fill(FEED_LIMIT + 2);
    expect(prunePackages(github, options(""))).toEqual([1, 2].map((i) => `feed-nightly/${ID}-2026.12.${i}-alpha.1.10-nightly-full.nupkg`));
    expect(github.names("feed-nightly").filter((n) => n.endsWith(".nupkg"))).toHaveLength(FEED_LIMIT);
    expect(github.names("v2026.12.1.1.10-nightly")).toHaveLength(3);
    expect(prunePackages(github, options(""))).toEqual([]);
  });

  it("removes nothing while the feed file is missing, damaged or empty", () => {
    fill(2);
    for (const text of ["broken", '{"Assets":[]}']) {
      github.put("feed-nightly", "releases.nightly.json", text);
      expect(prunePackages(github, options(""))).toEqual([]);
    }
    github.take("feed-nightly", "releases.nightly.json");
    expect(prunePackages(github, options(""))).toEqual([]);
  });
});

describe("the check through the public address", () => {
  const base = "https://example.invalid/releases/download";
  const requests: string[] = [];
  const fetcher = ((input: string, init?: RequestInit) => {
    const url = new URL(input);
    requests.push(`${init?.method ?? "GET"} ${url.pathname}`);
    const [tag = "", name = ""] = url.pathname.split("/").slice(-2);
    const found = github.data.get(tag)?.assets.find((a) => a.name === name);
    return Promise.resolve(found ? new Response(init?.method === "HEAD" ? null : found.content, { headers: { "content-length": String(found.content.length) } }) : new Response(null, { status: 404 }));
  }) as typeof fetch;
  const verify = (tag: string) => checkPublicFeeds(base, { packageId: ID, tag }, fetcher);

  it("is content after a run, and only asks for the size of a package, not for its content", async () => {
    publish(github, R1);
    run(R1);
    requests.length = 0;
    expect(await verify(R1)).toEqual([]);
    expect(requests.filter((r) => r.endsWith(".nupkg")).every((r) => r.startsWith("HEAD"))).toBe(true);
  });

  it("names a missing feed, a version that is not listed and a package of the wrong size", async () => {
    publish(github, N1);
    run(N1);
    expect((await verify(N2)).join()).toContain("2026.12.2-alpha.1.10 is not listed");
    github.put("feed-nightly", `${ID}-2026.12.1-alpha.1.10-nightly-full.nupkg`, "x");
    expect((await verify(N1)).join()).toContain("1 bytes, expected");
    github.data.delete("feed-beta");
    expect((await verify(N1)).join()).toContain("releases.beta.json: HTTP 404");
  });
});

describe("the GitHub side", () => {
  it("asks with the repository named, creates a pre-release that is never the latest, and never deletes a release or a tag", () => {
    const calls: string[][] = [];
    const pages = [[{ tag_name: "feed-nightly", draft: false, assets: [{ id: 7, name: "a", size: 1, state: "uploaded", digest: "sha256:00" }] }], [{ tag_name: N1, draft: true, assets: [{ id: 8, name: "b", size: 2, state: "starter" }] }]];
    const store = githubFeedStore("owner/name", work, (args) => {
      calls.push(args);
      return args.includes("--slurp") ? JSON.stringify(pages) : "";
    });
    expect(store.releases()).toEqual([
      { tag: "feed-nightly", draft: false, assets: [{ id: 7, name: "a", size: 1, state: "uploaded", digest: "sha256:00" }] },
      { tag: N1, draft: true, assets: [{ id: 8, name: "b", size: 2, state: "starter", digest: null }] },
    ]);
    const asset: AssetInfo = { id: 7, name: "a", size: 1, state: "uploaded", digest: null };
    store.createFeedRelease("feed-beta", "beta");
    store.download(N1, "b");
    store.upload("feed-beta", join(work, "b"));
    store.uploadText("feed-beta", "next.releases.beta.json", "{}");
    store.rename(asset, "c");
    store.remove(asset);
    store.readText(asset);
    for (const args of calls) expect(args.join(" ")).toContain("owner/name");
    const create = calls.find((a) => a[1] === "create") ?? [];
    expect(create).toEqual(expect.arrayContaining(["feed-beta", "--prerelease", "--latest=false"]));
    expect(calls.filter((a) => a.includes("DELETE"))).toEqual([["api", "-X", "DELETE", "repos/owner/name/releases/assets/7"]]);
    expect(calls.some((a) => a[0] === "release" && a[1] === "delete")).toBe(false);
  });
});
