// The geometry formats of the export dialog in the real program: 3MF, STL, OBJ, STEP, IGES and DXF of a sketch, each written by the engine
// and saved through the (stubbed) native save dialog. The scene: a cube 20 x 20 x 20 of brass (it has a colour), a cylinder of radius 10 and height 30, a
// hidden box, and a sketch with a line, a circle and an ellipse. Each file is checked for what its format holds: the ZIP and the model of 3MF with its
// objects, names and colour; the size and the triangle count of a binary STL; the objects of OBJ; the schema, the names and the header of STEP; the start
// line of IGES; the entities of DXF. No exported file names the login name of this computer. The engine reads every format back in its own tests.
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test, type FilesHarness } from "../support/files.ts";
import { boxOn, measureScene, openScene } from "../support/inspect.ts";
import { run } from "../support/materials.ts";

/** measureScene with a third, hidden box: the geometry formats do not start with it chosen. */
function scene(): HalfCubeDocument {
  const doc = measureScene();
  return {
    ...doc,
    timeline: [...doc.timeline, boxOn("f4", "Hidden step", [0, 40], [10, 10, 10], { body: "b3" })] as HalfCubeDocument["timeline"],
    components: doc.components.map((c) => ({ ...c, bodies: [...c.bodies, { id: "b3", name: "Hidden", createdBy: "f4", visible: false }] })),
  };
}

async function openExport(page: Page): Promise<void> {
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-export").click();
  await expect(page.getByTestId("export-dialog")).toBeVisible();
}

/** Runs the export into a new file (the stubbed save dialog answers with it) and answers its bytes. */
async function exportInto(page: Page, files: FilesHarness, name: string): Promise<Buffer> {
  const path = files.path(name);
  await files.answerSave(path);
  await page.getByTestId("export-run").click();
  await expect(page.getByTestId("export-saved")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("export-failure")).toHaveCount(0);
  return readFileSync(path);
}

/** The entries of a ZIP file by their local headers (stored or deflated), as the engine's writer makes them. */
function unzip(bytes: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let at = 0;
  while (at + 30 <= bytes.length && bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const compressed = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const extraLength = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 30, at + 30 + nameLength).toString("utf8");
    const start = at + 30 + nameLength + extraLength;
    const data = bytes.subarray(start, start + compressed);
    entries.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    at = start + compressed;
  }
  return entries;
}

/** No exported file names the login name of this computer. */
function expectNoUserName(text: string): void {
  for (const name of [process.env["USERNAME"], process.env["USER"]]) if (name && name.length >= 3) expect(text.includes(name), `the file names the login name`).toBe(false);
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

test("every geometry format from the File menu: 3MF, STL, OBJ, STEP and IGES of the shown bodies, DXF of the sketch", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), scene(), 3, { lang: "en", scale: 1 });
  await run(page, "body.setMaterial", { bodies: ["b1"], library: "brass", language: "en" });

  await openExport(page);
  // The first format is 3MF; the shown bodies are chosen, the hidden one is listed, marked, and not chosen.
  await expect(page.getByTestId("export-format-3mf")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("export-body-b1")).toBeChecked();
  await expect(page.getByTestId("export-body-b2")).toBeChecked();
  await expect(page.getByTestId("export-body-b3")).not.toBeChecked();
  await expect(page.getByTestId("export-count")).toContainText("2 of 3");
  await expect(page.getByTestId("export-name")).toHaveText("Part-3D-print.3mf");
  await expect(page.getByTestId("export-quality-normal")).toHaveAttribute("aria-checked", "true");

  // 3MF: two objects with their names, the colour of the brass cube, millimetres.
  const threeMf = unzip(await exportInto(page, files, "part.3mf"));
  expect([...threeMf.keys()].sort()).toEqual(["3D/3dmodel.model", "[Content_Types].xml", "_rels/.rels"]);
  const model = threeMf.get("3D/3dmodel.model")!.toString("utf8");
  expect(model).toContain('unit="millimeter"');
  expect(model.match(/<object /g)).toHaveLength(2);
  expect(model).toContain('name="Cube"');
  expect(model).toContain('name="Post"');
  expect(model).toMatch(/displaycolor="#[0-9A-F]{6}"/);
  expectNoUserName(model);

  // STL, fine: a binary file whose size is the triangle count; finer than normal.
  await page.getByTestId("export-format-stl").click();
  await expect(page.getByTestId("export-name")).toHaveText("Part-mesh.stl");
  const stlNormal = await exportInto(page, files, "normal.stl");
  await page.getByTestId("export-quality-fine").click();
  const stlFine = await exportInto(page, files, "fine.stl");
  for (const stl of [stlNormal, stlFine]) {
    expect(stl.subarray(0, 5).toString("latin1")).not.toBe("solid");
    expect(stl.length).toBe(84 + 50 * stl.readUInt32LE(80));
  }
  expect(stlFine.readUInt32LE(80)).toBeGreaterThan(stlNormal.readUInt32LE(80));

  // OBJ: one object per body.
  await page.getByTestId("export-format-obj").click();
  const obj = (await exportInto(page, files, "part.obj")).toString("utf8");
  expect(obj).toContain("o Cube\n");
  expect(obj).toContain("o Post\n");
  expect(obj).not.toContain("o Hidden");

  // STEP: AP242 with the names; no quality option, a line on what the file holds instead.
  await page.getByTestId("export-format-step").click();
  await expect(page.getByTestId("export-quality-normal")).toHaveCount(0);
  await expect(page.getByTestId("export-note")).toContainText("mesh bodies");
  await expect(page.getByTestId("export-name")).toHaveText("Part-CAD.step");
  const step = (await exportInto(page, files, "part.step")).toString("utf8");
  expect(step.startsWith("ISO-10303-21;")).toBe(true);
  expect(step).toContain("AP242");
  expect(step).toContain("'Cube'");
  expect(step).toContain("'Post'");
  expect(step).toContain("'HalfCube'");
  expectNoUserName(step);

  // IGES: the start line in its 80 columns, the name of the program, no login name.
  await page.getByTestId("export-format-iges").click();
  await expect(page.getByTestId("export-name")).toHaveText("Part-CAD.igs");
  const iges = (await exportInto(page, files, "part.igs")).toString("latin1");
  expect(iges[72]).toBe("S");
  expect(iges).toContain("HalfCube");
  expectNoUserName(iges);

  // DXF: the sketch instead of the bodies, named after it; a line, a circle and the ellipse as a polyline.
  await page.getByTestId("export-format-dxf").click();
  await expect(page.getByTestId("export-sketch-f3")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("export-body-b1")).toHaveCount(0);
  await expect(page.getByTestId("export-name")).toHaveText("Part-Outline.dxf");
  const dxf = (await exportInto(page, files, "outline.dxf")).toString("latin1");
  const entities = dxf.slice(dxf.indexOf("ENTITIES"));
  const count = (kind: string) => entities.split(/\r\n/).filter((line, i, all) => line === kind && all[i - 1]?.trim() === "0").length;
  expect([count("LINE"), count("CIRCLE"), count("POLYLINE")]).toEqual([1, 1, 1]);
  expect(dxf).toContain("AC1009");
  expect(dxf.trimEnd().endsWith("EOF")).toBe(true);

  await page.getByTestId("export-cancel").click();
  await expect(page.getByTestId("export-dialog")).toHaveCount(0);
});

