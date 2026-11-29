// Maintenance script (needs the network; not part of CI): writes third_party/licenses/velopack-rust-crates.txt, the licence
// notices of the Rust libraries inside Velopack's native Windows programs (Update.exe, Setup.exe, the Node addon).
//
//   node scripts/notices/velopack-crates.ts <velopack-version> [--cache <folder>] [--binaries <folder with setup_x64.exe ...>]
//
// Run it again whenever the Velopack version in third_party/notices.sources.json changes, then pin the SHA-256 of the new text
// file there and run "npm run notices". Without a Rust toolchain (cargo-about) the list is derived like this, all from real files:
//   1. Cargo.lock and the Cargo.toml files of the workspace members velopack_bins (Update.exe, Setup.exe, Stub.exe), velopack,
//      velopack_l18n and velopack_nodeffi (the Node addon) at the git tag of the version, from github.com/velopack/velopack.
//   2. Starting at those members, the dependency graph of the lock file is walked. An edge counts only when the Cargo.toml of the
//      crate declares the dependency as a normal dependency for x86_64-pc-windows-msvc (target tables evaluated, dev- and
//      build-dependencies and procedural-macro crates left out, because none of them ends up in the programs).
//   3. Every crate is downloaded from crates.io, its SHA-256 is compared with the one in Cargo.lock, and its licence files are taken
//      unchanged from the package; the licence expression is the one of its Cargo.toml.
//   4. Optional proof (--binaries): the crate names found in the paths that the compiled programs embed must all be in the list.
// Features are not resolved per package, so a crate that is only enabled for another platform through a feature can appear in the
// list although it is not compiled in (the list may be too long, never too short).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const args = process.argv.slice(2);
const version = args.find((a) => /^\d+\.\d+\.\d+$/.test(a));
const option = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!version) {
  console.error("usage: node scripts/notices/velopack-crates.ts <velopack-version> [--cache <folder>] [--binaries <folder>]");
  process.exit(2);
}
// The product name is read from branding/branding.json, the one place that holds it.
const brand = JSON.parse(readFileSync(new URL("../../branding/branding.json", import.meta.url), "utf8")) as { name: string; slug: string };
const cache = option("--cache") ?? join(tmpdir(), `${brand.slug}-velopack-crates`);
mkdirSync(cache, { recursive: true });
const outFile = new URL("../../third_party/licenses/velopack-rust-crates.txt", import.meta.url);

// ------------------------------------------------------------------------------------------ fetching
async function get(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url);
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    if (attempt >= 4 || response.status === 404) throw new Error(`${url}: HTTP ${response.status}`);
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
}
const raw = (path: string): string => `https://raw.githubusercontent.com/velopack/velopack/${version}/${path}`;

// ------------------------------------------------------------------------------------------ Cargo.lock
interface LockPackage {
  name: string;
  version: string;
  source?: string;
  checksum?: string;
  deps: string[];
}
function parseLock(text: string): LockPackage[] {
  const out: LockPackage[] = [];
  for (const block of text.replace(/\r/g, "").split("\n[[package]]\n").slice(1)) {
    const field = (k: string): string | undefined => new RegExp(`^${k} = "([^"]*)"`, "m").exec(block)?.[1];
    const depBlock = /^dependencies = \[\n([\s\S]*?)^\]/m.exec(block)?.[1] ?? "";
    const deps = [...depBlock.matchAll(/^\s*"([^"]+)",?$/gm)].map((m) => m[1] ?? "");
    out.push({ name: field("name") as string, version: field("version") as string, source: field("source"), checksum: field("checksum"), deps });
  }
  return out;
}

// ------------------------------------------------------------------------------------------ cfg evaluation (x86_64-pc-windows-msvc)
const TRIPLE = "x86_64-pc-windows-msvc";
const CFG_VALUES: Record<string, string[]> = {
  target_os: ["windows"],
  target_family: ["windows"],
  target_arch: ["x86_64"],
  target_env: ["msvc"],
  target_pointer_width: ["64"],
  target_endian: ["little"],
  target_vendor: ["pc"],
  target_has_atomic: ["8", "16", "32", "64", "ptr"],
  panic: ["unwind"],
};
const CFG_FLAGS = new Set(["windows"]);
const unknownCfg = new Set<string>();

