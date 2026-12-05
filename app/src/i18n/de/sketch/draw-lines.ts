// German texts of the line, rectangle and circle variants (centre line, line from the middle, rectangle by three points or from the
// centre, circle by two points, three points, two tangents, three tangents) and of the line type choice of the sketch palette. They are put
// into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/draw-lines.ts is typed
// against it).

const texts = {
  tools: {
    centerline: "Mittellinie",
    lineMidpoint: "Linie von der Mitte",
    rectangle3p: "Rechteck über 3 Punkte",
    rectangleCenter: "Rechteck von der Mitte",
    circle2p: "Kreis über 2 Punkte",
    circle3p: "Kreis über 3 Punkte",
    circleTan2: "Kreis an 2 Tangenten",
    circleTan3: "Kreis an 3 Tangenten",
  },
  prompt: {
    centerlineStart: "Mittellinie: Startpunkt setzen.",
    centerlineEnd: "Endpunkt setzen oder Länge und Winkel tippen.",
    lineMidpointStart: "Linie von der Mitte: Mittelpunkt setzen.",
    lineMidpointEnd: "Ein Ende setzen oder die Länge tippen; das andere Ende liegt gespiegelt gegenüber.",
    rectangle3pStart: "Rechteck über 3 Punkte: Anfang der ersten Kante setzen.",
    rectangle3pEdge: "Ende der ersten Kante setzen oder die Länge tippen.",
    rectangle3pWidth: "Breite durch einen Klick setzen oder tippen.",
    rectangleCenterStart: "Rechteck von der Mitte: Mittelpunkt setzen.",
    rectangleCenterCorner: "Eine Ecke setzen oder Breite und Höhe tippen.",
    circle2pFirst: "Kreis über 2 Punkte: ersten Punkt des Durchmessers setzen.",
    circle2pSecond: "Zweiten Punkt setzen oder den Durchmesser tippen.",
    circle3pFirst: "Kreis über 3 Punkte: ersten Punkt setzen.",
    circle3pSecond: "Zweiten Punkt setzen.",
    circle3pThird: "Dritten Punkt setzen. Die drei Punkte dürfen nicht auf einer Linie liegen.",
    circleTan2First: "Kreis an 2 Tangenten: erste Linie, ersten Kreis oder Bogen anklicken.",
    circleTan2Second: "Zweite Linie, zweiten Kreis oder Bogen anklicken.",
    circleTan2Radius: "Radius mit der Maus setzen oder tippen.",
    circleTan3First: "Kreis an 3 Tangenten: erste Linie, ersten Kreis oder Bogen anklicken.",
    circleTan3Second: "Zweite Linie, zweiten Kreis oder Bogen anklicken.",
    circleTan3Third: "Dritte Linie, dritten Kreis oder Bogen anklicken.",
  },
  typed: {
    circleRadius: "Radius",
  },
  reject: {
    centerlineTitle: "Mittellinie nicht übernommen",
    centerlineLead: "Die Mittellinie wurde nicht übernommen, die Skizze bleibt unverändert.",
    lineMidpointTitle: "Linie nicht übernommen",
    lineMidpointLead: "Die Linie von der Mitte wurde nicht übernommen, die Skizze bleibt unverändert.",
    rectangle3pTitle: "Rechteck nicht übernommen",
    rectangle3pLead: "Das Rechteck über 3 Punkte wurde nicht übernommen, die Skizze bleibt unverändert.",
    rectangleCenterTitle: "Rechteck nicht übernommen",
    rectangleCenterLead: "Das Rechteck von der Mitte wurde nicht übernommen, die Skizze bleibt unverändert.",
    circle2pTitle: "Kreis nicht übernommen",
    circle2pLead: "Der Kreis über 2 Punkte wurde nicht übernommen, die Skizze bleibt unverändert.",
    circle3pTitle: "Kreis nicht übernommen",
    circle3pLead: "Der Kreis über 3 Punkte wurde nicht übernommen, die Skizze bleibt unverändert.",
    circleTan2Title: "Kreis nicht übernommen",
    circleTan2Lead: "Der Kreis an 2 Tangenten wurde nicht übernommen, die Skizze bleibt unverändert.",
    circleTan3Title: "Kreis nicht übernommen",
    circleTan3Lead: "Der Kreis an 3 Tangenten wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
  palette: {
    lineType: "Linienart",
    lineTypeNormal: "Standard",
    lineTypeConstruction: "Hilfslinie",
    lineTypeCenterline: "Mittellinie",
    lineTypeOnlyLines: "Nur Linien können Mittellinien sein.",
    lineTypeFailed: "Linienart nicht geändert",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "draw-lines": typeof texts;
  }
}
