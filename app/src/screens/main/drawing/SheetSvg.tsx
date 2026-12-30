// The sheet as SVG, in millimetres of paper. It draws the marks of the scene like the PDF writes them: round line ends and corners, flat ends for dashes, the
// letters of the sheet font without kerning or ligatures, the signs the font lacks as lines. What is only for the screen has its own colour: a changed value
// yellow with a filled box, a lost one red with a dashed box, so no state is told by colour alone. The paper is white in every theme, so the colours of the
// sheet are fixed.
import { Fragment, memo, type ReactNode } from "react";
import { sheetSign } from "../../../drawing/pdf/signs.ts";
import { rasterAddress, type ShadeSource } from "../../../drawing/png/filling.ts";
import type { SceneMark, SceneOwner, SceneStroke, SceneText, SheetScene } from "../../../drawing/types.ts";
import { polygonPath, sheetPath } from "./sheet-paths.ts";
import type { SheetPens } from "./sheet-pens.ts";

export const SHEET_COLOURS = {
  ink: "#000000",
  changed: "#8a5200",
  changedFill: "#ffe7ba",
  lost: "#b0124a",
  lostFill: "#fdeaf0",
  /** What is chosen or being made on the screen. */
  chosen: "#1f75ae",
  /** Unknown values and hints that are not on paper. */
  remark: "#5b6470",
} as const;

export interface SheetSvgProps {
  scene: SheetScene;
  pens: SheetPens;
  /** Size on the screen in pixels. */
  width: number;
  height: number;
  /** The views whose lines are older than the model: they are pale, with their dimensions. */
  stale: ReadonlySet<string>;
  /** The view each dimension belongs to. */
  viewOfDimension: ReadonlyMap<string, string>;
  /** What a changed or lost dimension says about itself; undefined: nothing to say. */
  dimensionNote: (id: string) => string | undefined;
  /** A logo of the title block as an address the page can show; undefined: the file is not there. */
  picture: (checksum: string) => string | undefined;
  /** The filling of a view by its key; absent or undefined: the view shows its lines alone. Has to stay the same function while its pictures do. */
  shade?: ShadeSource;
  label: string;
  /** What is chosen or being placed (accentKey): drawn in the accent colour. */
  accent?: ReadonlySet<string> | undefined;
  /** The sketch on the sheet that is open: it is drawn over the sheet by its own layer, and everything else steps back. */
  openSketch?: string | undefined;
}

/** Marks in a row that belong to the same thing. */
interface Group {
  readonly key: string;
  readonly owner: SceneOwner;
  readonly marks: SceneMark[];
}

const ownerKey = (owner: SceneOwner): string => {
  if (owner.kind === "frame") return "frame";
  if (owner.kind === "line") return `view:${owner.view}`;
  if (owner.kind === "hatch") return `hatch:${owner.view}:${owner.entry}`;
  if (owner.kind === "guide") return `guide:${owner.view}`;
  if (owner.kind === "view" && owner.sign) return accentKey(owner);
  return `${owner.kind}:${owner.id}`;
};

function groupsOf(marks: readonly SceneMark[]): Group[] {
  const groups: Group[] = [];
  for (const mark of marks) {
    const key = ownerKey(mark.owner);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.marks.push(mark);
    else groups.push({ key, owner: mark.owner, marks: [mark] });
  }
  return groups;
}

/** The name a thing has in `accent`. */
export const accentKey = (owner: SceneOwner): string => {
  if (owner.kind === "view" && owner.sign) return owner.sign.kind === "grain" ? `grain:${owner.id}` : `sight:${owner.id}:${owner.sign.entry}:${owner.sign.name}`;
  return ownerKey(owner);
};

const viewOf = (owner: SceneOwner, viewOfDimension: ReadonlyMap<string, string>): string | undefined =>
  owner.kind === "view" || owner.kind === "break" ? owner.id : owner.kind === "line" || owner.kind === "hatch" || owner.kind === "guide" ? owner.view : owner.kind === "dimension" ? viewOfDimension.get(owner.id) : undefined;

