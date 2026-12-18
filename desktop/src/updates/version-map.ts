// Velopack accepts only three-part SemVer2 versions, so the installer script (scripts/build-installer.ps1, Get-PackVersion)
// packs the five-segment id like this:
//   release  2026.11.12                    (id v2026.11.12.13.557)
//   beta     2026.11.12-beta.13.557
//   nightly  2026.11.12-alpha.13.557
// This module maps a package version from the feed back to the id the program shows. Pure, no Electron, no Velopack.
import type { UpdateChannel } from "../../../app/src/updates/types.ts";

export interface MappedVersion {
  /** The channel the version belongs to: "alpha" is nightly, "beta" is beta, no label is a release. */
  channel: UpdateChannel;
  /** "v2026.11.12.13.557", or "v2026.11.12" when the last two segments are unknown (a release without stamped notes). */
  id: string;
  /** True when all five segments are known. */
  complete: boolean;
}

const packVersion = /^v?(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta)\.(\d+)\.(\d+))?$/i;
const stampedHeading = /^##\s+v(\d+)\.(\d+)\.(\d+)\.(\d+)\.(\d+)(?![\d.])/m;

/**
 * The first stamped "## v..." heading of the release notes, as "v2026.11.12.13.557"; null when there is none or when its
 * first three segments do not belong to this release (a stale or foreign note must never rename a version).
 */
export function stampedIdFromNotes(notes: string, year: string, month: string, commit: string): string | null {
  const match = stampedHeading.exec(notes);
  if (!match) return null;
  if (Number(match[1]) !== Number(year) || Number(match[2]) !== Number(month) || Number(match[3]) !== Number(commit)) return null;
  return `v${Number(match[1])}.${Number(match[2])}.${Number(match[3])}.${Number(match[4])}.${Number(match[5])}`;
}

/** What a channel receives: its own versions and every full release. */
export function channelReceives(followed: UpdateChannel, offered: UpdateChannel): boolean {
  return offered === followed || offered === "release";
}

/** The channel a package version was built for; null when it is not one of the shapes above. */
export function channelOfPackVersion(version: string): UpdateChannel | null {
  const match = packVersion.exec(version.trim());
  if (!match) return null;
  return match[4] === undefined ? "release" : match[4].toLowerCase() === "alpha" ? "nightly" : "beta";
}

/**
 * Maps a package version of the feed back to the five-segment id and its channel; null when it is not one of the shapes above or
 * belongs to a channel that `followed` does not receive.
 */
export function mapPackVersion(version: string, followed: UpdateChannel, notesMarkdown: string): MappedVersion | null {
  const match = packVersion.exec(version.trim());
  const channel = channelOfPackVersion(version);
  if (!match || channel === null || !channelReceives(followed, channel)) return null;
  const [, year, month, commit, , prompts, lines] = match;
  if (year === undefined || month === undefined || commit === undefined) return null;
  const core = `v${Number(year)}.${Number(month)}.${Number(commit)}`;

  if (channel === "release") {
    // The last two segments are not part of a release's SemVer, take them from the release notes if they say so.
    const stamped = stampedIdFromNotes(notesMarkdown, year, month, commit);
    return stamped ? { channel, id: stamped, complete: true } : { channel, id: core, complete: false };
  }
  if (prompts === undefined || lines === undefined) return null;
  return { channel, id: `${core}.${Number(prompts)}.${Number(lines)}`, complete: true };
}
