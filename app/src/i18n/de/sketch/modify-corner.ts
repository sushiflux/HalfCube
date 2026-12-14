// German texts of the corner tools (fillet, the three chamfers, blend curve): their names, prompts, field labels and the words of a refused corner. They are
// put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/modify-corner.ts is typed against it).
const texts = {
  tools: {
    fillet: "Abrunden",
    chamferEqual: "Fase (gleich lang)",
    chamferDistAngle: "Fase (Abstand und Winkel)",
    chamferTwoDist: "Fase (zwei Abstände)",
    blend: "Verschmelzkurve"
  },
  prompt: {
    filletPick: "Abrunden: Punkt anklicken, an dem zwei Kurven enden, oder nacheinander die beiden Kurven.",
    filletSecond: "Abrunden: zweite Kurve der Ecke anklicken (an der Seite, die bleibt).",
    filletRadius: "Radius tippen (Start 10 mm), weitere Ecken anklicken, mit Enter oder Klick ins Leere abrunden.",
    chamferEqualPick: "Fase: Punkt anklicken, an dem zwei Linien enden, oder nacheinander die beiden Linien.",
    chamferEqualSecond: "Fase: zweite Linie der Ecke anklicken (an der Seite, die bleibt).",
    chamferEqualValues: "Länge tippen (Start 10 mm), weitere Ecken anklicken, mit Enter oder Klick ins Leere fasen.",
    chamferDistAnglePick: "Fase: erst die Linie anklicken, auf der der Abstand gilt, dann die zweite Linie der Ecke.",
    chamferDistAngleSecond: "Fase: zweite Linie der Ecke anklicken (an der Seite, die bleibt).",
    chamferDistAngleValues: "Abstand tippen (Start 10 mm), mit Tab zum Winkel (Start 45°), mit Enter oder Klick ins Leere fasen.",
    chamferTwoDistPick: "Fase: erst die Linie anklicken, auf der der erste Abstand gilt, dann die zweite Linie der Ecke.",
    chamferTwoDistSecond: "Fase: zweite Linie der Ecke anklicken (an der Seite, die bleibt).",
    chamferTwoDistValues: "Ersten Abstand tippen (Start 10 mm), mit Tab zum zweiten, mit Enter oder Klick ins Leere fasen.",
    blendFirst: "Verschmelzkurve: erste Kurve nahe an dem Ende anklicken, das verbunden wird.",
    blendSecond: "Verschmelzkurve: zweite Kurve nahe an ihrem Ende anklicken."
  },
  typed: {
    filletRadius: "Eckenradius",
    chamferDistance: "Abstand",
    chamferDistance2: "Abstand 2",
    chamferAngle: "Winkel"
  },
  limit: {
    group: "Größter Eckenradius",
    corner: "Ecke {n} begrenzt",
    none: "diese Ecke lässt sich nicht abrunden"
  },
  reject: {
    filletTitle: "Abrunden nicht möglich",
    filletLead: "Die Ecke wurde nicht abgerundet, die Skizze bleibt unverändert.",
    chamferEqualTitle: "Fase nicht möglich",
    chamferEqualLead: "Die Fase wurde nicht gemacht, die Skizze bleibt unverändert.",
    chamferDistAngleTitle: "Fase nicht möglich",
    chamferDistAngleLead: "Die Fase wurde nicht gemacht, die Skizze bleibt unverändert.",
    chamferTwoDistTitle: "Fase nicht möglich",
    chamferTwoDistLead: "Die Fase wurde nicht gemacht, die Skizze bleibt unverändert.",
    blendTitle: "Verschmelzkurve nicht möglich",
    blendLead: "Die Verschmelzkurve wurde nicht gemacht, die Skizze bleibt unverändert."
  }
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-corner": typeof texts;
  }
}