function Stroke({ mark }: { mark: SceneStroke }) {
  const { d, dots } = sheetPath(mark.curves);
  const dashed = mark.dash !== undefined && mark.dash.length > 0;
  return (
    <>
      {d === "" ? null : <path d={d} fill="none" stroke="currentColor" strokeWidth={mark.width} strokeLinecap={dashed ? "butt" : "round"} strokeLinejoin="round" strokeDasharray={dashed ? mark.dash.join(" ") : undefined} />}
      {dots.map((p, i) => (
        <path key={i} d={`M${p.x} ${p.y}L${p.x} ${p.y}`} stroke="currentColor" strokeWidth={mark.width} strokeLinecap="round" />
      ))}
    </>
  );
}

/** Letters the font has, set together; a sign it lacks, drawn; a sign no font has, as a crossed box. */
function textParts(mark: SceneText, pens: SheetPens): { parts: ReactNode[]; width: number } {
  const { height, bold } = mark;
  const perUnit = height / pens.capHeight;
  const parts: ReactNode[] = [];
  const size = pens.unitsPerEm * perUnit;
  let along = 0;
  let run = "";
  let runAt = 0;
  // Where the last letter of the run ends. A browser drops a space at either end of a text and would stretch the letters over its room.
  let runEnd = 0;
  const flush = () => {
    if (run === "") return;
    parts.push(
      <text key={parts.length} x={runAt} y={0} fontSize={size} textLength={runEnd - runAt} lengthAdjust="spacing" fill="currentColor">
        {run.trimEnd()}
      </text>,
    );
    run = "";
  };
  for (const item of pens.letters(mark.text, bold)) {
    const advance = item.advance * perUnit;
    // The usual space is a letter of the font like any other.
    const blank = item.kind === "space" || /\s/u.test(String.fromCodePoint(item.code));
    if (blank && run === "") {
      along += advance;
      continue;
    }
    if (item.kind === "glyph" || item.kind === "space") {
      if (run === "") runAt = along;
      run += String.fromCodePoint(item.code);
      along += advance;
      if (!blank) runEnd = along;
      continue;
    }
    flush();
    const char = String.fromCodePoint(item.code);
    const sign = item.kind === "sign" ? sheetSign(char, height, bold) : undefined;
    parts.push(
      sign ? (
        <path key={parts.length} transform={`translate(${along} 0)`} d={sheetPath(sign.curves).d} fill="none" stroke="currentColor" strokeWidth={sign.stroke} strokeLinecap="butt" strokeLinejoin="miter" />
      ) : (
        <path
          key={parts.length}
          transform={`translate(${along} 0)`}
          d={`M${0.1 * advance} ${-height}h${0.8 * advance}v${height}h${-0.8 * advance}ZM${0.1 * advance} 0L${0.9 * advance} ${-height}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={0.08 * height}
        />
      ),
    );
    along += advance;
  }
  flush();
  return { parts, width: along };
}

function Text({ mark, pens }: { mark: SceneText; pens: SheetPens }) {
  const { parts, width } = textParts(mark, pens);
  const start = mark.anchor === "start" ? 0 : -width * (mark.anchor === "middle" ? 0.5 : 1);
  const turned = mark.upright ? " rotate(-90)" : "";
  return (
    <g transform={`translate(${mark.at.x} ${mark.at.y})${turned} translate(${start} 0)`} style={{ fontWeight: mark.bold ? pens.weights.bold : pens.weights.regular }}>
      {parts}
    </g>
  );
}

export function Mark({ mark, pens, picture, shade }: { mark: SceneMark; pens: SheetPens; picture: SheetSvgProps["picture"]; shade?: ShadeSource }) {
  switch (mark.kind) {
    case "stroke":
      return <Stroke mark={mark} />;
    case "fill":
      return <path d={polygonPath(mark.points)} fill="currentColor" />;
    case "text":
      return <Text mark={mark} pens={pens} />;
    case "image": {
      const source = picture(mark.picture.checksum);
      return source === undefined ? null : <image href={source} x={mark.x} y={mark.y} width={mark.width} height={mark.height} preserveAspectRatio="none" />;
    }
    case "raster": {
      const source = rasterAddress(mark, shade);
      // It takes no clicks: what lies under it or around the part is chosen as on a sheet without it.
      return source === undefined ? null : <image href={source} x={mark.x} y={mark.y} width={mark.width} height={mark.height} preserveAspectRatio="none" pointerEvents="none" />;
    }
  }
}

/** How much of the sheet is seen behind an open sketch. */
const BEHIND = 0.5;

/** Room around the number of a changed or lost dimension, or around such a sign, for its box, in mm. */
const BOX_PAD = 0.6;

type Content = Omit<SheetSvgProps, "width" | "height" | "label">;

/** The marks. Kept apart from the size of the sheet, so zooming does not build them again. */
const Marks = memo(function Marks({ scene, pens, stale, viewOfDimension, dimensionNote, picture, shade, accent, openSketch }: Content) {
  const check = pens.checkMark(scene);
  return (
    <g opacity={openSketch === undefined ? undefined : BEHIND}>
      {groupsOf([...scene.marks, ...check]).map((group, i) => {
        const { owner, marks } = group;
        const sketch = owner.kind === "sheetSketch" ? owner : undefined;
        if (sketch && sketch.id === openSketch) return null;
        // Dimensions and the tolerance and surface signs say the same way that their line changed or is gone.
        const found = owner.kind === "dimension" ? scene.dimensions.get(owner.id) : owner.kind === "symbol" ? scene.symbols?.get(owner.id) : undefined;
        const state = found?.state;
        const screenOnly = marks.some((m) => m.screenOnly);
        // A changed or lost dimension keeps its colour while it is chosen: the state says more than the choice.
        const colour = sketch?.lost ? SHEET_COLOURS.lost : state !== "changed" && state !== "lost" && accent?.has(accentKey(owner))
          ? SHEET_COLOURS.chosen
          : state === "changed" ? SHEET_COLOURS.changed : state === "lost" ? SHEET_COLOURS.lost : screenOnly || state === "unknown" ? SHEET_COLOURS.remark : SHEET_COLOURS.ink;
        const view = viewOf(owner, viewOfDimension);
        const pale = state === "pending" || (view !== undefined && stale.has(view));
        const box = found && (state === "changed" || state === "lost") ? found.box : undefined;
        const note = owner.kind === "dimension" ? dimensionNote(owner.id) : undefined;
        return (
          <g
            key={`${group.key}:${i}`}
            color={colour}
            opacity={pale ? 0.45 : undefined}
            data-owner={owner.kind}
            data-id={owner.kind === "line" || owner.kind === "hatch" || owner.kind === "guide" ? owner.view : owner.kind === "frame" ? undefined : owner.id}
            data-state={sketch?.lost ? "lost" : state}
            data-pale={pale ? "" : undefined}
            role={note ? "img" : undefined}
            aria-label={note}
          >
            {note ? <title>{note}</title> : null}
            {box ? (
              <rect
                x={box.x - BOX_PAD}
                y={box.y - BOX_PAD}
                width={box.width + 2 * BOX_PAD}
                height={box.height + 2 * BOX_PAD}
                rx={0.8}
                fill={state === "changed" ? SHEET_COLOURS.changedFill : SHEET_COLOURS.lostFill}
                stroke={state === "lost" ? SHEET_COLOURS.lost : SHEET_COLOURS.changed}
                strokeWidth={0.3}
                strokeDasharray={state === "lost" ? "1.4 0.8" : undefined}
              />
            ) : null}
            {marks.map((mark, at) => (
              <Fragment key={at}>
                <Mark mark={mark} pens={pens} picture={picture} shade={shade} />
              </Fragment>
            ))}
          </g>
        );
      })}
    </g>
  );
});

export function SheetSvg({ width, height, label, ...content }: SheetSvgProps) {
  return (
    <svg
      data-testid="sheet-svg"
      width={width}
      height={height}
      viewBox={`0 0 ${content.scene.width} ${content.scene.height}`}
      role="group"
      aria-label={label}
      className="block overflow-visible select-none"
      style={{ fontFamily: "Geist, system-ui, sans-serif", fontKerning: "none", fontVariantLigatures: "none", textRendering: "geometricPrecision", whiteSpace: "pre" }}
    >
      <Marks {...content} />
    </svg>
  );
}
