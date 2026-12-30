# Glossar Русский · Glossary Русский

Die Fachbegriffe des Programms. Deutsch und Englisch kommen aus der Oberfläche und werden erzeugt (`npm run translations:glossary`); nur die Spalten „Русский“ und „Notiz“ werden von Hand ausgefüllt und bleiben erhalten. Zuerst dieses Glossar ausfüllen, dann übersetzen: Anleitung in [README.md](README.md).

The terms of the program. German and English come from the interface and are generated (`npm run translations:glossary`); only the columns "Русский" and "Notiz" (note) are written by hand and are kept. Fill in this glossary first, then translate: instructions in [README.md](README.md).

## Grundbegriffe · Basics

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `main.toolbar.sketch` | Skizze | Sketch | Эскиз | Обращение к пользователю: «вы» строчными, везде одинаково. Заголовки инструментов — существительные, как в CAD (Выдавливание); кнопки действий — инфинитив. |
| `steps.bom.colBody` | Körper | Body | Тело |  |
| `steps.component.defaultName` | Komponente | Component | Компонент |  |
| `steps.component.toolGroup` | Baugruppe | Assembly | Сборка |  |
| `model.names.root` | Teil | Part | Деталь |  |
| `sketch.element.step` | Schritt | Step | Операция | «Шаг» не используем: шаг = Steigung (pitch) у резьбы и спирали, угловой шаг 15° у мыши и нумерация шагов экскурсии («Шаг 2 из 6»). Schritt в истории построения = «операция», как в КОМПАС-3D; Undo-Schritt = «действие отмены». |
| `main.timeline.label` | Zeitleiste | Timeline | Хронология | Как «Временная шкала» в Fusion; короче. |
| `main.tree.label` | Browser | Browser | Браузер |  |
| `main.tree.origin` | Ursprung | Origin | Начало координат |  |
| `main.tree.construction` | Konstruktion | Construction | Конструкция | Дерево: группа конструктивных объектов. |
| `main.tree.units` | Einheiten | Units | Единицы |  |
| `main.tree.views` | Ansichten | Views | Виды | Чертёж (ГОСТ/КОМПАС): Halbschnitt = полуразрез; Ausbruch = местный разрез; Hilfsansicht = дополнительный вид; Explosionsansicht = разнесённый вид; Einzelheit = выносной элемент; Schrägbild = аксонометрия; Kürzung = разрыв. |
| `main.tree.analyses` | Analysen | Analyses | Анализы | Множественное число, как в «Анализы: {count}». |
| `main.brokenReferences.colReference` | Bezug | Reference | Ссылка | Bezug = «ссылка» везде (в диалогах, сообщениях, команде показа); «привязка» — только про привязку размеров и точек в эскизе. Чертёж: Bezug допуска (datum) = база. Oberfläche/Rauheit = шероховатость. Form und Lage: прямолинейность, плоскостность, круглость, цилиндричность, форма линии/поверхности, параллельность, перпендикулярность, наклон, позиция, соосность, симметричность, биение (полное). |
| `main.toolbar.parameters` | Parameter ändern | Change parameters | Изменить параметры |  |
| `main.parameters.colExpression` | Ausdruck | Expression | Выражение |  |
| `main.sets.baseName` | Auswahlsatz | Selection set | Набор выбора |  |
| `main.panels.palette` | Skizzen-Palette | Sketch palette | Палитра эскиза |  |
| `main.toolbar.label` | Werkzeugleiste | Toolbar | Панель инструментов |  |
| `main.nav.label` | Ansichtsleiste | View bar | Панель видов |  |
| `main.toolbar.recompute` | Alle berechnen | Recompute all | Пересчитать всё |  |
| `model.names.sketch` | Skizze{n} | Sketch{n} | Эскиз{n} |  |
| `model.names.body` | Körper{n} | Body{n} | Тело{n} |  |

