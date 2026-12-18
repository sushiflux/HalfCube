// The pictures of the intro: one per step, drawn with the theme's own colours (so they follow the seven themes and both modes). The steps that show a tool at work
// use the manual's real clip of the tool when the program has it (the same files as the help cards at the tools) and a drawn picture when it has not.
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { Logo, Wordmark } from "../ui/Brand.tsx";
import { cx } from "../ui/cx.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { lockedReason } from "../platform-limits.ts";
import { clipAddress } from "./manual-address.ts";

export type IntroArtKind = "welcome" | "sketch" | "draw" | "extrude" | "view" | "help";

/** The clip file of a step that shows a tool at work (the file names of the manual's clips). */
const CLIP_OF: Readonly<Partial<Record<IntroArtKind, string>>> = { draw: "line", extrude: "extrude" };

const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The grid of the 3D view as a background: the pictures lie on it like the model does. */
const GRID: CSSProperties = {
  backgroundImage: "linear-gradient(color-mix(in srgb, var(--c-grid-minor) 20%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--c-grid-minor) 20%, transparent) 1px, transparent 1px)",
  backgroundSize: "22px 22px",
  backgroundPosition: "center",
};

function Stage({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div className={cx("grid size-full place-items-center overflow-hidden bg-viewport text-fg", className)} style={GRID} data-testid={testId}>
      {children}
    </div>
  );
}

