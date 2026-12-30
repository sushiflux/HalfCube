// Checks the licences of what is really inside the render program, from the build itself and not from a list:
//
//   1. The linker map names every library whose code was linked. Each must belong to a component of
//      third_party/manifest.json (group "render") or to the C++ runtime and the Windows SDK.
//   2. The import tables of the program and of the DLLs next to it: every DLL belongs to a component or to Windows.
//   3. Every source file and header the compiler read must belong to a component, HalfCube, the compiler or the Windows
//      SDK, and none may carry a GPL notice.
//   4. Every component found needs an allowed licence, its licence texts, 'shipped' in the manifest and an entry in
//      third_party/notices.sources.json; no other component of the group may be marked as shipped or listed.
//
//   node render/scripts/check-licences.mjs [--list]
//
// Runs at the end of render/scripts/build-windows.ps1. Exit code 1 on any problem.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const build = join(repo, "render/_build");
const release = join(build, "windows-release");
const problems = [];

const manifest = JSON.parse(readFileSync(join(repo, "third_party/manifest.json"), "utf8"));
const components = new Map(manifest.components.filter((c) => c.group === "render").map((c) => [c.id, c]));

const ALLOWED = new Set([
  "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "BSL-1.0", "MIT", "Zlib", "libpng-2.0", "IJG", "libtiff",
  "LicenseRef-ICC", // BSD with a rule about the name ICC; part of OpenColorIO
]);

// Library name in the linker map (without .lib) to component.
const LIBRARIES = [
  [/^cycles_\w+$|^extern_sky$/, "cycles"],
  [/^OpenImageIO(_Util)?$/, "openimageio"],
  [/^OpenColorIO$/, "opencolorio"],
  [/^(OpenEXR|OpenEXRUtil|OpenEXRCore|IlmThread|Iex)(-\d+_\d+)?$/, "openexr"],
  [/^Imath(-\d+_\d+)?$/, "imath"],
  [/^pugixml$/, "pugixml"],
  [/^fmt$/, "fmt"],
  [/^libzs$/, "zlib"],
  [/^minizip-ng$/, "minizip-ng"],
  [/^libpng16_static$/, "libpng"],
  [/^jpeg-static$/, "libjpeg-turbo"],
  [/^tiff$/, "libtiff"],
  [/^deflatestatic$/, "libdeflate"],
  [/^zstd_static$/, "zstd"],
  [/^libexpatMD$/, "expat"],
  [/^yaml-cpp$/, "yaml-cpp"],
  [/^pystring$/, "pystring"],
  [/^embree4$/, "embree"],
  [/^tbb12$/, "onetbb"],
  [/^OpenImageDenoise$/, "oidn"],
];
// C++ runtime of the compiler and import libraries of the Windows SDK.
const SYSTEM_LIBRARIES = /^(msvcrt|msvcprt|vcruntime|ucrt|oldnames|libvcruntime|kernel32|user32|gdi32|advapi32|shell32|shlwapi|ole32|oleaut32|uuid|psapi|version|dbghelp|ws2_32|bcrypt|crypt32|winmm|comdlg32|winspool)$/i;
const DLLS = new Map([
  ["embree4.dll", "embree"], ["openimagedenoise.dll", "oidn"], ["openimagedenoise_core.dll", "oidn"],
  ["openimagedenoise_device_cpu.dll", "oidn"], ["tbb12.dll", "onetbb"],
]);
const SYSTEM_DLLS = /^(api-ms-win-[\w-]+|msvcp140\w*|vcruntime140\w*|kernel32|user32|advapi32|shell32|shlwapi|ole32|psapi|version|dbghelp|ws2_32|bcrypt|wintrust)\.dll$/i;

const found = new Map(); // component id -> set of ways it is contained
const mark = (id, how) => {
  if (!components.has(id)) problems.push(`${id} is part of the program but not in third_party/manifest.json.`);
  if (!found.has(id)) found.set(id, new Set());
  found.get(id).add(how);
};

function need(path) {
  if (existsSync(path)) return true;
  problems.push(`${relative(repo, path)} is missing; run render/scripts/build-windows.ps1.`);
  return false;
}

// ---------------------------------------------------------------- 1. linker map

