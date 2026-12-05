// German texts of the tools that draw an ellipse, splines, a conic curve and a point: their names, prompts, field labels and the words of a
// refused edit. They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly
// (en/sketch/draw-curves.ts is typed against it).

const texts = {
  tools: {
    ellipse: "Ellipse",
    splineFit: "Spline durch Punkte",
    splineCtrl: "Spline mit Kontrollpunkten",
    conic: "Kegelschnitt",
    point: "Punkt",
  },
  prompt: {
    ellipseCentre: "Ellipse: Mittelpunkt setzen.",
    ellipseAxis: "Ende der ersten Achse setzen oder den ersten Radius tippen.",
    ellipseAcross: "Radius der zweiten Achse mit der Maus setzen oder tippen. Ist er größer als der erste, dreht sich die Hauptachse.",
    splineFitFirst: "Spline durch Punkte: ersten Punkt setzen.",
    splineFitNext: "Nächsten Punkt setzen. Doppelklick oder Enter beendet den Spline, Esc verwirft ihn.",
    splineCtrlFirst: "Spline mit Kontrollpunkten: ersten Kontrollpunkt setzen.",
    splineCtrlNext: "Nächsten Kontrollpunkt setzen (mindestens drei). Doppelklick oder Enter beendet den Spline, Esc verwirft ihn.",
    conicStart: "Kegelschnitt: Anfangspunkt setzen.",
    conicEnd: "Endpunkt setzen.",
    conicApex: "Spitze setzen, wo sich die Tangenten von Anfang und Ende treffen.",
    conicThrough: "Punkt setzen, durch den die Kurve läuft. Er legt die Wölbung fest: auf halbem Weg ergibt das eine Parabel.",
    pointPlace: "Punkt: an die gewünschte Stelle klicken.",
  },
  typed: {
    radius1: "Erster Radius",
    radius2: "Zweiter Radius",
  },
  reject: {
    ellipseTitle: "Ellipse nicht übernommen",
    ellipseLead: "Die Ellipse wurde nicht übernommen, die Skizze bleibt unverändert.",
    splineFitTitle: "Spline nicht übernommen",
    splineFitLead: "Der Spline wurde nicht übernommen, die Skizze bleibt unverändert.",
    splineCtrlTitle: "Spline nicht übernommen",
    splineCtrlLead: "Der Spline wurde nicht übernommen, die Skizze bleibt unverändert.",
    conicTitle: "Kegelschnitt nicht übernommen",
    conicLead: "Der Kegelschnitt wurde nicht übernommen, die Skizze bleibt unverändert.",
    pointTitle: "Punkt nicht übernommen",
    pointLead: "Der Punkt wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "draw-curves": typeof texts;
  }
}
