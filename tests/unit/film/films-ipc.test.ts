// The film channels: only the main frame of the program's own page may call, and every argument is read again in the main process before anything happens.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as bridge from "../../../app/src/film/bridge.ts";
import { MAX_FILM_PICTURES } from "../../../app/src/film/settings.ts";
import type { FilmService } from "../../../desktop/src/films/film-service.ts";

type Frame = { url: string; parent: unknown } | null;
type Handler = (event: { senderFrame: Frame }, raw?: unknown) => unknown;
const handlers = new Map<string, Handler>();
vi.mock("electron", () => ({ ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } }));
const { installFilmsIpc } = await import("../../../desktop/src/films/films-ipc.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const names = ["list", "begin", "write", "commit", "discard", "pause", "resume", "delete", "picture"] as const;
const service = Object.fromEntries(names.map((n) => [n, vi.fn<(...args: unknown[]) => Promise<string>>(() => Promise.resolve(n))])) as Record<(typeof names)[number], ReturnType<typeof vi.fn>>;
const log: string[] = [];
installFilmsIpc({ service: service as unknown as FilmService, isTrustedFrame: (f) => f !== null && f.parent === null && f.url.startsWith("app://halfcube/"), log: (line) => void log.push(line) });
const channels = Object.values(bridge).filter((v): v is string => typeof v === "string" && handlers.has(v));
const call = async (channel: string, raw?: unknown, frame: Frame = own) => handlers.get(channel)!({ senderFrame: frame }, raw);

const ID = "0123456789abcdef".repeat(2);
const begin = { kind: "turntable", name: "", project: "Regal", quality: "standard", size: "hd", count: 240, cpu: false, texts: [], sceneBytes: 10, motionBytes: 10 };
const write = { id: ID, part: "scene", position: 0, bytes: new Uint8Array(4) };

beforeEach(() => {
  vi.clearAllMocks();
  log.length = 0;
});
const nothingCalled = () => expect(names.filter((n) => service[n].mock.calls.length > 0)).toEqual([]);

describe("the film channels", () => {
  it("refuse every caller but the program's own page", async () => {
    expect(channels).toHaveLength(names.length);
    for (const channel of channels)
      for (const frame of [null, { url: "https://example.com/", parent: null }, { url: own.url, parent: own }]) await expect(call(channel, ID, frame)).rejects.toThrow("own page");
    nothingCalled();
    expect(log).toHaveLength(channels.length * 3);
  });

  it("hand on what is right", async () => {
    expect(await call(bridge.IPC_FILM_BEGIN, begin)).toBe("begin");
    expect(service.begin).toHaveBeenCalledWith(begin);
    await call(bridge.IPC_FILM_WRITE, write);
    expect(service.write).toHaveBeenCalledWith(write);
    await call(bridge.IPC_FILM_PICTURE, { id: ID, index: 3 });
    expect(service.picture).toHaveBeenCalledWith(ID, 3);
    await call(bridge.IPC_FILM_DELETE, ID);
    expect(service.delete).toHaveBeenCalledWith(ID);
  });

  it.each([undefined, null, 5, "", "..", "../../Windows", `${ID}/..`, ID.toUpperCase(), ID.slice(1), `${ID}\n`, [ID], { id: ID }])("no film is %j", async (id) => {
    for (const channel of [bridge.IPC_FILM_COMMIT, bridge.IPC_FILM_DISCARD, bridge.IPC_FILM_PAUSE, bridge.IPC_FILM_RESUME, bridge.IPC_FILM_DELETE]) await expect(call(channel, id)).rejects.toThrow(TypeError);
    await expect(call(bridge.IPC_FILM_PICTURE, { id, index: 0 })).rejects.toThrow(TypeError);
    await expect(call(bridge.IPC_FILM_WRITE, { ...write, id })).rejects.toThrow(TypeError);
    nothingCalled();
  });

  it.each<[string, string, object]>([
    ["an unknown field", bridge.IPC_FILM_BEGIN, { ...begin, path: "C:/x" }],
    ["an unknown kind", bridge.IPC_FILM_BEGIN, { ...begin, kind: "gif" }],
    ["an unknown size", bridge.IPC_FILM_BEGIN, { ...begin, size: "8k" }],
    ["no pictures", bridge.IPC_FILM_BEGIN, { ...begin, count: 0 }],
    ["too many pictures", bridge.IPC_FILM_BEGIN, { ...begin, count: MAX_FILM_PICTURES + 1 }],
    ["half a picture", bridge.IPC_FILM_BEGIN, { ...begin, count: 1.5 }],
    ["a name without end", bridge.IPC_FILM_BEGIN, { ...begin, name: "x".repeat(bridge.MAX_FILM_NAME + 1) }],
    ["texts without end", bridge.IPC_FILM_BEGIN, { ...begin, texts: Array.from({ length: bridge.MAX_FILM_TEXTS + 1 }, () => "") }],
    ["a text that is none", bridge.IPC_FILM_BEGIN, { ...begin, texts: [{}] }],
    ["a scene without end", bridge.IPC_FILM_BEGIN, { ...begin, sceneBytes: Number.MAX_SAFE_INTEGER }],
    ["a motion without end", bridge.IPC_FILM_BEGIN, { ...begin, motionBytes: bridge.MAX_FILM_MOTION_BYTES + 1 }],
    ["an unknown part", bridge.IPC_FILM_WRITE, { ...write, part: "../film.json" }],
    ["a place before the beginning", bridge.IPC_FILM_WRITE, { ...write, position: -1 }],
    ["nothing", bridge.IPC_FILM_WRITE, { ...write, bytes: new Uint8Array() }],
    ["too much at once", bridge.IPC_FILM_WRITE, { ...write, bytes: new Uint8Array(bridge.MAX_FILM_PIECE_BYTES + 1) }],
    ["something else than bytes", bridge.IPC_FILM_WRITE, { ...write, bytes: [1, 2] }],
    ["a picture before the first", bridge.IPC_FILM_PICTURE, { id: ID, index: -1 }],
    ["a picture after the last", bridge.IPC_FILM_PICTURE, { id: ID, index: MAX_FILM_PICTURES }],
  ])("refuse %s", async (_, channel, raw) => {
    await expect(call(channel, raw)).rejects.toThrow(TypeError);
    nothingCalled();
  });
});
