// "The channel comes with the installer": a program installed from a Nightly or Beta setup checks for updates on that
// channel without the user choosing anything. The chain, from the build to the check:
//   scripts/build-installer.ps1  one $Channel -> HALFCUBE_CHANNEL (baked into the bundles), vpk pack --channel (the package's channel,
//                                which Velopack uses by default), payload.json of our setup
//   desktop/src/main.ts          the baked channel -> UpdateService and the feed (GitHub pre-releases for nightly and beta)
//   velopack-adapter.ts          UpdateManager without an explicit channel -> Velopack reads releases.<package channel>.json
// These tests pin every link that is code of ours; Velopack's own default (the channel of the installed package) is its documented
// behaviour (node_modules/velopack/lib/types.d.ts, UpdateOptions.ExplicitChannel) and is not run here, since it needs an installed copy.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as VelopackModule from "velopack";
import { describe, expect, it } from "vitest";
import { githubFeed } from "../../../desktop/src/updates/feed.ts";
import { loadVelopackAdapter } from "../../../desktop/src/updates/velopack-adapter.ts";
import { channels, type Channel } from "../../../app/src/version.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const script = readFileSync(join(root, "scripts", "build-installer.ps1"), "utf8");

/** A stand-in for the velopack package that records how the program builds its UpdateManager. */
function fakeVelopack() {
  const calls: { source: unknown; extra: unknown[] }[] = [];
  class GithubSource {
    repoUrl: string;
    accessToken: string | undefined;
    prerelease: boolean;
    constructor(repoUrl: string, accessToken: string | undefined, prerelease: boolean) {
      this.repoUrl = repoUrl;
      this.accessToken = accessToken;
      this.prerelease = prerelease;
    }
  }
  class UpdateManager {
    constructor(source: unknown, ...extra: unknown[]) {
      calls.push({ source, extra });
    }
    isPortable() {
      return false;
    }
  }
  const module = { GithubSource, UpdateManager, FileSource: class {}, HttpSource: class {} } as unknown as typeof VelopackModule;
  return { module, calls };
}

describe("the update check starts on the channel the installer was built for", () => {
  const shipped: Channel[] = channels.filter((c) => c !== "dev");

  it.each(shipped)("%s: the manager gets only the source, so Velopack takes the channel of the installed package", (channel) => {
    const { module, calls } = fakeVelopack();
    const loaded = loadVelopackAdapter({ feed: githubFeed(channel), requireVelopack: () => module });
    expect(loaded.ok).toBe(true);
    expect(calls).toHaveLength(1);
    // A second argument (UpdateOptions with ExplicitChannel) would override the channel of the package; there is none until the
    // user can choose a channel in the settings.
    expect(calls[0]?.extra).toEqual([]);
  });

  it("asks GitHub for pre-releases exactly on the two pre-release channels", () => {
    const seen = new Map<Channel, boolean | undefined>();
    for (const channel of shipped) {
      const { module, calls } = fakeVelopack();
      loadVelopackAdapter({ feed: githubFeed(channel), requireVelopack: () => module });
      const source = calls[0]?.source as { prerelease: boolean } | undefined;
      seen.set(channel, source?.prerelease);
    }
    expect(Object.fromEntries(seen)).toEqual({ nightly: true, beta: true, release: false });
  });
});

describe("scripts/build-installer.ps1 uses one channel for everything the installed program reads", () => {
  it("bakes it into the bundles, the Velopack package and the setup payload", () => {
    expect(script).toContain("$env:HALFCUBE_CHANNEL = $Channel");
    expect(script).toContain("'--channel', $Channel");
    expect(script).toMatch(/channel\s*=\s*\$Channel/);
  });

  it("reads the channel back from the finished package and stops when it is not the requested one", () => {
    expect(script).toContain("<channel>");
    expect(script).toContain("hat den Kanal");
  });
});
