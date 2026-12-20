import { z } from "zod";
import type { ProjectManager } from "./projects.js";
import { COLLECTIONS, billOfMaterials, billToCsv, cableTotals, routeCircuit, routePipes, pipeTotals, checkProject, panelCalc, panelSvg, panelFrontSvg, planLighting, lightingDevices, estimate, wallTileLayouts, audit, KB, panelLayout, tileLayout, tileLayoutSvg, drawingPackageHtml, toDxf, cableJournalCsv, devicePos, polygonArea, renderPlanSvg, wallLength, solveRoom, optimizeDoors, optimizeKitchenRun, type Op, type Project, type Store } from "@rpai/core";

export interface ToolDef {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  readOnly?: boolean;
  run: (store: Store, args: any, manager?: ProjectManager) => unknown;
}

const need = (m?: ProjectManager) => { if (!m) throw new Error("Менеджер проектов недоступен в этом режиме"); return m; };
const Pt = z.object({ x: z.number(), y: z.number() });
const Coll = z.enum(COLLECTIONS);
const PREFIX: Record<string, string> = { walls: "w", openings: "o", rooms: "r", items: "i", devices: "d", circuits: "c", cables: "k", pipes: "p", textures: "t", extras: "x", views: "v" };

export function nextId(p: Project, collection: string): string {
  const used = new Set((p[collection as keyof Project] as { id: string }[]).map((e) => e.id));
  for (let n = used.size + 1; ; n++) {
    const id = `${PREFIX[collection] ?? "e"}${n}`;
    if (!used.has(id)) return id;
  }
}

const add = (collection: string, element: Record<string, unknown>): Op => ({ op: "add", collection: collection as never, element: element as never });

