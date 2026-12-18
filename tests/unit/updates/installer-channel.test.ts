// "The channel comes with the installer": a program installed from a Nightly or Beta setup follows that channel without the user choosing
// anything. The chain, from the build to the check:
//   scripts/build-installer.ps1  one $Channel -> HALFCUBE_CHANNEL (baked into the bundles), vpk pack --channel, payload.json of our setup
//   desktop/src/main.ts          the baked channel -> followedChannel (channel-choice.ts), which keeps it or the user's later choice
//   velopack-adapter.ts          UpdateManager with exactly that channel -> Velopack reads releases.<channel>.json of that channel's feed
// These tests pin the links; velopack-feed.test.ts runs the last one with the real Velopack.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as VelopackModule from "velopack";
import { describe, expect, it } from "vitest";
import { updateChannels } from "../../../app/src/updates/types.ts";
import { channelFeed } from "../../../desktop/src/updates/feed.ts";
import { loadVelopackAdapter } from "../../../desktop/src/updates/velopack-adapter.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const script = readFileSync(join(root, "scripts", "build-installer.ps1"), "utf8");

/** A stand-in for the velopack package that records how the program builds its UpdateManager. */
function fakeVelopack() {
  const calls: { source: unknown; options: unknown }[] = [];
  class HttpSource {
    url: string;
    constructor(url: string) {
      this.url = url;
    }
  }
  class UpdateManager {
    constructor(source: unknown, options: unknown) {
      calls.push({ source, options });
    }
    isPortable() {
      return false;
    }
  }
  const module = { UpdateManager, FileSource: class {}, HttpSource } as unknown as typeof VelopackModule;
  return { module, calls };
}

describe("the update check reads the feed of the followed channel", () => {
  it.each(updateChannels)("%s: its fixed feed through HttpSource, the channel named, no downgrade", (channel) => {
    const { module, calls } = fakeVelopack();
    expect(loadVelopackAdapter({ feed: channelFeed(channel), channel, requireVelopack: () => module }).ok).toBe(true);
    expect(calls).toEqual([
      {
        source: { url: `https://github.com/sushiflux/HalfCube/releases/download/feed-${channel}` },
        options: { ExplicitChannel: channel, AllowVersionDowngrade: false, MaximumDeltasBeforeFallback: 0 },
      },
    ]);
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
