// Writes the project files of engine/tests/fixtures that were packed by other ZIP tools (Windows only):
//
//   node engine/tests/fixtures/make-fixtures.mjs
//
// It lays out manifest.json, history.json and thumbnails/preview.png in a temporary folder (format id and digest
// context come from protocol/engine-protocol.json) and packs it with the tar.exe that ships with Windows (bsdtar,
// ZIP format) and with PowerShell's Compress-Archive. project_file_test.cpp reads them, so the engine is known to
// open containers it did not write itself. Windows PowerShell 5.1's Compress-Archive writes backslashes into the
// names of files in sub-folders (thumbnails\preview.png), which the engine refuses; so it packs one container
// without the thumbnail (must open) and one with it (must be refused with refused_structure).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const protocol = JSON.parse(readFileSync(resolve(here, "../../../protocol/engine-protocol.json"), "utf8"));
const constant = (name) => protocol.constants.find((c) => c.name === name).value;

const history = JSON.stringify({
  format: 1,
  documentId: "fixture-repacked",
  settings: { lengthUnit: "mm" },
  nextId: 1,
  parameters: [],
  components: [],
  timeline: [],
});
const digest = createHash("sha256")
  .update(Buffer.concat([Buffer.from(constant("historyDigestContext"), "ascii"), Buffer.from([0]), Buffer.from(history, "utf8")]))
  .digest("hex");
const manifestText = (withThumbnail) => {
  const manifest = {
    format: constant("documentFormatId"),
    formatVersion: 1,
    generator: { name: "fixture", version: "make-fixtures" },
    documentId: "fixture-repacked",
    historyDigest: digest,
  };
  if (withThumbnail) manifest.thumbnail = "thumbnails/preview.png";
  return `${JSON.stringify(manifest, null, 2)}\n`;
};

// A 2 x 1 pixel RGB PNG.
const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(2, 0);
header.writeUInt32BE(1, 4);
header[8] = 8;
header[9] = 2;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 0, 0, 255]))),
  chunk("IEND", Buffer.alloc(0)),
]);

const work = mkdtempSync(join(tmpdir(), "hc-fixtures-"));
try {
  const content = join(work, "content");
  mkdirSync(join(content, "thumbnails"), { recursive: true });
  writeFileSync(join(content, "manifest.json"), manifestText(true));
  writeFileSync(join(content, "history.json"), history);
  writeFileSync(join(content, "thumbnails", "preview.png"), png);
  const flat = join(work, "flat");
  mkdirSync(flat);
  writeFileSync(join(flat, "manifest.json"), manifestText(false));
  writeFileSync(join(flat, "history.json"), history);

  const tarOut = join(here, "repacked-tar.hcube");
  rmSync(tarOut, { force: true });
  const windowsTar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  execFileSync(windowsTar, ["--format", "zip", "-cf", tarOut, "-C", content, "manifest.json", "history.json", "thumbnails"], { stdio: "inherit" });

  // Compress-Archive only writes files ending in .zip.
  const compress = (from, name) => {
    const zipOut = join(work, `${name}.zip`);
    const command = `Compress-Archive -Path '${join(from, "*")}' -DestinationPath '${zipOut}' -Force`;
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { stdio: "inherit" });
    writeFileSync(join(here, `${name}.hcube`), readFileSync(zipOut));
  };
  compress(flat, "repacked-compress-archive");
  compress(content, "repacked-compress-archive-subfolder");
  console.log("wrote repacked-tar.hcube, repacked-compress-archive.hcube and repacked-compress-archive-subfolder.hcube");
} finally {
  rmSync(work, { recursive: true, force: true });
}
