// Surfaces from the net in the real program, against a stand-in of the service on this computer: nothing is asked for before a search, a request says nothing about the
// user or the computer, a redirect to another address goes nowhere, a find lands on the part and in the project file, and taken out of the project it is not in the
// next file any more. The test uses the model as the panel does.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSecureServer } from "node:https";
import type { AddressInfo } from "node:net";
import { hostname, userInfo } from "node:os";
import type { Page } from "@playwright/test";
import type { Appearance } from "../../../app/src/document/types.ts";
import type { NetPut, NetSurfacesState } from "../../../app/src/net-surfaces/net-surfaces.ts";
import { API, FILES, listed, startService, type StandIn } from "../../fixtures/net-surfaces/service.ts";
import { asFile, drawn } from "../../fixtures/surfaces/patterns.ts";
import { selfSigned } from "../../fixtures/tls/self-signed.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, saveAs, test as base } from "../support/files.ts";
import { expectedVersionId } from "../support/version.ts";

interface Hooks {
  __halfcube: {
    model: {
      commands: { run(id: string, p?: object): Promise<{ ok: boolean; result?: unknown }> };
      document: { getSnapshot(): { appearances?: Appearance[]; components: { bodies: { id: string; appearance?: string }[] }[] }; undo(): boolean };
      netSurfaces: { available: boolean; getState(): NetSurfacesState; search(query: string): Promise<void>; put(target: object, find: object): Promise<NetPut> };
    };
  };
}

const test = base.extend<object, { electronHandle: LaunchedElectron; remote: StandIn }>({
  remote: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, provide) => {
      const remote = await startService({
        oak_one: listed("oak_one", "Oak One", "Wood/Veneer/Oak Veneer", { dimensions: [1830.00004, 1830] }),
        shiny: listed("shiny", "Shiny Sheet", "Metal/Sheet & Corrugated/Flat Sheet"),
        rusty: listed("rusty", "Rusty Sheet", "Metal/Sheet & Corrugated/Flat Sheet"),
      });
      await provide(remote);
      await remote.close();
    },
    { scope: "worker" },
  ],
  electronHandle: [
    async ({ remote }, provide) => {
      const launched = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_NET_SURFACES_URL: `${remote.url}/` } });
      await provide(launched);
      await launched.close();
    },
    { scope: "worker" },
  ],
});

const search = (page: Page, query: string) =>
  page.evaluate(async (q) => {
    const { netSurfaces } = (window as unknown as Hooks).__halfcube.model;
    await netSurfaces.search(q);
    return netSurfaces.getState().search;
  }, query);
/** Puts the first find on the body. */
const put = (page: Page, body: string) =>
  page.evaluate((id) => {
    const { netSurfaces } = (window as unknown as Hooks).__halfcube.model, { search: s } = netSurfaces.getState();
    return netSurfaces.put({ kind: "bodies", targets: { bodies: [id] } }, s.kind === "found" ? s.finds[0]! : {});
  }, body);
const snapshot = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const run = (page: Page, id: string, params: object) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);

test("a find from the net lies on the part in its real size, goes into the file, and out of it again", async ({ app, files, remote }) => {
  test.setTimeout(120_000);
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 60, 40);
  await extrudeWithDialog(page, "30");
  expect(remote.requests).toEqual([]);

  const found = await search(page, "Eiche");
  expect(found).toMatchObject({ kind: "found", more: "none", finds: [{ id: "oak_one", name: "Oak One", width: 1830, ball: expect.stringMatching(/^blob:/) as unknown }] });
  const body = (await snapshot(page)).components[0]!.bodies[0]!.id;
  expect(await put(page, body)).toMatchObject({ kind: "done", result: { ok: true } });
  const [surface] = (await snapshot(page)).appearances!;
  expect(surface).toMatchObject({ name: "Oak One", libraryId: "polyhaven/oak_one?width=1830", texture: { tileWidth: 1830, tileHeight: 1830, color: {}, roughness: {}, height: {} } });

  // What the service gets to see.
  for (const { headers } of remote.requests) {
    expect(headers["user-agent"]).toBe(`HalfCube/${expectedVersionId().replace(/^v/, "")}`);
    for (const name of ["cookie", "origin", "referer"]) expect(headers[name]).toBeUndefined();
    const all = JSON.stringify(headers).toLowerCase();
    expect(all).not.toMatch(/windows|electron|chrome|de-de|eiche/);
    for (const own of [hostname(), userInfo().username].filter((n) => n.length > 2)) expect(all).not.toContain(own.toLowerCase());
  }

  const save = async (name: string): Promise<string> => {
    await saveAs(page, files, files.path(name));
    return readFileSync(files.path(name)).toString("latin1");
  };
  const checksums = Object.values(surface!.texture!).flatMap((v) => (typeof v === "object" && "checksum" in v ? [v.checksum] : []));
  expect(new Set(checksums).size).toBe(3);
  const withIt = await save("with.hcube");
  for (const c of checksums) expect(withIt).toContain(c);
  expect(await run(page, "appearance.delete", { appearance: surface!.id })).toMatchObject({ ok: true, result: { bodies: 1 } });
  const without = await save("without.hcube");
  for (const c of checksums) expect(without).not.toContain(c);
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo())).toBe(true);
  expect((await snapshot(page)).appearances).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

