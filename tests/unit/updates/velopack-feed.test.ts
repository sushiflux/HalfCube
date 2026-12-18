// The real Velopack library (the native module the installed program loads) against local feeds: which version each channel is offered,
// and what it follows after a full release of another channel was installed. The installation is made up: a folder with the manifest an
// installed package carries. Nothing is installed or started. The feeds are built by the code of the release job (update-feeds-lib.ts).
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as VelopackModule from "velopack";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { updateChannels, type UpdateChannel } from "../../../app/src/updates/types.ts";
import type { FeedSource } from "../../../desktop/src/updates/feed.ts";
import type { VelopackAdapter } from "../../../desktop/src/updates/service.ts";
import { loadVelopackAdapter } from "../../../desktop/src/updates/velopack-adapter.ts";
import { belongsTo, feedFileName, formatFeed, mergeEntries, parsePackVersion, type FeedEntry } from "../../../scripts/ci/update-feeds-lib.ts";

const velopack = createRequire(import.meta.url)("velopack") as typeof VelopackModule;
const PACK_ID = "HalfCube";

let base: string;
let counter = 0;
let server: Server;
let origin = "";
const requests: string[] = [];
beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), "halfcube-velopack-"));
  // Answers like GitHub's download addresses: /download/<folder>/<file> redirects to another address that has the file.
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    requests.push(url.pathname);
    if (url.pathname.startsWith("/download/")) {
      response.writeHead(302, { location: url.pathname.replace("/download/", "/files/") }).end();
      return;
    }
    try {
      response.end(readFileSync(join(base, url.pathname.replace("/files/", ""))));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(base, { recursive: true, force: true });
});

const contentOf = (version: string): string => `package ${version}`;
function entry(version: string): FeedEntry {
  const channel = parsePackVersion(version)?.channel;
  if (!channel) throw new Error(`not a package version: ${version}`);
  const hash = (name: string) => createHash(name).update(contentOf(version)).digest("hex").toUpperCase();
  return { PackageId: PACK_ID, Version: version, Type: "Full", FileName: `${PACK_ID}-${version}-${channel}-full.nupkg`, SHA1: hash("sha1"), SHA256: hash("sha256"), Size: contentOf(version).length, NotesMarkdown: "", NotesHTML: "" };
}

/** A folder with the feed file of every channel (or of some) and the packages, made the way the release job makes them. */
function feedFolder(versions: string[], only: readonly UpdateChannel[] = updateChannels): { name: string; path: string } {
  const name = `feed-${counter++}`;
  const path = join(base, name);
  mkdirSync(path);
  const entries = versions.map(entry);
  for (const channel of only) writeFileSync(join(path, feedFileName(channel)), formatFeed(mergeEntries([], entries.filter((e) => belongsTo(channel, e.Version)))));
  for (const e of entries) writeFileSync(join(path, e.FileName), contentOf(e.Version));
  return { name, path };
}

interface Installed {
  adapter: VelopackAdapter;
  packages: string;
}

/** The adapter of the program on an installation of `version`, whose package was built for `packageChannel`. */
function installed(version: string, packageChannel: UpdateChannel, followed: UpdateChannel, feed: FeedSource): Installed {
  const root = join(base, `install-${counter++}`);
  const current = join(root, "current");
  const packages = join(root, "packages");
  mkdirSync(current, { recursive: true });
  mkdirSync(packages);
  writeFileSync(join(root, "Update.exe"), "");
  const manifest = join(current, "sq.version");
  writeFileSync(
    manifest,
    `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd"><metadata><id>${PACK_ID}</id><title>${PACK_ID}</title><description>x</description><authors>x</authors><version>${version}</version><channel>${packageChannel}</channel><mainExe>${PACK_ID}.exe</mainExe><os>win</os><rid>win-x64</rid></metadata></package>`,
  );
  const loaded = loadVelopackAdapter({
    feed,
    channel: followed,
    requireVelopack: () => velopack,
    locator: { RootAppDir: root, UpdateExePath: join(root, "Update.exe"), PackagesDir: packages, ManifestPath: manifest, CurrentBinaryDir: current, IsPortable: false },
  });
  if (!loaded.ok) throw new Error(loaded.detail);
  return { adapter: loaded.adapter, packages };
}

const folderFeed = (versions: string[], only?: readonly UpdateChannel[]): FeedSource => ({ kind: "file", path: feedFolder(versions, only).path });
const offered = async (app: Installed): Promise<string | null> => (await app.adapter.check())?.version ?? null;