## Geometrie · Geometry

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `main.select.filterFace` | Fläche | Face | Грань |  |
| `main.select.filterEdge` | Kante | Edge | Ребро |  |
| `main.select.filterVertex` | Ecke | Vertex | Вершина |  |
| `sketch.palette.profile` | Profil | Profile | Профиль |  |
| `sketch.element.point` | Punkt | Point | Точка |  |
| `sketch.element.line` | Linie | Line | Линия |  |
| `sketch.element.circle` | Kreis | Circle | Окружность |  |
| `sketch.element.arc` | Bogen | Arc | Дуга |  |
| `sketch.element.ellipse` | Ellipse | Ellipse | Эллипс |  |
| `sketch.element.spline` | Spline | Spline | Сплайн |  |
| `sketch.element.conic` | Kegelschnitt | Conic | Коническая кривая |  |
| `sketch.tools.rectangle` | Rechteck | Rectangle | Прямоугольник |  |
| `sketch.tools.centerline` | Mittellinie | Centre line | Осевая линия | Чертёж: Schriftfeld = основная надпись; Änderungstabelle = таблица изменений; Stand = изм.; центровые линии = Mittelkreuz. |
| `sketch.palette.lineTypeConstruction` | Hilfslinie | Construction line | Вспомогательная линия | Hilfslinie; не путать с конструктивными объектами (Konstruktions-…). |
| `sketch.palette.helpers` | Hilfsgeometrie | Construction geometry | Вспомогательная геометрия |  |
| `sketch.palette.projected` | Projizierte Geometrie | Projected geometry | Спроецированная геометрия |  |
| `steps.coil.plane` | Ebene | Plane | Плоскость |  |
| `steps.revolve.axis` | Achse | Axis | Ось |  |
| `steps.sweep.path` | Pfad | Path | Траектория |  |
| `steps.loft.sections` | Querschnitte | Sections | Сечения |  |
| `steps.loft.guideRails` | Schienen | Rails | Направляющие |  |
| `steps.extrude.roleSide` | Seitenfläche | Side face | Боковая грань |  |

## Werkzeuge der Skizze · Sketch tools

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `sketch.tools.dimension` | Maß | Dimension | Размер | Passung = посадка; Abmaß = отклонение; Spiel = зазор; Übergang = переходная; Übermaß = натяг; Allgemeintoleranz = общие допуски; Kettenmaße = цепные размеры; Bezugsmaße = размеры от базы; Welle/Bolzen = вал. |
| `sketch.tools.trim` | Stutzen | Trim | Обрезать |  |
| `sketch.tools.extend` | Dehnen | Extend | Удлинить |  |
| `sketch.tools.break` | Unterbrechen | Break | Разорвать |  |
| `sketch.tools.offset` | Versatz | Offset | Смещение | Смещение = только Versatz/Offset (кривая, грань, начало). Verschieben (Тело, вид, эскиз) — «Перемещение/Переместить»; сдвиг вида мышью — «Панорама». |
| `sketch.tools.fillet` | Abrunden | Fillet | Скругление |  |
| `sketch.tools.chamferEqual` | Fase (gleich lang) | Chamfer (equal legs) | Фаска (равные отрезки) |  |
| `sketch.tools.blend` | Verschmelzkurve | Blend curve | Кривая сопряжения |  |
| `sketch.tools.mirror` | Spiegeln | Mirror | Зеркало | Один термин для эскиза и тела. |
| `sketch.tools.patternRect` | Rechteckige Anordnung | Rectangular pattern | Прямоугольный массив |  |
| `sketch.tools.patternCirc` | Runde Anordnung | Circular pattern | Круговой массив |  |
| `sketch.tools.project` | Projizieren | Project | Проецировать |  |
| `sketch.tools.intersect` | Schnittmenge | Intersect | Пересечение |  |
| `sketch.tools.slotCenters` | Langloch über Mittelpunkte | Slot by centres | Паз по центрам |  |
| `sketch.tools.arcTangent` | Tangentialbogen | Tangent arc | Касательная дуга |  |
| `sketch.tools.splineFit` | Spline durch Punkte | Fit point spline | Сплайн по точкам |  |
| `sketch.tools.splineCtrl` | Spline mit Kontrollpunkten | Control point spline | Сплайн по контрольным точкам |  |

