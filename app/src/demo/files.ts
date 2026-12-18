// The file calls of the demo: "Open" offers the supplied examples, "Save as" downloads the project file; nothing else is read from or written to the computer.
import { branding } from "../branding.ts";
import { PROJECT_FILE_EXTENSION, type FileError, type FilesBridge } from "../files/types.ts";
import { demoLanguage, demoText } from "./texts.ts";

export const EXAMPLE_IDS = ["shelf", "housing", "bracket"] as const;
export type ExampleId = (typeof EXAMPLE_IDS)[number];

const EXAMPLE_TOKEN = "example:";

/** The question "which example?", answered by the dialog (ExamplePicker.tsx); one at a time. */
export interface ExampleQuestion {
  ask: () => Promise<ExampleId | null>;
  answer: (id: ExampleId | null) => void;
  isOpen: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

export function createExampleQuestion(): ExampleQuestion {
  const listeners = new Set<() => void>();
  let waiting: ((id: ExampleId | null) => void) | null = null;
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    ask() {
      waiting?.(null);
      return new Promise((resolve) => {
        waiting = resolve;
        tell();
      });
    },
    answer(id) {
      const resolve = waiting;
      waiting = null;
      tell();
      resolve?.(id);
    },
    isOpen: () => waiting !== null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** Hands bytes to the browser's own download. */
function download(name: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser has taken the address when the click returns; the bytes are let go a little later.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const unreadable = (path: string, systemText: string): { kind: "error"; error: FileError } => ({ kind: "error", error: { code: "HC-FILE-001", systemCode: "", systemText, path } });

export function createDemoFiles(question: Pick<ExampleQuestion, "ask">, save: (name: string, bytes: Uint8Array) => void = download): FilesBridge {
  let saves = 0;
  return {
    async open(request = {}) {
      if (request.importOnly) return { kind: "cancelled" };
      const { token } = request;
      const id = token === undefined ? await question.ask() : (EXAMPLE_IDS.find((e) => token === EXAMPLE_TOKEN + e) ?? null);
      if (id === null) return token === undefined ? { kind: "cancelled" } : unreadable(token, "The demo can only open its own examples.");
      const language = demoLanguage();
      const displayName = demoText(id, language) + PROJECT_FILE_EXTENSION;
      try {
        const { examplePacked } = await import("./examples.ts");
        return { kind: "opened", token: EXAMPLE_TOKEN + id, displayName, displayPath: displayName, bytes: await examplePacked(id, language), lock: "held" };
      } catch (e) {
        return unreadable(displayName, e instanceof Error ? e.message : String(e));
      }
    },
    openMesh: () => Promise.resolve({ kind: "cancelled" }),
    save({ suggestedName, bytes }) {
      const name = suggestedName ?? branding.name + PROJECT_FILE_EXTENSION;
      save(name, bytes);
      saves += 1;
      return Promise.resolve({ kind: "saved", token: `download:${saves}`, displayName: name, displayPath: name, lock: "held" });
    },
    release: () => Promise.resolve(),
    // A page cannot hold its window open with a question of its own; leaving it asks the browser's question (main.tsx).
    onCloseRequest: () => () => undefined,
    markCrashed: () => undefined,
    // The document survives a reload in the tab's session storage (screens/main/autosave.ts); there are no backups beyond that.
    recovery: {
      list: () => Promise.resolve({ kind: "listed", entries: [] }),
      write: () => Promise.resolve({ kind: "written", autosavedAt: new Date().toISOString() }),
      restore: ({ id }) => Promise.resolve({ kind: "error", error: { code: "HC-FILE-021", systemCode: "", systemText: "The demo keeps no backups.", path: id } }),
      discard: () => Promise.resolve({ kind: "discarded" }),
    },
  };
}
