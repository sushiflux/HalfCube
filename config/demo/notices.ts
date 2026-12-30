// The page "Licences and source code" of the browser demo: what is in the demo under which licence, where its source code is, and how to build the engine
// with a changed OCCT or planegcs and use it. Plain HTML without a script, one page per language.
import { THIRD_PARTY, type ThirdPartyEntry } from "../../app/src/about/third-party.generated.ts";
import { branding } from "../../app/src/branding.ts";
import type { DemoLanguage } from "../../app/src/demo/texts.ts";

/** The public repository (REPOSITORY_URL in app/src/about/catalogue.ts, which a build config cannot load). */
export const REPOSITORY = "https://github.com/sushiflux/HalfCube";

type Part = Pick<ThirdPartyEntry, "id" | "name" | "version" | "license" | "licenseLabel" | "copyright" | "source" | "purpose" | "textFile">;

/** The parts of the compiler's runtime that end up in the engine; their texts are collected by the engine build (engine/docker/wasm-build.sh). */
const RUNTIME: readonly Part[] = [
  runtime("emscripten", "Emscripten", "MIT OR NCSA", "https://github.com/emscripten-core/emscripten", "Übersetzer und Laufzeit der Engine", "Compiler and runtime of the engine"),
  runtime("musl", "musl", "MIT", "https://musl.libc.org", "C-Bibliothek der Engine", "C library of the engine"),
  runtime("llvm-libcxx", "libc++", "Apache-2.0 WITH LLVM-exception", "https://github.com/llvm/llvm-project", "C++-Bibliothek der Engine", "C++ library of the engine"),
  runtime("llvm-libcxxabi", "libc++abi", "Apache-2.0 WITH LLVM-exception", "https://github.com/llvm/llvm-project", "C++-Laufzeit der Engine", "C++ runtime of the engine"),
  runtime("llvm-libunwind", "libunwind", "Apache-2.0 WITH LLVM-exception", "https://github.com/llvm/llvm-project", "Ausnahmen in der Engine", "Exceptions in the engine"),
  runtime("llvm-compiler-rt", "compiler-rt", "Apache-2.0 WITH LLVM-exception", "https://github.com/llvm/llvm-project", "Rechenhilfen des Übersetzers", "Arithmetic helpers of the compiler"),
];

function runtime(id: string, name: string, license: string, source: string, de: string, en: string): Part {
  return { id, name, version: "Emscripten 7.0.5", license, copyright: [], source, purpose: { de, en }, textFile: `licenses/${id}.txt` };
}

/** Everything the demo passes on: the program's own texts, the engine's parts with the compiler's runtime, and the interface. The desktop frame is not in it. */
export function demoItems(version: string): Part[] {
  const own = { name: branding.name, version, source: REPOSITORY, copyright: [`Required Notice: Copyright 2026 SushiFlux (${REPOSITORY})`] };
  return [
    { ...own, id: branding.slug, license: "PolyForm-Shield-1.0.0", purpose: { de: "Oberfläche und Engine", en: "Interface and engine" }, textFile: "licenses/halfcube-license.txt" },
    {
      ...own,
      id: "notice",
      name: "NOTICE",
      license: "NOTICE",
      licenseLabel: { de: "Hinweise und zusätzliche Erlaubnis", en: "Notices and additional permission" },
      purpose: { de: `Hinweise zu ${branding.name}`, en: `Notices about ${branding.name}` },
      textFile: "licenses/halfcube-notice.txt",
    },
    // The picture program and its libraries belong to the desktop program only.
    ...THIRD_PARTY.filter((e) => e.group === "engine" && !e.desktopOnly),
    ...RUNTIME,
    ...THIRD_PARTY.filter((e) => e.group === "ui"),
  ];
}

const escapeHtml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const link = (url: string, text = url): string => `<a href="${escapeHtml(url)}" rel="noopener">${escapeHtml(text)}</a>`;

