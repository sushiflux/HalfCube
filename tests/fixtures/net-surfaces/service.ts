// A stand-in for the service the surfaces from the net come from, on this computer: a list of a few surfaces, their files and pictures, in the form the service answers.
// It gets every request at /<host>/<path>. The real service is never asked in a test.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { asFile, checker, hills } from "../surfaces/patterns.ts";

export const API = "api.polyhaven.com";
export const FILES = "dl.polyhaven.org";
export const PICTURES = "cdn.polyhaven.com";

export const ball = new Uint8Array(readFileSync(join(import.meta.dirname, "../../../app/src/materials/surfaces/balls/aluminiumbrushed.webp")));

export const listed = (id: string, name: string, category: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
  name,
  categories: [],
  type: 1,
  tags: [],
  dimensions: [1000, 1000],
  authors: { "Rob Tester": "All" },
  category,
  download_count: 10,
  thumbnail_url: `https://${PICTURES}/asset_img/thumbs/${id}.png?width=256&height=256&format=webp&v=0011aabb`,
  ...more,
});

export type Answer = (response: ServerResponse) => void;
export const status = (code: number, headers: Record<string, string> = {}): Answer => (r) => void r.writeHead(code, headers).end("no");
export const bytes = (body: Uint8Array | string): Answer => (r) => void r.writeHead(200).end(body);
export const json = (value: unknown): Answer => bytes(JSON.stringify(value));

export interface StandIn {
  url: string;
  /** Every request, in the order they came: /<host>/<path>. */
  requests: { path: string; headers: IncomingHttpHeaders }[];
  /** The list; change it before the first search. */
  list: Record<string, unknown>;
  /** What a request gets instead of the usual answer: by the path without the query. */
  answers: Map<string, Answer>;
  /** Further pictures of a surface or others than the usual ones, by id: "metal" and "arm" are only listed for a surface that has them here. */
  pictures: Map<string, Partial<Record<MapName, Uint8Array>>>;
  /** The most requests that ran at the same time. */
  most: number;
  close(): Promise<void>;
}

const MAPS = { Diffuse: "diff", Rough: "rough", Displacement: "disp", Metal: "metal", arm: "arm" } as const;
type MapName = (typeof MAPS)[keyof typeof MAPS];

export async function startService(list: Record<string, unknown>): Promise<StandIn> {
  const usualMaps: Partial<Record<MapName, Uint8Array>> = { diff: (await asFile(checker(32))).bytes, rough: (await asFile(hills(32))).bytes, disp: (await asFile(hills(16))).bytes };
  let running = 0;
  const service: StandIn = {
    url: "",
    requests: [],
    list,
    answers: new Map(),
    pictures: new Map(),
    most: 0,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
  const usual = (path: string): Answer => {
    const id = path.split("/").at(-1)!;
    if (path === `/${API}/assets`) return json(service.list);
    if (path.startsWith(`/${API}/files/`)) return json(filesOf(id));
    if (path.startsWith(`/${PICTURES}/asset_img/thumbs/`)) return bytes(ball);
    const [, of, map] = /^(.+)_(diff|rough|disp|metal|arm)_1k\.jpg$/.exec(id) ?? [];
    const body = of === undefined ? undefined : mapsOf(of)[map as MapName];
    return path.startsWith(`/${FILES}/`) && body ? bytes(body) : status(404);
  };
  const mapsOf = (id: string) => ({ ...usualMaps, ...service.pictures.get(id) });
  const filesOf = (id: string): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(MAPS).flatMap(([key, map]) => {
        const body = mapsOf(id)[map];
        if (body === undefined) return [];
        return [[key, { "1k": { jpg: { size: body.length, md5: createHash("md5").update(body).digest("hex"), url: `https://${FILES}/file/ph-assets/Textures/jpg/1k/${id}/${id}_${map}_1k.jpg` } } }]];
      }),
    );
  const server = createServer((request, response) => {
    const path = request.url!.split("?")[0]!;
    service.requests.push({ path: request.url!, headers: request.headers });
    service.most = Math.max(service.most, ++running);
    response.on("close", () => running--);
    // A little later: requests that run at the same time are seen to.
    setTimeout(() => (service.answers.get(path) ?? usual(path))(response), 5);
  });
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
  service.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return service;
}