/** The cube of the logo, drawn flat in the colours of the faces. */
function Cube({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 100" aria-hidden="true" className={className}>
      <polygon points="100,18 150,44 100,70 50,44" fill="var(--c-face-top)" stroke="var(--c-body-edge)" strokeWidth="1.4" strokeLinejoin="round" />
      <polygon points="50,44 100,70 100,98 50,72" fill="var(--c-face-left)" stroke="var(--c-body-edge)" strokeWidth="1.4" strokeLinejoin="round" />
      <polygon points="100,70 150,44 150,72 100,98" fill="var(--c-face-right)" stroke="var(--c-body-edge)" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** A tool as the toolbar draws it, optionally marked as the one to use. */
function ToolChip({ glyph, label, on }: { glyph: "sketch" | "book" | "help" | "info"; label: string; on?: boolean }) {
  return (
    <span className="flex w-[62px] flex-col items-center gap-1.5 text-[20px] text-muted">
      <span className={cx("box-content grid size-[20px] place-items-center rounded-ctl p-1.5", on && "bg-surface text-primary outline-2 -outline-offset-1 outline-primary")}>
        <Glyph name={glyph} />
      </span>
      <em className="text-[11.5px] font-medium text-fg not-italic">{label}</em>
    </span>
  );
}

function Welcome() {
  return (
    <Stage className="content-center gap-1.5">
      <span className="flex items-center gap-3">
        <Logo size={52} source="medium" />
        <Wordmark size={38} />
      </span>
      <Cube className="w-[128px]" />
    </Stage>
  );
}

function SketchStep() {
  const { t } = useI18n();
  return (
    <Stage>
      <span className="flex items-center gap-7">
        <span className="flex flex-col items-center rounded-card border border-line bg-surface px-3 pt-2.5 pb-2">
          <ToolChip glyph="sketch" label={t("main.liveHelper.intro.art.sketchTool")} on />
        </span>
        <svg viewBox="0 0 40 16" width="40" height="16" aria-hidden="true" className="text-muted">
          <path d="M2 8h34m-6-5l6 5l-6 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="flex flex-col items-center gap-2">
          <svg viewBox="0 0 160 80" width="150" aria-hidden="true">
            <polygon points="80,6 154,40 80,74 6,40" fill="var(--c-primary-soft)" stroke="var(--c-primary)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M80 40v.01" stroke="var(--c-primary)" strokeWidth="6" strokeLinecap="round" />
          </svg>
          <span className="text-[11.5px] font-medium text-fg">{t("main.liveHelper.intro.art.planeLabel")}</span>
        </span>
      </span>
    </Stage>
  );
}

function DrawPicture() {
  return (
    <Stage>
      <svg viewBox="0 0 260 130" width="320" aria-hidden="true">
        <path d="M30 100h120V40H30z" fill="color-mix(in srgb, var(--c-primary) 12%, transparent)" stroke="var(--c-text)" strokeWidth="2.2" strokeLinejoin="round" />
        <circle cx="200" cy="70" r="42" fill="color-mix(in srgb, var(--c-primary) 12%, transparent)" stroke="var(--c-text)" strokeWidth="2.2" />
        <path d="M30 40v.01M150 100v.01M200 70v.01" stroke="var(--c-primary)" strokeWidth="7" strokeLinecap="round" />
      </svg>
    </Stage>
  );
}

function ExtrudePicture() {
  return (
    <Stage>
      <svg viewBox="0 0 220 130" width="280" aria-hidden="true">
        <polygon points="110,20 180,52 110,84 40,52" fill="var(--c-face-top)" stroke="var(--c-body-edge)" strokeWidth="1.6" strokeLinejoin="round" />
        <polygon points="40,52 110,84 110,118 40,86" fill="var(--c-face-left)" stroke="var(--c-body-edge)" strokeWidth="1.6" strokeLinejoin="round" />
        <polygon points="110,84 180,52 180,86 110,118" fill="var(--c-face-right)" stroke="var(--c-body-edge)" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M110 52v-34m-7 8l7-8l7 8" fill="none" stroke="var(--c-primary)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Stage>
  );
}

/** A clip of the manual in the picture's place (a new step is a new element, so it starts over); the drawn picture stands in while it loads and when the program has no clip of this tool. */
function ClipOr({ file, name, fallback }: { file: string; name: string; fallback: ReactNode }) {
  const { t, language } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const still = reducedMotion();
  const src = clipAddress(language, file);
  return (
    <div className="relative size-full bg-viewport" data-testid="intro-clip-area">
      {failed || !ready ? <div className="absolute inset-0">{fallback}</div> : null}
      {!failed ? (
        <video
          ref={video}
          src={src}
          muted
          loop
          playsInline
          autoPlay={!still}
          preload="auto"
          aria-label={t("main.liveHelper.intro.clipLabel", { name })}
          data-testid="intro-clip"
          onLoadedData={() => setReady(true)}
          onError={() => setFailed(true)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className={cx("size-full object-contain", ready ? "" : "invisible")}
        />
      ) : null}
      {still && ready && !failed ? (
        <button
          type="button"
          data-testid="intro-clip-play"
          onClick={() => {
            const el = video.current;
            if (!el) return;
            if (el.paused) void el.play().catch(() => undefined);
            else el.pause();
          }}
          className="absolute right-2 bottom-2 cursor-pointer rounded-ctl border border-line-strong bg-surface px-2.5 py-1 text-[12px] font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {playing ? t("main.liveHelper.intro.pauseClip") : t("main.liveHelper.intro.playClip")}
        </button>
      ) : null}
    </div>
  );
}

function ViewStep() {
  return (
    <Stage>
      <svg viewBox="0 0 300 150" width="330" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M96 30a14 14 0 0 1 28 0v20a14 14 0 0 1-28 0z" />
          <path d="M110 16v14" />
        </g>
        <path d="M62 100q48 36 96 0" fill="none" stroke="var(--c-primary)" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M152 92l8 8l-10 4" fill="none" stroke="var(--c-primary)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <g transform="translate(176 20)">
          <circle cx="50" cy="50" r="40" fill="var(--c-surface)" stroke="var(--c-line-strong)" />
          <circle cx="50" cy="50" r="7" fill="var(--c-axis-z)" />
          <circle cx="82" cy="50" r="6" fill="var(--c-axis-x)" />
          <circle cx="50" cy="18" r="6" fill="var(--c-axis-y)" />
          <circle cx="18" cy="50" r="6" fill="none" stroke="var(--c-axis-x)" strokeWidth="2" />
          <circle cx="50" cy="82" r="6" fill="none" stroke="var(--c-axis-y)" strokeWidth="2" />
        </g>
      </svg>
    </Stage>
  );
}

function HelpStep() {
  const { t } = useI18n();
  return (
    <Stage>
      <span className="flex items-start gap-2.5 rounded-card border border-line bg-surface px-3.5 py-3">
        <span className="mt-1 mr-1.5 h-7 w-[132px] self-start rounded-ctl border border-line-strong py-0 pr-2 pl-2.5 text-[12.5px] leading-[26px] text-muted">{t("main.liveHelper.intro.art.search")}</span>
        <ToolChip glyph="book" label={t("main.liveHelper.intro.art.manual")} on />
        <ToolChip glyph="help" label={t("main.liveHelper.intro.art.hints")} on />
        <ToolChip glyph="info" label={t("main.liveHelper.intro.art.about")} />
      </span>
    </Stage>
  );
}

/** The picture of an intro step. `name` is the title of the step, for the clip's label. */
export function IntroArt({ kind, name }: { kind: IntroArtKind; name: string }) {
  const clip = CLIP_OF[kind];
  if (kind === "welcome") return <Welcome />;
  if (kind === "sketch") return <SketchStep />;
  if (kind === "view") return <ViewStep />;
  if (kind === "help") return <HelpStep />;
  const fallback = kind === "draw" ? <DrawPicture /> : <ExtrudePicture />;
  return clip === undefined || lockedReason("help", "manual") !== undefined ? fallback : <ClipOr file={clip} name={name} fallback={fallback} />;
}