function evalCfg(expr: string): boolean {
  const tokens = expr.match(/[A-Za-z_][A-Za-z0-9_]*|"[^"]*"|[(),=]/g) ?? [];
  let pos = 0;
  const parse = (): boolean => {
    const name = tokens[pos++] ?? "";
    if (name === "all" || name === "any") {
      pos++; // (
      const values: boolean[] = [];
      while (tokens[pos] !== ")") {
        values.push(parse());
        if (tokens[pos] === ",") pos++;
      }
      pos++;
      return name === "all" ? values.every(Boolean) : values.some(Boolean);
    }
    if (name === "not") {
      pos++;
      const value = parse();
      pos++;
      return !value;
    }
    if (tokens[pos] === "=") {
      pos++;
      const value = (tokens[pos++] ?? "").slice(1, -1);
      const known = CFG_VALUES[name];
      if (!known) {
        unknownCfg.add(`${name}=${value}`);
        return false;
      }
      return known.includes(value);
    }
    if (!CFG_FLAGS.has(name) && name !== "unix" && name !== "debug_assertions" && name !== "test" && name !== "miri" && name !== "doc") unknownCfg.add(name);
    return CFG_FLAGS.has(name);
  };
  return parse();
}

function targetApplies(target: string | null): boolean {
  if (target === null) return true;
  const cfg = /^cfg\((.*)\)$/s.exec(target.trim());
  return cfg ? evalCfg(cfg[1] ?? "") : target.trim() === TRIPLE;
}

// ------------------------------------------------------------------------------------------ Cargo.toml (the parts needed)
interface Manifest {
  license: string | null;
  licenseFile: string | null;
  repository: string | null;
  authors: string[];
  procMacro: boolean;
  /** Real package names of the normal dependencies that apply to the target. */
  deps: Set<string>;
}

