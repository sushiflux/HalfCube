# Glossar Español · Glossary Español

Die Fachbegriffe des Programms. Deutsch und Englisch kommen aus der Oberfläche und werden erzeugt (`npm run translations:glossary`); nur die Spalten „Español“ und „Notiz“ werden von Hand ausgefüllt und bleiben erhalten. Zuerst dieses Glossar ausfüllen, dann übersetzen: Anleitung in [README.md](README.md).

The terms of the program. German and English come from the interface and are generated (`npm run translations:glossary`); only the columns "Español" and "Notiz" (note) are written by hand and are kept. Fill in this glossary first, then translate: instructions in [README.md](README.md).

## Grundbegriffe · Basics

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `main.toolbar.sketch` | Skizze | Sketch | Boceto | Como en Fusion/SolidWorks |
| `steps.bom.colBody` | Körper | Body | Cuerpo |  |
| `steps.component.defaultName` | Komponente | Component | Componente |  |
| `steps.component.toolGroup` | Baugruppe | Assembly | Ensamblaje |  |
| `model.names.root` | Teil | Part | Pieza |  |
| `sketch.element.step` | Schritt | Step | Paso |  |
| `main.timeline.label` | Zeitleiste | Timeline | Línea de tiempo |  |
| `main.tree.label` | Browser | Browser | Navegador |  |
| `main.tree.origin` | Ursprung | Origin | Origen |  |
| `main.tree.construction` | Konstruktion | Construction | Construcción |  |
| `main.tree.units` | Einheiten | Units | Unidades |  |
| `main.tree.views` | Ansichten | Views | Vistas |  |
| `main.tree.analyses` | Analysen | Analyses | Análisis |  |
| `main.brokenReferences.colReference` | Bezug | Reference | Referencia |  |
| `main.toolbar.parameters` | Parameter ändern | Change parameters | Cambiar parámetros |  |
| `main.parameters.colExpression` | Ausdruck | Expression | Expresión |  |
| `main.sets.baseName` | Auswahlsatz | Selection set | Conjunto de selección |  |
| `main.panels.palette` | Skizzen-Palette | Sketch palette | Paleta de boceto |  |
| `main.toolbar.label` | Werkzeugleiste | Toolbar | Barra de herramientas |  |
| `main.nav.label` | Ansichtsleiste | View bar | Barra de vistas |  |
| `main.toolbar.recompute` | Alle berechnen | Recompute all | Recalcular todo |  |
| `model.names.sketch` | Skizze{n} | Sketch{n} | Boceto{n} |  |
| `model.names.body` | Körper{n} | Body{n} | Cuerpo{n} |  |

## Geometrie · Geometry

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `main.select.filterFace` | Fläche | Face | Cara |  |
| `main.select.filterEdge` | Kante | Edge | Arista |  |
| `main.select.filterVertex` | Ecke | Vertex | Vértice |  |
| `sketch.palette.profile` | Profil | Profile | Perfil |  |
| `sketch.element.point` | Punkt | Point | Punto |  |
| `sketch.element.line` | Linie | Line | Línea |  |
| `sketch.element.circle` | Kreis | Circle | Círculo |  |
| `sketch.element.arc` | Bogen | Arc | Arco |  |
| `sketch.element.ellipse` | Ellipse | Ellipse | Elipse |  |
| `sketch.element.spline` | Spline | Spline | Spline |  |
| `sketch.element.conic` | Kegelschnitt | Conic | Cónica |  |
| `sketch.tools.rectangle` | Rechteck | Rectangle | Rectángulo |  |
| `sketch.tools.centerline` | Mittellinie | Centre line | Línea de centro |  |
| `sketch.palette.lineTypeConstruction` | Hilfslinie | Construction line | Línea de construcción |  |
| `sketch.palette.helpers` | Hilfsgeometrie | Construction geometry | Geometría de construcción |  |
| `sketch.palette.projected` | Projizierte Geometrie | Projected geometry | Geometría proyectada |  |
| `steps.coil.plane` | Ebene | Plane | Plano |  |
| `steps.revolve.axis` | Achse | Axis | Eje |  |
| `steps.sweep.path` | Pfad | Path | Trayectoria |  |
| `steps.loft.sections` | Querschnitte | Sections | Secciones |  |
| `steps.loft.guideRails` | Schienen | Rails | Guías | El campo «Führung» se llama Guiado |
| `steps.extrude.roleSide` | Seitenfläche | Side face | Cara lateral |  |

