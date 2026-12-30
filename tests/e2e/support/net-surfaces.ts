// "Surfaces from the net" without the net: the three calls of the main process are answered by the test. Take it before anything is searched for.
import type { ElectronApplication } from "@playwright/test";
import type { NetFound, NetProgress, NetSearchRequest } from "../../../app/src/net-surfaces/types.ts";
import { IPC_NET_SURFACES_CANCEL, IPC_NET_SURFACES_LOAD, IPC_NET_SURFACES_PROGRESS, IPC_NET_SURFACES_SEARCH } from "../../../app/src/net-surfaces/types.ts";
import { asFile, checker, drawn, hills } from "../../fixtures/surfaces/patterns.ts";

type Find = Omit<NetFound, "ball" | "realWidth" | "author"> & { ball: string | null };
type SearchAnswer = { kind: "found"; finds: Find[]; next: number | null } | { kind: "failed"; code: string; systemText: string };
/** `metal`: with a picture that says where it is metal; the one of the roughness stands in for it. */
type LoadAnswer = { kind: "loaded"; metal?: boolean } | { kind: "failed"; code: string; systemText: string };
interface Desk {
  searches: { request: NetSearchRequest; answer: (value: unknown) => void }[];
  loads: { id: string; answer: (value: unknown) => void }[];
  cancelled: string[];
}
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

/** A ball in a colour, lit from the upper left, as a picture. */
export async function ball(red: number, green: number, blue: number): Promise<string> {
  const pixels = drawn(112, 112, (x, y) => {
    const u = x * 2 - 1, v = y * 2 - 1, up = Math.sqrt(Math.max(0, 1 - u * u - v * v)), light = 0.35 + 0.75 * Math.max(0, up * 0.7 - u * 0.4 - v * 0.55);
    return [red, green, blue].map((c) => Math.min(255, Math.round(c * light * (0.93 + 0.07 * Math.sin(x * 90))))) as [number, number, number];
  });
  for (let i = 0; i < 112 * 112; i++) {
    const u = ((i % 112) + 0.5) / 56 - 1, v = (Math.floor(i / 112) + 0.5) / 56 - 1;
    pixels.rgba[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (0.97 - Math.hypot(u, v)) * 56)));
  }
  return base64((await asFile(pixels)).bytes);
}

export async function fakeNet(app: ElectronApplication) {
  await app.evaluate(
    ({ ipcMain }, [search, load, cancel]) => {
      const desk: Desk = { searches: [], loads: [], cancelled: [] };
      (globalThis as unknown as { __net: Desk }).__net = desk;
      for (const channel of [search, load, cancel]) ipcMain.removeHandler(channel);
      ipcMain.handle(search, (_e, request: NetSearchRequest) => new Promise((answer) => void desk.searches.push({ request, answer })));
      ipcMain.handle(load, (_e, id: string) => new Promise((answer) => {
        desk.loads.at(-1)?.answer({ kind: "cancelled" });
        desk.loads.push({ id, answer });
      }));
      ipcMain.handle(cancel, (_e, what: string) => {
        desk.cancelled.push(what);
        (what === "search" ? desk.searches : desk.loads).at(-1)?.answer({ kind: "cancelled" });
      });
    },
    [IPC_NET_SURFACES_SEARCH, IPC_NET_SURFACES_LOAD, IPC_NET_SURFACES_CANCEL] as const,
  );
  const pictures = await Promise.all([checker(64), hills(64), checker(32)].map(async (p) => base64((await asFile(p)).bytes)));
  return {
    asked: () => app.evaluate(() => {
      const { searches, loads, cancelled } = (globalThis as unknown as { __net: Desk }).__net;
      return { searches: searches.map((s) => s.request), loads: loads.map((l) => l.id), cancelled };
    }),
    /** Answers the last search. */
    found: (answer: SearchAnswer) => app.evaluate((_e, a) => {
      const bytes = (text: string) => new Uint8Array(Buffer.from(text, "base64"));
      const value = a.kind === "failed" ? { kind: "failed", error: { code: a.code, systemText: a.systemText } } : { ...a, finds: a.finds.map((f) => ({ ...f, author: "Somebody", realWidth: f.width, ball: f.ball === null ? null : bytes(f.ball) })) };
      (globalThis as unknown as { __net: Desk }).__net.searches.at(-1)!.answer(value);
    }, answer),
    /** Answers the last download, or the one at a place. */
    loaded: (answer: LoadAnswer, at = -1) => app.evaluate((_e, { a, at: place, files }) => {
      const [color, roughness, height] = files.map((text) => new Uint8Array(Buffer.from(text, "base64")));
      (globalThis as unknown as { __net: Desk }).__net.loads.at(place)!.answer(a.kind === "failed" ? { kind: "failed", error: { code: a.code, systemText: a.systemText } } : { kind: "loaded", color, roughness, height, metal: a.metal ? { file: roughness, packed: false } : null });
    }, { a: answer, at, files: pictures }),
    tell: (progress: NetProgress) => app.evaluate(({ BrowserWindow }, [channel, p]) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, p);
    }, [IPC_NET_SURFACES_PROGRESS, progress] as const),
  };
}

export async function someFinds(): Promise<Find[]> {
  const of = async (id: string, name: string, bytes: number, width: number, color: [number, number, number]): Promise<Find> => ({ id, name, bytes, width, ball: await ball(...color) });
  return [
    await of("fabric_pattern_05", "Fabric Pattern 05", 1_510_000, 300, [70, 95, 150]),
    await of("denim_fabric", "Denim Fabric", 2_240_000, 2000, [60, 80, 120]),
    await of("rough_linen", "Rough Linen", 1_830_000, 550, [190, 175, 150]),
    { id: "terry_cloth", name: "Terry Cloth", bytes: 40_000, width: 100, ball: null },
    await of("quatrefoil_jacquard", "Quatrefoil Jacquard Fabric", 12_940_000, 12_000, [150, 60, 65]),
  ];
}
