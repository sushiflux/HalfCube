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
    splineFitClose: "Nächsten Punkt setzen. Klick auf den ersten Punkt schließt den Spline, Doppelklick oder Enter beendet ihn offen, Esc verwirft ihn.",
    splineFitClosing: "Klick schließt den Spline: Er läuft glatt durch den ersten Punkt weiter und hat keine Enden.",
    splineCtrlFirst: "Spline mit Kontrollpunkten: ersten Kontrollpunkt setzen.",
    splineCtrlNext: "Nächsten Kontrollpunkt setzen (mindestens drei). Doppelklick oder Enter beendet den Spline, Esc verwirft ihn.",
    splineCtrlClose: "Nächsten Kontrollpunkt setzen. Klick auf den ersten schließt den Spline, Doppelklick oder Enter beendet ihn offen, Esc verwirft ihn.",
    splineCtrlClosing: "Klick schließt den Spline: Er läuft glatt rundherum und hat keine Enden.",
    conicStart: "Kegelschnitt: Anfangspunkt setzen.",
    conicEnd: "Endpunkt setzen.",
    conicApex: "Spitze setzen, wo sich die Tangenten von Anfang und Ende treffen.",
    conicThrough: "Punkt setzen, durch den die Kurve läuft. Er legt die Wölbung fest: auf halbem Weg ergibt das eine Parabel.",
    pointPlace: "Punkt: an die gewünschte Stelle klicken.",
  },
  splineEnds: {
    close: "Spline schließen",
    closeHint: "Die Kurve läuft vom letzten Punkt glatt zum ersten weiter. Sie hat dann keine Enden mehr.",
    open: "Spline öffnen",
    openHint: "Die Kurve endet wieder an ihrem letzten Punkt. Das Stück von dort zum ersten Punkt entfällt.",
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
