// The colours of the components of an assembly: twelve in turn, in the browser tree the line at the left edge and the band of the active component, in the timeline
// the stroke under a step. A document stores only the number of a component's colour (document/components.ts); what it looks like belongs to the theme. Every
// line keeps its contrast against the surfaces it stands on and a distance to the colours that already mean something (error, warning, selection, accent), and
// everything that stands on a band keeps its own contrast (tests/unit/theme/component-colours.test.ts). The colour never says anything alone: the component's
// name stands beside it or in the tooltip.
import { getTheme, type Mode, type ThemeKey } from "./themes.ts";

/** How many colours there are (the same number as COMPONENT_COLOR_COUNT of the document). */
export const COMPONENT_COLOURS = 12;

export interface ComponentPalette {
  /** The line of each colour. */
  lines: readonly string[];
  /** The ground of the active component's band in each colour, and of a row under the pointer in it. */
  fills: readonly string[];
  hovers: readonly string[];
  /** The same for the top component, which is grey. */
  rootFill: string;
  rootHover: string;
}

const PALETTES: Record<ThemeKey, Record<Mode, ComponentPalette>> = {
  praezision: {
    light: {
      lines: ["#4846f4", "#e16026", "#156e0d", "#a102c0", "#026064", "#8e8b1c", "#9972ea", "#842926", "#49939c", "#f227a3", "#119a00", "#573494"],
      fills: ["#eaeefc", "#fee9e2", "#e8fee5", "#f9e8fe", "#cdf4f6", "#f7f8d9", "#f0ebfe", "#fceae7", "#cff5fa", "#fde8f1", "#e8fee5", "#f0ebfe"],
      hovers: ["#f9fafe", "#fff8f6", "#f8fff7", "#fdf8ff", "#f0fcfc", "#fdfdf4", "#fbf9ff", "#fef9f8", "#f1fcfd", "#fef8fb", "#f8fff7", "#fbf9ff"],
      rootFill: "#eaedf0",
      rootHover: "#f9fafb",
    },
    dark: {
      lines: ["#8e9ff4", "#bb9869", "#53f445", "#fb65fe", "#39a390", "#5f8801", "#986da9", "#b06125", "#0b82b9", "#e10195", "#29be1c", "#7760fe"],
      fills: ["#262c44", "#392910", "#1e311b", "#3b263a", "#0d332c", "#263017", "#36263d", "#3e2616", "#142f40", "#3e2431", "#1e311b", "#2b2a43"],
      hovers: ["#1a202b", "#201f1b", "#18221e", "#201e28", "#132224", "#1a211d", "#1f1e29", "#211e1d", "#15212a", "#211e25", "#18221e", "#1c1f2b"],
      rootFill: "#292b2d",
      rootHover: "#1b2024",
    },
  },
  skizze: {
    light: {
      lines: ["#1326d2", "#e06313", "#065e1c", "#771982", "#4f9587", "#9d850b", "#c649f1", "#832c18", "#1e5271", "#f52398", "#119a00", "#457cfd"],
      fills: ["#f4f7fe", "#feeae1", "#e6ffe7", "#fce9fe", "#d9fff6", "#fdf6d8", "#f8e8ff", "#ffe9e4", "#f1f8fd", "#ffeaf1", "#e8fee5", "#f3f7fe"],
      hovers: ["#fcfdff", "#fff9f6", "#f7fff8", "#fef8ff", "#f4fffc", "#fefcf3", "#fdf8ff", "#fff8f7", "#fbfdfe", "#fff9fb", "#f8fff7", "#fbfdff"],
      rootFill: "#ebeff1",
      rootHover: "#f9fafb",
    },
    dark: {
      lines: ["#236cfb", "#e1931d", "#28f65a", "#fb65fe", "#028473", "#97bf25", "#8a6b97", "#ae631d", "#269bcf", "#e10195", "#159b05", "#9d6df9"],
      fills: ["#1f2b42", "#3b2912", "#1b301d", "#392539", "#0a322b", "#272f15", "#36263c", "#3c2614", "#112f3e", "#3f2431", "#1e311c", "#2f2841"],
      hovers: ["#17202a", "#1f1f1b", "#15211e", "#1e1e27", "#102223", "#19211c", "#1d1e28", "#1f1e1c", "#122128", "#201e24", "#16221e", "#1b1f29"],
      rootFill: "#282b2c",
      rootHover: "#192023",
    },
  },
  graphit: {
    light: {
      lines: ["#3418d1", "#a17f52", "#407658", "#d142e3", "#128ea0", "#648e11", "#890aac", "#703c37", "#015668", "#fd1a76", "#065e1c", "#765efc"],
      fills: ["#e1e7fd", "#fae6cd", "#d1efdc", "#f7e1f9", "#c9eef5", "#e0edd1", "#f4e2fc", "#fde2df", "#cbeffa", "#fce2e6", "#d6eed7", "#e5e6fc"],
      hovers: ["#f1f3fa", "#f9f3ec", "#ecf5f0", "#f8f1f9", "#eaf5f8", "#f1f5ed", "#f7f1fa", "#faf1f1", "#ebf5f9", "#f9f1f3", "#eef5ef", "#f2f3fa"],
      rootFill: "#e7e7eb",
      rootHover: "#f3f3f5",
    },
    dark: {
      lines: ["#078aec", "#f9bea8", "#82b67c", "#ec5ffe", "#10edd7", "#5f8801", "#a77cb8", "#ae631d", "#327e87", "#e10195", "#48eb3a", "#8859f8"],
      fills: ["#192c41", "#3f241a", "#1c2f1a", "#372439", "#08312c", "#232e15", "#35253b", "#3d2614", "#053035", "#3d232f", "#1c2f1a", "#2c2841"],
      hovers: ["#1a2029", "#261e1d", "#1b211d", "#231e26", "#152222", "#1d211b", "#231e27", "#251e1b", "#142125", "#251d23", "#1b211d", "#201f29"],
      rootFill: "#2b2b2d",
      rootHover: "#202023",
    },
  },
  blaupause: {
    light: {
      lines: ["#4e4ffd", "#ac7860", "#0c8000", "#bd1bc1", "#1b9284", "#818516", "#750894", "#7a342f", "#13676f", "#fb1c82", "#3f560c", "#8d75c8"],
      fills: ["#e1e7fd", "#fde1d5", "#d8eed5", "#f7dff6", "#c8eee7", "#e6e9cb", "#f3e0fa", "#ffe0dc", "#c8eff3", "#fddfe6", "#dfeccf", "#e9e4fd"],
      hovers: ["#f0f4fd", "#f8f2f1", "#edf6f1", "#f6f1fb", "#e8f6f6", "#f1f4ee", "#f5f2fc", "#f9f2f3", "#e8f6fa", "#f8f1f6", "#eff5ef", "#f2f3fd"],
      rootFill: "#e5e8eb",
      rootHover: "#f1f4f8",
    },
    dark: {
      lines: ["#289afd", "#dd9513", "#20d20a", "#dd5afe", "#08e5c8", "#84a52b", "#d4a7fc", "#c08678", "#6ab4bd", "#fd52b2", "#9de668", "#9c8ace"],
      fills: ["#3c4958", "#46341c", "#2a3e28", "#423047", "#1a4038", "#333c21", "#40334b", "#4d2f28", "#234b4f", "#4a2e3b", "#2e3d25", "#47405b"],
      hovers: ["#1c3a59", "#203447", "#17374a", "#1e3354", "#12384f", "#1a3648", "#1e3455", "#22334a", "#153b56", "#213250", "#183749", "#20385a"],
      rootFill: "#36383a",
      rootHover: "#1b3550",
    },
  },
  kontrast: {
    light: {
      lines: ["#264ff5", "#7b5b2e", "#195a44", "#7a4e86", "#1d6e75", "#525a04", "#700e99", "#823b36", "#1e5271", "#b20794", "#156e0d", "#7c2be4"],
      fills: ["#d6e3ff", "#ffedd7", "#d8f9ea", "#f9e5fe", "#d2f9fc", "#eef4d6", "#f3e2fe", "#fdd9d5", "#cfebfe", "#fee1f5", "#e2f8df", "#e8e1ff"],
      hovers: ["#f3f7ff", "#fffaf3", "#f3fdf9", "#fdf7ff", "#f2fdfe", "#fafcf3", "#fbf6ff", "#fef4f2", "#f1f9ff", "#fff6fc", "#f6fdf5", "#f8f6ff"],
      rootFill: "#e1e1e1",
      rootHover: "#f6f6f6",
    },
    dark: {
      lines: ["#a0bdff", "#ef7a02", "#7fe998", "#ca85af", "#43ab98", "#93ab2c", "#d698fb", "#ca9b77", "#0cb4f5", "#fe5ecd", "#20d20a", "#8d92f9"],
      fills: ["#1f2940", "#3b2313", "#172f1c", "#392030", "#09312a", "#272d12", "#31233a", "#3a2412", "#0f2d3c", "#392030", "#1c2f1a", "#252740"],
      hovers: ["#14181e", "#1d1611", "#121914", "#1c151a", "#0e1a18", "#171911", "#1a161d", "#1d1611", "#10191d", "#1c151a", "#141913", "#16171e"],
      rootFill: "#202020",
      rootHover: "#151515",
    },
  },
  farbsicher: {
    light: {
      lines: ["#1326d2", "#d9581b", "#245c07", "#78048f", "#267063", "#6b813b", "#c649f1", "#af756e", "#418c95", "#c80079", "#119a00", "#733ff5"],
      fills: ["#dee8fd", "#fee1d6", "#e8fce2", "#f7e3fd", "#d9fff6", "#effadd", "#f4e2fc", "#fce1dd", "#c8eef3", "#fee0eb", "#e7fde4", "#e6e5ff"],
      hovers: ["#f5f8fe", "#fff6f3", "#f8fef6", "#fdf7fe", "#f4fffc", "#fafdf5", "#fcf6fe", "#fef6f5", "#effafb", "#fff6f9", "#f8fef7", "#f7f7ff"],
      rootFill: "#e6e8eb",
      rootHover: "#f7f8f9",
    },
    dark: {
      lines: ["#1673ec", "#d2520f", "#1ab607", "#f394fe", "#26edd0", "#7b7f08", "#9066a1", "#c1857f", "#10919d", "#f72699", "#53f445", "#985efd"],
      fills: ["#1e2d43", "#41261c", "#1f321d", "#39263b", "#0c332c", "#2d2f13", "#37273d", "#422522", "#073236", "#40242f", "#1f321d", "#302942"],
      hovers: ["#19202b", "#241e20", "#192220", "#211e29", "#142224", "#1e211d", "#211f29", "#241e21", "#122227", "#231e25", "#192220", "#1e1f2b"],
      rootFill: "#2a2c2e",
      rootHover: "#1d2025",
    },
  },
  daemmerung: {
    light: {
      lines: ["#555ff8", "#ba5702", "#0c8000", "#c529c9", "#2f776a", "#3d5710", "#7704b0", "#7a342f", "#0680b8", "#e31e5f", "#777f0b", "#002ad2"],
      fills: ["#cfd6f3", "#eed1c0", "#c8ddc5", "#e8d0e7", "#bbdfd6", "#cedbc0", "#ded2ea", "#f3d0cb", "#c1daeb", "#f2cfd3", "#d5d9bc", "#cad8f3"],
      hovers: ["#e7ecf7", "#f1eae8", "#e5eee9", "#efeaf4", "#e1eeef", "#e7ede8", "#ecebf4", "#f2eaeb", "#e3edf5", "#f2eaee", "#e9ede7", "#e6ecf7"],
      rootFill: "#d6d7db",
      rootHover: "#eaecf0",
    },
    dark: {
      lines: ["#526a96", "#b47a19", "#257e41", "#f4a3fe", "#1cbfad", "#77aa06", "#bd65ff", "#af504a", "#a0d6fa", "#cc06aa", "#28f65a", "#554ffe"],
      fills: ["#131e34", "#2d1c04", "#0c2312", "#2b192e", "#01241f", "#18230a", "#261a30", "#321715", "#062131", "#2f1829", "#0f2411", "#1a1e35"],
      hovers: ["#0f1520", "#171412", "#0d1616", "#17131f", "#0a171a", "#111614", "#15141f", "#191317", "#0c161f", "#18131d", "#0e1716", "#121521"],
      rootFill: "#1e1f21",
      rootHover: "#13151b",
    },
  },
};

/** How what belongs to the other components is drawn while one component is active: the opacity of the faces, and the share of its own colour a line keeps against the background. */
export const PALE_LOOK = { faces: 0.17, lines: 0.3 } as const;

export const componentPalette = (theme: ThemeKey, mode: Mode): ComponentPalette => PALETTES[theme][mode];

/** What the line of a component is drawn with: `number` is the stored colour, null the top component (the theme's grey for secondary text). */
export function componentLine(theme: ThemeKey, mode: Mode, number: number | null): string {
  if (number === null) return getTheme(theme).tokens[mode].muted;
  return PALETTES[theme][mode].lines[number % COMPONENT_COLOURS]!;
}

/** The ground of the active component's band and of its row under the pointer. */
export function componentBand(theme: ThemeKey, mode: Mode, number: number | null): { fill: string; hover: string } {
  const p = PALETTES[theme][mode];
  if (number === null) return { fill: p.rootFill, hover: p.rootHover };
  const i = number % COMPONENT_COLOURS;
  return { fill: p.fills[i]!, hover: p.hovers[i]! };
}