const programs = ["halfcube-render", "halfcube-render-test"];
let linkedObjects = 0;
for (const mapFile of programs.map((name) => join(release, `${name}.map`))) {
  if (!need(mapFile)) continue;
  const seen = new Set();
  for (const line of readFileSync(mapFile, "latin1").split(/\r?\n/)) {
    // " 0001:00000010  symbol  0000000140001010 f i  library:object.obj" or only "object.obj" for our own files
    const match = /^ [0-9a-f]{4}:[0-9a-f]{8}\s+\S.*\s[0-9a-f]{16}\s+(?:[fi]\s+)*(\S.*)$/i.exec(line);
    if (match) seen.add(match[1].trim());
  }
  linkedObjects += seen.size;
  if (seen.size < 100) problems.push(`${basename(mapFile)} holds only ${seen.size} object files; its format is not understood.`);
  for (const item of seen) {
    const colon = item.indexOf(":");
    if (colon < 0) {
      // Files of the two programs themselves; the names in angle brackets and with stars are made by the linker.
      if (!/^(main|demo_scene|image_file|render_job|box_projection|surroundings|program|cycles_renderer|memory_need)\.cpp\.obj$/.test(item) && !/^<[\w-]+>$|^\* linker generated .*\*$/.test(item)) problems.push(`Unknown object file in the program: ${item}`);
      continue;
    }
    const library = item.slice(0, colon).replace(/\.(lib|dll)$/i, "");
    const known = LIBRARIES.find(([pattern]) => pattern.test(library));
    if (library === "halfcube_render_shell") continue; // our own: engine/src/render
    if (known) mark(known[1], "linked");
    else if (!SYSTEM_LIBRARIES.test(library)) problems.push(`Unknown library in the program: ${item}`);
  }
}

// ---------------------------------------------------------------- 2. import tables

/** Names of the DLLs a 64-bit Windows program loads, delay-loaded ones included. */
function importedDlls(path) {
  const data = readFileSync(path);
  const pe = data.readUInt32LE(0x3c);
  const sectionCount = data.readUInt16LE(pe + 6);
  const optional = pe + 24;
  if (data.readUInt16LE(optional) !== 0x20b) throw new Error(`${path} is no 64-bit program`);
  const sections = optional + data.readUInt16LE(pe + 20);
  const offset = (rva) => {
    for (let i = 0; i < sectionCount; i++) {
      const s = sections + 40 * i;
      const start = data.readUInt32LE(s + 12);
      if (rva >= start && rva < start + data.readUInt32LE(s + 16)) return rva - start + data.readUInt32LE(s + 20);
    }
    throw new Error(`${path}: address ${rva} is in no section`);
  };
  const names = [];
  for (const [entry, size, nameAt] of [[1, 20, 12], [13, 32, 4]]) {
    const table = data.readUInt32LE(optional + 112 + 8 * entry);
    if (!table) continue;
    for (let at = offset(table); data.readUInt32LE(at + nameAt) !== 0; at += size) {
      const start = offset(data.readUInt32LE(at + nameAt));
      names.push(data.toString("latin1", start, data.indexOf(0, start)));
    }
  }
  return names;
}

const bin = join(release, "bin");
if (need(bin)) {
  for (const file of readdirSync(bin).filter((f) => /\.(exe|dll)$/i.test(f))) {
    if (/\.dll$/i.test(file)) {
      const id = DLLS.get(file.toLowerCase());
      if (id) mark(id, "DLL");
      else problems.push(`Unknown DLL next to the program: ${file}`);
    }
    for (const dll of importedDlls(join(bin, file))) {
      if (SYSTEM_DLLS.test(dll)) continue;
      if (!DLLS.has(dll.toLowerCase())) problems.push(`${file} loads an unknown DLL: ${dll}`);
      else if (!existsSync(join(bin, dll))) problems.push(`${file} loads ${dll}, which is not next to it.`);
    }
  }
}

// ---------------------------------------------------------------- 3. every file the compiler read

const GPL = /SPDX-License-Identifier:[^\n]*\b[AL]?GPL|GNU\s+(?:Lesser\s+|Library\s+|Affero\s+)?General\s+Public\s+License|\bGPL(?:v[23]|-[23])/i;
// Offered under a choice of licences, one of which is used here; see "licenseNote" in the manifest.
const CHOICE = new Map([["zstd", /You may select, at your option, one of the above-listed licenses/]]);
const slashes = (p) => p.replaceAll("\\", "/");
// A component of the engine that the messages of the picture program use too; it has its notice there.
const sharedRoot = slashes(join(repo, "engine/_deps/nlohmann-json")).toLowerCase() + "/";
const depsRoot = slashes(join(repo, "engine/_deps/render")).toLowerCase() + "/";
const prefixInclude = slashes(join(build, "prefix")).toLowerCase() + "/";
const ownRoots = ["render/", "engine/src/"].map((p) => slashes(join(repo, p)).toLowerCase());
const SYSTEM_PATH = /\/(vc\/tools\/msvc|windows kits)\//;