## Werkzeuge der Skizze · Sketch tools

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `sketch.tools.dimension` | Maß | Dimension | Cota | Cota para el elemento; "dimensión" solo en sentido general |
| `sketch.tools.trim` | Stutzen | Trim | Recortar |  |
| `sketch.tools.extend` | Dehnen | Extend | Alargar |  |
| `sketch.tools.break` | Unterbrechen | Break | Partir |  |
| `sketch.tools.offset` | Versatz | Offset | Desfase |  |
| `sketch.tools.fillet` | Abrunden | Fillet | Redondear | Misma familia en boceto y en 3D: Redondear, Redondeo |
| `sketch.tools.chamferEqual` | Fase (gleich lang) | Chamfer (equal legs) | Chaflán (igual longitud) |  |
| `sketch.tools.blend` | Verschmelzkurve | Blend curve | Curva de transición |  |
| `sketch.tools.mirror` | Spiegeln | Mirror | Simetría | Comando: Simetría; Reflejar solo en texto corrido |
| `sketch.tools.patternRect` | Rechteckige Anordnung | Rectangular pattern | Patrón rectangular |  |
| `sketch.tools.patternCirc` | Runde Anordnung | Circular pattern | Patrón circular |  |
| `sketch.tools.project` | Projizieren | Project | Proyectar |  |
| `sketch.tools.intersect` | Schnittmenge | Intersect | Intersecar |  |
| `sketch.tools.slotCenters` | Langloch über Mittelpunkte | Slot by centres | Ranura por centros |  |
| `sketch.tools.arcTangent` | Tangentialbogen | Tangent arc | Arco tangente |  |
| `sketch.tools.splineFit` | Spline durch Punkte | Fit point spline | Spline por puntos |  |
| `sketch.tools.splineCtrl` | Spline mit Kontrollpunkten | Control point spline | Spline con puntos de control |  |

## Abhängigkeiten · Constraints

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `sketch.element.constraint` | Abhängigkeit | Constraint | Restricción |  |
| `sketch.tools.coincident` | Koinzident | Coincident | Coincidente |  |
| `sketch.tools.horizontal` | Horizontal | Horizontal | Horizontal |  |
| `sketch.tools.vertical` | Vertikal | Vertical | Vertical |  |
| `sketch.tools.parallel` | Parallel | Parallel | Paralela |  |
| `sketch.tools.perpendicular` | Senkrecht | Perpendicular | Perpendicular |  |
| `sketch.tools.equal` | Gleich | Equal | Igual |  |
| `sketch.tools.tangent` | Tangential | Tangent | Tangente |  |
| `sketch.tools.midpoint` | Mittelpunkt | Midpoint | Punto medio |  |
| `sketch.tools.concentric` | Konzentrisch | Concentric | Concéntrica |  |
| `sketch.tools.collinear` | Kollinear | Collinear | Colineal |  |
| `sketch.tools.symmetric` | Symmetrie | Symmetry | Simétrica |  |
| `sketch.tools.curvature` | Krümmung | Curvature | Curvatura |  |
| `sketch.tools.fix` | Fest | Fix | Fija |  |
| `sketch.tools.pointOnCurve` | Punkt auf Kurve | Point on curve | Punto sobre curva |  |

