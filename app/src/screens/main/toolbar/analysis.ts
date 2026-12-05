// The tool "Analyse": a menu button (zebra, curvature map, curvature comb). The window shows the menu under the button; a choice there makes an
// entry in the browser node "Analysen".
import { defineToolbarTools } from "../toolbar-types.ts";

export default defineToolbarTools({
  id: "analysis",
  group: "inspect",
  rank: 20,
  button: true,
  // The button only opens the menu; what is made in it is no tool of the toolbar, and a stray Space must not add another entry to the document.
  repeatable: false,
  glyph: "fnAnalysis",
  variant: "menu",
  label: (t) => t("main.analysis.menuButton"),
  tip: (t) => t("main.analysis.menuTip"),
  state: (context) => ({ open: context.analysisMenuOpen, run: (anchor) => context.onAnalysisMenu(anchor) }),
});
