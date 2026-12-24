// A made-up Windows computer for the files of linked parts: drives, folders, links and files in memory, a record of every path that was touched, and drives that do not answer.
import { SourceFiles, type DriveFacts } from "../../../desktop/src/files/source-files.ts";
import { SourceMemory } from "../../../desktop/src/files/source-memory.ts";
import { placeOf, type Place, type Privacy } from "../../../desktop/src/files/source-path.ts";
import { SourceProbe, type OpenSource, type PathFacts, type ProbeFsPort } from "../../../desktop/src/files/source-probe.ts";
import { UserInput } from "../../../desktop/src/files/user-input.ts";
import { FakeFs, FakeSystem, sysError } from "./helpers.ts";

type Node = PathFacts & { bytes: Uint8Array };

export const win = (path: string): Place => {
  const place = placeOf(path, "win32");
  if (!place) throw new Error("The test names no full path.");
  return place;
};

export class FakeDrives implements ProbeFsPort {
  /** Every call as "op path", in order. */
  readonly touched: string[] = [];
  /** Calls to paths that start with one of these never return until `wake`. */
  readonly hanging = new Set<string>();
  private readonly nodes = new Map<string, Node>();
  private readonly asleep: (() => void)[] = [];
  private ids = 0;
  /** Runs before a file is opened, once: what happens between looking and opening. */
  beforeOpen: (() => void) | null = null;

  constructor(...roots: string[]) {
    for (const root of roots) this.add(root, "folder");
  }

  private add(path: string, kind: PathFacts["kind"], bytes: Uint8Array = new Uint8Array(), mtimeMs = 0): Node {
    const node: Node = { kind, size: bytes.byteLength, mtimeMs, stored: bytes.byteLength, id: `1:${++this.ids}`, bytes };
    this.nodes.set(path.toLowerCase(), node);
    return node;
  }

  /** Puts a file down with the folders it needs. */
  put(path: string, content: string | Uint8Array, mtimeMs = 1000): Node {
    const place = win(path);
    let at = place.root;
    for (const name of place.names.slice(0, -1)) {
      at += name;
      if (!this.nodes.has(at.toLowerCase())) this.add(at, "folder");
      at += "\\";
    }
    return this.add(path, "file", typeof content === "string" ? new TextEncoder().encode(content) : content, mtimeMs);
  }

  link(path: string): void {
    this.add(path, "link");
  }

  remove(path: string): void {
    this.nodes.delete(path.toLowerCase());
  }

  wake(): void {
    this.hanging.clear();
    for (const go of this.asleep.splice(0)) go();
  }

  private async at(op: string, path: string): Promise<Node> {
    this.touched.push(`${op} ${path}`);
    if ([...this.hanging].some((h) => path.startsWith(h))) await new Promise<void>((resolve) => this.asleep.push(resolve));
    const node = this.nodes.get(path.toLowerCase());
    if (!node) throw sysError("ENOENT", `ENOENT: no such file or directory, ${op} '${path}'`);
    return node;
  }

  async lstat(path: string): Promise<PathFacts> {
    return this.at("lstat", path);
  }

  async open(path: string): Promise<OpenSource> {
    this.beforeOpen?.();
    this.beforeOpen = null;
    const node = await this.at("open", path);
    return {
      facts: async () => node,
      read: async (length, position) => {
        this.touched.push(`read ${path} ${length}`);
        return node.bytes.subarray(position, position + length);
      },
      close: async () => void this.touched.push(`close ${path}`),
    };
  }

  /** What was touched, without the drives themselves. */
  get files(): string[] {
    return this.touched.filter((t) => !/^lstat [A-Z]:\\$/.test(t));
  }
}

export const ANNA: Privacy = { user: "anna", host: "PC-ANNA", home: "C:\\Users\\anna" };
export const MEMORY_FILE = "D:\\local\\linked-files.json";
export const DIGEST = "a".repeat(64);
export const OTHER_DIGEST = "b".repeat(64);

export function computer(options: { drives?: DriveFacts | null; maxFileBytes?: number } = {}) {
  const disk = new FakeDrives("C:\\", "D:\\", "Y:\\", "Z:\\", "\\\\nas\\cad\\");
  const own = new FakeFs();
  const system = new FakeSystem();
  const logs: string[] = [];
  const log = (line: string): void => void logs.push(line);
  const facts = { now: options.drives === undefined ? { drives: new Map([["C", "own"], ["D", "own"], ["Z", "network"], ["Y", "other"]] as const), cloudFolders: ["C:\\Users\\anna\\OneDrive"] } : options.drives, asked: 0 };
  const time = { now: 1_000_000 };
  const input = new UserInput(() => time.now);
  /** The user presses a key or a mouse button in the window. */
  const click = (ownerId = 1): void => {
    input.event(ownerId, { type: "mouseDown" });
    input.event(ownerId, { type: "mouseUp" });
  };
  const make = (): SourceFiles =>
    new SourceFiles({
      memory: new SourceMemory({ file: MEMORY_FILE, fs: own, system, log }),
      probe: new SourceProbe(disk),
      drives: {
        read: async () => {
          facts.asked += 1;
          return facts.now;
        },
      },
      privacy: () => ANNA,
      randomHex: system.randomHex,
      now: system.now,
      input,
      maxFileBytes: options.maxFileBytes ?? 1_000_000,
      log,
    });
  const files = make();
  /** What the user does in the dialog, and the page after it. */
  const choose = async (path: string, document = "doc-bein", digest = DIGEST): Promise<string> => {
    const seen = await files.choose(path);
    if (!seen) throw new Error("not a file that can be linked");
    input.acted(1);
    const source = files.chosen(1, seen);
    await files.remember(1, { source, document, digest });
    disk.touched.length = 0;
    return source;
  };
  return { disk, own, system, logs, facts, files, make, choose, input, time, click };
}
