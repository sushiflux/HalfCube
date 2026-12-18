// The fixed update feeds: one GitHub release per channel (feed-nightly, feed-beta, feed-release) that holds releases.<channel>.json and
// the full packages it names. The installed program reads exactly that file of its channel (desktop/src/updates/feed.ts).
//
// A feed lists the newest versions of its channel and every full release, newest first. It is merged from two places: the feed file that
// is there, and the published version releases (each carries its own small releases.<channel>.json). So a run repairs what an earlier
// run could not do (failed, cancelled while waiting, feed file damaged), and the order of the runs does not matter.
//
// Rules that keep a feed usable at every moment:
// - Packages first, feed file last: the file never names a package that is not completely there.
// - The new feed file is uploaded under another name and takes its place by renaming, so a failed upload leaves the old one.
// - Nothing here deletes a version release or a tag. In a feed release only a package whose upload broke off or whose version was built
//   again is replaced. Packages the feed no longer names stay, unless prunePackages is called (its own command, its own switch).
//
// Node only, no dependencies, so the job that has the write token installs nothing. The GitHub side is behind FeedStore
// (update-feeds-store.ts); the tests use one in memory.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

export const feedChannels = ["nightly", "beta", "release"] as const;
export type FeedChannel = (typeof feedChannels)[number];

/** How many versions a feed file lists. Only the newest is ever installed; the others are there if it has to be withdrawn. */
export const FEED_LIMIT = 10;
/** How often a run starts over when the feed changed under it. */
const MAX_ATTEMPTS = 3;

export class FeedError extends Error {}

/** One package of a feed file, with the field names Velopack writes and reads. */
export interface FeedEntry {
  PackageId: string;
  Version: string;
  Type: "Full";
  FileName: string;
  SHA1: string;
  SHA256: string;
  Size: number;
  NotesMarkdown: string;
  NotesHTML: string;
}

export interface AssetInfo {
  id: number;
  name: string;
  size: number;
  /** "uploaded" when the file is complete. */
  state: string;
  /** "sha256:<hex>", or null when GitHub states none. */
  digest: string | null;
}

export interface ReleaseInfo {
  tag: string;
  draft: boolean;
  assets: AssetInfo[];
}

export interface FeedStore {
  /** Every release of the repository with its files, read fresh on each call. */
  releases(): ReleaseInfo[];
  readText(asset: AssetInfo): string;
  /** Creates the empty pre-release of a feed (and its tag). */
  createFeedRelease(tag: string, channel: FeedChannel): void;
  /** Downloads a file of a release and returns the path of the copy. */
  download(tag: string, name: string): string;
  upload(tag: string, file: string): void;
  uploadText(tag: string, name: string, text: string): void;
  rename(asset: AssetInfo, name: string): void;
  remove(asset: AssetInfo): void;
}

export const feedTag = (channel: FeedChannel): string => `feed-${channel}`;
export const feedFileName = (channel: FeedChannel): string => `releases.${channel}.json`;
const nextName = (channel: FeedChannel): string => `next.${feedFileName(channel)}`;
const previousName = (channel: FeedChannel): string => `previous.${feedFileName(channel)}`;

// ---------------------------------------------------------------- versions

interface PackVersion {
  channel: FeedChannel;
  /** Year, month, commit, rank (alpha 0, beta 1, release 2), prompts, lines: compared from left to right. */
  order: number[];
}

/** The shapes Get-PackVersion in scripts/build-installer.ps1 makes; null for anything else. */
export function parsePackVersion(version: string): PackVersion | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta)\.(\d+)\.(\d+))?$/.exec(version);
  if (!m) return null;
  const channel = m[4] === undefined ? "release" : m[4] === "alpha" ? "nightly" : "beta";
  return { channel, order: [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 2 : m[4] === "alpha" ? 0 : 1, Number(m[5] ?? 0), Number(m[6] ?? 0)] };
}

