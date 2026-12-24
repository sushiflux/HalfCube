// Generates the types and the strict readers of the picture program's protocol from render-protocol.json:
//   app/src/render/generated/protocol.ts      types, constants, readToProgram, readFromProgram
//   engine/src/generated/render_protocol.hpp  the same for C++ (namespace hc::render)
//
//   node protocol/generate-render.mjs [--check] [--source <file>] [--out-root <dir>]
//
// The readers hold every limit of the definition: numbers, lengths, lists, the place of every buffer in the payload. An unknown
// field, message or value is refused. What needs several fields together (does a buffer have the size its counts say) is checked by
// app/src/render/check.ts and engine/src/render/scene.cpp.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const sourcePath = option("--source") ?? join(here, "render-protocol.json");
const outRoot = option("--out-root") ?? dirname(here);
const def = JSON.parse(readFileSync(sourcePath, "utf8"));

function fail(message) {
  console.error(`render-protocol.json: ${message}`);
  process.exit(1);
}

const constants = new Map(def.constants.map((c) => [c.name, c.value]));
for (const [name, value] of constants) if (!Number.isSafeInteger(value) || value < 0) fail(`constant ${name} is not a whole number`);
const bound = (where, b) => {
  if (typeof b === "number" && Number.isFinite(b)) return b;
  if (typeof b !== "string") return fail(`${where} needs a limit`);
  const negative = b.startsWith("-");
  const value = constants.get(negative ? b.slice(1) : b);
  if (value === undefined) fail(`${where} names the unknown constant ${b}`);
  return negative ? -value : value;
};
const pascal = (s) => s[0].toUpperCase() + s.slice(1);
const tsConst = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

/** Every field has every limit it needs, so that no reader can be made without one. */
function checkField(where, f) {
  if (f.buffer) return;
  if (f.ref) return def.types[f.ref] ? undefined : fail(`${where} names the unknown type ${f.ref}`);
  if (f.array) {
    checkField(`${where}[]`, f.array);
    if (f.length === undefined) bound(`${where}.maxItems`, f.maxItems);
    return;
  }
  if (f.type === "integer" || f.type === "number") {
    if (bound(`${where}.min`, f.min) > bound(`${where}.max`, f.max)) fail(`${where} has min above max`);
    return;
  }
  if (f.type === "string") return f.enum ? undefined : void bound(`${where}.maxLength`, f.maxLength);
  if (f.type !== "boolean") fail(`${where} has no known type`);
}
const messages = { ToProgram: def.toProgram, FromProgram: def.fromProgram };
for (const [name, t] of Object.entries(def.types)) for (const [k, f] of Object.entries(t.fields)) checkField(`${name}.${k}`, f);
for (const group of Object.values(messages)) for (const [name, m] of Object.entries(group)) for (const [k, f] of Object.entries(m.fields)) checkField(`${name}.${k}`, f);

/** The types in an order in which each comes after those it uses. */
const order = [];
const visit = (name, trail = []) => {
  if (order.includes(name)) return;
  if (trail.includes(name)) fail(`the type ${name} contains itself`);
  for (const f of Object.values(def.types[name].fields)) {
    const ref = f.buffer ? "RenderBuffer" : (f.array ?? f).ref;
    if (ref) visit(ref, [...trail, name]);
  }
  order.push(name);
};
for (const name of Object.keys(def.types)) visit(name);
/** Whether any buffer lies in these fields: a message without one must not come with a payload. */
const hasBuffer = (fields) => Object.values(fields).some((f) => f.buffer || (f.ref ?? f.array?.ref ? hasBuffer(def.types[f.ref ?? f.array.ref].fields) : f.array?.buffer));
const messageName = (name) => `${pascal(name)}Message`;

// ---- TypeScript -------------------------------------------------------------------------------------------------------

