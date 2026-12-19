/** Конвертер нашего проекта во входные файлы плагина floorplan-to-3d-house (layout.json v3, project.json, site.json).
 *  Запуск: npx tsx scripts/export-floorplan.ts <project.json> <каталог>. Единицы: метры, x на восток, z на юг (= наш y). */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Project, inferKind } from "../packages/core/src/index.js";

const m = (v: number) => Math.round(v) / 1000;
const NAMES: Record<string, string> = { bed: "bed", sofa: "sofa", armchair: "chair", chair: "chair", office_chair: "chair", stool: "stool", desk: "desk", table_round: "table", table: "table", side_table: "table", wardrobe: "wardrobe", tv_stand: "table", bookshelf: "wardrobe", kitchen_base: "kitchen worktop", kitchen_sink: "kitchen worktop", kitchen_hob: "kitchen worktop", fridge: "wardrobe", bath: "bath", toilet: "toilet", toilet_wall: "toilet", sink: "vanity", sink_wall: "vanity", sink_pedestal: "vanity", sink_counter: "vanity", shower: "shower", washer: "wardrobe", dishwasher: "kitchen worktop", oven: "kitchen worktop" };

export function toFloorplan(p: Project) {
  const walls = p.walls.filter((w) => w.stage !== "demolition");
  const dir = (w: { a: { x: number; y: number }; b: { x: number; y: number } }) => (Math.abs(w.b.y - w.a.y) < 1 ? "x" : "z");
  const xs = p.rooms.flatMap((r) => r.outline ?? []).map((q) => q.x), ys = p.rooms.flatMap((r) => r.outline ?? []).map((q) => q.y);
  const rect = [m(Math.min(...xs)), m(Math.min(...ys)), m(Math.max(...xs)), m(Math.max(...ys))];
  const wm = new Map(walls.map((w) => [w.id, w]));
  const cen = (r: { outline?: { x: number; y: number }[] }) => ({ x: r.outline!.reduce((s, q) => s + q.x, 0) / r.outline!.length, y: r.outline!.reduce((s, q) => s + q.y, 0) / r.outline!.length });
  const L = (w: (typeof walls)[number]) => dir(w) === "x" ? (w.b.x >= w.a.x ? 1 : -1) : (w.b.y >= w.a.y ? 1 : -1);
  const wallOut = walls.map((w) => ({
    a: [m(w.a.x), m(w.a.y)], b: [m(w.b.x), m(w.b.y)], t: m(w.thickness), y0: 0, h: m(w.height), mat: "render_in", tag: w.id,
    // дубли (дверь и проём или два окна в одном месте) плагин не переваривает: оставляем дверь/окно, проём и повтор отбрасываем
    ops: p.openings.filter((o) => o.wall === w.id).filter((o, _i, all) => !all.some((q) => q !== o && q.offset === o.offset && q.width === o.width && (q.kind === o.kind ? q.id < o.id : o.kind === "passage"))).map((o) => {
      const sgn = L(w), horiz = dir(w) === "x";
      const startLetter = horiz ? (sgn > 0 ? "w" : "e") : (sgn > 0 ? "n" : "s"), endLetter = horiz ? (sgn > 0 ? "e" : "w") : (sgn > 0 ? "s" : "n");
      const op: Record<string, unknown> = { o: m(o.offset), w: m(o.width), kind: o.kind === "window" ? "window" : o.kind === "passage" ? "open" : "door", sill: m(o.sill), head: m(o.sill + o.height) };
      if (o.kind === "door") {
        op.hinge = o.hinge === "start" ? startLetter : endLetter;
        const room = p.rooms.find((r) => r.id === o.room && r.outline), mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
        if (room) { const c = cen(room); op.side = horiz ? (c.y < mid.y ? "n" : "s") : (c.x < mid.x ? "w" : "e"); }
        else op.side = horiz ? "s" : "e";
      }
      return op;
    }),
  }));
  const rooms = p.rooms.filter((r) => r.outline).map((r) => ({ name: r.name, poly: r.outline!.map((q) => [m(q.x), m(q.y)]), level: 0 }));
  const floors = p.rooms.filter((r) => r.outline).map((r) => ({ poly: r.outline!.map((q) => [m(q.x), m(q.y)]), y: 0, mat: /санузел|ванн|туалет/i.test(r.name) ? "porcelain" : "oak", name: r.name }));
  const furniture = p.items.map((it) => ({ it, kind: inferKind(it.name, it.z, it.h) })).filter((x) => NAMES[x.kind] && x.it.z < 500).map(({ it, kind }) => {
    const rot90 = Math.abs(Math.round(((it.rot ?? 0) % 180) / 90)) % 2 === 1, w = rot90 ? it.d : it.w, d = rot90 ? it.w : it.d;
    return { b: [m(it.pos.x - w / 2), m(it.pos.y - d / 2), m(it.pos.x + w / 2), m(it.pos.y + d / 2)], y0: m(it.z), h: m(it.h), mat: "wood", name: NAMES[kind]! };
  });
  const pad = 6, plot = [[rect[0]! - pad, rect[1]! - pad], [rect[2]! + pad, rect[1]! - pad], [rect[2]! + pad, rect[3]! + pad], [rect[0]! - pad, rect[3]! + pad]];
  const area = Math.round(rooms.reduce((s, r) => s + Math.abs(r.poly.reduce((a, q, i, arr) => { const n = arr[(i + 1) % arr.length]!; return a + (q[0]! * n[1]! - n[0]! * q[1]!); }, 0)) / 2, 0) * 100) / 100;
  const layout = {
    plot, ceded: [], grading: { upper: -0.3, lower: -0.3, t1: -0.3, t2: -0.3, x_w1: 1e4, x_w2: 1e4 + 1, x_w3: 1e4 + 2, upper_slope_from_z: 1e4, upper_slope: 0 }, retaining: [], garden_steps: [], zones: { drive: [], stone: [], gravel: [], beds: [] }, trees: [], gate: { z0: 0, z1: 0.01 }, ped_gate: { z0: 0, z1: 0.01 },
    meta: { mode: "redesign", pitch: 0, area_total: area, area_habitacao: area, plot_area: Math.round((rect[2]! - rect[0]! + 2 * pad) * (rect[3]! - rect[1]! + 2 * pad)), setback_min: 0, cut_x: rect[0]! - pad, wall_t: { ext: Math.max(...walls.map((w) => m(w.thickness))), int: [...new Set(walls.map((w) => m(w.thickness)))].sort() }, title: p.name },
    blocks: { flat: { name: p.name, rect, level: 0, area } }, walls: wallOut, columns: [], roofs: [{ rect, eave: m(p.levels[0]?.height ?? 2700), name: "flat" }], floors, stairs: [], rooms, paths: [], porches: [], ext_stairs: [], furniture, slats: [], room_lights: [],
  };
  // камеры «изнутри»: плагин рассчитан на дом на участке, поэтому виды и точку старта обхода задаём сами
  const cx = (rect[0]! + rect[2]!) / 2, cz = (rect[1]! + rect[3]!) / 2, hall = p.rooms.find((r) => /прихож/i.test(r.name) && r.outline), hc = hall ? { x: m(cen(hall).x), y: m(cen(hall).y) } : { x: cx, y: cz };
  const living = p.rooms.find((r) => /кухня|гостин/i.test(r.name) && r.outline), lc = living ? { x: m(cen(living).x), y: m(cen(living).y) } : { x: cx, y: cz };
  const views = { aerial: { pos: [cx - 7, 13, rect[3]! + 6], tgt: [cx, 0, cz] }, interior: { pos: [cx, 17, rect[3]! + 2], tgt: [cx, 0, cz] }, top: { pos: [cx, 30, cz + 0.01], tgt: [cx, 0, cz] }, street: { pos: [lc.x + 1.5, 1.6, lc.y + 2.2], tgt: [lc.x - 2, 1.0, lc.y - 1.5] }, garden: { pos: [hc.x, 1.6, hc.y + 2.5], tgt: [hc.x, 1.1, hc.y - 3] } };
  const project = { views, walk_spawn: [hc.x, hc.y], name: p.name, subtitle: "Квартира из remont-planner-ai", eyebrow: "Экспорт", lang: "en", location: { lat: 55.75, lon: null, address: null }, show_address_on_page: false, north_deg: 0, plan_scale: 100, area_limit: null, setback_min: 0, mode: "redesign" };
  const site = { meta: { scale: "1:100", ffl: 0, origin_pt: [0, 0], note: "Экспорт из remont-planner-ai; участка нет." }, ground: { x0: rect[0]! - 10, x1: rect[2]! + 10, z0: rect[1]! - 10, z1: rect[3]! + 10 }, walls: [], roof: [], boundary: plot, spots: [], trees: [], openings: [] };
  void wm;
  return { layout, project, site };
}

if (process.argv[1]?.endsWith("export-floorplan.ts")) {
  const [src, out] = process.argv.slice(2); if (!src || !out) throw new Error("usage: export-floorplan.ts <project.json> <dir>");
  const r = toFloorplan(Project.parse(JSON.parse(readFileSync(src, "utf-8"))));
  mkdirSync(join(out, "site3d"), { recursive: true });
  writeFileSync(join(out, "site3d", "layout.json"), JSON.stringify(r.layout, null, 1)); writeFileSync(join(out, "site3d", "site.json"), JSON.stringify(r.site, null, 1)); writeFileSync(join(out, "project.json"), JSON.stringify(r.project, null, 1));
  console.log(`стен ${r.layout.walls.length}, комнат ${r.layout.rooms.length}, мебели ${r.layout.furniture.length} → ${out}`);
}
