// The sentence of a lost or ambiguous pick field stands once in the message line of the dialog (FeatureDialog, pick.ts lostMessageOf), where the
// room of the longest message is reserved from the start: a field that turns lost moves nothing and no empty strip stays under the fields. The room
// is the list a kind hands over (messageReserve), so a sentence a kind adds and forgets to reserve would make the dialog jump; the catalogue check
// is message-reserve.test.ts, this one reads the rendered dialogs of the gallery.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { galleryDialog } = await load<{ galleryDialog: (id: string, variant: string, ctx: { doc: unknown; language: "de" | "en" }) => ReactNode }>("../../../app/src/dev/block4-dialogs/registry.tsx");
const { galleryDocument } = await load<{ galleryDocument: () => unknown }>("../../../app/src/dev/block4-dialogs-demo.tsx");

const unescape = (text: string): string => text.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");

describe.each(["de", "en"] as const)("the sentence of a lost pick field in the gallery (%s)", (language) => {
  beforeAll(() => i18n.setLanguage(language));
  const html = (id: string, variant: string): string => renderToStaticMarkup(createElement("div", null, galleryDialog(id, variant, { doc: galleryDocument(), language })));
  /** The message line: its tag and text; the room: every invisible candidate. */
  const line = (markup: string): { tag: string; text: string } => {
    const m = /<p ([^>]*data-testid="[\w-]+-hint"[^>]*)>([^<]*)<\/p>/.exec(markup);
    return { tag: m?.[1] ?? "", text: unescape(m?.[2] ?? "") };
  };
  const reserved = (markup: string): string[] => [...markup.matchAll(/data-reserve="([^"]*)"/g)].map((m) => unescape(m[1]!));

  // [dialog, resting state, lost state]
  const cases: [string, string, string][] = [
    ["revolve", "angle", "lostProfile"],
    ["revolve", "angle", "lostAxis"],
    ["revolve", "angle", "ambiguousAxis"],
    ["sweep", "path", "lostPath"],
    ["sweep", "path", "lostProfile"],
    ["mirror", "bodies", "lostObjects"],
    ["thicken", "outside", "lostFaces"],
    ["box", "box", "lost"],
    ["pipe", "circular", "lost"],
    ["emboss", "emboss", "lostFaces"],
  ];

  it.each(cases)("%s / %s -> %s: the sentence is the message line, in full, once, and one of the reserved candidates", (id, rest, lost) => {
    const markup = html(id, lost);
    const said = line(markup);
    expect(said.tag).toContain('data-source="lost"');
    expect(said.tag).toContain('data-invalid="true"');
    expect(said.text.length).toBeGreaterThan(30);
    expect(reserved(markup).includes(said.text)).toBe(true);
    // Once: the sentence is nowhere else in the dialog as text (the pill says only the short words).
    expect(unescape(markup).split(said.text).length - 1).toBe(1 + 1); // the line itself and its invisible copy in the reserve
    expect(markup).toMatch(/aria-describedby="[\w-]+-hint"/);
    expect(markup).toMatch(/Bezug verloren|Mehrdeutig|Reference lost|Ambiguous/);
    // No cut of the text: no ellipsis, clamp, nowrap or hidden overflow on the line.
    expect(said.tag).not.toMatch(/truncate|line-clamp|ellipsis|nowrap|overflow-hidden/);
    // The same room as the resting state of the dialog: nothing moves when the state comes.
    expect(reserved(markup)).toEqual(reserved(html(id, rest)));
    expect(line(html(id, rest)).tag).not.toContain("data-source");
  });
});
