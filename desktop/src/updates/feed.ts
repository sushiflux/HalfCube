// Where the update check looks: the fixed update feed of the followed channel on GitHub, or, for local tests across skipped
// versions, a folder or a loopback server named in HALFCUBE_UPDATE_FEED. Pure; the file system is injected.
//
// Every channel has one GitHub release that only serves the updater: feed-nightly, feed-beta and feed-release. It holds
// releases.<channel>.json and the full packages that file names (written by scripts/ci/update-feeds.ts after each published
// version). Plain file addresses, so there is no API limit, and the versions of other channels cannot push a feed out of sight.
import { isAbsolute, resolve } from "node:path";
import type { UpdateChannel } from "../../../app/src/updates/types.ts";

/** The public repository the releases live in. */
export const GITHUB_REPO_URL = "https://github.com/sushiflux/HalfCube";

export type FeedSource =
  /** The fixed feed of one channel: the folder address of its GitHub release. */
  | { kind: "channel-feed"; url: string }
  /** A local folder with Velopack's release files (the output of `vpk pack`); it can hold the files of several channels. */
  | { kind: "file"; path: string }
  /** A static file server on this PC, e.g. `npx serve` on the release folder. */
  | { kind: "http"; url: string };

export interface FeedChoice {
  /** The source for a channel. A local feed is the same for every channel: the channel decides which releases.<channel>.json is read. */
  sourceFor: (channel: UpdateChannel) => FeedSource;
  /** The local feed of HALFCUBE_UPDATE_FEED, when it is in use. */
  local?: FeedSource;
  /** Set when HALFCUBE_UPDATE_FEED was given but not accepted; GitHub is used then. The text is for the operator log. */
  ignored?: string;
}

export function channelFeed(channel: UpdateChannel): FeedSource {
  return { kind: "channel-feed", url: `${GITHUB_REPO_URL}/releases/download/feed-${channel}` };
}

/** One line for logs and error details, e.g. "update feed https://github.com/sushiflux/HalfCube/releases/download/feed-nightly". */
export function describeFeed(source: FeedSource): string {
  switch (source.kind) {
    case "channel-feed":
      return `update feed ${source.url}`;
    case "file":
      return `local folder ${source.path}`;
    case "http":
      return `local server ${source.url}`;
  }
}

const loopbackUrl = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/?$/;

const ignoring = (ignored: string): FeedChoice => ({ sourceFor: channelFeed, ignored });
const local = (source: FeedSource): FeedChoice => ({ sourceFor: () => source, local: source });

/**
 * Reads HALFCUBE_UPDATE_FEED. Accepted: an absolute path of an existing local folder, or `http://127.0.0.1:<port>/`.
 * Anything else (a remote address, a network share, a relative path, a missing folder) is ignored and GitHub stays.
 */
export function chooseFeed(raw: string | undefined, isDirectory: (path: string) => boolean): FeedChoice {
  if (raw === undefined || raw.trim() === "") return { sourceFor: channelFeed };
  const value = raw.trim();

  const loopback = loopbackUrl.exec(value);
  if (loopback) {
    const port = Number(loopback[1]);
    if (port < 1 || port > 65535) return ignoring(`the port ${port} is not between 1 and 65535`);
    return local({ kind: "http", url: `http://127.0.0.1:${port}/` });
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return ignoring("only http://127.0.0.1:<port>/ is accepted as an address");
  // Windows reads two leading separators in any mix ("\\", "//", "\/", "/\") as a UNC path, and "\??\" hands the rest to the
  // object manager unchanged ("\??\UNC\server\share"). Both are refused before isDirectory runs: a stat of such a path
  // already opens an SMB connection.
  if (/^[\\/]{2}/.test(value) || /^[\\/]\?\?[\\/]/.test(value) || /^[\\/]{2}/.test(resolve(value))) return ignoring("network paths are not accepted");
  if (!isAbsolute(value)) return ignoring("the path is not absolute");
  if (!isDirectory(value)) return ignoring("the folder does not exist");
  return local({ kind: "file", path: value });
}