describe("which version a channel is offered (real Velopack library)", () => {
  const all = ["2026.12.3-alpha.1.10", "2026.12.4-beta.1.20", "2026.12.5", "2026.12.2"];

  it("a newer full release reaches Nightly, Beta and Release users", async () => {
    for (const [channel, version] of [["nightly", "2026.12.1-alpha.1.1"], ["beta", "2026.12.1-beta.1.1"], ["release", "2026.12.1"]] as const) {
      expect(await offered(installed(version, channel, channel, folderFeed(all))), `${channel}`).toBe("2026.12.5");
    }
  });

  it("a newer pre-release reaches only its own channel", async () => {
    const versions = ["2026.12.2", "2026.12.6-alpha.1.10", "2026.12.7-beta.1.20"];
    const feed = folderFeed(versions);
    expect(await offered(installed("2026.12.2", "release", "nightly", feed))).toBe("2026.12.6-alpha.1.10");
    expect(await offered(installed("2026.12.2", "release", "beta", feed))).toBe("2026.12.7-beta.1.20");
    expect(await offered(installed("2026.12.2", "release", "release", feed))).toBeNull();
  });

  it("of one commit the release is above the beta and the beta above the nightly", async () => {
    const feed = folderFeed(["2026.12.5", "2026.12.5-alpha.9.99", "2026.12.5-beta.9.99"]);
    expect(await offered(installed("2026.12.5-alpha.9.99", "nightly", "nightly", feed))).toBe("2026.12.5");
    expect(await offered(installed("2026.12.5-beta.9.99", "beta", "beta", feed))).toBe("2026.12.5");
    expect(await offered(installed("2026.12.5", "release", "nightly", feed))).toBeNull();
  });

  it("after a full release was installed, a Nightly user still gets the next nightly", async () => {
    // The installed package now says "release"; the program passes the followed channel, so the next nightly is found.
    const feed = folderFeed(["2026.12.5", "2026.12.6-alpha.1.10"]);
    expect(await offered(installed("2026.12.5", "release", "nightly", feed))).toBe("2026.12.6-alpha.1.10");
  });

  it("never offers an older version after a change to a calmer channel", async () => {
    const feed = folderFeed(["2026.12.2", "2026.12.6-alpha.1.10"]);
    const app = installed("2026.12.6-alpha.1.10", "nightly", "release", feed);
    expect(await offered(app)).toBeNull();
  });

  it("an empty feed means up to date, a missing one is an error with its cause", async () => {
    expect(await offered(installed("2026.12.1", "release", "beta", folderFeed([])))).toBeNull();
    const { name } = feedFolder(["2026.12.5"], ["release"]);
    await expect(installed("2026.12.1", "release", "beta", { kind: "http", url: `${origin}/download/${name}` }).adapter.check()).rejects.toThrow(/404/);
  });
});

describe("downloading over http with redirects (real Velopack library)", () => {
  it("reads only the file of the channel, downloads the full package and has it waiting", async () => {
    const { name } = feedFolder(["2026.12.1-alpha.1.1", "2026.12.5"]);
    requests.length = 0;
    const app = installed("2026.12.1-alpha.1.1", "nightly", "nightly", { kind: "http", url: `${origin}/download/${name}` });
    const found = await app.adapter.check();
    expect(found?.version).toBe("2026.12.5");
    expect(new Set(requests)).toEqual(new Set([`/download/${name}/releases.nightly.json`, `/files/${name}/releases.nightly.json`]));
    if (!found) throw new Error("no update");
    const percents: number[] = [];
    await app.adapter.download(found, (p) => percents.push(p));
    expect(requests).toContain(`/files/${name}/HalfCube-2026.12.5-release-full.nupkg`);
    expect(readdirSync(app.packages)).toContain("HalfCube-2026.12.5-release-full.nupkg");
    expect(readFileSync(join(app.packages, "HalfCube-2026.12.5-release-full.nupkg"), "utf8")).toBe(contentOf("2026.12.5"));
  });

  it("refuses an entry that names another place, another product or no checksum, and writes nothing", async () => {
    const good = entry("2026.12.5");
    const bad: Partial<FeedEntry>[] = [{ FileName: "../../planted.nupkg" }, { FileName: "..\\planted.nupkg" }, { FileName: "C:/planted.nupkg" }, { FileName: "planted.exe" }, { PackageId: "Other" }, { SHA256: "" }];
    for (const change of bad) {
      const { name, path } = feedFolder(["2026.12.5"]);
      writeFileSync(join(path, feedFileName("release")), formatFeed([{ ...good, ...change }]));
      const app = installed("2026.12.1", "release", "release", { kind: "http", url: `${origin}/download/${name}` });
      // oxlint-disable-next-line no-await-in-loop -- one feed after the other
      await expect(app.adapter.check()).rejects.toThrow(/update feed.*refused/i);
    }
    expect(readdirSync(base).filter((n) => n.startsWith("planted"))).toEqual([]);
  });

  it("refuses a package that is not the one the feed names", async () => {
    const { name, path } = feedFolder(["2026.12.5"]);
    const app = installed("2026.12.1", "release", "release", { kind: "http", url: `${origin}/download/${name}` });
    const found = await app.adapter.check();
    writeFileSync(join(path, "HalfCube-2026.12.5-release-full.nupkg"), "package 2026.12.X");
    if (!found) throw new Error("no update");
    await expect(app.adapter.download(found, () => undefined)).rejects.toThrow(/checksum|size/i);
  });
});