## Abhängigkeiten · Constraints

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `sketch.element.constraint` | Abhängigkeit | Constraint | Ограничение | Как в Fusion и КОМПАС-3D. |
| `sketch.tools.coincident` | Koinzident | Coincident | Совпадение |  |
| `sketch.tools.horizontal` | Horizontal | Horizontal | Горизонтально |  |
| `sketch.tools.vertical` | Vertikal | Vertical | Вертикально |  |
| `sketch.tools.parallel` | Parallel | Parallel | Параллельно |  |
| `sketch.tools.perpendicular` | Senkrecht | Perpendicular | Перпендикулярно |  |
| `sketch.tools.equal` | Gleich | Equal | Равно |  |
| `sketch.tools.tangent` | Tangential | Tangent | Касательно |  |
| `sketch.tools.midpoint` | Mittelpunkt | Midpoint | Средняя точка | Середина отрезка/дуги; центр окружности = «Центр». |
| `sketch.tools.concentric` | Konzentrisch | Concentric | Концентрично |  |
| `sketch.tools.collinear` | Kollinear | Collinear | Коллинеарно |  |
| `sketch.tools.symmetric` | Symmetrie | Symmetry | Симметрия |  |
| `sketch.tools.curvature` | Krümmung | Curvature | Кривизна |  |
| `sketch.tools.fix` | Fest | Fix | Фиксация |  |
| `sketch.tools.pointOnCurve` | Punkt auf Kurve | Point on curve | Точка на кривой |  |

## Werkzeuge für Körper · Body tools

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `steps.extrude.title` | Extrudieren | Extrude | Выдавливание |  |
| `steps.revolve.title` | Drehen | Revolve | Вращение |  |
| `steps.sweep.title` | Entlang Pfad | Sweep | По траектории |  |
| `steps.loft.title` | Erhebung | Loft | По сечениям |  |
| `steps.coil.title` | Spirale | Coil | Спираль |  |
| `steps.pipe.title` | Leitung | Pipe | Труба |  |
| `steps.rib.title` | Rippe | Rib | Ребро жёсткости | Kante (Ребро) — отдельный термин; Rippe всегда «ребро жёсткости». |
| `steps.web.title` | Steg | Web | Перемычка |  |
| `steps.emboss.title` | Prägen | Emboss | Тиснение |  |
| `steps.hole.title` | Bohrung | Hole | Отверстие |  |
| `steps.thread.title` | Gewinde | Thread | Резьба |  |
| `steps.box.title` | Quader | Box | Параллелепипед |  |
| `steps.cylinder.title` | Zylinder | Cylinder | Цилиндр |  |
| `steps.sphere.title` | Kugel | Sphere | Сфера |  |
| `steps.torus.title` | Torus | Torus | Тор |  |
| `main.toolbar.pressPull` | Drücken/Ziehen | Press/Pull | Нажать/потянуть |  |
| `steps.fillet.title` | Abrunden | Fillet | Скругление |  |
| `steps.chamfer.title` | Fase | Chamfer | Фаска |  |
| `steps.shell.title` | Schale | Shell | Оболочка |  |
| `steps.draft.title` | Formschräge | Draft | Уклон |  |
| `steps.scale.title` | Skalieren | Scale | Масштабирование | Инструмент — существительное «Масштабирование» (как «Выдавливание»); «Масштаб» только для вида (main.nav.zoom, «Масштаб по выбранному»). Eigene Einschätzung, ориентир — КОМПАС-3D. |
| `steps.combine.title` | Kombinieren | Combine | Комбинирование |  |
| `steps.combine.opJoin` | Verbinden | Join | Объединение |  |
| `steps.combine.opCut` | Abziehen | Cut | Вычитание |  |
| `steps.combine.opIntersect` | Schneiden | Intersect | Пересечение |  |
| `steps.offsetFace.title` | Fläche versetzen | Offset face | Смещение грани |  |
| `steps.replaceFace.title` | Fläche ersetzen | Replace face | Замена грани |  |
| `steps.splitFace.title` | Fläche teilen | Split face | Разделение грани |  |
| `steps.splitBody.title` | Körper teilen | Split body | Разделение тела |  |
| `steps.splitSilhouette.title` | Silhouette teilen | Split silhouette | Разделение по силуэту |  |
| `steps.move.title` | Verschieben/Kopieren | Move/Copy | Перемещение/копирование |  |
| `steps.align.title` | Ausrichten | Align | Выравнивание |  |
| `steps.thicken.title` | Verdicken | Thicken | Утолщение |  |
| `steps.remove.title` | Entfernen | Remove | Удаление |  |
| `steps.mirror.title` | Spiegeln | Mirror | Зеркало |  |
| `steps.pattern.title` | Muster | Pattern | Массив |  |
| `steps.measure.title` | Messen | Measure | Измерение |  |
| `steps.meshImport.title` | Netz einfügen | Insert mesh | Вставка полигональной сетки | Netz = «полигональная сетка» (КОМПАС-3D: «полигональный объект»); Netzkörper = «полигональное тело». |
| `steps.curve3d.title` | 3D-Kurve | 3D curve | 3D-кривая |  |
| `steps.coordinateSystem.title` | Koordinatensystem | Coordinate system | Система координат |  |
| `steps.constructionPlane.title` | Konstruktionsebene | Construction plane | Конструктивная плоскость |  |
| `steps.constructionAxis.title` | Konstruktionsachse | Construction axis | Конструктивная ось |  |
| `steps.constructionPoint.title` | Konstruktionspunkt | Construction point | Конструктивная точка |  |

