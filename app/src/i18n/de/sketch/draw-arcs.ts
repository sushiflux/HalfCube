// German texts of the arc, polygon and slot tools (three point arc, centre point arc, tangent arc, polygon outside and inside a circle and on an
// edge, the five slots). They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly
// (en/sketch/draw-arcs.ts is typed against it).

const texts = {
  tools: {
    arc3p: "Bogen über 3 Punkte",
    arcCenter: "Bogen über Mittelpunkt",
    arcTangent: "Tangentialbogen",
    polygonOuter: "Polygon außen (um einen Kreis)",
    polygonInner: "Polygon innen (in einem Kreis)",
    polygonEdge: "Polygon über eine Kante",
    slotCenters: "Langloch über Mittelpunkte",
    slotOverall: "Langloch über Gesamtlänge",
    slotCenterPoint: "Langloch von der Mitte",
    slotArc3p: "Bogen-Langloch über 3 Punkte",
    slotArcCenter: "Bogen-Langloch über Mittelpunkt",
  },
  prompt: {
    arc3pStart: "Bogen über 3 Punkte: Startpunkt setzen.",
    arc3pEnd: "Endpunkt setzen.",
    arc3pThrough: "Einen Punkt auf dem Bogen setzen. Die drei Punkte dürfen nicht auf einer Linie liegen.",
    arcCenterCentre: "Bogen über Mittelpunkt: Mittelpunkt setzen.",
    arcCenterStart: "Startpunkt setzen oder Radius tippen.",
    arcCenterEnd: "Mit der Maus um den Mittelpunkt ziehen und den Endpunkt setzen oder den Winkel tippen.",
    arcTangentStart: "Tangentialbogen: Endpunkt einer Linie oder eines Bogens anklicken.",
    arcTangentEnd: "Endpunkt des Bogens setzen oder Radius tippen.",
    polygonOuterCentre: "Polygon außen: Mittelpunkt setzen.",
    polygonOuterSize: "Der Kreis berührt die Seiten. Größe setzen oder Seitenzahl und Durchmesser tippen.",
    polygonInnerCentre: "Polygon innen: Mittelpunkt setzen.",
    polygonInnerSize: "Die Ecken liegen auf dem Kreis. Größe setzen oder Seitenzahl und Durchmesser tippen.",
    polygonEdgeStart: "Polygon über eine Kante: ersten Eckpunkt setzen.",
    polygonEdgeEnd: "Zweiten Eckpunkt setzen oder Seitenzahl und Länge tippen. Das Polygon liegt links von der Kante.",
    slotCentersFirst: "Langloch über Mittelpunkte: Mittelpunkt des ersten Endbogens setzen.",
    slotCentersSecond: "Mittelpunkt des zweiten Endbogens setzen.",
    slotCentersWidth: "Breite durch einen Klick setzen oder tippen.",
    slotOverallFirst: "Langloch über Gesamtlänge: einen äußeren Endpunkt setzen.",
    slotOverallSecond: "Den anderen äußeren Endpunkt setzen.",
    slotOverallWidth: "Breite durch einen Klick setzen oder tippen.",
    slotCenterPointMiddle: "Langloch von der Mitte: Mitte des Langlochs setzen.",
    slotCenterPointEnd: "Einen äußeren Endpunkt setzen. Das andere Ende liegt gespiegelt gegenüber.",
    slotCenterPointWidth: "Breite durch einen Klick setzen oder tippen.",
    slotArc3pStart: "Bogen-Langloch über 3 Punkte: Mittelpunkt des ersten Endbogens setzen.",
    slotArc3pEnd: "Mittelpunkt des zweiten Endbogens setzen.",
    slotArc3pThrough: "Einen Punkt auf dem Bogen dazwischen setzen. Die drei Punkte dürfen nicht auf einer Linie liegen.",
    slotArc3pWidth: "Breite durch einen Klick setzen oder tippen.",
    slotArcCenterCentre: "Bogen-Langloch über Mittelpunkt: Mittelpunkt setzen, um den das Langloch läuft.",
    slotArcCenterStart: "Mittelpunkt des ersten Endbogens setzen. Sein Abstand ist der Radius.",
    slotArcCenterEnd: "Mit der Maus um den Mittelpunkt ziehen und den Mittelpunkt des zweiten Endbogens setzen.",
    slotArcCenterWidth: "Breite durch einen Klick setzen oder tippen.",
  },
  typed: {
    sides: "Seiten",
    arcRadius: "Bogenradius",
  },
  reject: {
    arc3pTitle: "Bogen nicht übernommen",
    arc3pLead: "Der Bogen über 3 Punkte wurde nicht übernommen, die Skizze bleibt unverändert.",
    arcCenterTitle: "Bogen nicht übernommen",
    arcCenterLead: "Der Bogen über Mittelpunkt wurde nicht übernommen, die Skizze bleibt unverändert.",
    arcTangentTitle: "Bogen nicht übernommen",
    arcTangentLead: "Der Tangentialbogen wurde nicht übernommen, die Skizze bleibt unverändert.",
    polygonOuterTitle: "Polygon nicht übernommen",
    polygonOuterLead: "Das Polygon außen wurde nicht übernommen, die Skizze bleibt unverändert.",
    polygonInnerTitle: "Polygon nicht übernommen",
    polygonInnerLead: "Das Polygon innen wurde nicht übernommen, die Skizze bleibt unverändert.",
    polygonEdgeTitle: "Polygon nicht übernommen",
    polygonEdgeLead: "Das Polygon über eine Kante wurde nicht übernommen, die Skizze bleibt unverändert.",
    slotCentersTitle: "Langloch nicht übernommen",
    slotCentersLead: "Das Langloch über Mittelpunkte wurde nicht übernommen, die Skizze bleibt unverändert.",
    slotOverallTitle: "Langloch nicht übernommen",
    slotOverallLead: "Das Langloch über Gesamtlänge wurde nicht übernommen, die Skizze bleibt unverändert.",
    slotCenterPointTitle: "Langloch nicht übernommen",
    slotCenterPointLead: "Das Langloch von der Mitte wurde nicht übernommen, die Skizze bleibt unverändert.",
    slotArc3pTitle: "Langloch nicht übernommen",
    slotArc3pLead: "Das Bogen-Langloch über 3 Punkte wurde nicht übernommen, die Skizze bleibt unverändert.",
    slotArcCenterTitle: "Langloch nicht übernommen",
    slotArcCenterLead: "Das Bogen-Langloch über Mittelpunkt wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "draw-arcs": typeof texts;
  }
}