## Werkzeuge für Körper · Body tools

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `steps.extrude.title` | Extrudieren | Extrude | Extruir | Herramientas en infinitivo |
| `steps.revolve.title` | Drehen | Revolve | Revolución |  |
| `steps.sweep.title` | Entlang Pfad | Sweep | Barrido |  |
| `steps.loft.title` | Erhebung | Loft | Solevación |  |
| `steps.coil.title` | Spirale | Coil | Espiral |  |
| `steps.pipe.title` | Leitung | Pipe | Tubería |  |
| `steps.rib.title` | Rippe | Rib | Nervio |  |
| `steps.web.title` | Steg | Web | Alma |  |
| `steps.emboss.title` | Prägen | Emboss | Estampar |  |
| `steps.hole.title` | Bohrung | Hole | Agujero |  |
| `steps.thread.title` | Gewinde | Thread | Rosca |  |
| `steps.box.title` | Quader | Box | Caja |  |
| `steps.cylinder.title` | Zylinder | Cylinder | Cilindro |  |
| `steps.sphere.title` | Kugel | Sphere | Esfera |  |
| `steps.torus.title` | Torus | Torus | Toro |  |
| `main.toolbar.pressPull` | Drücken/Ziehen | Press/Pull | Empujar/Tirar |  |
| `steps.fillet.title` | Abrunden | Fillet | Redondear | Misma familia en boceto y en 3D: Redondear, Redondeo |
| `steps.chamfer.title` | Fase | Chamfer | Chaflán |  |
| `steps.shell.title` | Schale | Shell | Vaciado |  |
| `steps.draft.title` | Formschräge | Draft | Desmoldeo |  |
| `steps.scale.title` | Skalieren | Scale | Escalar |  |
| `steps.combine.title` | Kombinieren | Combine | Combinar |  |
| `steps.combine.opJoin` | Verbinden | Join | Unir |  |
| `steps.combine.opCut` | Abziehen | Cut | Restar |  |
| `steps.combine.opIntersect` | Schneiden | Intersect | Intersecar |  |
| `steps.offsetFace.title` | Fläche versetzen | Offset face | Desfasar cara |  |
| `steps.replaceFace.title` | Fläche ersetzen | Replace face | Reemplazar cara |  |
| `steps.splitFace.title` | Fläche teilen | Split face | Dividir cara |  |
| `steps.splitBody.title` | Körper teilen | Split body | Dividir cuerpo |  |
| `steps.splitSilhouette.title` | Silhouette teilen | Split silhouette | Dividir silueta |  |
| `steps.move.title` | Verschieben/Kopieren | Move/Copy | Mover/Copiar |  |
| `steps.align.title` | Ausrichten | Align | Alinear |  |
| `steps.thicken.title` | Verdicken | Thicken | Engrosar |  |
| `steps.remove.title` | Entfernen | Remove | Quitar |  |
| `steps.mirror.title` | Spiegeln | Mirror | Simetría |  |
| `steps.pattern.title` | Muster | Pattern | Patrón |  |
| `steps.measure.title` | Messen | Measure | Medir |  |
| `steps.meshImport.title` | Netz einfügen | Insert mesh | Insertar malla |  |
| `steps.curve3d.title` | 3D-Kurve | 3D curve | Curva 3D |  |
| `steps.coordinateSystem.title` | Koordinatensystem | Coordinate system | Sistema de coordenadas |  |
| `steps.constructionPlane.title` | Konstruktionsebene | Construction plane | Plano de construcción |  |
| `steps.constructionAxis.title` | Konstruktionsachse | Construction axis | Eje de construcción |  |
| `steps.constructionPoint.title` | Konstruktionspunkt | Construction point | Punto de construcción |  |

## Felder und Maße · Fields and dimensions

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `steps.extrude.distance` | Abstand | Distance | Distancia |  |
| `steps.extrude.direction` | Richtung | Direction | Dirección |  |
| `steps.extrude.symmetric` | Symmetrisch | Symmetric | Simétrico |  |
| `steps.extrude.taper` | Verjüngung | Taper | Conicidad |  |
| `steps.extrude.startOffset` | Startversatz | Start offset | Desfase inicial |  |
| `steps.extrude.toObject` | Bis Objekt | Up to object | Hasta objeto |  |
| `steps.draft.angle` | Winkel | Angle | Ángulo |  |
| `steps.draft.pull` | Zugrichtung | Pull direction | Dirección de desmoldeo |  |
| `steps.draft.neutral` | Neutrale Ebene | Neutral plane | Plano neutro |  |
| `steps.fillet.radius` | Radius | Radius | Radio |  |
| `steps.hole.diameter` | Durchmesser | Diameter | Diámetro |  |
| `steps.hole.depth` | Tiefe | Depth | Profundidad |  |
| `steps.hole.typeCounterbore` | Zylindersenkung | Counterbore | Abocardado | Como en Fusion; "Avellanado cilíndrico" es más largo |
| `steps.hole.typeCountersink` | Kegelsenkung | Countersink | Avellanado |  |
| `steps.hole.endBlind` | Sackloch | Blind | Ciego |  |
| `steps.hole.endThrough` | Durchgehend | Through all | Pasante |  |
| `steps.hole.fit` | Spiel | Clearance | Holgura |  |
| `steps.coil.revolutions` | Windungen | Revolutions | Vueltas |  |
| `steps.coil.height` | Höhe | Height | Altura |  |
| `steps.coil.pitch` | Steigung | Pitch | Paso |  |
| `steps.coil.section` | Querschnitt | Cross-section | Sección |  |
| `steps.shell.thickness` | Wandstärke | Wall thickness | Espesor de pared |  |
| `steps.sweep.twist` | Verdrehung | Twist | Torsión |  |
| `steps.sweep.orientation` | Ausrichtung | Orientation | Orientación |  |
| `steps.thread.standard` | Norm | Standard | Norma |  |
| `steps.thread.sideOuter` | Außengewinde | External thread | Rosca exterior |  |
| `steps.thread.sideInner` | Innengewinde | Internal thread | Rosca interior |  |
| `steps.thread.minorDiameter` | Kerndurchmesser | Minor diameter | Diámetro del núcleo |  |
| `steps.thread.majorDiameter` | Nenndurchmesser | Major diameter | Diámetro nominal |  |
| `steps.pattern.spacing1` | Abstand | Spacing | Separación |  |
| `steps.pattern.count1` | Anzahl | Count | Cantidad |  |
| `steps.pattern.distribution` | Verteilung | Spread | Distribución |  |