## Felder und Maße · Fields and dimensions

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `steps.extrude.distance` | Abstand | Distance | Расстояние |  |
| `steps.extrude.direction` | Richtung | Direction | Направление |  |
| `steps.extrude.symmetric` | Symmetrisch | Symmetric | Симметрично |  |
| `steps.extrude.taper` | Verjüngung | Taper | Конусность |  |
| `steps.extrude.startOffset` | Startversatz | Start offset | Смещение начала |  |
| `steps.extrude.toObject` | Bis Objekt | Up to object | До объекта |  |
| `steps.draft.angle` | Winkel | Angle | Угол |  |
| `steps.draft.pull` | Zugrichtung | Pull direction | Направление вытягивания |  |
| `steps.draft.neutral` | Neutrale Ebene | Neutral plane | Нейтральная плоскость |  |
| `steps.fillet.radius` | Radius | Radius | Радиус |  |
| `steps.hole.diameter` | Durchmesser | Diameter | Диаметр |  |
| `steps.hole.depth` | Tiefe | Depth | Глубина |  |
| `steps.hole.typeCounterbore` | Zylindersenkung | Counterbore | Цековка | Чертёж: цековка; зенковка = Kegelsenkung; Kernloch = отверстие под резьбу. |
| `steps.hole.typeCountersink` | Kegelsenkung | Countersink | Зенковка |  |
| `steps.hole.endBlind` | Sackloch | Blind | Глухое |  |
| `steps.hole.endThrough` | Durchgehend | Through all | Сквозное |  |
| `steps.hole.fit` | Spiel | Clearance | Зазор |  |
| `steps.coil.revolutions` | Windungen | Revolutions | Витки |  |
| `steps.coil.height` | Höhe | Height | Высота |  |
| `steps.coil.pitch` | Steigung | Pitch | Шаг | Steigung = шаг (резьбы, спирали). |
| `steps.coil.section` | Querschnitt | Cross-section | Сечение |  |
| `steps.shell.thickness` | Wandstärke | Wall thickness | Толщина стенки |  |
| `steps.sweep.twist` | Verdrehung | Twist | Скручивание |  |
| `steps.sweep.orientation` | Ausrichtung | Orientation | Ориентация |  |
| `steps.thread.standard` | Norm | Standard | Стандарт |  |
| `steps.thread.sideOuter` | Außengewinde | External thread | Наружная резьба |  |
| `steps.thread.sideInner` | Innengewinde | Internal thread | Внутренняя резьба |  |
| `steps.thread.minorDiameter` | Kerndurchmesser | Minor diameter | Внутренний диаметр |  |
| `steps.thread.majorDiameter` | Nenndurchmesser | Major diameter | Номинальный диаметр |  |
| `steps.pattern.spacing1` | Abstand | Spacing | Расстояние |  |
| `steps.pattern.count1` | Anzahl | Count | Количество |  |
| `steps.pattern.distribution` | Verteilung | Spread | Распределение |  |