/** The package version a version tag means; null when the tag is not one of a published version (a feed tag, an old form). */
export function packVersionOfTag(tag: string): string | null {
  const pre = /^v(\d+\.\d+\.\d+)\.(\d+)\.(\d+)-(nightly|beta)$/.exec(tag);
  if (pre) return `${pre[1]}-${pre[4] === "nightly" ? "alpha" : "beta"}.${pre[2]}.${pre[3]}`;
  return /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1] ?? null;
}

/** Newest first, in the precedence Velopack uses (SemVer 2): of one commit the release is above the beta and the beta above the nightly. */
export function comparePackVersions(a: string, b: string): number {
  const x = parsePackVersion(a)?.order ?? [];
  const y = parsePackVersion(b)?.order ?? [];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (y[i] ?? -1) - (x[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** A full release reaches every channel, a pre-release only its own. */
export const belongsTo = (channel: FeedChannel, version: string): boolean => {
  const own = parsePackVersion(version)?.channel;
  return own === channel || own === "release";
};

// ---------------------------------------------------------------- feed files

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function parseEntry(raw: unknown, packageId: string): FeedEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const a = raw as Record<string, unknown>;
  const version = text(a.Version);
  const parsed = parsePackVersion(version);
  if (!parsed || a.Type !== "Full" || a.PackageId !== packageId) return null;
  if (a.FileName !== `${packageId}-${version}-${parsed.channel}-full.nupkg`) return null;
  if (!/^[0-9a-f]{64}$/i.test(text(a.SHA256)) || !Number.isSafeInteger(a.Size) || (a.Size as number) <= 0) return null;
  return {
    PackageId: packageId,
    Version: version,
    Type: "Full",
    FileName: a.FileName,
    SHA1: text(a.SHA1),
    SHA256: text(a.SHA256),
    Size: a.Size as number,
    NotesMarkdown: text(a.NotesMarkdown),
    NotesHTML: "",
  };
}

/**
 * The full packages of a feed file that belong to the channel. `damaged` says the file is not a feed at all (then there are no entries);
 * single entries that are not ours or not complete are left out. Deltas of older builds are left out too.
 */
export function parseFeed(json: string, channel: FeedChannel, packageId: string): { entries: FeedEntry[]; damaged: boolean } {
  let raw: unknown;
  try {
    raw = JSON.parse(json.replace(/^\uFEFF/, ""));
  } catch {
    return { entries: [], damaged: true };
  }
  const assets = (raw as { Assets?: unknown } | null)?.Assets;
  if (!Array.isArray(assets)) return { entries: [], damaged: true };
  const entries = assets.map((a) => parseEntry(a, packageId)).filter((e): e is FeedEntry => e !== null && belongsTo(channel, e.Version));
  return { entries, damaged: false };
}

/** Newest first, every version once, at most `limit`. For a version in both lists the published one wins (its tag was built again). */
export function mergeEntries(current: readonly FeedEntry[], published: readonly FeedEntry[], limit = FEED_LIMIT): FeedEntry[] {
  const byVersion = new Map<string, FeedEntry>();
  for (const entry of [...current, ...published]) byVersion.set(entry.Version, entry);
  return [...byVersion.values()].sort((a, b) => comparePackVersions(a.Version, b.Version)).slice(0, limit);
}

/**
 * The text of a feed file. Every client reads it on every check, so only the newest entry, the one an update goes to, carries its
 * release notes (up to 200 KB each).
 */
export function formatFeed(entries: readonly FeedEntry[]): string {
  return JSON.stringify({ Assets: entries.map((e, i) => (i === 0 ? e : { ...e, NotesMarkdown: "" })) });
}

// ---------------------------------------------------------------- one feed

export interface UpdateOptions {
  packageId: string;
  /** The tag whose publication started the run: its release must be readable, otherwise the run fails instead of passing over it. */
  tag: string;
  log: (line: string) => void;
  warn: (line: string) => void;
  limit?: number;
}

/** The file is completely there and is the one the entry describes. */
function matches(asset: AssetInfo, entry: FeedEntry): boolean {
  return asset.state === "uploaded" && asset.size === entry.Size && (asset.digest === null || asset.digest.toLowerCase() === `sha256:${entry.SHA256.toLowerCase()}`);
}

interface FeedState {
  release: ReleaseInfo;
  /** The feed file in use, or null. */
  file: AssetInfo | null;
  text: string | null;
  entries: FeedEntry[];
}

const assetNamed = (release: ReleaseInfo, name: string): AssetInfo | undefined => release.assets.find((a) => a.name === name);

function readState(store: FeedStore, channel: FeedChannel, releases: ReleaseInfo[], options: UpdateOptions): FeedState | null {
  const release = releases.find((r) => r.tag === feedTag(channel));
  if (!release) return null;
  const file = assetNamed(release, feedFileName(channel)) ?? null;
  // Without the file itself, what an interrupted replacement left behind: the old file, or the complete new one.
  for (const candidate of [file, assetNamed(release, previousName(channel)), assetNamed(release, nextName(channel))]) {
    if (!candidate || candidate.state !== "uploaded") continue;
    const content = store.readText(candidate);
    const parsed = parseFeed(content, channel, options.packageId);
    if (parsed.damaged) {
      options.warn(`${feedTag(channel)}: ${candidate.name} is damaged and is rebuilt from the published versions.`);
      continue;
    }
    return { release, file, text: candidate === file ? content : null, entries: parsed.entries };
  }
  return { release, file, text: null, entries: [] };
}

/** The entries of the newest published versions of the channel, with the tag their packages can be copied from. */
function readPublished(store: FeedStore, channel: FeedChannel, releases: ReleaseInfo[], options: UpdateOptions): Map<string, { tag: string; entry: FeedEntry }> {
  const versions = releases
    .map((release) => ({ release, version: packVersionOfTag(release.tag) }))
    .filter((v): v is { release: ReleaseInfo; version: string } => v.version !== null && !v.release.draft && belongsTo(channel, v.version))
    .sort((a, b) => comparePackVersions(a.version, b.version))
    .slice(0, options.limit ?? FEED_LIMIT);
  const found = new Map<string, { tag: string; entry: FeedEntry }>();
  for (const { release, version } of versions) {
    const own = parsePackVersion(version)?.channel ?? channel;
    const file = assetNamed(release, feedFileName(own));
    const entry = file ? parseFeed(store.readText(file), own, options.packageId).entries.find((e) => e.Version === version) : undefined;
    if (entry) found.set(version, { tag: release.tag, entry });
    else if (release.tag === options.tag) throw new FeedError(`The release ${release.tag} has no readable ${feedFileName(own)} with its full package.`);
    else options.warn(`${feedTag(channel)}: ${release.tag} has no readable ${feedFileName(own)} and is left out.`);
  }
  return found;
}

function verifyFile(path: string, entry: FeedEntry): void {
  const size = statSync(path).size;
  const sha256 = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (size !== entry.Size || sha256 !== entry.SHA256.toLowerCase()) {
    throw new FeedError(`${entry.FileName} does not match its feed entry: ${size} bytes, SHA256 ${sha256}; expected ${entry.Size} bytes, ${entry.SHA256.toLowerCase()}.`);
  }
}

/** Puts the new feed file in place of the old one; a failure at any step leaves a feed file to read. */
function replaceFeedFile(store: FeedStore, channel: FeedChannel, content: string): void {
  const tag = feedTag(channel);
  const find = (name: string): AssetInfo | undefined => {
    const release = store.releases().find((r) => r.tag === tag);
    return release && assetNamed(release, name);
  };
  const leftOver = find(nextName(channel));
  if (leftOver) store.remove(leftOver);
  store.uploadText(tag, nextName(channel), content);
  const next = find(nextName(channel));
  if (!next || next.state !== "uploaded" || next.size !== Buffer.byteLength(content)) throw new FeedError(`${tag}: the new feed file did not arrive completely; the old one stays.`);

  const old = find(feedFileName(channel));
  if (old) {
    // An older backup is only removed while the file itself is there.
    const backup = find(previousName(channel));
    if (backup) store.remove(backup);
    store.rename(old, previousName(channel));
  }
  try {
    store.rename(next, feedFileName(channel));
  } catch (error) {
    if (old) store.rename(old, feedFileName(channel));
    throw error;
  }
  const backup = find(previousName(channel));
  if (backup) store.remove(backup);
}

/** Brings the feed of one channel up to date. Returns the versions it lists afterwards, newest first. */
export function updateFeed(store: FeedStore, channel: FeedChannel, options: UpdateOptions): string[] {
  const tag = feedTag(channel);
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let releases = store.releases();
    if (!releases.some((r) => r.tag === tag)) {
      store.createFeedRelease(tag, channel);
      options.log(`${tag}: created.`);
      releases = store.releases();
    }
    const state = readState(store, channel, releases, options);
    if (!state) throw new FeedError(`The release ${tag} does not exist and could not be created.`);
    const published = readPublished(store, channel, releases, options);
    const wanted = mergeEntries(state.entries, [...published.values()].map((p) => p.entry), options.limit);

    const there = (entry: FeedEntry): boolean => {
      const found = assetNamed(state.release, entry.FileName);
      if (found === undefined || !matches(found, entry)) return false;
      // Without a checksum from GitHub only the feed in use vouches for the content.
      return found.digest !== null || state.entries.some((c) => c.FileName === entry.FileName && c.SHA256.toLowerCase() === entry.SHA256.toLowerCase());
    };
    const copies = wanted.filter((e) => !there(e) && published.has(e.Version));
    const usable = wanted.filter((e) => there(e) || published.has(e.Version));
    for (const gone of wanted.filter((e) => !usable.includes(e))) options.warn(`${tag}: the package of ${gone.Version} is gone and no release has it; it is left out.`);

    // A version that was built again has another package under the same name. The feed in use must not name it while it is exchanged.
    const exchanged = copies.filter((e) => assetNamed(state.release, e.FileName) !== undefined);
    if (state.text !== null && exchanged.some((e) => state.entries.some((c) => c.FileName === e.FileName))) {
      replaceFeedFile(store, channel, formatFeed(state.entries.filter((c) => !exchanged.some((e) => e.FileName === c.FileName))));
      for (const entry of exchanged) {
        const old = assetNamed(state.release, entry.FileName);
        if (old) store.remove(old);
      }
      options.log(`${tag}: ${exchanged.map((e) => e.Version).join(", ")} was built again, its package is exchanged.`);
      continue;
    }
    for (const entry of copies) {
      const source = published.get(entry.Version);
      if (!source) continue;
      const broken = assetNamed(state.release, entry.FileName);
      if (broken) store.remove(broken);
      const file = store.download(source.tag, entry.FileName);
      verifyFile(file, entry);
      store.upload(tag, file);
      options.log(`${tag}: ${entry.FileName} copied from ${source.tag}.`);
    }

    // Read again: every package must be there, and the feed file must still be the one this run started from.
    const now = store.releases().find((r) => r.tag === tag);
    if (!now) throw new FeedError(`The release ${tag} disappeared during the run.`);
    for (const entry of usable) {
      const found = assetNamed(now, entry.FileName);
      if (!found || !matches(found, entry)) throw new FeedError(`${tag}: ${entry.FileName} is not completely there; the feed file stays as it was.`);
    }
    if ((assetNamed(now, feedFileName(channel))?.id ?? null) !== (state.file?.id ?? null)) {
      options.log(`${tag}: changed meanwhile, starting over.`);
      continue;
    }
    const content = formatFeed(usable);
    if (state.text === content) {
      // What a run that broke off after the exchange of the feed file left behind.
      for (const name of [nextName(channel), previousName(channel)]) {
        const leftOver = assetNamed(now, name);
        if (leftOver) store.remove(leftOver);
      }
      options.log(`${tag}: already up to date.`);
    } else {
      replaceFeedFile(store, channel, content);
      options.log(`${tag}: now lists ${usable.map((e) => e.Version).join(", ") || "no version yet"}.`);
    }
    return usable.map((e) => e.Version);
  }
  throw new FeedError(`${tag}: the feed kept changing during ${MAX_ATTEMPTS} attempts.`);
}

/**
 * Every feed, also those the tag does not belong to: a missing one is created (with no version yet), so a program that follows its channel
 * reads "nothing newer" instead of an error, and a feed an earlier run left behind is caught up. One failing feed does not stop the others.
 */
export function updateAllFeeds(store: FeedStore, options: UpdateOptions): void {
  const version = packVersionOfTag(options.tag);
  if (version === null) throw new FeedError(`The tag ${options.tag} is not a version tag.`);
  const published = store.releases().find((r) => r.tag === options.tag);
  if (!published || published.draft) throw new FeedError(`The release ${options.tag} is not published.`);
  const problems: string[] = [];
  for (const channel of feedChannels) {
    try {
      updateFeed(store, channel, options);
    } catch (error) {
      problems.push(`${feedTag(channel)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (problems.length > 0) throw new FeedError(problems.join("\n"));
}

/**
 * Removes the packages from the feed releases that their feed file no longer names. Never called by updateAllFeeds. A feed whose file is
 * missing or damaged is left alone. Version releases and tags are never touched.
 */
export function prunePackages(store: FeedStore, options: Omit<UpdateOptions, "tag">): string[] {
  const removed: string[] = [];
  const releases = store.releases();
  for (const channel of feedChannels) {
    const release = releases.find((r) => r.tag === feedTag(channel));
    const file = release && assetNamed(release, feedFileName(channel));
    if (!release || !file) continue;
    const parsed = parseFeed(store.readText(file), channel, options.packageId);
    if (parsed.damaged || parsed.entries.length === 0) {
      options.warn(`${feedTag(channel)}: no readable version in the feed file, nothing is removed.`);
      continue;
    }
    const named = new Set(parsed.entries.map((e) => e.FileName));
    for (const a of release.assets) {
      if (!a.name.endsWith(".nupkg") || named.has(a.name)) continue;
      store.remove(a);
      removed.push(`${feedTag(channel)}/${a.name}`);
      options.log(`${feedTag(channel)}: ${a.name} removed.`);
    }
  }
  return removed;
}

// ---------------------------------------------------------------- check from outside

/**
 * Reads the feeds the way the installed program does (public address, no token) and checks that each newest package can be fetched with the
 * stated size, and that the tag's version is listed unless the feed already has enough newer ones. Returns the problems, empty when all is well.
 */
export async function checkPublicFeeds(base: string, options: { packageId: string; tag: string; limit?: number }, fetcher: typeof fetch = fetch): Promise<string[]> {
  const version = packVersionOfTag(options.tag) ?? "";
  const problems: string[] = [];
  for (const channel of feedChannels) {
    const url = `${base}/${feedTag(channel)}/${feedFileName(channel)}`;
    try {
      const answer = await fetcher(`${url}?localVersion=0.0.0&id=${options.packageId}`);
      if (!answer.ok) {
        problems.push(`${url}: HTTP ${answer.status}`);
        continue;
      }
      const { entries, damaged } = parseFeed(await answer.text(), channel, options.packageId);
      if (damaged) problems.push(`${url}: not a feed file`);
      const older = entries.length >= (options.limit ?? FEED_LIMIT) && entries.every((e) => comparePackVersions(e.Version, version) < 0);
      if (belongsTo(channel, version) && !older && !entries.some((e) => e.Version === version)) problems.push(`${url}: ${version} is not listed`);
      const newest = entries[0];
      if (!newest) continue;
      const pack = await fetcher(`${base}/${feedTag(channel)}/${newest.FileName}`, { method: "HEAD" });
      const size = Number(pack.headers.get("content-length"));
      if (!pack.ok || size !== newest.Size) problems.push(`${feedTag(channel)}/${newest.FileName}: HTTP ${pack.status}, ${size} bytes, expected ${newest.Size}`);
    } catch (error) {
      problems.push(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return problems;
}