## Material, Prüfen und Ausgabe · Material, inspection and output

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `steps.material.title` | Physisches Material | Physical material | Material físico |  |
| `steps.appearance.title` | Erscheinungsbild | Appearance | Apariencia |  |
| `steps.bom.title` | Stückliste | Bill of materials | Lista de materiales |  |
| `steps.bom.colMass` | Masse | Mass | Masa |  |
| `steps.bom.colDensity` | Dichte | Density | Densidad |  |
| `steps.bom.colVolume` | Volumen | Volume | Volumen |  |
| `steps.material.list.library` | Bibliothek | Library | Biblioteca |  |
| `main.analysis.kind.centerOfMass` | Schwerpunkt | Centre of mass | Centro de masa |  |
| `main.analysis.kind.section` | Schnitt | Section | Sección |  |
| `main.analysis.kind.interference` | Überlappung finden | Find overlap | Buscar interferencias |  |
| `main.analysis.kind.minRadius` | Mindestradius | Minimum radius | Radio mínimo |  |
| `main.analysis.kind.curvatureMap` | Krümmungskarte | Curvature map | Mapa de curvatura |  |
| `main.analysis.kind.curvatureComb` | Krümmungskamm | Curvature comb | Peine de curvatura |  |
| `main.analysis.kind.accessibility` | Zugänglichkeit | Accessibility | Accesibilidad |  |
| `main.analysis.kind.isocurves` | Isokurven | Isocurves | Isocurvas |  |
| `steps.export.title` | Exportieren | Export | Exportar |  |
| `steps.import.title` | Importieren | Import | Importar |  |
| `steps.export.formats.stl.fileKind` | Netz | mesh | Malla |  |
| `steps.export.mesh.quality` | Netzqualität | Mesh quality | Calidad de malla |  |
| `steps.print.title` | 3D drucken | 3D print | Imprimir en 3D |  |

## Ansicht · View

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `main.nav.orbit` | Drehen | Orbit | Órbita |  |
| `main.nav.pan` | Verschieben | Pan | Desplazar |  |
| `main.nav.zoom` | Zoomen | Zoom | Zoom |  |
| `main.nav.fit` | Alles zeigen | Fit all | Ajustar todo |  |
| `main.nav.grid` | Raster | Grid | Cuadrícula |  |
| `main.nav.shaded` | Schattiert | Shaded | Sombreado |  |
| `main.nav.wireframe` | Drahtgitter | Wireframe | Alámbrico |  |
| `main.nav.projPerspective` | Perspektivisch | Perspective | Perspectiva |  |
| `main.nav.projOrthographic` | Orthografisch | Orthographic | Ortogonal |  |
| `main.tree.planeXy` | Oben (XY) | Top (XY) | Superior (XY) |  |
| `main.tree.planeXz` | Vorne (XZ) | Front (XZ) | Frontal (XZ) |  |
| `main.tree.planeYz` | Rechts (YZ) | Right (YZ) | Derecha (YZ) |  |
| `steps.component.menuIsolate` | Isolieren | Isolate | Aislar |  |
| `steps.component.menuShow` | Einblenden | Show | Mostrar |  |
| `steps.component.menuHide` | Ausblenden | Hide | Ocultar |  |

## Bedienung · Controls

| Schlüssel · Key | Deutsch | English | Español | Notiz |
|---|---|---|---|---|
| `common.copy` | Kopieren | Copy | Copiar | Botones: infinitivo |
| `common.cancel` | Abbrechen | Cancel | Cancelar |  |
| `common.close` | Schließen | Close | Cerrar |  |
| `main.title.undo` | Rückgängig | Undo | Deshacer |  |
| `main.title.redo` | Wiederholen | Redo | Rehacer |  |
| `main.title.settings` | Einstellungen | Settings | Ajustes |  |
| `steps.component.apply` | Übernehmen | Apply | Aplicar |  |
| `steps.component.create` | Anlegen | Create | Crear |  |
| `main.toolbar.delete` | Löschen | Delete | Eliminar |  |
| `main.views.rename` | Umbenennen | Rename | Cambiar nombre |  |
| `main.toolbar.finishSketch` | Skizze beenden | Finish sketch | Terminar boceto |  |
| `main.status.earlyAccess` | Frühphase | Early access | Acceso anticipado |  |