const files = new Set();
const inputs = join(build, "inputs");
if (need(inputs)) {
  const builds = [...components.keys()].filter((id) => !["embree", "oidn", "onetbb"].includes(id));
  for (const id of builds) {
    const deps = join(inputs, `${id}.deps.txt`);
    const compile = join(inputs, `${id}.compile.json`);
    if (id === "robin-map") continue; // headers only, nothing is compiled
    if (!need(deps) || !need(compile)) continue;
    const commands = JSON.parse(readFileSync(compile, "utf8"));
    const folder = commands[0]?.directory ?? repo;
    const before = files.size;
    for (const c of commands) if (/\.(c|cc|cpp|cxx)$/i.test(c.file)) files.add(slashes(resolve(c.directory, c.file)));
    let headers = 0;
    for (const line of readFileSync(deps, "utf8").split(/\r?\n/)) {
      if (!/^\s+\S/.test(line)) continue;
      const path = line.trim();
      files.add(slashes(isAbsolute(path) ? path : resolve(folder, path)));
      headers++;
    }
    if (headers === 0 || files.size === before) problems.push(`No compiled files recorded for ${id}.`);
  }
}
let scanned = 0;
for (const file of files) {
  const lower = file.toLowerCase();
  if (SYSTEM_PATH.test(lower)) continue;
  let owner = null;
  if (lower.startsWith(depsRoot)) {
    owner = lower.slice(depsRoot.length).split("/")[0];
    if (!components.has(owner)) problems.push(`Compiled file of an unknown component: ${relative(repo, file)}`);
  } else if (!lower.startsWith(prefixInclude) && !lower.startsWith(sharedRoot) && !ownRoots.some((root) => lower.startsWith(root))) {
    problems.push(`Compiled file outside of the known folders: ${file}`);
    continue;
  }
  if (!existsSync(file)) continue; // made during configuration and removed again
  scanned++;
  const text = readFileSync(file, "latin1");
  if (!GPL.test(text) || lower === slashes(join(repo, "render/compat/atomic_ops.h")).toLowerCase()) continue;
  const choice = [...CHOICE.values()].some((pattern) => pattern.test(text.replace(/\s*\n\s*\*?\s*/g, " ")));
  if (!choice) problems.push(`Compiled file with a GPL notice: ${relative(repo, file)}`);
}
if (scanned < 1000) problems.push(`Only ${scanned} compiled files were found; the record of the build is incomplete.`);
// Libraries without object code of their own in the program. OpenImageIO installs its own copy of the fmt headers.
for (const [id, folder] of [["fmt", /\/(openimageio\/detail\/)?fmt\//], ["robin-map", /\/tsl\//]]) {
  if ([...files].some((f) => f.toLowerCase().startsWith(prefixInclude) && folder.test(f.toLowerCase()))) mark(id, "headers");
}

// ---------------------------------------------------------------- 4. licences and texts

const notices = JSON.parse(readFileSync(join(repo, "third_party/notices.sources.json"), "utf8"));
const listed = new Set(notices.entries.filter((e) => e.from.kind === "manifest" && components.has(e.from.id)).map((e) => e.from.id));
for (const id of found.keys()) {
  const component = components.get(id);
  if (!component) continue;
  for (const token of component.license.split(/\s+(?:AND|OR|WITH)\s+|[()]/).filter(Boolean)) {
    if (!ALLOWED.has(token)) problems.push(`${id}: licence ${token} is not on the list of allowed licences.`);
  }
  if (component.licenseFiles.length === 0) problems.push(`${id}: no licence text named in the manifest.`);
  for (const file of component.licenseFiles) if (!existsSync(join(repo, file))) problems.push(`${id}: licence text ${file} is missing.`);
  if (!listed.has(id)) problems.push(`${id} is part of the program but has no entry in third_party/notices.sources.json.`);
  if (!component.shipped || !component.usedIn.includes("engine-native")) problems.push(`${id} is part of the program but not marked as shipped in third_party/manifest.json.`);
}
for (const [id, component] of components) {
  if (found.has(id)) continue;
  if (listed.has(id)) problems.push(`third_party/notices.sources.json lists ${id}, which is not part of the program.`);
  if (component.shipped) problems.push(`third_party/manifest.json marks ${id} as shipped, but it is not part of the program.`);
}

if (process.argv.includes("--list")) {
  for (const [id, c] of components) console.log(`${id.padEnd(14)} ${c.version.padEnd(10)} ${(found.has(id) ? [...found.get(id)].join(", ") : "not contained").padEnd(16)} ${c.license}`);
}
if (problems.length > 0) {
  console.error(`licence check failed, ${problems.length} problem(s):`);
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log(`licence check passed: ${found.size} components, ${linkedObjects} linked object files, ${scanned} compiled files without a GPL obligation (${programs.join(", ")})`);