test("how much of a find is metal comes from the blue part of its packed picture, which does not go into the project", async ({ app, remote }) => {
  const { page } = app, packed = (await asFile(drawn(20, 20, (x) => [255, 90, x < 0.5 ? 255 : 153]))).bytes;
  remote.pictures.set("shiny", { arm: packed });
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 60, 40);
  await extrudeWithDialog(page, "30");
  expect(await search(page, "shiny")).toMatchObject({ kind: "found", finds: [{ id: "shiny" }] });
  const body = (await snapshot(page)).components[0]!.bodies[0]!.id;
  expect(await put(page, body)).toMatchObject({ kind: "done", result: { ok: true } });
  const [surface] = (await snapshot(page)).appearances!;
  expect(surface!.metalness).toBeCloseTo(0.8, 2);
  // Only the usual three, none 20 wide.
  expect([surface!.texture!.color!.width, surface!.texture!.roughness!.width, surface!.texture!.height!.width]).toEqual([32, 32, 16]);
  remote.pictures.clear();
});

test("a redirect to another address is not followed, one within the service is", async ({ app, remote }) => {
  const { page } = app, seen: string[] = [];
  const other = createServer((request, response) => {
    seen.push(request.url ?? "");
    response.end("{}");
  });
  await new Promise<void>((done) => {
    other.listen(0, "127.0.0.1", done);
  });
  try {
    await openMain(app, "en");
    const to = (location: string) => remote.answers.set(`/${API}/files/rusty`, (r) => void r.writeHead(302, { location }).end());
    to(`http://127.0.0.1:${(other.address() as AddressInfo).port}/${API}/files/rusty`);
    expect(await search(page, "rusty")).toMatchObject({ kind: "failed", error: { code: "HC-SURFACE-006" } });
    expect(seen).toEqual([]);
    to(`${remote.url}/${API}/files/oak_one`);
    expect(await search(page, "rusty")).toMatchObject({ kind: "found", finds: [{ id: "rusty" }] });
    // The page itself still reaches nothing.
    expect(await page.evaluate((url) => fetch(url).then(() => "reached", () => "refused"), `${remote.url}/${FILES}/x`)).toBe("refused");
  } finally {
    remote.answers.clear();
    await new Promise((done) => other.close(done));
  }
});

test("a server cannot make the program send reports about its connections to an address the server names", async ({ app, electronHandle }) => {
  const seen: string[] = [];
  const secure = createSecureServer(selfSigned(), (request, response) => {
    seen.push(`${request.method} ${request.url}`);
    const { port } = secure.address() as AddressInfo;
    response.writeHead(200, {
      "report-to": JSON.stringify({ group: "all", max_age: 600, endpoints: [{ url: `https://localhost:${port}/report` }] }),
      nel: JSON.stringify({ report_to: "all", max_age: 600, success_fraction: 1, failure_fraction: 1 }),
    });
    response.end("{}");
  });
  await new Promise<void>((done) => {
    secure.listen(0, "localhost", done);
  });
  try {
    const url = `https://localhost:${(secure.address() as AddressInfo).port}/list`;
    // A session like the one of the service. Such a report goes past the filter for its requests.
    await electronHandle.app.evaluate(async ({ session }, address) => {
      const own = session.fromPartition("report-test", { cache: false });
      own.setCertificateVerifyProc((_request, callback) => callback(0));
      own.webRequest.onBeforeRequest((details, callback) => callback({ cancel: details.url !== address }));
      await (await own.fetch(address, { credentials: "omit", cache: "no-store" })).text();
    }, url);
    // The first report would leave right after the answer.
    await app.page.waitForTimeout(2000);
    expect(seen).toEqual(["GET /list"]);
  } finally {
    secure.closeAllConnections();
    await new Promise((done) => secure.close(done));
  }
});
