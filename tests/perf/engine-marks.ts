// Makes a copy of the engine sources in _build/perf/tree with time marks in the path of model.sync. The product sources are never
// touched. Every mark writes one line "hcperf <name> <milliseconds>" to stderr. Built by build-marked-engine.ps1; engine-timing.ts
// reads the lines. An anchor that no longer matches the sources stops the script, so a stale mark is never measured.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const tree = join(repo, "_build", "perf", "tree");
const engine = join(tree, "engine");

rmSync(tree, { recursive: true, force: true });
mkdirSync(engine, { recursive: true });
for (const name of ["CMakeLists.txt", "cmake", "src", "third_party_shims"]) cpSync(join(repo, "engine", name), join(engine, name), { recursive: true });
cpSync(join(repo, "third_party"), join(tree, "third_party"), { recursive: true });
cpSync(join(repo, "version.txt"), join(tree, "version.txt"));

writeFileSync(
  join(engine, "src", "core", "perf_mark.hpp"),
  `#pragma once
#include <chrono>
#include <cstdio>
namespace hcperf {
struct Mark {
    const char* name;
    std::chrono::steady_clock::time_point t0 = std::chrono::steady_clock::now();
    explicit Mark(const char* n) : name(n) {}
    ~Mark() {
        std::fprintf(stderr, "hcperf %s %.3f\\n", name, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count());
        std::fflush(stderr);
    }
};
struct Sum {
    double& total;
    std::chrono::steady_clock::time_point t0 = std::chrono::steady_clock::now();
    ~Sum() { total += std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }
};
}
`,
);

/** Replaces the one place (or, with `nth`, that one of several) where `anchor` stands. */
function patch(file: string, anchor: string, replacement: string, nth?: number): void {
  const path = join(engine, "src", file);
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  const parts = text.split(anchor);
  if (parts.length < 2 || (nth === undefined && parts.length !== 2)) throw new Error(`${file}: the anchor stands ${parts.length - 1} times: ${anchor}`);
  const at = nth ?? 1;
  writeFileSync(path, parts.slice(0, at).join(anchor) + replacement + parts.slice(at).join(anchor));
}

/** Puts the include of the marks before the first include of a file. */
function include(file: string): void {
  const path = join(engine, "src", file);
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  writeFileSync(path, text.replace("#include ", '#include "core/perf_mark.hpp"\n#include '));
}
include("core/engine.hpp");
include("model/model.cpp");

patch("core/engine.cpp", "        msg = Json::parse(header);", '        hcperf::Mark mark("json.parse");\n        msg = Json::parse(header);');
patch("core/engine.cpp", "        protocol::validateCommand(type, msg);", '        {\n            hcperf::Mark mark("validate.command");\n            protocol::validateCommand(type, msg);\n        }');
patch("core/engine.cpp", "        execute(p);\n", '        hcperf::Mark mark("execute.total");\n        execute(p);\n');
patch(
  "core/engine.cpp",
  "        protocol::ModelSyncCommand c;\n        protocol::parse(p.msg, c);",
  '        protocol::ModelSyncCommand c;\n        {\n            hcperf::Mark mark("parse.command");\n            protocol::parse(p.msg, c);\n        }',
);
patch(
  "core/engine.cpp",
  "        const auto answer = model_.sync(c, cancelled, progress);\n        replyWithPayload(id, answer.message, answer.payload);",
  '        const auto answer = [&] {\n            hcperf::Mark mark("model.sync");\n            return model_.sync(c, cancelled, progress);\n        }();\n        hcperf::Mark mark("reply.total");\n        replyWithPayload(id, answer.message, answer.payload);',
);
patch(
  "core/engine.cpp",
  "    const std::string header = j.dump(-1, ' ', false, Json::error_handler_t::replace);",
  '    const std::string header = [&] {\n        hcperf::Mark mark("reply.dump");\n        return j.dump(-1, \' \', false, Json::error_handler_t::replace);\n    }();\n    std::fprintf(stderr, "hcperf reply.headerBytes %zu\\n", header.size());\n    std::fprintf(stderr, "hcperf reply.payloadBytes %zu\\n", payload ? payload->size() : std::size_t{0});',
);
patch("core/engine.cpp", "    out_.send(header, payload && !payload->empty() ? payload : nullptr);\n}\n\n// An error", '    hcperf::Mark mark("reply.write");\n    out_.send(header, payload && !payload->empty() ? payload : nullptr);\n}\n\n// An error');
patch(
  "core/engine.hpp",
  "        sendJson(protocol::messageJson(m, replyTo), &payload);",
  '        const auto j = [&] {\n            hcperf::Mark mark("reply.toJson");\n            return protocol::messageJson(m, replyTo);\n        }();\n        sendJson(j, &payload);',
);
patch("model/model.cpp", "    const protocol::HalfCubeDocument& doc = command.document;\n    checkDocument(doc, registry_);", '    const protocol::HalfCubeDocument& doc = command.document;\n    {\n        hcperf::Mark mark("sync.checkDocument");\n        checkDocument(doc, registry_);\n    }\n    double keyMs = 0.0;');
patch(
  "model/model.cpp",
  "            features::StepKey key = kind.key(feature, rebuild);\n            // The display accuracy",
  "            features::StepKey key = [&] {\n                hcperf::Sum sum{keyMs};\n                return kind.key(feature, rebuild);\n            }();\n            // The display accuracy",
);
patch("model/model.cpp", "    Rebuild& rebuild = *walked;\n    saved_.reset();", '    Rebuild& rebuild = *walked;\n    saved_.reset();\n    std::fprintf(stderr, "hcperf sync.stepKeys %.3f\\n", keyMs);');
console.log(engine);