function splitKey(header: string): string[] {
  const parts: string[] = [];
  let i = 0;
  while (i < header.length) {
    const c = header[i];
    if (c === "'" || c === '"') {
      const end = header.indexOf(c, i + 1);
      parts.push(header.slice(i + 1, end));
      i = end + 1;
    } else if (c === ".") i++;
    else {
      const m = /^[^.'"\s]+/.exec(header.slice(i));
      if (!m) {
        i++;
        continue;
      }
      parts.push(m[0]);
      i += m[0].length;
    }
  }
  return parts;
}

function parseManifest(text: string): Manifest {
  const manifest: Manifest = { license: null, licenseFile: null, repository: null, authors: [], procMacro: false, deps: new Set() };
  let section: string[] = [];
  let depName: string | null = null; // inside [dependencies.foo]
  let depPackage: string | null = null;
  let depApplies = false;
  const flushDep = (): void => {
    if (depName && depApplies) manifest.deps.add(depPackage ?? depName);
    depName = null;
    depPackage = null;
  };
  const lines = text.replace(/\r/g, "").split("\n");
  for (let n = 0; n < lines.length; n++) {
    const line = (lines[n] ?? "").trim();
    if (line === "" || line.startsWith("#")) continue;
    const header = /^\[(?!\[)(.+)\]$/.exec(line);
    if (header) {
      flushDep();
      section = splitKey(header[1] ?? "");
      let target: string | null = null;
      let rest = section;
      if (rest[0] === "target") {
        target = rest[1] ?? null;
        rest = rest.slice(2);
      }
      if (rest[0] === "dependencies") {
        if (rest.length === 2) {
          depName = rest[1] ?? null;
          depApplies = targetApplies(target);
        }
      }
      continue;
    }
    if (/^\[\[/.test(line)) {
      flushDep();
      section = ["[[" + line.slice(2)];
      continue;
    }
    const kv = /^([A-Za-z0-9_\-."']+)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1] ?? "";
    let value = kv[2] ?? "";
    // Multi-line arrays: skip their lines (none of the values needed here is one).
    if (value.startsWith("[") && !value.includes("]")) {
      while (n + 1 < lines.length && !(lines[n] ?? "").includes("]")) n++;
    }
    value = value.trim();
    const str = (v: string): string | null => /^"((?:[^"\\]|\\.)*)"/.exec(v)?.[1] ?? null;
    if (section[0] === "package") {
      if (key === "license") manifest.license = str(value);
      else if (key === "license-file") manifest.licenseFile = str(value);
      else if (key === "repository") manifest.repository = str(value);
      else if (key === "authors") manifest.authors = [...value.matchAll(/"([^"]*)"/g)].map((m) => m[1] ?? "");
    } else if (section[0] === "lib" && key === "proc-macro" && value === "true") manifest.procMacro = true;
    else if (depName) {
      if (key === "package") depPackage = str(value);
    } else {
      let target: string | null = null;
      let rest = section;
      if (rest[0] === "target") {
        target = rest[1] ?? null;
        rest = rest.slice(2);
      }
      if (rest.length === 1 && rest[0] === "dependencies" && targetApplies(target)) {
        const name = (key.split(".")[0] ?? key).replace(/["']/g, "");
        const rename = /package\s*=\s*"([^"]+)"/.exec(value)?.[1];
        manifest.deps.add(rename ?? name);
      }
    }
  }
  flushDep();
  return manifest;
}

// ------------------------------------------------------------------------------------------ tar
function readTar(gz: Buffer): Map<string, Buffer> {
  const data = gunzipSync(gz);
  const files = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const field = (from: number, length: number): string => header.subarray(from, from + length).toString("latin1").replace(/\0.*$/s, "");
    const size = parseInt(field(124, 12).trim() || "0", 8);
    const type = field(156, 1);
    const prefix = field(345, 155);
    const name = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100);
    offset += 512;
    if (type === "0" || type === "") files.set(name, Buffer.from(data.subarray(offset, offset + size)));
    offset += Math.ceil(size / 512) * 512;
  }
  return files;
}

// ------------------------------------------------------------------------------------------ main
const sha256 = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

const lock = parseLock((await get(raw("Cargo.lock"))).toString("utf8"));
const byName = new Map<string, LockPackage[]>();
for (const p of lock) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
const resolve = (ref: string): LockPackage => {
  const [name, ver] = ref.split(" ") as [string, string | undefined];
  const candidates = byName.get(name) ?? [];
  const found = ver ? candidates.find((p) => p.version === ver) : candidates[0];
  if (!found) throw new Error(`Cargo.lock has no package for ${ref}`);
  return found;
};

const memberPaths: Record<string, string> = {
  velopack_bins: "src/bins/Cargo.toml",
  velopack: "src/lib-rust/Cargo.toml",
  velopack_l18n: "src/l18n/Cargo.toml",
  velopack_nodeffi: "src/lib-nodejs/velopack_nodeffi/Cargo.toml",
};

interface Crate {
  pkg: LockPackage;
  manifest: Manifest;
  files: Map<string, Buffer>;
}
const crates = new Map<string, Crate>();

async function load(pkg: LockPackage): Promise<Crate> {
  if (!pkg.source) {
    const path = memberPaths[pkg.name];
    if (!path) throw new Error(`workspace member ${pkg.name} has no known Cargo.toml path`);
    return { pkg, manifest: parseManifest((await get(raw(path))).toString("utf8")), files: new Map() };
  }
  if (!pkg.source.startsWith("registry+https://github.com/rust-lang/crates.io-index")) throw new Error(`${pkg.name}: unexpected source ${pkg.source}`);
  const file = join(cache, `${pkg.name}-${pkg.version}.crate`);
  let bytes: Buffer;
  if (existsSync(file)) bytes = readFileSync(file);
  else {
    bytes = await get(`https://static.crates.io/crates/${pkg.name}/${pkg.name}-${pkg.version}.crate`);
    writeFileSync(file, bytes);
  }
  if (sha256(bytes) !== pkg.checksum) throw new Error(`${pkg.name} ${pkg.version}: SHA-256 of the download differs from Cargo.lock`);
  const tar = readTar(bytes);
  const root = `${pkg.name}-${pkg.version}/`;
  const files = new Map<string, Buffer>();
  for (const [name, content] of tar) if (name.startsWith(root) && !name.slice(root.length).includes("/")) files.set(name.slice(root.length), content);
  const toml = files.get("Cargo.toml");
  if (!toml) throw new Error(`${pkg.name} ${pkg.version}: no Cargo.toml in the package`);
  return { pkg, manifest: parseManifest(toml.toString("utf8")), files };
}

// Breadth-first walk with a small pool of parallel downloads.
let queue: LockPackage[] = Object.keys(memberPaths).filter((n) => n !== "velopack").map((n) => byName.get(n)?.find((p) => !p.source) as LockPackage);
queue.push(byName.get("velopack")?.find((p) => !p.source) as LockPackage);
while (queue.length > 0) {
  const batch = queue.filter((p, i, all) => !crates.has(`${p.name} ${p.version}`) && all.findIndex((q) => q.name === p.name && q.version === p.version) === i);
  queue = [];
  for (let i = 0; i < batch.length; i += 12) {
    const loaded = await Promise.all(batch.slice(i, i + 12).map(load));
    for (const crate of loaded) {
      crates.set(`${crate.pkg.name} ${crate.pkg.version}`, crate);
      if (crate.manifest.procMacro) continue;
      for (const ref of crate.pkg.deps) {
        const dep = resolve(ref);
        if (crate.manifest.deps.has(dep.name)) queue.push(dep);
      }
    }
  }
}

const shipped = [...crates.values()].filter((c) => c.pkg.source && !c.manifest.procMacro).sort((a, b) => (a.pkg.name === b.pkg.name ? (a.pkg.version < b.pkg.version ? -1 : 1) : a.pkg.name < b.pkg.name ? -1 : 1));
console.error(`${shipped.length} crates for ${TRIPLE} (${crates.size - shipped.length} workspace members and proc-macro crates left out)`);
if (unknownCfg.size > 0) console.error(`cfg values treated as false: ${[...unknownCfg].join(", ")}`);

// Optional proof against the compiled programs.
const binariesDirs = args.flatMap((a, i) => (a === "--binaries" ? [args[i + 1] ?? ""] : []));
// Libraries that the Rust standard library itself contains; they are covered by its notices at the end of the output.
const STD_OWNED = new Set(["rustc-demangle"]);
if (binariesDirs.length > 0) {
  const found = new Set<string>();
  const re = /crates\.io-[0-9a-f]+[\\/]([A-Za-z0-9_-]+)-(\d+\.\d+\.\d+[A-Za-z0-9.+-]*)[\\/]/g;
  const files: string[] = [];
  for (const dir of binariesDirs) {
    for (const f of readdirSync(dir).filter((n) => /^(setup_x64|update_x64|stub_x64)\.exe$|win_x64_msvc\.node$/.test(n))) {
      files.push(f);
      const text = readFileSync(join(dir, f)).toString("latin1");
      for (const m of text.matchAll(re)) found.add(`${m[1]} ${m[2]}`);
    }
  }
  if (files.length === 0) throw new Error("--binaries: no setup_x64.exe, update_x64.exe, stub_x64.exe or Windows .node file found");
  const listed = new Set(shipped.map((c) => `${c.pkg.name} ${c.pkg.version}`));
  const missing = [...found].filter((k) => !listed.has(k) && !STD_OWNED.has(k.split(" ")[0] ?? ""));
  console.error(`proof: ${found.size} crates named in ${files.join(", ")}; not in the list: ${missing.length === 0 ? "none" : missing.join(", ")}`);
  if (missing.length > 0) process.exit(1);
}

// ------------------------------------------------------------------------------------------ output
const LICENSE_FILE = /^(licen[sc]e|copying|unlicense|notice|copyright)([-_. ].*)?$/i;
const lf = (b: Buffer): string => b.toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\s+$/, "\n");
interface Block {
  text: string;
  crates: string[];
  fileNames: Set<string>;
}
const blocks: Block[] = [];
const noFile: string[] = [];
const table: string[] = [];
for (const c of shipped) {
  const id = `${c.pkg.name} ${c.pkg.version}`;
  const names = [...c.files.keys()].filter((n) => LICENSE_FILE.test(n) && !/\.(rs|toml|json|yml|yaml|sh|py|c|h)$/i.test(n)).sort();
  if (names.length === 0) noFile.push(`${id}  ${c.manifest.license ?? "(none stated)"}${c.manifest.authors.length > 0 ? `  authors: ${c.manifest.authors.map((a) => a.replace(/<[^>]*>/, "").trim()).join("; ")}` : ""}`);
  for (const name of names) {
    const text = lf(c.files.get(name) as Buffer);
    const same = blocks.find((b) => b.text === text);
    if (same) {
      same.crates.push(id);
      same.fileNames.add(name);
    } else blocks.push({ text, crates: [id], fileNames: new Set([name]) });
  }
  table.push(`  ${id}  ${c.manifest.license ?? (c.manifest.licenseFile ? `(see ${c.manifest.licenseFile})` : "(none stated)")}${c.manifest.repository ? `  ${c.manifest.repository}` : ""}`);
}
const sep = "=".repeat(78);
const parts: string[] = [];
parts.push(`Rust libraries inside the native programs of Velopack ${version}

Velopack (https://github.com/velopack/velopack, MIT) installs and updates ${brand.name}. Its native programs (Update.exe, Setup.exe,
the Windows start stub and the Node addon of the npm package "velopack") are written in Rust and contain the libraries listed
below. Their licences are the ones the libraries name in their own Cargo.toml; the texts that follow are the licence files
of the published packages, unchanged. Where a library offers a choice of licences (for example "MIT OR Apache-2.0"), it can be used under
either of them.

The list is made from the Cargo.lock of Velopack ${version} and the Cargo.toml files of the libraries: the dependencies that are
built into the programs for 64-bit Windows (x86_64-pc-windows-msvc), without build tools and development dependencies. It was checked
against the library paths that the compiled programs embed. The Rust standard library (MIT OR Apache-2.0, https://github.com/rust-lang/rust) is part of
every Rust program; its notices are at the end of this file.

${shipped.length} libraries (name, version, licence, source):
${table.join("\n")}
`);
for (const block of blocks.sort((a, b) => b.crates.length - a.crates.length || (a.text < b.text ? -1 : 1))) {
  parts.push(`${sep}\n${[...block.fileNames].sort().join(", ")} of: ${block.crates.join(", ")}\n${sep}\n\n${block.text}`);
}
const STD_FILES = ["LICENSE-MIT", "LICENSE-APACHE", "COPYRIGHT"];
for (const name of STD_FILES) {
  const text = lf(await get(`https://raw.githubusercontent.com/rust-lang/rust/master/${name}`));
  parts.push(`${sep}
Rust standard library: ${name} (https://github.com/rust-lang/rust, includes rustc-demangle)
${sep}

${text}`);
}
if (noFile.length > 0) {
  parts.push(`${sep}\nLibraries whose published package contains no licence file\n${sep}\n\nThese libraries state their licence in their Cargo.toml (see the list above) but do not ship a licence file in the package:\n${noFile.map((n) => `  ${n}`).join("\n")}\n`);
}
const output = parts.join("\n").replace(/\n{3,}/g, "\n\n");
writeFileSync(outFile, output);
console.error(`wrote ${outFile.pathname}: ${output.length} characters, ${blocks.length} distinct licence texts, ${noFile.length} libraries without a licence file`);
console.error(`sha256 ${createHash("sha256").update(output).digest("hex")}`);