const doc = (text, indent = "") => (text ? `${indent}/** ${text} */\n` : "");
const tsType = (f) => (f.buffer ? "RenderBuffer" : f.ref ? f.ref : f.array ? `${tsType(f.array)}[]` : f.enum ? f.enum.map((e) => JSON.stringify(e)).join(" | ") : f.type === "integer" ? "number" : f.type);
const tsFields = (fields) => Object.entries(fields).map(([k, f]) => `${doc(f.doc, "  ")}  ${k}${f.optional ? "?" : ""}: ${f.array?.enum ? `(${tsType(f.array)})[]` : tsType(f)};\n`).join("");
function tsRead(f, value, path) {
  if (f.buffer) return `bufferAt(${value}, ${path}, bytes)`;
  if (f.ref) return `read${f.ref}(${value}, ${path}, bytes)`;
  if (f.array) {
    const min = f.length ?? f.minItems ?? 0, max = f.length ?? bound("", f.maxItems);
    return `list(${value}, ${path}, ${min}, ${max}, (v, p) => ${tsRead(f.array, "v", "p")})`;
  }
  if (f.enum) return `oneOf(${value}, ${path}, [${f.enum.map((e) => JSON.stringify(e)).join(", ")}] as const)`;
  if (f.type === "string") return `text(${value}, ${path}, ${bound("", f.maxLength)})`;
  if (f.type === "boolean") return `flag(${value}, ${path})`;
  return `${f.type === "integer" ? "whole" : "real"}(${value}, ${path}, ${bound("", f.min)}, ${bound("", f.max)})`;
}
const tsObject = (fields, tag) =>
  `{\n${tag ? `    type: ${JSON.stringify(tag)},\n` : ""}${Object.entries(fields)
    .map(([k, f]) => (f.optional ? `    ...(o[${JSON.stringify(k)}] === undefined ? {} : { ${k}: ${tsRead(f, `o[${JSON.stringify(k)}]`, `\`\${path}.${k}\``)} }),\n` : `    ${k}: ${tsRead(f, `o[${JSON.stringify(k)}]`, `\`\${path}.${k}\``)},\n`))
    .join("")}  }`;
const names = (fields, tag) => `[${[...(tag ? ["type"] : []), ...Object.keys(fields)].map((k) => JSON.stringify(k)).join(", ")}]`;

function generateTs() {
  let s = `// Generated by protocol/generate-render.mjs from protocol/render-protocol.json. Do not edit; change the source and run "node protocol/generate-render.mjs".\n//\n// ${def.$comment}\n\n`;
  for (const c of def.constants) s += `${doc(c.doc)}export const ${tsConst(c.name)} = ${c.value};\n`;
  s += `
/** A message that is not one of this protocol, or beyond one of its limits. */
export class RenderProtocolError extends Error {
  /** Where in the message ("scene.meshes[3].look"). */
  readonly path: string;
  constructor(path: string, problem: string) {
    super(\`\${path}: \${problem}\`);
    this.name = "RenderProtocolError";
    this.path = path;
  }
}

`;
  for (const name of order) s += `${doc(def.types[name].doc)}export interface ${name} {\n${tsFields(def.types[name].fields)}}\n\n`;
  for (const [group, list] of Object.entries(messages)) {
    for (const [name, m] of Object.entries(list)) s += `${doc(m.doc)}export interface ${messageName(name)} {\n  type: ${JSON.stringify(name)};\n${tsFields(m.fields)}}\n\n`;
    s += `export type ${group} = ${Object.keys(list).map(messageName).join(" | ")};\n\n`;
  }
  s += `type Fields = Record<string, unknown>;

function fieldsOf(value: unknown, path: string, known: readonly string[]): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new RenderProtocolError(path, "is not an object");
  for (const key of Object.keys(value)) if (!known.includes(key)) throw new RenderProtocolError(path, \`has the unknown field "\${key.slice(0, 100)}"\`);
  return value as Fields;
}
function real(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new RenderProtocolError(path, "is not a finite number");
  if (value < min || value > max) throw new RenderProtocolError(path, \`is \${value}, allowed is \${min} to \${max}\`);
  return value;
}
function whole(value: unknown, path: string, min: number, max: number): number {
  if (!Number.isInteger(value)) throw new RenderProtocolError(path, "is not a whole number");
  return real(value, path, min, max);
}
function flag(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new RenderProtocolError(path, "is not true or false");
  return value;
}
function text(value: unknown, path: string, max: number): string {
  if (typeof value !== "string") throw new RenderProtocolError(path, "is not a text");
  if (value.length > max) throw new RenderProtocolError(path, \`has \${value.length} characters, allowed are \${max}\`);
  return value;
}
function oneOf<const T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new RenderProtocolError(path, \`is none of \${allowed.join(", ")}\`);
  return value as T;
}
function list<T>(value: unknown, path: string, min: number, max: number, read: (value: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) throw new RenderProtocolError(path, "is not a list");
  if (value.length < min || value.length > max) throw new RenderProtocolError(path, \`has \${value.length} entries, allowed are \${min} to \${max}\`);
  return Array.from(value, (v: unknown, i) => read(v, \`\${path}[\${i}]\`));
}
function noPayload(bytes: number, path: string): void {
  if (bytes !== 0) throw new RenderProtocolError(path, \`takes no payload, but came with \${bytes} bytes\`);
}

function bufferAt(value: unknown, path: string, bytes: number): RenderBuffer {
  const b = readRenderBuffer(value, path, bytes);
  if (b.offset % RENDER_PAYLOAD_ALIGNMENT !== 0) throw new RenderProtocolError(path, \`starts at \${b.offset}, which is no multiple of \${RENDER_PAYLOAD_ALIGNMENT}\`);
  if (b.offset + b.byteLength > bytes) throw new RenderProtocolError(path, \`ends at \${b.offset + b.byteLength}, the payload has \${bytes} bytes\`);
  return b;
}

`;
  for (const name of order) {
    const { fields } = def.types[name];
    const uses = tsObject(fields).includes(", bytes)");
    s += `function read${name}(value: unknown, path: string, ${uses ? "bytes" : "_bytes"}: number): ${name} {\n  const o = fieldsOf(value, path, ${names(fields)});\n  return ${tsObject(fields)};\n}\n`;
  }
  for (const [group, list] of Object.entries(messages)) {
    s += `\n/** Reads a message (a parsed header) that came with a payload of \`bytes\` bytes. Throws RenderProtocolError. */\nexport function read${group}(value: unknown, bytes: number): ${group} {\n  const type = typeof value === "object" && value !== null ? (value as Fields)["type"] : undefined;\n  const path = String(type).slice(0, 100);\n  switch (type) {\n`;
    for (const [name, m] of Object.entries(list)) s += `    case ${JSON.stringify(name)}: {\n      const o = fieldsOf(value, path, ${names(m.fields, true)});\n${hasBuffer(m.fields) ? "" : "      noPayload(bytes, path);\n"}      return ${tsObject(m.fields, name).replace(/\n/g, "\n    ")};\n    }\n`;
    s += `    default:\n      throw new RenderProtocolError("type", \`is no known message (\${path})\`);\n  }\n}\n`;
  }
  return s;
}

