// The download page and the page with all changes. Versions come from config/releases.json, changes from the changelogs.
import { changes, demo, download, early, general } from "../content/texts.mjs";
import { CHANNEL_NAMES, CHANNELS, compareVersionIds, inlineHtml } from "../lib/data.mjs";
import { escapeHtml } from "../lib/html.mjs";

export const block = (title, body, id = "") => `<div class="rw"${id ? ` id="${id}"` : ""}><h2>${title}</h2><div>${body}</div></div>`;
const paragraph = (text) => `<p>${text}</p>`;

const line = (c, l) => `<li>${l.category ? `<b>${c.h(changes.kinds[l.category])}:</b> ` : ""}${inlineHtml(l.text)}</li>`;
/** The lines of a version, with its areas when it has any. */
const sections = (c, entry) => entry.sections.map((s) => `${s.area ? `<h3>${escapeHtml(s.area)}</h3>` : ""}<ul class="news">${s.lines.map((l) => line(c, l)).join("")}</ul>`).join("");

function channels(c) {
  const { byChannel, newest } = c.data.releases;
  return `<ul class="chans">${CHANNELS.map((key) => {
    const r = byChannel[key];
    const state = r ? `<a href="${r.page}">${r.label}</a>` : c.h(download.notYet);
    return `<li${r && r === newest ? ' class="on"' : ""}><b>${CHANNEL_NAMES[key]}</b><span>${c.h(download.channels[key])}</span><em class="mono">${state}</em></li>`;
  }).join("")}</ul>${newest ? `<p class="after"><a class="more" href="${c.data.site.repository}/releases">${c.h(download.allReleases)}</a></p>` : ""}`;
}

function body(c) {
  const { newest } = c.data.releases;
  const entry = newest && c.data.changes[c.L].find((e) => e.id === newest.version);
  const note = c.data.site.earlyAccess ? paragraph(c.h(early.text)) : "";
  const offer = newest
    ? `${c.button(newest.url, c.h(general.forWindows), { symbol: "down", cls: "big" })}<p class="meta"><span class="mono">${newest.label}</span> · ${c.date(newest.date)} · ${c.megabytes(newest.setup.bytes)}</p><p class="fine">${c.h(download.warnShort)} <a class="more" href="#warn">${c.h(download.warnMore)}</a></p>`
    : `<p class="lead">${c.h(download.none)}</p>`;
  const file =
    newest &&
    `<dl class="facts">${c.fact(c.h(download.file), escapeHtml(newest.setup.file), { class: "mono long" })}${c.fact(c.h(download.size), `${c.number(newest.setup.bytes / 1e6, 1)} MB`)}${c.fact(c.h(download.published), c.date(newest.date))}${c.fact(c.h(download.check), `<span class="mono long">${newest.setup.sha256}</span><br><span class="fine">${c.h(download.checkText)}</span>`)}</dl>`;
  const needed = `<dl class="facts">${download.needed.map(([name, value]) => c.fact(c.h(name), c.h(value ?? download.open), value ? {} : { class: "ph" })).join("")}</dl>`;
  const trial = c.trial((href, text) => c.button(href, text, { main: false }));
  const steps = `<ol class="setup">${download.setup.map(([name, text], i) => `<li><i class="mono">${i + 1}</i><b>${c.h(name)}</b><span>${c.h(text)}</span></li>`).join("")}</ol><p class="fine">${c.h(download.remove)}</p>`;
  const look = trial && block(c.h(demo.lookFirst), `${paragraph(c.h(demo.what))}<p class="fine">${c.h(demo.size, { mb: c.number(c.data.demo.mb) })}</p>${trial}`);
  return `<section class="dtop"><div class="paper"><h1>${c.h(download.lines[0])}<br>${c.h(download.lines[1])}</h1>${note}${offer}</div><div class="solid">${c.screen("installation-willkommen", { alt: c.t(download.picture), sizes: "(max-width: 760px) 92vw, 42vw" })}</div></section>
<section class="sec rows">${[
    look,
    block(c.h(download.version), channels(c)),
    entry ? block(c.h(download.news), `${sections(c, entry)}<p class="after"><a class="more" href="${c.link("changes")}">${c.h(download.allChanges)}</a></p>`) : "",
    newest ? block(c.h(download.file), file) : "",
    block(c.h(download.install), steps),
    newest ? block(c.h(download.warnTitle), download.warn.map((w) => paragraph(c.h(w))).join(""), "warn") : "",
    block(c.h(download.needs), needed),
    block("Updates", paragraph(c.h(download.updates))),
    block("Linux, macOS", paragraph(c.h(download.later))),
    block(c.h(download.licence), `${paragraph(c.h(general.licence))}<p><a class="more" href="${c.link("licences")}">${c.h(download.moreLicence)}</a></p>`),
  ].join("")}</section>`;
}

export const downloadPage = { key: "download", path: ["de/download.html", "en/download.html"], title: download.title, description: ["{product} kostenlos für Windows herunterladen.", "Download {product} for Windows, free of charge."], body };

/** A version of the changelog is published when a release of exactly this version exists. */
export function changeState(releases, id) {
  if (releases.newest?.version === id) return "newest";
  if (releases.all.some((r) => r.version === id)) return "published";
  // older than the oldest offered version: it was published before the list starts
  const oldest = releases.all.at(-1);
  return oldest && compareVersionIds(id, oldest.version) < 0 ? "published" : "unpublished";
}

function changesBody(c) {
  const list = c.data.changes[c.L].map((e) => {
    const state = changeState(c.data.releases, e.id);
    const mark = state === "unpublished" ? `<span class="warn">${c.h(changes.unpublished)}</span>` : state === "newest" ? `<span>${c.h(changes.installed)}</span>` : "";
    const details = [e.date ? c.date(e.date) : "", CHANNEL_NAMES[e.channel]].filter(Boolean).join(" · ");
    return `<div class="rw" id="${e.id}"><div class="vh"><h2 class="mono">${e.id}</h2><p>${details}</p>${mark ? `<p>${mark}</p>` : ""}</div><div>${sections(c, e)}</div></div>`;
  });
  return `<section class="ph1"><h1>${c.h(changes.title)}</h1><p>${c.h(changes.text)}</p></section><section class="sec rows flat-top">${list.join("") || `<p>${c.h(changes.none)}</p>`}</section>`;
}

export const changesPage = { key: "changes", path: ["de/aenderungen.html", "en/changes.html"], title: changes.title, description: changes.text, body: changesBody };