export const tools: ToolDef[] = [
  {
    name: "get_project_summary", readOnly: true,
    description: "Сводка проекта: уровни, комнаты и площади, число стен/проёмов/устройств, виды.",
    shape: {},
    run: (s) => {
      const p = s.project;
      return {
        name: p.name,
        levels: p.levels,
        counts: Object.fromEntries(COLLECTIONS.map((c) => [c, p[c].length])),
        rooms: p.rooms.map((r) => ({ id: r.id, name: r.name, areaM2: r.outline ? +(polygonArea(r.outline) / 1e6).toFixed(2) : null })),
        views: p.views.map((v) => ({ id: v.id, name: v.name, mode: v.mode })),
      };
    },
  },
  {
    name: "list_elements", readOnly: true,
    description: "Список элементов коллекции (walls, openings, rooms, items, devices, circuits, cables, views). Фильтры: stage, room, wall.",
    shape: { collection: Coll, stage: z.string().optional(), wall: z.string().optional(), limit: z.number().int().positive().max(500).default(100) },
    run: (s, a) => {
      let list = s.project[a.collection as keyof Project] as unknown as Record<string, any>[];
      if (a.stage) list = list.filter((e) => e.stage === a.stage);
      if (a.wall) list = list.filter((e) => e.wall === a.wall || e.host?.wall === a.wall);
      return { total: list.length, items: list.slice(0, a.limit) };
    },
  },
  {
    name: "get_element", readOnly: true, description: "Один элемент по коллекции и id.",
    shape: { collection: Coll, id: z.string() },
    run: (s, a) => {
      const e = (s.project[a.collection as keyof Project] as unknown as { id: string }[]).find((x) => x.id === a.id);
      if (!e) throw new Error(`${a.collection}/${a.id} не найден`);
      return e;
    },
  },
  {
    name: "add_wall",
    description: "Добавить стену по оси a→b (мм). thickness — толщина, stage: existing|demolition|rough|finish.",
    shape: { a: Pt, b: Pt, thickness: z.number().positive().default(100), height: z.number().positive().optional(), stage: z.string().default("rough"), material: z.string().optional(), id: z.string().optional() },
    run: (s, a) => {
      const id = a.id ?? nextId(s.project, "walls");
      s.apply([add("walls", { id, a: a.a, b: a.b, thickness: a.thickness, stage: a.stage, ...(a.height ? { height: a.height } : {}), ...(a.material ? { material: a.material } : {}) })], `стена ${id}`);
      return { id };
    },
  },
  {
    name: "add_wall_loop",
    description: "Замкнутый контур стен по точкам (ось), с общей толщиной; создаёт N стен и, если задано name, комнату. Точки — оси стен.",
    shape: { points: z.array(Pt).min(3), thickness: z.number().positive().default(100), stage: z.string().default("rough"), name: z.string().optional() },
    run: (s, a) => {
      const ops: Op[] = [];
      const ids: string[] = [];
      let tmp = s.project;
      const used = new Set(tmp.walls.map((w) => w.id));
      let n = used.size;
      for (let i = 0; i < a.points.length; i++) {
        let id: string;
        do id = `w${++n}`; while (used.has(id));
        used.add(id); ids.push(id);
        ops.push(add("walls", { id, a: a.points[i], b: a.points[(i + 1) % a.points.length], thickness: a.thickness, stage: a.stage }));
      }
      if (a.name) {
        const rid = nextId(s.project, "rooms");
        ops.push(add("rooms", { id: rid, name: a.name, walls: ids, outline: a.points }));
      }
      s.apply(ops, `контур${a.name ? ` «${a.name}»` : ""}`);
      return { walls: ids };
    },
  },
  {
    name: "update_element", description: "Изменить поля элемента (patch). Например move_wall: patch {a:{x,y}, b:{x,y}}; смена толщины/стадии.",
    shape: { collection: Coll, id: z.string(), patch: z.record(z.unknown()) },
    run: (s, a) => { s.apply([{ op: "update", collection: a.collection, id: a.id, patch: a.patch }], `правка ${a.collection}/${a.id}`); return { ok: true }; },
  },
  {
    name: "delete_element", description: "Удалить элемент. Для стены удаляются и её проёмы.",
    shape: { collection: Coll, id: z.string() },
    run: (s, a) => {
      const ops: Op[] = [];
      if (a.collection === "walls") for (const o of s.project.openings) if (o.wall === a.id) ops.push({ op: "remove", collection: "openings", id: o.id });
      ops.push({ op: "remove", collection: a.collection, id: a.id });
      s.apply(ops, `удаление ${a.collection}/${a.id}`);
      return { removed: ops.length };
    },
  },
  {
    name: "add_opening", description: "Проём в стене: door|window|passage. offset — от начала стены (a) до края проёма, мм.",
    shape: { wall: z.string(), kind: z.enum(["door", "window", "passage"]), offset: z.number().min(0), width: z.number().positive(), height: z.number().positive().optional(), sill: z.number().min(0).optional(), hinge: z.enum(["start", "end"]).optional(), stage: z.string().default("rough") },
    run: (s, a) => {
      const w = s.project.walls.find((x) => x.id === a.wall);
      if (!w) throw new Error(`стена ${a.wall} не найдена`);
      if (a.offset + a.width > wallLength(w) + 0.5) throw new Error(`проём выходит за стену (длина ${Math.round(wallLength(w))})`);
      const id = nextId(s.project, "openings");
      s.apply([add("openings", { id, wall: a.wall, kind: a.kind, offset: a.offset, width: a.width, height: a.height ?? (a.kind === "window" ? 1400 : 2100), sill: a.sill ?? (a.kind === "window" ? 900 : 0), stage: a.stage, ...(a.hinge ? { hinge: a.hinge } : {}) })], `проём ${id}`);
      return { id };
    },
  },
  {
    name: "place_device", description: "Электроточка. type: socket|socket2|switch|passthrough|tv|lan|light_ceiling|light_wall|panel|lowv|pe_box. На стене: wall+offset+z; на потолке: x,y (z по умолчанию 2700).",
    shape: { type: z.string(), wall: z.string().optional(), offset: z.number().min(0).optional(), z: z.number().optional(), x: z.number().optional(), y: z.number().optional(), circuit: z.string().optional(), label: z.string().optional(), stage: z.string().default("rough") },
    run: (s, a) => {
      const id = nextId(s.project, "devices");
      const host = a.wall ? { wall: a.wall, offset: a.offset ?? 0, z: a.z ?? 300 } : { pos: { x: a.x, y: a.y, z: a.z ?? 2700 } };
      if (a.wall && !s.project.walls.some((w) => w.id === a.wall)) throw new Error(`стена ${a.wall} не найдена`);
      s.apply([add("devices", { id, type: a.type, host, stage: a.stage, ...(a.circuit ? { circuit: a.circuit } : {}), ...(a.label ? { label: a.label } : {}) })], `устройство ${id}`);
      return { id };
    },
  },
  {
    name: "place_item", description: "Мебель/предмет: центр (x,y), размеры w×d×h, поворот rot (град), z — низ над полом.",
    shape: { name: z.string(), x: z.number(), y: z.number(), w: z.number().positive(), d: z.number().positive(), h: z.number().positive(), rot: z.number().default(0), z: z.number().default(0), color: z.string().optional() },
    run: (s, a) => {
      const id = nextId(s.project, "items");
      s.apply([add("items", { id, name: a.name, pos: { x: a.x, y: a.y }, w: a.w, d: a.d, h: a.h, rot: a.rot, z: a.z, stage: "furniture", ...(a.color ? { color: a.color } : {}) })], `предмет ${a.name}`);
      return { id };
    },
  },
  {
    name: "query_nearby", readOnly: true, description: "Что рядом с точкой (x,y) в радиусе мм: стены (расстояние до оси), устройства, предметы.",
    shape: { x: z.number(), y: z.number(), radius: z.number().positive().default(1000) },
    run: (s, a) => {
      const p = s.project, walls = new Map(p.walls.map((w) => [w.id, w]));
      const near = (q: { x: number; y: number }) => Math.hypot(q.x - a.x, q.y - a.y) <= a.radius;
      const segDist = (w: (typeof p.walls)[number]) => {
        const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((a.x - w.a.x) * dx + (a.y - w.a.y) * dy) / l2));
        return Math.hypot(w.a.x + t * dx - a.x, w.a.y + t * dy - a.y);
      };
      return {
        walls: p.walls.map((w) => ({ id: w.id, dist: Math.round(segDist(w)) })).filter((w) => w.dist <= a.radius).sort((x, y) => x.dist - y.dist),
        devices: p.devices.filter((d) => { const q = devicePos(d, walls); return q && near(q); }).map((d) => d.id),
        items: p.items.filter((i) => near(i.pos)).map((i) => i.id),
      };
    },
  },
  {
    name: "render", readOnly: true, description: "2D-план проекта в SVG для вида (view: existing|demolition|rough|electric|finish|furniture). grid=true — сетка 1 м.",
    shape: { view: z.string().default("electric"), grid: z.boolean().default(false) },
    run: (s, a) => ({ svg: renderPlanSvg(s.project, a.view, { grid: a.grid }) }),
  },
  {
    name: "route_circuits", description: "Проложить кабели по цепям (потолок + вертикальные спуски): для указанной цепи или для всех. Старые кабели этих цепей заменяются.",
    shape: { circuit: z.string().optional() },
    run: (s, a) => {
      const ids = a.circuit ? [a.circuit] : s.project.circuits.map((c) => c.id);
      const ops: Op[] = s.project.cables.filter((k) => ids.includes(k.circuit)).map((k) => ({ op: "remove", collection: "cables", id: k.id }));
      const tmp = { ...s.project, cables: s.project.cables.filter((k) => !ids.includes(k.circuit)) };
      let n = 0;
      for (const id of ids) for (const k of routeCircuit(tmp, id)) { const cid = `k${++n}_${id}`; const c = { ...k, id: cid }; tmp.cables.push(c); ops.push({ op: "add", collection: "cables", element: c as never }); }
      s.apply(ops, `кабели: ${n}`);
      return { cables: n, totals: cableTotals(s.project) };
    },
  },
  {
    name: "route_pipes", description: "Проложить трубы (ХВС, ГВС, канализация, отопление) от стояка riser к приборам: sink, kitchen_sink, toilet, bath, shower, washer, dishwasher, radiator. Прибор ставится place_device (type, wall, offset). Старые трубы заменяются.",
    shape: {},
    run: (s) => {
      const pipes = routePipes(s.project);
      const ops: Op[] = [...s.project.pipes.map((x) => ({ op: "remove" as const, collection: "pipes" as const, id: x.id })), ...pipes.map((x) => ({ op: "add" as const, collection: "pipes" as const, element: x as never }))];
      s.apply(ops, `трубы: ${pipes.length}`);
      return { pipes: pipes.length, totals: pipeTotals(s.project) };
    },
  },
  { name: "cable_totals", readOnly: true, description: "Сколько метров кабеля по маркам (с запасами).", shape: {}, run: (s) => cableTotals(s.project) },
  {
    name: "bill_of_materials", readOnly: true, description: "Ведомость объёмов: пол, плинтус, стены (обои/краска), плитка, проёмы, электроточки, кабель. csv=true — вернуть CSV.",
    shape: { csv: z.boolean().default(false) },
    run: (s, a) => { const b = billOfMaterials(s.project); return a.csv ? { csv: billToCsv(b) } : { lines: b }; },
  },
  { name: "check_norms", readOnly: true, description: "Проверка проекта по нормам: автоматы и кабели, число розеток по периметру, влажные зоны, высоты, диаметры канализации. Возвращает список замечаний (error/warn/info).", shape: {}, run: (s) => ({ findings: checkProject(s.project) }) },
  { name: "panel_calc", readOnly: true, description: "Расчёт щита: ток и автомат по цепям, кабель, УЗО/диф, фазы, ввод с коэффициентом спроса. svg=true — однолинейная схема, csv=true — кабельный журнал.", shape: { svg: z.boolean().default(false), front: z.boolean().default(false), csv: z.boolean().default(false) }, run: (s, a) => { const c = panelCalc(s.project); return { calc: c, layout: panelLayout(c).enclosure, ...(a.front ? { frontSvg: panelFrontSvg(c) } : {}), ...(a.svg ? { svg: panelSvg(c) } : {}), ...(a.csv ? { csv: cableJournalCsv(s.project, c) } : {}) }; } },
  { name: "tile_layout", readOnly: true, description: "Раскладка плитки в комнате: размер плитки, шов, старт от центра/угла/двери; возвращает число целых и подрезанных плиток, с запасом, а svg=true — чертёж.", shape: { room: z.string(), w: z.number().default(600), h: z.number().default(600), joint: z.number().default(2), start: z.enum(["center", "corner", "door"]).default("center"), angle: z.union([z.literal(0), z.literal(45)]).default(0), svg: z.boolean().default(false) }, run: (s, a) => { const t = tileLayout(s.project, a.room, { w: a.w, h: a.h, joint: a.joint, start: a.start, angle: a.angle }); const { cells: _c, outline: _o, ...rest } = t; return { ...rest, ...(a.svg ? { svg: tileLayoutSvg(s.project, t) } : {}) }; } },
  { name: "tile_walls", readOnly: true, description: "Раскладка плитки по стенам комнаты: лист на каждую стену (вид изнутри), плитка, подрезка с размерами, проёмы, розетки и выключатели с координатами. Размер плитки по умолчанию берётся из комнаты (wallTile). start: center|corner (по горизонтали), vstart: floor|top (по вертикали), bond — смещение рядов (0, 0.5, 0.333), height — высота облицовки, мм. Печатные листы: /api/tile-walls/<комната>.html", shape: { room: z.string(), w: z.number().optional(), h: z.number().optional(), joint: z.number().optional(), height: z.number().optional(), start: z.enum(["center", "corner"]).optional(), vstart: z.enum(["floor", "top"]).optional(), bond: z.number().optional() }, run: (s, a) => { const { room, ...o } = a; return { walls: wallTileLayouts(s.project, room, o).map((w) => ({ wall: w.index, length: w.length, height: w.height, full: w.full, cut: w.cut, total: w.total, withReserve: w.withReserve, edgeLeft: w.edgeLeft, edgeRight: w.edgeRight, edgeTop: w.edgeTop, cutSizes: w.cutSizes, openings: w.openings.map((x) => x.label), marks: w.marks.length })) }; } },
  { name: "audit_plan", readOnly: true, description: "Аудит («прожарка») планировки по базе знаний: проходы и зазоры у приборов, зона открывания дверей, кухонный треугольник, санузел, спальня, площади, окна, электрика, несущие стены. Возвращает замечания с комнатой, источником и способом исправить, число пройденных проверок и ручной чек-лист. room — фильтр по названию комнаты.", shape: { room: z.string().optional(), severity: z.enum(["error", "warn", "info"]).optional() }, run: (s, a) => { const r = audit(s.project); const fs = r.findings.filter((x) => (!a.room || (x.room ?? "").toLowerCase().includes(a.room.toLowerCase())) && (!a.severity || x.severity === a.severity)); return { counts: r.counts, passed: r.passed, findings: fs, manualChecklist: r.manual.map((m) => ({ id: m.id, topic: m.topic, title: m.title, requirement: m.requirement, source: m.source })) }; } },
  {
    name: "solve_room_layout",
    description: "Автоматически подобрать расстановку мебели в комнате (кровать, шкаф, стол со стулом, диван, тумбы): решатель прижимает мебель к стенам, держит проходы и зоны перед шкафами и у кровати, не закрывает окна и радиаторы, не ставит в зону открывания дверей, ориентирует диван на ТВ, стол — к окну. Фикстуры (сантехника, кухонные модули) не двигает. apply=false — только предложение (штраф до/после, список перестановок), apply=true — применить. starts — число случайных стартов (по умолчанию 8).",
    shape: { room: z.string(), apply: z.boolean().default(false), starts: z.number().int().min(1).max(30).default(8), movable: z.array(z.string()).optional() },
    run: (s, a) => {
      const r = solveRoom(s.project, { room: a.room, starts: a.starts, ...(a.movable ? { movable: a.movable } : {}) });
      if (a.apply && r.moves.length) { const ids = new Set(r.project.items.map((i) => i.id)); const ops: Op[] = r.project.items.filter((i, k) => ids.has(i.id) && JSON.stringify(i) !== JSON.stringify(s.project.items[k])).map((i) => ({ op: "update" as const, collection: "items" as const, id: i.id, patch: { pos: i.pos, rot: i.rot, ...(i.faceTo ? { faceTo: i.faceTo } : {}) } })); s.apply(ops, `автоматическая расстановка ${a.room}`); }
      return { costBefore: Math.round(r.before), costAfter: Math.round(r.after), moves: r.moves, remainingIssues: r.detailAfter, applied: a.apply && r.moves.length > 0 };
    },
  },
  {
    name: "optimize_doors",
    description: "Подобрать для распашных дверей сторону петель и комнату открывания: полотно не бьёт по мебели и приборам, не закрывает выключатели и розетки, не задевает соседние двери, прижимается к стене. apply=false — только список изменений.",
    shape: { apply: z.boolean().default(false), doors: z.array(z.string()).optional() },
    run: (s, a) => {
      const r = optimizeDoors(s.project, a.doors);
      if (a.apply && r.changes.length) s.apply(r.changes.map((c) => ({ op: "update" as const, collection: "openings" as const, id: c.id, patch: { hinge: c.after.hinge, room: c.after.room } })), "оптимизация открывания дверей");
      return { changes: r.changes, applied: a.apply && r.changes.length > 0 };
    },
  },
  {
    name: "optimize_kitchen_run",
    description: "Переставить модули кухонной линии вдоль стены в лучшем порядке (плита — рабочая зона — мойка — посудомойка — колонна — холодильник и т.п.): у плиты и мойки есть столешница, у холодильника место выложить продукты, мойка между плитой и холодильником. Верхние шкафы, вытяжки и привязанные к стене устройства переезжают вместе. После — route_pipes и route_circuits. apply=false — только предложение.",
    shape: { room: z.string(), apply: z.boolean().default(false) },
    run: (s, a) => {
      const r = optimizeKitchenRun(s.project, a.room);
      if (a.apply && (r.moves.length || r.devicesMoved.length)) {
        const ops: Op[] = [];
        r.project.items.forEach((i, k) => { if (JSON.stringify(i) !== JSON.stringify(s.project.items[k])) ops.push({ op: "update", collection: "items", id: i.id, patch: { pos: i.pos, w: i.w, d: i.d } }); });
        r.project.devices.forEach((d, k) => { if (JSON.stringify(d) !== JSON.stringify(s.project.devices[k])) ops.push({ op: "update", collection: "devices", id: d.id, patch: { host: d.host } }); });
        s.apply(ops, `кухонная линия ${a.room}`);
      }
      return { order: r.order, scoreBefore: Math.round(r.before), scoreAfter: Math.round(r.after), moves: r.moves, devicesMoved: r.devicesMoved, notes: r.notes, applied: a.apply };
    },
  },
  { name: "list_knowledge", readOnly: true, description: "База знаний аудита: все правила (id, тема, требование, почему, как исправить, источник, автоматическая ли проверка).", shape: { topic: z.string().optional() }, run: (_s, a) => ({ rules: KB.filter((r) => !a.topic || r.topic.toLowerCase().includes(a.topic.toLowerCase())) }) },
  { name: "drawing_package", readOnly: true, description: "Печатный комплект чертежей для специалиста (HTML-листы с планами, ведомостями, схемой щита, раскладкой плитки). role: electrician | plumber | tiler | doors | all.", shape: { role: z.enum(["electrician", "plumber", "tiler", "doors", "all"]) }, run: (s, a) => ({ html: drawingPackageHtml(s.project, a.role) }) },
  { name: "export_dxf", readOnly: true, description: "Экспорт плана в DXF (слои WALLS, DOORS, WINDOWS, ELECTRIC, PLUMBING, HEATING, CABLES, PIPE_*).", shape: {}, run: (s) => ({ dxf: toDxf(s.project) }) },
  { name: "plan_lighting", description: "Расчёт освещения по комнатам (лк по нормам, число светильников, точки сетки). apply=true — расставить потолочные светильники там, где их нет (цепь circuit).", shape: { apply: z.boolean().default(false), circuit: z.string().default("Л1"), lumens: z.number().default(500) }, run: (s, a) => { const rooms = s.project.rooms.filter((r) => r.outline).map((r) => { const { points, ...x } = planLighting(s.project, r.id, a.lumens); return { ...x, points: points.length }; }); if (a.apply) { const d = lightingDevices(s.project, a.circuit, 2700, a.lumens); s.apply(d.map((e) => ({ op: "add" as const, collection: "devices" as const, element: e as never })), `свет: ${d.length}`); return { placed: d.length, rooms }; } return { rooms }; } },
  { name: "list_projects", readOnly: true, description: "Список проектов в папке проектов (текущий помечен).", shape: {}, run: (_s, _a, m) => ({ projects: need(m).list().map(({ file: _f, ...x }) => x) }) },
  { name: "new_project", description: "Создать и открыть новый проект. template: empty | demo (демо-квартира) | copy (копия текущего). Текущий перед этим сохраняется.", shape: { name: z.string(), template: z.enum(["empty", "demo", "copy"]).default("empty") }, run: (_s, a, m) => ({ opened: need(m).create(a.name, a.template) }) },
  { name: "open_project", description: "Открыть проект по имени из list_projects (текущий сохраняется автоматически).", shape: { name: z.string() }, run: (_s, a, m) => { need(m).open(a.name); return { opened: a.name }; } },
  { name: "save_project_as", description: "Сохранить текущий проект под новым именем и продолжить работу в копии. Обычное сохранение — автоматическое после каждой правки.", shape: { name: z.string() }, run: (_s, a, m) => ({ saved: need(m).saveAs(a.name) }) },
  { name: "list_presets", readOnly: true, description: "Пресеты мебели: встроенные и свои (категория, размеры, вид 3D-модели).", shape: {}, run: (_s, _a, m) => need(m).presets() },
  { name: "add_preset", description: "Добавить (или обновить по id) свой пресет мебели в библиотеку: name, category, kind (bed, sofa, table, desk, wardrobe, kitchen_base, wall_cabinet, fridge, tv, …), размеры w,d,h мм, z — низ над полом, color.", shape: { id: z.string().optional(), name: z.string(), category: z.string().default("Своё"), kind: z.string().optional(), w: z.number().positive(), d: z.number().positive(), h: z.number().positive(), z: z.number().default(0), color: z.string().default("#cccccc") }, run: (_s, a, m) => ({ preset: need(m).savePreset(a) }) },
  { name: "delete_preset", description: "Удалить свой пресет по id.", shape: { id: z.string() }, run: (_s, a, m) => { need(m).deletePreset(a.id); return { deleted: a.id }; } },
  { name: "place_preset", description: "Поставить предмет по пресету (id или имя) в точку (x,y), rot — поворот в градусах.", shape: { preset: z.string(), x: z.number(), y: z.number(), rot: z.number().default(0) }, run: (s, a, m) => { const all = need(m).presets(); const pr = [...all.user, ...all.builtin].find((x) => x.id === a.preset || x.name === a.preset); if (!pr) throw new Error(`Пресет «${a.preset}» не найден (см. list_presets)`); const id = nextId(s.project, "items"); s.apply([add("items", { id, name: pr.name, pos: { x: a.x, y: a.y }, w: pr.w, d: pr.d, h: pr.h, z: pr.z, rot: a.rot, color: pr.color, ...(pr.model ? { kind: `glb:${pr.model}` } : pr.kind ? { kind: pr.kind } : {}), stage: "furniture" })], `предмет ${pr.name}`); return { id }; } },
  { name: "estimate", readOnly: true, description: "Смета: объёмы из модели × прайс (материалы и работы) + ручные позиции + непредвиденные. wall: paint | wallpaper (чем отделываются стены). lines=true — вернуть все строки, иначе только итоги и разделы.", shape: { wall: z.enum(["paint", "wallpaper"]).default("paint"), contingencyPct: z.number().default(10), lines: z.boolean().default(false) }, run: (s, a, m) => { const e = estimate(s.project, need(m).prices(), { wall: a.wall, contingencyPct: a.contingencyPct }); return { materials: e.materials, works: e.works, contingency: e.contingency, total: e.total, bySection: e.bySection, unpriced: e.unpriced.map((b) => b.item), ...(a.lines ? { lines: e.lines } : {}) }; } },
  { name: "list_prices", readOnly: true, description: "Прайс сметы: id, тип (материал/работа), название, единица, цена, шаблон соответствия ведомости.", shape: {}, run: (_s, _a, m) => ({ prices: need(m).prices() }) },
  { name: "set_price", description: "Изменить цену позиции прайса (id из list_prices); сохраняется в библиотеке для всех проектов.", shape: { id: z.string(), price: z.number().min(0) }, run: (_s, a, m) => { need(m).setPrice(a.id, a.price); return { ok: true }; } },
  { name: "add_estimate_item", description: "Добавить ручную позицию в смету проекта (то, чего нет в модели: вывоз мусора, доставка, дизайн…). type: work | material.", shape: { name: z.string(), qty: z.number().min(0), unit: z.string().default("шт."), price: z.number().min(0), type: z.enum(["work", "material"]).default("work"), section: z.string().default("Прочее") }, run: (s, a) => { const id = nextId(s.project, "extras"); s.apply([add("extras", { id, ...a })], `смета: ${a.name}`); return { id }; } },
  { name: "undo", description: "Отменить последнюю правку.", shape: {}, run: (s) => ({ undone: s.undo() }) },
  { name: "redo", description: "Повторить отменённую правку.", shape: {}, run: (s) => ({ redone: s.redo() }) },
  { name: "history", readOnly: true, description: "Журнал правок.", shape: {}, run: (s) => ({ history: s.history() }) },
];
