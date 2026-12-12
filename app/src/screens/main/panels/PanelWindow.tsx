// A panel in its own window (roadmap 1.3, stage 2; desktop program only). The page opens an empty window of the program
// (window.open("about:blank", "halfcube-panel-<id>-<page>"), allowed and placed by the main process, desktop/src/panel-windows.ts) and draws the
// panel into it with a React portal: one renderer process, one React tree, so the panel keeps its state, its store subscriptions, the
// language and every change without any message between windows. What the window needs from the page is copied over and kept in step:
// the stylesheets (also the ones the dev server swaps), the attributes on <html> that select the theme, light or dark and the language.
// Menus that open from the panel ask for its window through HostWindowProvider (ui/host-window.tsx).
//
// The window closes when the panel leaves it (docked again, the sketch closed for the palette, "Anordnung zurücksetzen") and with the main
// window. Closing it by its own close button is reported by the main process; the dock puts the panel back at its last dock place.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HostWindowProvider } from "../../../ui/host-window.tsx";
import type { PanelId, WindowRect } from "./panel-layout.ts";
import { panelWindowFeatures, panelWindowName } from "./panel-window-bridge.ts";

interface OpenWindow {
  win: Window;
  root: HTMLElement;
  stop: () => void;
  /** A close waiting for the next task: React's development mode unmounts and mounts again at once, the window then stays. */
  closing: ReturnType<typeof setTimeout> | undefined;
}

const openWindows = new Map<PanelId, OpenWindow>();
/** This page's part of the window names (panel-window-bridge.ts). */
const pageTag = Math.random().toString(36).slice(2, 10) || "p";

// The page goes (reload, another address, the program ends): its panel windows go with it. A window closed by the page emits no "close" in
// the main process, so the panels stay in their windows in the stored arrangement and open again with the next page.
let pageGone = false;
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    pageGone = true;
    for (const entry of openWindows.values()) {
      entry.stop();
      if (!entry.win.closed) entry.win.close();
    }
    openWindows.clear();
  });
}

/** The window a panel is drawn in now, or undefined (the panel is in the main window). */
export function panelWindowOf(id: PanelId): Window | undefined {
  const entry = openWindows.get(id);
  return entry && !entry.win.closed ? entry.win : undefined;
}

/** Every open panel window's document (to find a panel's header wherever the panel is). */
export function panelWindowDocuments(): Document[] {
  return [...openWindows.values()].filter((e) => !e.win.closed).map((e) => e.win.document);
}

/** The attributes on <html> that select theme, light or dark, language and direction. */
const HTML_ATTRIBUTES = ["lang", "dir", "class", "data-theme", "data-mode"] as const;
const HEAD_NODES = 'link[rel="stylesheet"], style, meta[name="color-scheme"]';

/** Keeps `dst` in step with the stylesheets and the <html> attributes of `src`; returns the function that stops it. */
export function mirrorDocument(src: Document, dst: Document): () => void {
  const copyAttributes = () => {
    for (const name of HTML_ATTRIBUTES) {
      const value = src.documentElement.getAttribute(name);
      if (value === null) dst.documentElement.removeAttribute(name);
      else if (dst.documentElement.getAttribute(name) !== value) dst.documentElement.setAttribute(name, value);
    }
  };
  const copies = new Map<Element, Element>();
  const copyHead = () => {
    const wanted = Array.from(src.head.querySelectorAll(HEAD_NODES));
    for (const [original, copy] of copies) {
      if (wanted.includes(original)) continue;
      copy.remove();
      copies.delete(original);
    }
    for (const node of wanted) {
      const copy = copies.get(node);
      if (!copy) {
        const made = dst.importNode(node, true);
        // A link's address is resolved here, against the page, not against the empty window's own address.
        if (node.localName === "link") made.setAttribute("href", (node as HTMLLinkElement).href);
        dst.head.append(made);
        copies.set(node, made);
      } else if (node.localName === "style" && copy.textContent !== node.textContent) copy.textContent = node.textContent;
    }
  };
  copyAttributes();
  copyHead();
  const html = new MutationObserver(copyAttributes);
  html.observe(src.documentElement, { attributes: true, attributeFilter: [...HTML_ATTRIBUTES] });
  const head = new MutationObserver(copyHead);
  head.observe(src.head, { childList: true, subtree: true, characterData: true });
  return () => {
    html.disconnect();
    head.disconnect();
  };
}

/** The theme's surface colour as "#rrggbb" (the window's background before the panel is drawn), or null. */
function surfaceColour(): string | null {
  // The browser resolves the token to "rgb(r, g, b)" whatever form the theme writes it in.
  const probe = document.createElement("span");
  probe.style.color = "var(--c-surface)";
  document.body.append(probe);
  const rgb = /^rgba?\((\d+), (\d+), (\d+)/.exec(getComputedStyle(probe).color);
  probe.remove();
  return rgb ? `#${rgb.slice(1, 4).map((v) => Number(v).toString(16).padStart(2, "0")).join("")}` : null;
}

function openWindow(id: PanelId, rect: WindowRect): OpenWindow | null {
  const win = window.open("about:blank", panelWindowName(id, pageTag), panelWindowFeatures(rect, surfaceColour()));
  if (!win) return null;
  const doc = win.document;
  const stop = mirrorDocument(document, doc);
  const root = doc.createElement("div");
  root.id = "root";
  root.className = "flex min-h-0 flex-col bg-surface text-fg";
  root.dataset["panelWindow"] = id;
  doc.body.append(root);
  return { win, root, stop, closing: undefined };
}

export interface PanelWindowProps {
  id: PanelId;
  /** Where the window opens (the main process fits it onto a monitor that exists). Only read when the window opens. */
  rect: WindowRect;
  /** The window's title in the title bar and the taskbar previews. */
  title: string;
  /** The program refused the window (window.open gave nothing): the dock puts the panel back. */
  onRefused: () => void;
  children: ReactNode;
}

export function PanelWindow({ id, rect, title, onRefused, children }: PanelWindowProps) {
  const [entry, setEntry] = useState<OpenWindow | null>(null);
  const first = useRef({ rect, onRefused });
  useEffect(() => {
    first.current.onRefused = onRefused;
  });
  useEffect(() => {
    let current = openWindows.get(id);
    if (current && !current.win.closed) {
      clearTimeout(current.closing);
      current.closing = undefined;
    } else {
      current = openWindow(id, first.current.rect) ?? undefined;
      if (!current) {
        // The program also refuses while the page is being replaced (panel-windows.ts): the panel is put back only if this page is
        // still there a moment later, so a page on its way out does not store the panels as docked.
        const later = setTimeout(() => {
          if (!pageGone) first.current.onRefused();
        }, 1000);
        return () => clearTimeout(later);
      }
      openWindows.set(id, current);
    }
    const mine = current;
    setEntry(mine);
    return () => {
      mine.closing = setTimeout(() => {
        mine.stop();
        if (openWindows.get(id) === mine) openWindows.delete(id);
        if (!mine.win.closed) mine.win.close();
      }, 0);
    };
  }, [id]);
  useEffect(() => {
    const win = entry ? panelWindowOf(id) : undefined;
    if (win) win.document.title = title;
  }, [entry, id, title]);
  if (!entry) return null;
  return createPortal(<HostWindowProvider host={entry.win}>{children}</HostWindowProvider>, entry.root);
}
