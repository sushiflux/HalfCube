// Licences, legal notice and privacy. The owner's data come from config/owner.json; while they are empty the pages say that this is a preview.
import { demo, general, imprint, licences, privacy } from "../content/texts.mjs";
import { escapeHtml } from "../lib/html.mjs";
import { block } from "./download.mjs";

const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const GITHUB_PRIVACY = "https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement";
const CLOUDFLARE_PRIVACY = "https://www.cloudflare.com/privacypolicy/";
const DISCORD_PRIVACY = "https://discord.com/privacy";
const POLYHAVEN_PRIVACY = "https://polyhaven.com/privacy";
const frame = (c, title, rows) => `<section class="ph1"><h1>${c.h(title)}</h1></section><section class="sec rows flat-top">${rows.join("")}</section>`;
const paragraph = (html, cls = "") => `<p${cls ? ` class="${cls}"` : ""}>${html}</p>`;
const more = (href, text) => `<a class="more" href="${escapeHtml(href)}">${text}</a>`;

function licencesBody(c) {
  const { thirdParty, site } = c.data;
  const component = (x) =>
    c.fact(
      `<b>${escapeHtml(x.name)}</b> <span class="mono">${escapeHtml(x.version)}</span>`,
      `${escapeHtml(x.licenseLabel?.[c.lang] ?? x.license)}<br><span class="fine">${escapeHtml(x.purpose[c.lang])}</span><br>${[x.textFile ? more(c.asset(x.textFile), c.h(licences.text)) : "", more(x.source, c.h(licences.project))].filter(Boolean).join(" · ")}`,
    );
  const groups = Object.entries(licences.groups).map(([id, name]) => `<h3>${c.h(name)}</h3><dl class="facts">${thirdParty.filter((x) => x.group === id).map(component).join("")}</dl>`);
  const own = licences.websiteParts.map(([name, licence, purpose, file]) => c.fact(`<b>${c.h(name)}</b>`, `${c.h(licence)}<br><span class="fine">${c.h(purpose)}</span><br>${more(c.asset(`licenses/${String(file)}.txt`), c.h(licences.text))}`));
  return frame(c, licences.title, [
    block(c.h(licences.program), `${paragraph(c.h(general.licence))}${paragraph(`${c.h(licences.source)} ${more(site.repository, c.h(licences.project))}`)}<ul class="news">${licences.files.map(([file, text]) => `<li>${more(c.asset(`licenses/${file.replace(/\.md$/, "")}.txt`), c.h(text))}</li>`).join("")}</ul>`),
    block(c.h(licences.components), `${paragraph(c.h(licences.componentsText))}${groups.join("")}`),
    c.data.demo ? block(c.h(demo.licenceTitle), `${paragraph(c.h(demo.licenceText))}${paragraph(more(c.demoNotices(), c.h(demo.licenceLink)))}`) : "",
    block(c.h(licences.website), `<dl class="facts">${own.join("")}</dl>`),
    block(c.h(licences.parts), `${paragraph(c.h(licences.partsText))}${paragraph(more(CC0 + (c.L ? "deed.en" : "deed.de"), c.h(licences.cc0)))}`),
  ]);
}

export const licencesPage = { key: "licences", path: ["de/lizenzen.html", "en/licences.html"], title: licences.title, description: ["Die Lizenz von {product} und die Lizenzen aller Bestandteile.", "The licence of {product} and the licences of all components."], body: licencesBody };

/** Name and address as lines, or the preview note. */
function address(c) {
  const o = c.data.owner;
  const lines = [o.name, o.street, `${o.postalCode} ${o.city}`.trim(), o.country].filter((x) => x?.trim());
  return lines.length ? `<address>${lines.map(escapeHtml).join("<br>")}</address>` : paragraph(c.h(imprint.missing), "warn");
}
const mail = (c) => (c.data.owner.email ? `<a class="more" href="mailto:${escapeHtml(c.data.owner.email)}">${escapeHtml(c.data.owner.email)}</a>` : `<span class="warn">${c.h(imprint.missing)}</span>`);

function imprintBody(c) {
  const { phone } = c.data.owner;
  return frame(c, imprint.title, [
    block(c.h(imprint.law), address(c)),
    block(c.h(imprint.contact), `<dl class="facts">${c.fact(c.h(imprint.email), mail(c))}${phone ? c.fact(c.h(imprint.phone), escapeHtml(phone)) : ""}</dl>`),
  ]);
}

export const imprintPage = { key: "imprint", path: ["de/impressum.html", "en/legal-notice.html"], title: imprint.title, description: imprint.law, body: imprintBody };

/** What a bug report from the program sends and to whom; only while the program can send one. */
const reportsBlock = (c) =>
  block(
    c.h(privacy.reports),
    `${[privacy.reportsText, privacy.reportsWay, privacy.reportsBasis].map((text) => paragraph(c.h(text))).join("")}${paragraph(`${more(CLOUDFLARE_PRIVACY, c.h(privacy.reportsCloudflare))} · ${more(DISCORD_PRIVACY, c.h(privacy.reportsDiscord))}`)}`,
  );

function privacyBody(c) {
  const h = c.data.owner.hosting ?? {};
  const host = h.provider && h.address ? paragraph(c.h(privacy.host, { provider: h.provider, address: h.address })) : paragraph(c.h(privacy.hostMissing), "warn");
  const logs = h.accessLog === true && h.logDays ? paragraph(c.h(privacy.logs, { days: h.logDays })) : h.accessLog === false ? paragraph(c.h(privacy.noLogs)) : "";
  return frame(c, privacy.title, [
    block(c.h(privacy.short), paragraph(c.h(privacy.shortText))),
    block(c.h(privacy.who), `${address(c)}${c.data.owner.email ? paragraph(mail(c)) : ""}`),
    block(c.h(privacy.call), `${paragraph(c.h(privacy.callText))}${host}${logs}${paragraph(c.h(privacy.basis))}`),
    block(c.h(privacy.storage), paragraph(c.h(privacy.storageText))),
    c.data.demo ? block(c.h(demo.privacyTitle), paragraph(c.h(demo.privacyText))) : "",
    block(c.h(privacy.github), `${paragraph(c.h(privacy.githubText))}${paragraph(more(GITHUB_PRIVACY, c.h(privacy.githubLink)))}`),
    block(c.h(privacy.net), `${[privacy.netText, privacy.netSent].map((text) => paragraph(c.h(text))).join("")}${paragraph(more(POLYHAVEN_PRIVACY, c.h(privacy.netLink)))}`),
    c.data.reports ? reportsBlock(c) : "",
    block(c.h(privacy.rights), paragraph(c.h(privacy.rightsText))),
  ]);
}

export const privacyPage = { key: "privacy", path: ["de/datenschutz.html", "en/privacy.html"], title: privacy.title, description: privacy.shortText, body: privacyBody };
