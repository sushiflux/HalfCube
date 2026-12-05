// Dev-only demo scene (?demo=feature-dialog, dev channel only): the toolbar row with a group whose tools do not all fit (the menu under its
// name) and a function dialog with every kind of field in every state, over a view-coloured area. The end-to-end tests measure colours and
// positions on it; a person can look at it in every theme. Nothing here is part of a release build.
import { useState } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { ToolGroups } from "../screens/main/Toolbar.tsx";
import type { GroupLayout, ToolView } from "../screens/main/toolbar-types.ts";
import { Button } from "../ui/Button.tsx";
import { FeatureDialog, FeatureDialogPanel, type FieldSpec } from "../ui/feature-dialog/index.ts";
import { themeStore, useTheme } from "../theme/runtime.ts";
import { themeKeys } from "../theme/themes.ts";
import { i18n } from "../i18n/runtime.ts";

const noop = () => undefined;

const tool = (id: string, label: string, over: Partial<ToolView> = {}): ToolView => ({
  id,
  testId: `tool-${id}`,
  glyph: "fnExtrude",
  label,
  variant: "tool",
  compact: false,
  group: "create",
  rank: 10,
  button: true,
  repeatable: false,
  state: {},
  ...over,
});

export function DemoFeatureDialog() {
  const { theme, mode } = useTheme();
  const { language } = useI18n();
  const de = language === "de";
  const [problem, setProblem] = useState(false);
  const [shown, setShown] = useState(false);
  const [pickState, setPickState] = useState<"empty" | "chosen" | "lost">("chosen");
  const [last, setLast] = useState("");
  const [value, setValue] = useState("10");
  const [operation, setOperation] = useState<"newBody" | "join" | "cut" | "intersect">("newBody");
  const [kept, setKept] = useState(true);
  const [direction, setDirection] = useState("oneSide");
  // The rows of the table, the placeholder, the select and the active pick field: collapsed (no room) until the switch "table" is pressed, so the
  // rows above keep their places for the measurements of the end-to-end tests.
  const [extra, setExtra] = useState(false);
  const [gradient, setGradient] = useState({ sizeStart: "100", sizeEnd: "40", spacingStart: "26", spacingEnd: "", radiusStart: "" });
  const [activePick, setActivePick] = useState<"one" | "two">("one");
  const [thread, setThread] = useState("M6");
  const put = (key: keyof typeof gradient) => (text: string) => setGradient((g) => ({ ...g, [key]: text }));
  const cell = (key: keyof typeof gradient, unit: string, extras: { placeholder?: string; invalid?: boolean } = {}) => ({
    type: "number" as const,
    value: gradient[key],
    onChange: put(key),
    unit,
    ariaLabel: key,
    testId: `demo-${key}`,
    ...extras,
  });

  const groups: GroupLayout[] = [
    {
      id: "create",
      labelKey: "main.toolbar.groupCreate",
      compact: false,
      buttons: [tool("demo-a", de ? "Erstellen A" : "Make A"), tool("demo-b", de ? "Erstellen B" : "Make B", { state: { active: true } })],
      menu: [
        tool("demo-c", de ? "Weiteres Werkzeug" : "Another tool", { state: { run: () => setLast("demo-c") } }),
        tool("demo-d", de ? "Gesperrtes Werkzeug" : "Locked tool", { state: { unavailable: de ? "Kommt in einer späteren Version." : "Comes in a later version." } }),
      ],
    },
    { id: "inspect", labelKey: "main.toolbar.groupInspect", compact: false, buttons: [tool("demo-e", de ? "Prüfen E" : "Check E", { state: { unavailable: de ? "Gerade nicht möglich." : "Not possible now." } })], menu: [] },
  ];

  const fields: FieldSpec[] = [
    { type: "pick", id: "profile", label: de ? "Profil" : "Profile", kind: "profile", chosen: pickState === "empty" ? [] : [de ? "Fläche 1 · Skizze1" : "Area 1 · Sketch1"], emptyText: de ? "Keine Fläche gewählt" : "No area chosen", testId: "demo-pick", ...(pickState === "lost" ? { lost: { onRepick: () => setLast("repick") } } : {}) },
    { type: "pick", id: "edges", label: de ? "Kanten" : "Edges", kind: "edge", multiple: true, chosen: pickState === "empty" ? [] : ["a", "b", "c"], emptyText: de ? "Keine Kante gewählt" : "No edge chosen", onClear: () => setLast("clear"), testId: "demo-edges" },
    {
      type: "choice",
      id: "direction",
      label: de ? "Richtung" : "Direction",
      ariaLabel: de ? "Richtung" : "Direction",
      value: direction,
      onChange: setDirection,
      options: [
        { value: "oneSide", label: de ? "Eine Seite" : "One side", testId: "demo-one-side" },
        { value: "symmetric", label: de ? "Symmetrisch" : "Symmetric", testId: "demo-symmetric" },
      ],
    },
    { type: "length", id: "distance", label: de ? "Abstand" : "Distance", value, onChange: setValue, unit: "mm", ariaLabel: de ? "Abstand" : "Distance", primary: true, testId: "demo-distance", invalid: problem },
    { type: "angle", id: "angle", label: de ? "Winkel" : "Angle", value: "45", onChange: noop, unit: "°", ariaLabel: de ? "Winkel" : "Angle", testId: "demo-angle" },
    { type: "number", id: "count", label: de ? "Anzahl" : "Count", value: "3", onChange: noop, unit: "", ariaLabel: de ? "Anzahl" : "Count", testId: "demo-count" },
    { type: "operation", id: "operation", value: operation, onChange: setOperation, available: ["newBody", "join", "cut", "intersect"], testIdPrefix: "demo" },
    // The row that comes and goes: it keeps its room.
    { type: "check", id: "keep", label: de ? "Original" : "Original", text: de ? "Original behalten" : "Keep the original", checked: kept, onChange: setKept, testId: "demo-keep", hidden: !shown },
    { type: "heading", id: "gradient", label: de ? "Verlauf" : "Progression", hidden: !extra, collapse: true },
    { type: "columns", id: "gradient-columns", label: "", captions: [de ? "Start" : "Start", de ? "Ende" : "End"], hidden: !extra, collapse: true },
    { type: "pair", id: "gradient-size", label: de ? "Größe" : "Size", first: cell("sizeStart", "%"), second: cell("sizeEnd", "%", { invalid: problem }), hidden: !extra, collapse: true },
    { type: "pair", id: "gradient-spacing", label: de ? "Abstand" : "Spacing", first: cell("spacingStart", "mm"), second: cell("spacingEnd", "mm", { placeholder: de ? "wie Start" : "as start" }), hidden: !extra, collapse: true },
    { type: "length", id: "gradient-radius", label: de ? "Radius" : "Radius", value: gradient.radiusStart, onChange: put("radiusStart"), unit: "mm", ariaLabel: "radius", placeholder: de ? "Original" : "Original", testId: "demo-radius", hidden: !extra, collapse: true },
    { type: "pick", id: "pick-one", label: de ? "Richtung 1" : "Direction 1", kind: "axis", chosen: [], emptyText: de ? "Keine Richtung gewählt" : "No direction chosen", active: activePick === "one", onActivate: () => setActivePick("one"), testId: "demo-pick-one", hidden: !extra, collapse: true },
    { type: "pick", id: "pick-two", label: de ? "Richtung 2" : "Direction 2", kind: "axis", chosen: [de ? "Kante X" : "Edge X"], emptyText: "", active: activePick === "two", onActivate: () => setActivePick("two"), onClear: noop, testId: "demo-pick-two", hidden: !extra, collapse: true },
    {
      type: "select",
      id: "thread",
      label: de ? "Größe" : "Size",
      ariaLabel: de ? "Gewindegröße" : "Thread size",
      value: thread,
      onChange: setThread,
      options: [
        { value: "M5", label: "M5" },
        { value: "M6", label: de ? "M6 (Regelgewinde)" : "M6 (coarse)" },
        { value: "M8", label: "M8" },
      ],
      testId: "demo-select",
      hidden: !extra,
      collapse: true,
    },
    { type: "value", id: "minor", label: de ? "Kerndurchm." : "Minor dia.", text: "4,917 mm", testId: "demo-value", hidden: !extra, collapse: true },
  ];

  return (
    <div className="flex h-full flex-col bg-bg text-fg" data-testid="demo-feature-dialog">
      <div className="flex flex-wrap items-center gap-2 p-2" data-testid="demo-switch">
        {themeKeys.map((key) => (
          <Button key={key} variant={key === theme ? "primary" : "neutral"} onClick={() => themeStore.setTheme(key)}>
            {key}
          </Button>
        ))}
        <Button onClick={() => themeStore.setMode(mode === "light" ? "dark" : "light")}>{mode}</Button>
        <Button onClick={() => i18n.setLanguage(de ? "en" : "de")}>{language}</Button>
        <Button data-testid="demo-toggle-problem" onClick={() => setProblem((on) => !on)}>
          problem
        </Button>
        <Button data-testid="demo-toggle-row" onClick={() => setShown((on) => !on)}>
          row
        </Button>
        <Button data-testid="demo-toggle-table" onClick={() => setExtra((on) => !on)}>
          table
        </Button>
        <Button data-testid="demo-pick-empty" onClick={() => setPickState("empty")}>
          empty
        </Button>
        <Button data-testid="demo-pick-chosen" onClick={() => setPickState("chosen")}>
          chosen
        </Button>
        <Button data-testid="demo-pick-lost" onClick={() => setPickState("lost")}>
          lost
        </Button>
        <span data-testid="demo-last" className="text-[12px] text-muted">
          {last}
        </span>
      </div>
      <div className="flex h-[64px] flex-none items-stretch border-y border-line bg-surface px-3 py-[3px]" data-testid="demo-toolbar">
        <ToolGroups groups={groups} />
      </div>
      <div className="relative min-h-0 flex-1 bg-viewport" data-testid="demo-view">
        <FeatureDialogPanel id="demo">
          <FeatureDialog
            id="demo"
            title={de ? "Testfunktion" : "Test function"}
            glyph="fnExtrude"
            ariaLabel="Test"
            closeLabel={de ? "Schließen" : "Close"}
            fields={fields}
            messageAfter="distance"
            message={problem ? { text: de ? "Der Abstand ist 0. Gib eine Länge über 0 ein oder zieh den Pfeil in der Ansicht." : "The distance is 0. Type a length above 0 or drag the arrow in the view.", problem: true } : { text: de ? "Die Fläche wird auf einer Seite um diesen Abstand gezogen." : "The area is pulled by this distance on one side.", problem: false }}
            focusKey="demo"
            canConfirm={!problem}
            confirming={false}
            onConfirm={() => setLast("confirm")}
            onCancel={() => setLast("cancel")}
          />
        </FeatureDialogPanel>
      </div>
    </div>
  );
}