const texts = (p: string) => ({
  de: {
    title: "Lizenzen und Quellcode",
    back: "Zur Demo",
    intro: `Die Browser-Demo von ${p} besteht aus der Oberfläche des Programms und seiner Engine, die für den Browser übersetzt ist.`,
    occtTitle: "Open CASCADE Technology und planegcs",
    occt: `Diese Demo nutzt Open CASCADE Technology (OCCT) und beruht auf Funktionen dieser Software. OCCT steht unter der GNU LGPL 2.1 mit der Open CASCADE exception 1.0. Für die Skizzen nutzt sie planegcs aus den FreeCAD-Quellen, ebenfalls unter der GNU LGPL. Beide Bibliotheken sind fest in die Datei der Engine (.wasm) gebunden. Du darfst ${p} für den eigenen Gebrauch verändern und dafür auch untersuchen (Reverse Engineering); der genaue Wortlaut steht in der NOTICE-Datei.`,
    sourceTitle: "Quellcode",
    source: "Der vollständige Quellcode von Oberfläche und Engine liegt öffentlich bereit, mit den Bauskripten. Die Adressen, Versionen und Prüfsummen der Bibliotheken stehen dort in der Datei third_party/manifest.json.",
    relinkTitle: "Die Engine mit geänderten Bibliotheken bauen",
    relink: [
      "Lade den Quellcode dieser Version. Du brauchst Docker, Node.js und die PowerShell.",
      "Hole die Bibliotheken: engine/scripts/fetch-deps.ps1. OCCT liegt danach in engine/_deps/occt-src, planegcs in engine/_deps/freecad.",
      "Ändere dort, was du ändern möchtest.",
      "Baue die Engine: engine/scripts/build-wasm.ps1 -Demo -FreshOcct. Das Ergebnis liegt in engine/_build/wasm-demo.",
      "Baue die Demo mit npm ci und npm run build:demo, und starte sie auf deinem Computer mit npm run serve:demo.",
    ],
    relinkSwap: "Du kannst auch nur die Engine tauschen: Ersetze in einer Kopie der Demo die beiden Dateien im Ordner „engine“ durch deine und behalte ihre Namen.",
    listTitle: "Bestandteile",
    version: "Version",
    licence: "Lizenz",
    text: "Lizenztext",
    home: "Quelle",
    notices: "Urhebervermerke",
  },
  en: {
    title: "Licences and source code",
    back: "To the demo",
    intro: `The browser demo of ${p} consists of the program's interface and its engine, compiled for the browser.`,
    occtTitle: "Open CASCADE Technology and planegcs",
    occt: `This demo makes use of, and is based on facilities provided by, the Open CASCADE Technology software (OCCT). OCCT is licensed under the GNU LGPL 2.1 with the Open CASCADE exception 1.0. For the sketches it uses planegcs from the FreeCAD sources, also under the GNU LGPL. Both libraries are linked statically into the engine file (.wasm). You may modify ${p} for your own use and reverse engineer it for that; the exact wording is in the NOTICE file.`,
    sourceTitle: "Source code",
    source: "The complete source code of the interface and the engine is public, with the build scripts. The addresses, versions and checksums of the libraries are in its file third_party/manifest.json.",
    relinkTitle: "Building the engine with changed libraries",
    relink: [
      "Get the source code of this version. You need Docker, Node.js and PowerShell.",
      "Fetch the libraries: engine/scripts/fetch-deps.ps1. OCCT is then in engine/_deps/occt-src, planegcs in engine/_deps/freecad.",
      "Change there what you want to change.",
      "Build the engine: engine/scripts/build-wasm.ps1 -Demo -FreshOcct. The result is in engine/_build/wasm-demo.",
      "Build the demo with npm ci and npm run build:demo, and start it on your computer with npm run serve:demo.",
    ],
    relinkSwap: "You can also exchange the engine alone: in a copy of the demo, replace the two files in the folder “engine” with yours and keep their names.",
    listTitle: "Parts",
    version: "Version",
    licence: "Licence",
    text: "Licence text",
    home: "Source",
    notices: "Copyright notices",
  },
});

export function noticesPage(language: DemoLanguage, version: string): string {
  const t = texts(branding.name)[language];
  const item = (i: Part): string => {
    const links = [i.textFile === null ? "" : link(i.textFile, t.text), link(i.source, t.home)].filter((s) => s !== "").join(" · ");
    const copyright = i.copyright.length === 0 ? "" : `<details><summary>${t.notices}</summary><p>${i.copyright.map(escapeHtml).join("<br>")}</p></details>`;
    return `<li><h3>${escapeHtml(i.name)}</h3><p>${escapeHtml(i.purpose[language])}</p><p>${t.version}: ${escapeHtml(i.version)} · ${t.licence}: ${escapeHtml(i.licenseLabel?.[language] ?? i.license)}</p><p>${links}</p>${copyright}</li>`;
  };
  const other = language === "de" ? `<a href="notices-en.html" lang="en" hreflang="en">English</a>` : `<a href="notices-de.html" lang="de" hreflang="de">Deutsch</a>`;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(`${t.title} · ${branding.name}`)}</title>
<link rel="icon" type="image/png" sizes="32x32" href="notices-icon.png">
<link rel="stylesheet" href="notices.css">
</head>
<body>
<nav><a href="index.html">${t.back}</a>${other}</nav>
<main>
<h1>${t.title}</h1>
<p>${escapeHtml(t.intro)}</p>
<h2>${t.occtTitle}</h2>
<p>${escapeHtml(t.occt)}</p>
<h2>${t.sourceTitle}</h2>
<p>${escapeHtml(t.source)}</p>
<p>${link(REPOSITORY)} (${t.version} ${escapeHtml(version)})</p>
<h2>${t.relinkTitle}</h2>
<ol>${t.relink.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>
<p>${escapeHtml(t.relinkSwap)}</p>
<h2>${t.listTitle}</h2>
<ul class="parts">
${demoItems(version).map(item).join("\n")}
</ul>
</main>
</body>
</html>
`;
}
