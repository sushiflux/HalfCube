// Which update channel this installation follows, and where that is kept.
//
// The channel comes with the installer (the channel the build was made for) and can be changed in the settings. It has to survive
// an update into another channel's build: a full release reaches every channel, and after it the running build says "release"
// although the user still follows Nightly. So the followed channel is written down at the first start.
//
// The file lies in the installation folder itself (<root>\update-channel.json, next to Velopack's Update.exe), because its life is
// exactly the right one (Velopack 1.2.161, src/bins/src/commands): an update replaces only <root>\current, so the choice stays
// (apply_windows_impl.rs); a setup that is run over an installation starts with an empty folder, so the channel of that setup
// applies (install.rs); uninstalling empties the folder (uninstall.rs).
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { win32 } from "node:path";
import { isUpdateChannel, type UpdateChannel } from "../../../app/src/updates/types.ts";

export const CHANNEL_FILE_NAME = "update-channel.json";
const FORMAT_VERSION = 1;

/** The channel file of the installation the executable belongs to (<root>\current\<name>.exe); null for any other layout. */
export function channelFileOf(execPath: string): string | null {
  const folder = win32.dirname(execPath);
  return win32.basename(folder).toLowerCase() === "current" ? win32.join(win32.dirname(folder), CHANNEL_FILE_NAME) : null;
}

export interface ChannelStore {
  /** The channel written down, or null: nothing there yet, or not readable (logged). */
  read(): UpdateChannel | null;
  /** Writes it through a temporary file, so half a file never stays. Throws the system's error. */
  write(channel: UpdateChannel): void;
}

export function fileChannelStore(file: string, log: (line: string) => void): ChannelStore {
  return {
    read() {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`Updates: ${file} ist nicht lesbar: ${(error as Error).message}`);
        return null;
      }
      try {
        const raw = JSON.parse(text.replace(/^\uFEFF/, "")) as { version?: unknown; channel?: unknown } | null;
        if (raw?.version === FORMAT_VERSION && isUpdateChannel(raw.channel)) return raw.channel;
      } catch {
        // Not JSON: reported below like any other content that is not ours.
      }
      log(`Updates: ${file} nennt keinen gültigen Kanal und wird ersetzt.`);
      return null;
    },
    write(channel) {
      const temporary = `${file}.tmp`;
      writeFileSync(temporary, `${JSON.stringify({ version: FORMAT_VERSION, channel })}\n`, "utf8");
      renameSync(temporary, file);
    },
  };
}

/**
 * The channel to follow from this start on: the one written down, otherwise the one of the build (a first start after a setup),
 * which is then written down. A folder that cannot be written only costs the memory of it, so it is logged, not shown.
 */
export function followedChannel(build: UpdateChannel, store: ChannelStore | null, log: (line: string) => void): UpdateChannel {
  const stored = store?.read() ?? null;
  if (stored !== null) return stored;
  try {
    store?.write(build);
  } catch (error) {
    log(`Updates: Der Kanal ${build} konnte nicht gespeichert werden: ${error instanceof Error ? error.message : String(error)}`);
  }
  return build;
}