## Material, Prüfen und Ausgabe · Material, inspection and output

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `steps.material.title` | Physisches Material | Physical material | Физический материал |  |
| `steps.appearance.title` | Erscheinungsbild | Appearance | Внешний вид |  |
| `steps.bom.title` | Stückliste | Bill of materials | Спецификация |  |
| `steps.bom.colMass` | Masse | Mass | Масса |  |
| `steps.bom.colDensity` | Dichte | Density | Плотность |  |
| `steps.bom.colVolume` | Volumen | Volume | Объём |  |
| `steps.material.list.library` | Bibliothek | Library | Библиотека |  |
| `main.analysis.kind.centerOfMass` | Schwerpunkt | Centre of mass | Центр масс |  |
| `main.analysis.kind.section` | Schnitt | Section | Разрез |  |
| `main.analysis.kind.interference` | Überlappung finden | Find overlap | Найти наложения |  |
| `main.analysis.kind.minRadius` | Mindestradius | Minimum radius | Минимальный радиус |  |
| `main.analysis.kind.curvatureMap` | Krümmungskarte | Curvature map | Карта кривизны |  |
| `main.analysis.kind.curvatureComb` | Krümmungskamm | Curvature comb | Гребень кривизны |  |
| `main.analysis.kind.accessibility` | Zugänglichkeit | Accessibility | Доступность |  |
| `main.analysis.kind.isocurves` | Isokurven | Isocurves | Изокривые |  |
| `steps.export.title` | Exportieren | Export | Экспорт | Заголовок — существительное; кнопка — «Экспортировать». |
| `steps.import.title` | Importieren | Import | Импорт | Кнопка — «Импортировать». |
| `steps.export.formats.stl.fileKind` | Netz | mesh | Полигональная сетка | Netz = «полигональная сетка»; Dreiecksnetz = «треугольная сетка» (допустимо в описаниях форматов). Голое «сетка» = Raster. |
| `steps.export.mesh.quality` | Netzqualität | Mesh quality | Качество сетки | Короткая форма «сетка» допустима только в узких подписях (100 px) диалогов экспорта и печати, где Raster не встречается. |
| `steps.print.title` | 3D drucken | 3D print | 3D-печать |  |

## Ansicht · View

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `main.nav.orbit` | Drehen | Orbit | Орбита |  |
| `main.nav.pan` | Verschieben | Pan | Панорама |  |
| `main.nav.zoom` | Zoomen | Zoom | Масштаб | Только вид. Инструмент Skalieren — «Масштабирование» (steps.scale.title). |
| `main.nav.fit` | Alles zeigen | Fit all | Показать всё |  |
| `main.nav.grid` | Raster | Grid | Сетка | Raster = «сетка» (сетка вида, начала координат); Netz = всегда «полигональная сетка». Eigene Einschätzung, ориентир — КОМПАС-3D («сетка» и «полигональный объект»). |
| `main.nav.shaded` | Schattiert | Shaded | С затенением |  |
| `main.nav.wireframe` | Drahtgitter | Wireframe | Каркас |  |
| `main.nav.projPerspective` | Perspektivisch | Perspective | Перспектива |  |
| `main.nav.projOrthographic` | Orthografisch | Orthographic | Ортографическая |  |
| `main.tree.planeXy` | Oben (XY) | Top (XY) | Сверху (XY) |  |
| `main.tree.planeXz` | Vorne (XZ) | Front (XZ) | Спереди (XZ) |  |
| `main.tree.planeYz` | Rechts (YZ) | Right (YZ) | Справа (YZ) |  |
| `steps.component.menuIsolate` | Isolieren | Isolate | Изолировать |  |
| `steps.component.menuShow` | Einblenden | Show | Показать |  |
| `steps.component.menuHide` | Ausblenden | Hide | Скрыть |  |

## Bedienung · Controls

| Schlüssel · Key | Deutsch | English | Русский | Notiz |
|---|---|---|---|---|
| `common.copy` | Kopieren | Copy | Копировать |  |
| `common.cancel` | Abbrechen | Cancel | Отмена |  |
| `common.close` | Schließen | Close | Закрыть |  |
| `main.title.undo` | Rückgängig | Undo | Отменить |  |
| `main.title.redo` | Wiederholen | Redo | Повторить |  |
| `main.title.settings` | Einstellungen | Settings | Настройки |  |
| `steps.component.apply` | Übernehmen | Apply | Применить |  |
| `steps.component.create` | Anlegen | Create | Создать |  |
| `main.toolbar.delete` | Löschen | Delete | Удалить |  |
| `main.views.rename` | Umbenennen | Rename | Переименовать |  |
| `main.toolbar.finishSketch` | Skizze beenden | Finish sketch | Завершить эскиз |  |
| `main.status.earlyAccess` | Frühphase | Early access | Ранний доступ |  |
