// The calculated films lie beside the program folder. The program, the setup and the uninstall hook have to agree on that: the
// setup's own checks (installer/setup/SetupLayoutCheck.Films.cs) cover what it removes, these tests what connects the parts.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { localDataDir } from "../../../desktop/src/engine-path.ts";
import { FilmDisk, type FilmDescription } from "../../../desktop/src/films/film-disk.ts";
import { systemFilmLocks } from "../../../desktop/src/films/film-lock.ts";

const { removeSavedSteps, removeLinkedFiles } = createRequire(import.meta.url)("../../../installer/app/remove-saved-steps.cjs") as Record<
  "removeSavedSteps" | "removeLinkedFiles",
  (this: void, input: { env: Record<string, string | undefined>; productName: string }) => number
>;

const ID = "0123456789abcdef".repeat(2);
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
let root: string;

/** A film as the program writes it, with the program's own disk code. */
async function makeFilm(films: string): Promise<void> {
  const disk = new FilmDisk(films);
  await disk.create(ID);
  for (const part of ["scene", "motion"] as const) {
    const writer = await disk.writer(ID, part);
    await writer.write(new Uint8Array([1, 2, 3]));
    await writer.finish();
  }
  await disk.describe(ID, {} as FilmDescription);
  await disk.setProgram(ID, { program: "p", version: "1", revision: "r", protocol: 1 });
  await disk.addPicture(ID, 0, 12, new Uint8Array([4, 5, 6]));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hc-films-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the folder of the films", () => {
  it("is the same for the program and the setup, and not inside the program folder", () => {
    const local = join(root, "Local");
    expect(localDataDir({ packaged: true, platform: "win32", env: { LOCALAPPDATA: local }, productName: "HalfCube" })).toBe(join(local, "HalfCube Data"));
    const layout = read("installer/setup/SetupLayout.cs");
    expect(layout).toContain('DataFolderName => ProductInfo.Name + " Data";');
    expect(layout).toContain('FilmsDir => Path.Combine(DataDir, "films");');
    expect(read("desktop/src/films/films-main.ts")).toContain('FILMS_FOLDER = "films"');
  });

  it("is where the main process puts the films, with the session data folder for development and tests", () => {
    expect(read("desktop/src/main.ts")).toContain('dataFolder: dataDir ?? app.getPath("sessionData"),');
    for (const change of [{ packaged: false }, { env: { LOCALAPPDATA: root, HALFCUBE_USER_DATA: root } }])
      expect(localDataDir({ packaged: true, platform: "win32", env: { LOCALAPPDATA: root }, productName: "HalfCube", ...change })).toBeNull();
  });
});

describe("the uninstall hook", () => {
  it("leaves the films: it also runs for an uninstall without a page", async () => {
    const films = join(root, "HalfCube Data", "films");
    await makeFilm(films);
    mkdirSync(join(root, "HalfCube", "session", "saved-steps"), { recursive: true });
    writeFileSync(join(root, "HalfCube", "session", "saved-steps", "key"), "x");
    writeFileSync(join(root, "HalfCube", "session", "linked-files.json"), "{}");
    const data = { env: { LOCALAPPDATA: root }, productName: "HalfCube" };
    expect(removeSavedSteps(data) + removeLinkedFiles(data)).toBe(2);
    expect(existsSync(join(films, ID, "film.json"))).toBe(true);
    expect(read("installer/app/entry.cjs")).not.toMatch(/film/i);
    expect(read("installer/app/remove-saved-steps.cjs")).not.toMatch(/film/i);
  });
});

// The setup removes films only for the app id that equals the product name; a release has to be packed under it.
describe("the app id of a release", () => {
  it("is the product name unless a test asks for another one", () => {
    expect(read("scripts/build-installer.ps1")).toContain("if (-not $PackId) { $PackId = $productName }");
    expect(read(".github/workflows/ci.yml")).not.toMatch(/-PackId/i);
  });
});

describe("what the setup knows of the program's films", () => {
  it("matches every file and folder name the program writes", async () => {
    const films = join(root, "films");
    await makeFilm(films);
    const source = read("installer/setup/FilmCleanup.cs");
    const pattern = (name: string) => {
      const found = new RegExp(`Regex ${name} = new\\(@"([^"]+)"`).exec(source)?.[1];
      if (!found) throw new Error(`FilmCleanup.cs has no pattern ${name}`);
      // .NET's \z is the end of the text
      return new RegExp(found.replace("\\z", "$"));
    };
    for (const folder of readdirSync(films)) expect(folder).toMatch(pattern("FolderName"));
    const written = readdirSync(join(films, ID)).filter((name) => name !== "pictures");
    expect(written).toHaveLength(4);
    for (const file of written) expect(file).toMatch(pattern("FileName"));
    const pictures = readdirSync(join(films, ID, "pictures"));
    expect(pictures).toHaveLength(1);
    for (const file of pictures) expect(file).toMatch(pattern("PictureName"));
  });

  // The same folder name and result stand in installer/setup/SetupLayoutCheck.Films.cs
  it.runIf(process.platform === "win32")("names the lock of a film as the program does", async () => {
    const folder = new FilmDisk(join(root, "films")).folderOf(ID);
    const name = "hc-film-" + createHash("sha256").update(folder.toLowerCase()).digest("hex").slice(0, 40);
    const lock = await systemFilmLocks.take(folder);
    try {
      expect(readdirSync("\\\\.\\pipe\\")).toContain(name);
    } finally {
      await lock?.release();
    }
    expect(read("installer/setup/SetupLayoutCheck.Films.cs")).toContain("hc-film-1f7f7ed51edf8d2f05b841aa81e9878d8470350d");
    expect("hc-film-" + createHash("sha256").update(`c:\\users\\name\\films\\${ID}`).digest("hex").slice(0, 40)).toBe("hc-film-1f7f7ed51edf8d2f05b841aa81e9878d8470350d");
  });
});