// ---- C++ --------------------------------------------------------------------------------------------------------------

const cppString = (e) => JSON.stringify(e);
const cppNumber = (n) => (Number.isInteger(n) ? `${n}.0` : String(n));
const cppType = (f) => (f.buffer ? "RenderBuffer" : f.ref ? f.ref : f.array ? `std::vector<${cppType(f.array)}>` : { integer: "std::int64_t", number: "double", string: "std::string", boolean: "bool" }[f.type]);
const cppInit = (f) => (f.optional || f.ref || f.buffer || f.array || f.type === "string" ? "" : f.type === "boolean" ? " = false" : " = 0");
const cppFields = (fields) => Object.entries(fields).map(([k, f]) => `${f.doc ? `    // ${f.doc}\n` : ""}    ${f.optional ? `std::optional<${cppType(f)}>` : cppType(f)} ${k}${cppInit(f)};\n`).join("");
function cppRead(f, value, path) {
  if (f.buffer) return `detail::bufferAt(${value}, ${path}, bytes)`;
  if (f.ref) return `read${f.ref}(${value}, ${path}, bytes)`;
  if (f.array) {
    const min = f.length ?? f.minItems ?? 0, max = f.length ?? bound("", f.maxItems);
    return `detail::list<${cppType(f.array)}>(${value}, ${path}, ${min}, ${max}, [&]([[maybe_unused]] const Json& v, const std::string& p) { return ${cppRead(f.array, "v", "p")}; })`;
  }
  if (f.enum) return `detail::oneOf(${value}, ${path}, {${f.enum.map(cppString).join(", ")}})`;
  if (f.type === "string") return `detail::text(${value}, ${path}, ${bound("", f.maxLength)})`;
  if (f.type === "boolean") return `detail::flag(${value}, ${path})`;
  if (f.type === "integer") return `detail::whole(${value}, ${path}, ${bound("", f.min)}, ${bound("", f.max)})`;
  return `detail::real(${value}, ${path}, ${cppNumber(bound("", f.min))}, ${cppNumber(bound("", f.max))})`;
}
const cppBody = (fields, tag) => {
  let s = `    detail::fields(value, path, {${[...(tag ? ["type"] : []), ...Object.keys(fields)].map(cppString).join(", ")}});\n`;
  for (const [k, f] of Object.entries(fields)) {
    const read = (value) => cppRead(f, value, `path + ".${k}"`);
    s += f.optional ? `    if (const auto it = value.find("${k}"); it != value.end()) out.${k} = ${read("*it")};\n` : `    out.${k} = ${read(`detail::field(value, path, "${k}")`)};\n`;
  }
  return s;
};
const cppWrite = (fields) => Object.entries(fields).map(([k, f]) => `    ${f.optional ? `if (in.${k}) out["${k}"] = *in.${k};` : `out["${k}"] = in.${k};`}\n`).join("");

function generateHpp() {
  let s = `// Generated by protocol/generate-render.mjs from protocol/render-protocol.json. Do not edit; change the source and run "node protocol/generate-render.mjs".
//
// ${def.$comment}
#pragma once

#include <nlohmann/json.hpp>

#include <cmath>
#include <cstdint>
#include <initializer_list>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

namespace hc::render {

using Json = nlohmann::json;

`;
  for (const c of def.constants) s += `// ${c.doc}\ninline constexpr std::int64_t k${pascal(c.name)} = ${c.value};\n`;
  s += `
// A message that is not one of this protocol, or beyond one of its limits.
class ProtocolError : public std::runtime_error {
public:
    ProtocolError(const std::string& path, const std::string& problem) : std::runtime_error(path + ": " + problem) {}
};

`;
  for (const name of order) s += `// ${def.types[name].doc}\nstruct ${name} {\n${cppFields(def.types[name].fields)}};\n\n`;
  for (const [group, list] of Object.entries(messages)) {
    for (const [name, m] of Object.entries(list)) s += `// ${m.doc}\nstruct ${messageName(name)} {\n${cppFields(m.fields)}};\n\n`;
    s += `using ${group} = std::variant<${Object.keys(list).map(messageName).join(", ")}>;\n\n`;
  }
  s += `namespace detail {

inline void fields(const Json& value, const std::string& path, std::initializer_list<std::string_view> known) {
    if (!value.is_object()) throw ProtocolError(path, "is not an object");
    for (const auto& item : value.items()) {
        bool found = false;
        for (const std::string_view k : known) found = found || k == item.key();
        if (!found) throw ProtocolError(path, "has the unknown field \\"" + item.key().substr(0, 100) + "\\"");
    }
}
inline const Json& field(const Json& value, const std::string& path, const char* name) {
    const auto it = value.find(name);
    if (it == value.end()) throw ProtocolError(path + "." + name, "is missing");
    return *it;
}
inline double real(const Json& value, const std::string& path, double min, double max) {
    if (!value.is_number()) throw ProtocolError(path, "is not a finite number");
    const double v = value.get<double>();
    if (!std::isfinite(v)) throw ProtocolError(path, "is not a finite number");
    if (v < min || v > max) throw ProtocolError(path, "is " + std::to_string(v) + ", allowed is " + std::to_string(min) + " to " + std::to_string(max));
    return v;
}
inline std::int64_t whole(const Json& value, const std::string& path, std::int64_t min, std::int64_t max) {
    // As a double first: a number too large for 64 bits must not wrap around.
    const double v = real(value, path, static_cast<double>(min), static_cast<double>(max));
    if (v != std::floor(v)) throw ProtocolError(path, "is not a whole number");
    return static_cast<std::int64_t>(v);
}
inline bool flag(const Json& value, const std::string& path) {
    if (!value.is_boolean()) throw ProtocolError(path, "is not true or false");
    return value.get<bool>();
}
inline std::string text(const Json& value, const std::string& path, std::size_t max) {
    if (!value.is_string()) throw ProtocolError(path, "is not a text");
    const auto& s = value.get_ref<const std::string&>();
    // Bytes here, UTF-16 units on the other side: a unit takes at most three bytes.
    if (s.size() > max * 3) throw ProtocolError(path, "has " + std::to_string(s.size()) + " bytes, too many");
    return s;
}
inline std::string oneOf(const Json& value, const std::string& path, std::initializer_list<std::string_view> allowed) {
    if (value.is_string())
        for (const std::string_view a : allowed)
            if (value.get_ref<const std::string&>() == a) return std::string(a);
    throw ProtocolError(path, "is none of the known values");
}
template <class T, class Read>
std::vector<T> list(const Json& value, const std::string& path, std::size_t min, std::size_t max, Read read) {
    if (!value.is_array()) throw ProtocolError(path, "is not a list");
    if (value.size() < min || value.size() > max)
        throw ProtocolError(path, "has " + std::to_string(value.size()) + " entries, allowed are " + std::to_string(min) + " to " + std::to_string(max));
    std::vector<T> out;
    out.reserve(value.size());
    for (std::size_t i = 0; i < value.size(); ++i) out.push_back(read(value[i], path + "[" + std::to_string(i) + "]"));
    return out;
}
RenderBuffer bufferAt(const Json& value, const std::string& path, std::size_t bytes);

} // namespace detail

`;
  for (const name of order) {
    const { fields } = def.types[name];
    s += `inline ${name} read${name}(const Json& value, const std::string& path, [[maybe_unused]] std::size_t bytes) {\n    ${name} out;\n${cppBody(fields)}    return out;\n}\ninline void to_json(Json& out, const ${name}& in) {\n    out = Json::object();\n${cppWrite(fields)}}\n`;
  }
  s += `
inline RenderBuffer detail::bufferAt(const Json& value, const std::string& path, std::size_t bytes) {
    const RenderBuffer b = readRenderBuffer(value, path, bytes);
    if (b.offset % kRenderPayloadAlignment != 0) throw ProtocolError(path, "does not start at a multiple of " + std::to_string(kRenderPayloadAlignment));
    if (static_cast<std::uint64_t>(b.offset) + static_cast<std::uint64_t>(b.byteLength) > bytes) throw ProtocolError(path, "does not lie in the payload of " + std::to_string(bytes) + " bytes");
    return b;
}

`;
  for (const [group, list] of Object.entries(messages)) {
    for (const [name, m] of Object.entries(list)) {
      s += `inline ${messageName(name)} read${messageName(name)}(const Json& value, const std::string& path, [[maybe_unused]] std::size_t bytes) {\n${hasBuffer(m.fields) ? "" : `    if (bytes != 0) throw ProtocolError(path, "takes no payload");\n`}    ${messageName(name)} out;\n${cppBody(m.fields, true)}    return out;\n}\ninline void to_json(Json& out, const ${messageName(name)}& in) {\n    out = Json{{"type", "${name}"}};\n${cppWrite(m.fields)}}\n`;
    }
    s += `// Reads a message (a parsed header) that came with a payload of \`bytes\` bytes. Throws ProtocolError.\ninline ${group} read${group}(const Json& value, std::size_t bytes) {\n    const auto it = value.is_object() ? value.find("type") : value.end();\n    const std::string type = value.is_object() && it != value.end() && it->is_string() ? it->get<std::string>() : std::string();\n`;
    for (const name of Object.keys(list)) s += `    if (type == "${name}") return read${messageName(name)}(value, type, bytes);\n`;
    s += `    throw ProtocolError("type", "is no known message (" + type.substr(0, 100) + ")");\n}\n\n`;
  }
  return `${s}} // namespace hc::render\n`;
}

// ---- write or check ---------------------------------------------------------------------------------------------------

let stale = 0;
for (const [path, text] of [
  [join(outRoot, "app/src/render/generated/protocol.ts"), generateTs()],
  [join(outRoot, "engine/src/generated/render_protocol.hpp"), generateHpp()],
]) {
  const rel = relative(outRoot, path).replace(/\\/g, "/");
  if (argv.includes("--check")) {
    const have = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : null;
    if (have === text) continue;
    console.error(`stale: ${rel} ${have === null ? "(missing)" : "(differs from the source)"}`);
    stale++;
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    console.log(`wrote ${rel}`);
  }
}
if (stale > 0) {
  console.error(`${stale} generated file(s) are stale. Run: node protocol/generate-render.mjs`);
  process.exit(1);
}
if (argv.includes("--check")) console.log("generated files of the render protocol are up to date");
