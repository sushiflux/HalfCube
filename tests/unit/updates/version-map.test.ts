import { describe, expect, it } from "vitest";
import { channelOfPackVersion, channelReceives, mapPackVersion, stampedIdFromNotes } from "../../../desktop/src/updates/version-map.ts";
import { updateChannels } from "../../../app/src/updates/types.ts";
import { formatVersion } from "../../../app/src/version.ts";

describe("mapPackVersion", () => {
  it("maps a nightly package version (alpha) back to the five-segment id", () => {
    expect(mapPackVersion("2026.11.12-alpha.13.557", "nightly", "")).toEqual({ channel: "nightly", id: "v2026.11.12.13.557", complete: true });
  });

  it("maps a beta package version back to the five-segment id", () => {
    expect(mapPackVersion("2026.11.12-beta.13.557", "beta", "")).toEqual({ channel: "beta", id: "v2026.11.12.13.557", complete: true });
  });

  it("takes the last two segments of a release from the first stamped heading of its notes", () => {
    const notes = "# Changelog\n\n## v2026.11.12.13.557\n\n- text\n\n## v2026.11.5.9.100\n";
    expect(mapPackVersion("2026.11.12", "release", notes)).toEqual({ channel: "release", id: "v2026.11.12.13.557", complete: true });
  });

  it("falls back to the three segments for a release without stamped notes", () => {
    expect(mapPackVersion("2026.11.12", "release", "")).toEqual({ channel: "release", id: "v2026.11.12", complete: false });
    expect(mapPackVersion("2026.11.12", "release", "## vNEXT\n- text")).toEqual({ channel: "release", id: "v2026.11.12", complete: false });
  });

  it("ignores a stamped heading that belongs to another version", () => {
    expect(mapPackVersion("2026.11.12", "release", "## v2026.11.11.4.4410\n")).toEqual({ channel: "release", id: "v2026.11.12", complete: false });
  });

  it("reads the stamped heading with the channel symbol and a platform suffix", () => {
    expect(mapPackVersion("2026.11.12", "release", "## v2026.11.12.13.557 · Windows\n")?.id).toBe("v2026.11.12.13.557");
  });

  it("refuses a label that does not belong to the channel", () => {
    expect(mapPackVersion("2026.11.12-beta.13.557", "nightly", "")).toBeNull();
    expect(mapPackVersion("2026.11.12-alpha.13.557", "beta", "")).toBeNull();
    expect(mapPackVersion("2026.11.12-alpha.13.557", "release", "")).toBeNull();
  });

  it("takes a full release on every channel, with the id from its notes", () => {
    for (const followed of updateChannels) {
      expect(mapPackVersion("2026.11.12", followed, "## v2026.11.12.13.557\n- x")).toEqual({ channel: "release", id: "v2026.11.12.13.557", complete: true });
    }
  });

  it("returns null for shapes the installer script never packs", () => {
    expect(mapPackVersion("", "nightly", "")).toBeNull();
    expect(channelOfPackVersion("2026.11.12-rc.1")).toBeNull();
    expect(mapPackVersion("1.2", "release", "")).toBeNull();
    expect(mapPackVersion("2026.11.12-rc.1", "nightly", "")).toBeNull();
    expect(mapPackVersion("2026.11.12-alpha.13", "nightly", "")).toBeNull();
  });

  it("the shown version always goes through formatVersion", () => {
    const nightly = mapPackVersion("2026.11.12-alpha.13.557", "nightly", "");
    expect(formatVersion(nightly?.id ?? "", "nightly")).toBe("v2026.11.12.13.557 (α)");
    const release = mapPackVersion("2026.11.12", "release", "");
    expect(formatVersion(release?.id ?? "", "release")).toBe("v2026.11.12");
  });
});

describe("stampedIdFromNotes", () => {
  it("needs a heading at the start of a line", () => {
    expect(stampedIdFromNotes("see ## v2026.11.12.13.557", "2026", "11", "12")).toBeNull();
  });
});

describe("channelReceives", () => {
  it("is the own channel and the full releases, nothing else", () => {
    const received = updateChannels.map((followed) => [followed, updateChannels.filter((offered) => channelReceives(followed, offered))]);
    expect(received).toEqual([
      ["release", ["release"]],
      ["beta", ["release", "beta"]],
      ["nightly", ["release", "nightly"]],
    ]);
  });

  it("the channel of a package version is its label", () => {
    expect(["2026.11.12", "2026.11.12-beta.1.2", "2026.11.12-alpha.1.2"].map(channelOfPackVersion)).toEqual(["release", "beta", "nightly"]);
  });
});
