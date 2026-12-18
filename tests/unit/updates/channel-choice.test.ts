// Where the followed update channel is kept (desktop/src/updates/channel-choice.ts): with real files in a temporary installation folder.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { channelFileOf, CHANNEL_FILE_NAME, fileChannelStore, followedChannel } from "../../../desktop/src/updates/channel-choice.ts";

let root: string;
let file: string;
let logs: string[];
const log = (line: string) => void logs.push(line);
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "halfcube-channel-"));
  file = join(root, CHANNEL_FILE_NAME);
  logs = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("channelFileOf", () => {
  it("lies beside the folder an update replaces, and only exists for an installed layout", () => {
    expect(channelFileOf("C:\\Users\\x\\AppData\\Local\\HalfCube\\current\\HalfCube.exe")).toBe("C:\\Users\\x\\AppData\\Local\\HalfCube\\update-channel.json");
    expect(channelFileOf("C:\\dev\\node_modules\\electron\\dist\\electron.exe")).toBeNull();
  });
});

describe("followedChannel", () => {
  it("writes the build's channel down at the first start", () => {
    expect(followedChannel("nightly", fileChannelStore(file, log), log)).toBe("nightly");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, channel: "nightly" });
    expect(readdirSync(root)).toEqual([CHANNEL_FILE_NAME]);
  });

  it("keeps the channel when a full release of another channel is installed over it", () => {
    followedChannel("nightly", fileChannelStore(file, log), log);
    expect(followedChannel("release", fileChannelStore(file, log), log)).toBe("nightly");
  });

  it("the user's choice wins over the build", () => {
    followedChannel("nightly", fileChannelStore(file, log), log);
    fileChannelStore(file, log).write("beta");
    expect(followedChannel("nightly", fileChannelStore(file, log), log)).toBe("beta");
    expect(logs).toEqual([]);
  });

  it.each([["half a file", '{"version":1,"chan'], ["another channel", '{"version":1,"channel":"dev"}'], ["a later format", '{"version":2,"channel":"beta"}'], ["null", "null"]])(
    "replaces %s with the build's channel and says so in the log",
    (_name, content) => {
      writeFileSync(file, content);
      expect(followedChannel("release", fileChannelStore(file, log), log)).toBe("release");
      expect(logs.join("\n")).toContain("nennt keinen gültigen Kanal");
      expect(fileChannelStore(file, log).read()).toBe("release");
    },
  );

  it("a folder that cannot be written costs the memory, not the start", () => {
    const blocked = join(root, "missing", CHANNEL_FILE_NAME);
    expect(followedChannel("beta", fileChannelStore(blocked, log), log)).toBe("beta");
    expect(logs.join("\n")).toContain("konnte nicht gespeichert werden");
    expect(existsSync(blocked)).toBe(false);
  });

  it("works without a place to keep it, and a path that is no file is only logged", () => {
    expect(followedChannel("nightly", null, log)).toBe("nightly");
    mkdirSync(file);
    expect(fileChannelStore(file, log).read()).toBeNull();
    expect(logs.join("\n")).toContain("ist nicht lesbar");
  });
});
