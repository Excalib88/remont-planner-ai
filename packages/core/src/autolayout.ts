import type { Item, Opening, Project, Pt, Pt3, Room } from "./schema.js";
import { devicePos3 } from "./solid3d.js";
import { layout, overlaps, polyGap, type Poly } from "./knowledge.js";
import { inferKind } from "./devices.js";
import { distanceField, largestSquare, makeGrid, pointInPoly, reach, cellOf } from "./freespace.js";
import { doorLanding, doorOpensInto, doorZone, roomsAround } from "./doorgeom.js";
import { pointIssues, wallPoints } from "./devicecheck.js";

/* ============================================================
   1. ОПТИМИЗАТОР ДВЕРЕЙ: петли (start/end) и комната, в которую открывается полотно
   ============================================================ */

const IGN = new Set(["mirror", "wall_cabinet", "hood", "hood_slider", "tv", "ladder", "swing", "curtain", "radiator"]);
const floored = (it: Item) => (it.z ?? 0) < 500;
const wetName = (r: Room) => /ванн|санузел|туалет|wc/i.test(r.name);

export interface DoorChoice { hinge: "start" | "end"; room: string }
export interface DoorChange { id: string; before: DoorChoice; after: DoorChoice; costBefore: number; costAfter: number; why: string[] }

/** Штраф за вариант открывания двери (чем меньше, тем лучше): удары о мебель и приборы, закрытые полотном выключатели и розетки, столкновение с другими дверями, дверь в тесный санузел внутрь, петли далеко от угла. */
export function doorCost(p: Project, o: Opening, why?: string[]): number {
  const sw = doorOpensInto(p, o); if (!sw) return 0;
  const room = sw.room; let cost = 0; const note = (c: number, m: string) => { cost += c; why?.push(m); };
  const { polys } = layout(p, p.items.filter((i) => i.stage !== "demolition"));
  for (const q of polys) {
    if (!floored(q.item) || IGN.has(q.kind) || !room.outline || !pointInPoly(q.item.pos, room.outline)) continue;
    if (overlaps(sw.poly, q.pts)) note(1000, `полотно бьёт «${q.item.name || q.kind}»`);
  }
  for (const other of p.openings) if (other.id !== o.id && other.kind === "door" && other.room === room.id) { const s2 = doorOpensInto(p, other); if (s2 && overlaps(sw.poly, s2.poly)) note(800, `полотно задевает дверь ${other.id}`); }
  const bad = new Set(["behind-door", "door-side", "switch-far"]);
  for (const pt of wallPoints(p)) if (pt.room?.id === room.id || !pt.room) for (const is of pointIssues(p, pt)) if (bad.has(is.kind) && is.message.includes(o.id)) note(600, `${pt.dev.id}: ${is.message}`);
  // расстояние от петли до ближайшего угла стены: полотно должно «прижиматься» к стене
  const w = p.walls.find((x) => x.id === o.wall)!, L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), hs = (o.hinge ?? "start") === "start", off = hs ? o.offset : o.offset + o.width, corner = Math.min(off, L - off);
  cost += Math.min(corner, 1500) / 30;
  if (wetName(room) && room.outline) { const xs = room.outline.map((q) => q.x), ys = room.outline.map((q) => q.y), area = ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / 1e6; if (area < 5) note(150, "дверь открывается внутрь тесного санузла"); }
  return Math.round(cost);
}

/** Подбирает для каждой распашной двери сторону петель и комнату открывания с наименьшим штрафом. Дверь-«проём» и раздвижные не трогает. */
export function optimizeDoors(p: Project, only?: string[]): { project: Project; changes: DoorChange[] } {
  let cur: Project = { ...p, openings: p.openings.map((o) => ({ ...o })) };
  const changes: DoorChange[] = [], first = new Map<string, { choice: DoorChoice; cost: number }>();
  for (let pass = 0; pass < 2; pass++) for (const o of cur.openings.filter((x) => x.kind === "door" && x.style !== "sliding" && (!only || only.includes(x.id)))) {
    const rooms = roomsAround(cur, o); if (!rooms.length) continue;
    const curChoice: DoorChoice = { hinge: o.hinge ?? "start", room: o.room ?? rooms[0]!.id };
    const evalChoice = (c: DoorChoice, why?: string[]) => { const test = { ...cur, openings: cur.openings.map((x) => (x.id === o.id ? { ...x, hinge: c.hinge, room: c.room } : x)) }; return doorCost(test, test.openings.find((x) => x.id === o.id)!, why); };
    const baseCost = evalChoice(curChoice); if (!first.has(o.id)) first.set(o.id, { choice: curChoice, cost: baseCost });
    let best = curChoice, bestCost = baseCost;
    for (const r of rooms) for (const h of ["start", "end"] as const) { const c = { hinge: h, room: r.id }, cost = evalChoice(c); if (cost < bestCost - 40) { best = c; bestCost = cost; } }
    if (best !== curChoice) cur = { ...cur, openings: cur.openings.map((x) => (x.id === o.id ? { ...x, hinge: best.hinge, room: best.room } : x)) };
  }
  for (const [id, f] of first) { const o = cur.openings.find((x) => x.id === id)!, after: DoorChoice = { hinge: o.hinge ?? "start", room: o.room ?? f.choice.room }; if (after.hinge !== f.choice.hinge || after.room !== f.choice.room) { const why: string[] = []; const test0 = { ...p, openings: p.openings.map((x) => (x.id === id ? { ...x, hinge: f.choice.hinge, room: f.choice.room } : x)) }; doorCost(test0, test0.openings.find((x) => x.id === id)!, why); changes.push({ id, before: f.choice, after, costBefore: f.cost, costAfter: doorCost(cur, o), why }); } }
  return { project: cur, changes };
}

/* ============================================================
   2. РЕШАТЕЛЬ РАССТАНОВКИ МЕБЕЛИ В КОМНАТЕ
   ============================================================ */

const rad = (d: number) => (d * Math.PI) / 180;
const FIXED_KINDS = new Set(["toilet", "toilet_wall", "bath", "shower", "sink", "sink_pedestal", "sink_wall", "sink_vessel", "sink_counter", "washer", "dishwasher", "kitchen_sink", "kitchen_hob", "kitchen_base", "fridge", "oven", "microwave", "curtain", "radiator", "shaft", "swing", "ladder", "wall_cabinet", "hood", "hood_slider", "mirror"]);
const ANCHOR_KINDS = new Set(["bed", "wardrobe", "desk", "table", "table_round", "sofa", "armchair", "bookshelf", "nightstand", "side_table", "tv_stand", "box"]);
const small = (kind: string, it: Item) => ["chair", "stool", "armchair", "pouf", "office_chair"].includes(kind) || !it.name || /стул|табурет/i.test(it.name);

interface Member { it: Item; kind: string }
export interface Group { id: string; anchor: Item; kind: string; members: Member[]; front: Pt }
const rectPts = (pos: Pt, w: number, d: number, rotDeg: number): Pt[] => { const t = rad(rotDeg), ax = { x: Math.cos(t), y: Math.sin(t) }, ay = { x: -Math.sin(t), y: Math.cos(t) }; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: pos.x + ax.x * sx! * w / 2 + ay.x * sy! * d / 2, y: pos.y + ax.y * sx! * w / 2 + ay.y * sy! * d / 2 })); };

/** Разбивает предметы комнаты на «жёсткие группы»: якорь (кровать, стол, шкаф, диван…) и его спутники (стул, тумбочки у кровати, монитор и системный блок на столе, ТВ на тумбе). Группа двигается и поворачивается целиком. */
export function buildGroups(p: Project, roomId: string, movable?: string[]): { groups: Group[]; fixed: Item[] } {
  const room = p.rooms.find((r) => r.id === roomId); if (!room?.outline) throw new Error(`комната ${roomId} не найдена`);
  const items = p.items.filter((i) => i.stage !== "demolition" && pointInPoly(i.pos, room.outline!)), { polys } = layout(p, items), pm = new Map(polys.map((q) => [q.item.id, q]));
  const isAnchor = (q: Poly) => (movable ? movable.includes(q.item.id) : ANCHOR_KINDS.has(q.kind) && !small(q.kind, q.item) && floored(q.item) && !FIXED_KINDS.has(q.kind));
  const anchors = polys.filter(isAnchor).filter((q) => !(q.kind === "nightstand" || q.kind === "side_table") || movable?.includes(q.item.id) ? true : false);
  const bedroom = /спальн|детск|кабинет/i.test(room.name) && !/ванн|санузел|гостин|кухн/i.test(room.name);
  // «Стол» в спальне или кабинете — письменный (не обеденный)
  const asDesk = (q: Poly) => bedroom && q.kind === "table" && q.item.h <= 800 && Math.max(q.item.w, q.item.d) <= 1800;
  const groups: Group[] = anchors.map((q) => ({ id: q.item.id, anchor: q.item, kind: asDesk(q) ? "desk" : q.kind, members: [{ it: q.item, kind: asDesk(q) ? "desk" : q.kind }], front: q.f }));
  const taken = new Set(anchors.map((q) => q.item.id)), attach = (q: Poly, g: Group) => { g.members.push({ it: q.item, kind: q.kind }); taken.add(q.item.id); };
  for (const q of polys) {
    if (taken.has(q.item.id) || (FIXED_KINDS.has(q.kind) && q.kind !== "mirror")) continue;
    let best: Group | undefined, bd = 1e9;
    for (const g of groups) {
      const a = pm.get(g.anchor.id)!, z0 = q.item.z ?? 0, inside = pointInPoly(q.item.pos, a.pts) || Math.hypot(q.item.pos.x - a.item.pos.x, q.item.pos.y - a.item.pos.y) < Math.min(a.w, a.d) / 2;
      const gap = polyGap(q.pts, a.pts); let ok = false;
      if ((z0 >= 100 || q.item.h < a.item.h) && inside) ok = true; // на столе / под столом / ТВ на тумбе
      else if (["table", "table_round", "desk"].includes(g.kind) && small(q.kind, q.item) && gap <= 700) ok = true; // стул у стола
      else if (g.kind === "bed" && ["nightstand", "side_table"].includes(q.kind) && gap <= 350 && (q.item.pos.x - a.item.pos.x) * a.f.x + (q.item.pos.y - a.item.pos.y) * a.f.y <= a.d / 4) ok = true; // тумбочка у кровати: у изголовья или сбоку, не в ногах
      else if (g.kind === "tv_stand" && q.kind === "tv") ok = true;
      if (ok && gap < bd) { bd = gap; best = g; }
    }
    if (best) attach(q, best);
  }
  const fixed = items.filter((i) => !taken.has(i.id));
  void inferKind;
  return { groups, fixed };
}

interface Pose { pos: Pt; theta: number }
interface Ctx {
  p: Project; room: Room; groups: Group[]; fixed: Item[]; kinds: Map<string, string>;
  swings: Pt[][]; landings: Pt[]; zones: Pt[][]; points: Pt3[]; windows: { a: Pt; b: Pt; sill: number; h: number }[]; tvs: Pt[]; kids: boolean;
  origin: Map<string, Pose>; step: number;
}

const rot90 = (v: Pt, th: number): Pt => { const c = Math.round(Math.cos(rad(th))), s = Math.round(Math.sin(rad(th))); return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }; };
/** Предметы группы в позе (pos якоря, поворот theta относительно исходного положения). */
function placed(g: Group, origin: Pose, pose: Pose): Item[] {
  return g.members.map((m) => {
    const rel = { x: m.it.pos.x - origin.pos.x, y: m.it.pos.y - origin.pos.y }, r = rot90(rel, pose.theta), out: Item = { ...m.it, pos: { x: pose.pos.x + r.x, y: pose.pos.y + r.y }, rot: ((m.it.rot ?? 0) + pose.theta + 360) % 360 };
    if (m.it.faceTo) { const fr = rot90({ x: m.it.faceTo.x - origin.pos.x, y: m.it.faceTo.y - origin.pos.y }, pose.theta); out.faceTo = { x: pose.pos.x + fr.x, y: pose.pos.y + fr.y }; }
    return out;
  });
}
const frontOf = (g: Group, th: number) => rot90(g.front, th);

const segDist = (p: Pt, a: Pt, b: Pt) => { const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2)); return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t); };
const wallDist = (pt: Pt, outline: Pt[]) => { let m = 1e9; for (let i = 0; i < outline.length; i++) m = Math.min(m, segDist(pt, outline[i]!, outline[(i + 1) % outline.length]!)); return m; };
/** Расстояние от точки до ближайшей стены строго по направлению луча. */
const rayWall = (o: Pt, d: Pt, outline: Pt[]): number => { let m = 1e9; for (let i = 0; i < outline.length; i++) { const a = outline[i]!, b = outline[(i + 1) % outline.length]!, ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex; if (Math.abs(den) < 1e-9) continue; const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den, u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den; if (t >= -1 && u >= 0 && u <= 1 && t < m) m = Math.max(0, t); } return m; };
const polyInside = (pts: Pt[], outline: Pt[], tol = 6) => pts.every((q) => pointInPoly(q, outline) || wallDist(q, outline) <= tol);
const sampleRect = (c: Pt, ax: Pt, ay: Pt, w: number, d: number, nx = 5, ny = 3): Pt[] => { const out: Pt[] = []; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) out.push({ x: c.x + ax.x * w * ((i + 0.5) / nx - 0.5) + ay.x * d * ((j + 0.5) / ny - 0.5), y: c.y + ax.y * w * ((i + 0.5) / nx - 0.5) + ay.y * d * ((j + 0.5) / ny - 0.5) }); return out; };

/** Штраф расстановки группы поз: чем меньше, тем лучше. Жёсткие нарушения — тысячи, предпочтения — десятки-сотни. */
export function arrangementCost(cx: Ctx, poses: Map<string, Pose>, detail?: string[]): number {
  const room = cx.room, outline = room.outline!; let cost = 0; const note = (c: number, m: string) => { if (c > 0) { cost += c; detail?.push(`${Math.round(c)}: ${m}`); } };
  type P = { pts: Pt[]; it: Item; kind: string; g?: Group; z0: number; z1: number; hard: boolean };
  const all: P[] = [];
  const gp = new Map<string, P[]>();
  for (const g of cx.groups) { const pose = poses.get(g.id)!, org = cx.origin.get(g.id)!, list = placed(g, org, pose).map((it, i) => { const kind = g.members[i]!.kind; return { pts: rectPts(it.pos, it.w, it.d, it.rot ?? 0), it, kind, g, z0: it.z ?? 0, z1: (it.z ?? 0) + it.h, hard: floored(it) && !IGN.has(kind) && it.h >= 100 }; }); gp.set(g.id, list); all.push(...list); }
  for (const it of cx.fixed) { const kind = cx.kinds.get(it.id) ?? inferKind(it.name, it.z, it.h); all.push({ pts: rectPts(it.pos, it.w, it.d, it.rot ?? 0), it, kind, z0: it.z ?? 0, z1: (it.z ?? 0) + it.h, hard: floored(it) && !IGN.has(kind) && it.h >= 100 }); }
  const isUnder = (a: P, b: P) => { const t = (x: P, y: P) => ["table", "table_round", "desk"].includes(x.kind) && y.z0 < 100 && y.it.h < x.it.h; return t(a, b) || t(b, a); };

  for (const a of all) if (a.g && !a.pts.every((q) => pointInPoly(q, outline) || wallDist(q, outline) < 8)) note(4000, `«${a.it.name}» вылезает за стену`);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i]!, b = all[j]!; if (!a.g && !b.g) continue; if (a.g && a.g === b.g) continue; if (a.z1 - 10 <= b.z0 || b.z1 - 10 <= a.z0) continue; if (isUnder(a, b)) continue;
    if (a.kind === "curtain" || b.kind === "curtain" || a.kind === "swing" || b.kind === "swing") continue;
    if (small(a.kind, a.it) && small(b.kind, b.it)) continue;
    if (overlaps(a.pts, b.pts)) note(3500, `«${a.it.name}» пересекается с «${b.it.name}»`);
  }
  // зона открывания дверей и подход к дверям
  for (const a of all) if (a.g && a.hard) for (const sw of cx.swings) if (overlaps(sw, a.pts)) note(2500, `«${a.it.name}» в зоне открывания двери`);
  for (const a of all) if (a.g && a.hard && a.it.h >= 300) for (const z of cx.zones) if (overlaps(z, a.pts)) note(2500, `«${a.it.name}» загораживает проём`);
  for (const a of all) if (a.g && a.hard) for (const d of cx.points) if (a.z0 <= d.z + 30 && a.z1 >= d.z - 30 && polyDistPt({ x: d.x, y: d.y }, a.pts) < 120) { note(700, `«${a.it.name}» закрывает розетку или выключатель`); break; }
  // окна, радиаторы
  for (const a of all) if (a.g && a.hard) for (const w of cx.windows) { if (a.z1 <= w.sill + 50 || a.z0 >= w.sill + w.h) continue; const d = Math.min(...a.pts.map((q) => segDist(q, w.a, w.b)), ...[w.a, w.b].map((q) => 1e9)); const hit = a.pts.some((q) => segDist(q, w.a, w.b) < 300) && overlaps(a.pts, rectAround(w.a, w.b, 300)); if (hit) note(900, `«${a.it.name}» закрывает окно`); void d; }

  // предпочтения и зоны по видам
  for (const g of cx.groups) {
    const pose = poses.get(g.id)!, list = gp.get(g.id)!, an = list[0]!, f = frontOf(g, pose.theta), rx = { x: -f.y, y: f.x };
    const half = (ax: Pt) => Math.max(...an.pts.map((q) => Math.abs((q.x - an.it.pos.x) * ax.x + (q.y - an.it.pos.y) * ax.y)));
    const hd = half(f), hw = half(rx), back = { x: an.it.pos.x - f.x * hd, y: an.it.pos.y - f.y * hd }, frontC = { x: an.it.pos.x + f.x * hd, y: an.it.pos.y + f.y * hd };
    const blocked = (pt: Pt) => !pointInPoly(pt, outline) || all.some((o) => o.g !== g && o.hard && !small(o.kind, o.it) && pointInPoly(pt, o.pts));
    const zone = (c: Pt, ax: Pt, ay: Pt, w: number, d: number, weight: number, what: string) => { const pts = sampleRect(c, ax, ay, w, d), bad = pts.filter(blocked).length / pts.length; note(bad * weight, what); };
    const onWall = (c: Pt, tol: number) => wallDist(c, outline) <= tol;
    if (["bed", "wardrobe", "bookshelf", "desk", "sofa", "tv_stand"].includes(g.kind)) { // щель 15–595 мм между боком мебели и стеной: ни пройти, ни убрать
      for (const [dir, ext] of [[f, hd], [{ x: -f.x, y: -f.y }, hd], [rx, hw], [{ x: -rx.x, y: -rx.y }, hw]] as [Pt, number][]) { const gp0 = rayWall({ x: an.it.pos.x + dir.x * ext, y: an.it.pos.y + dir.y * ext }, dir, outline); if (gp0 > 15 && gp0 < 595) note(110, `щель ${Math.round(gp0)} мм между «${an.it.name}» и стеной`); }
    }
    switch (g.kind) {
      case "bed": {
        const dbl = Math.min(an.it.w, an.it.d) >= 1300;
        if (!onWall(back, 40)) note(500, "изголовье не у стены");
        { const ha = { x: back.x - rx.x * hw, y: back.y - rx.y * hw }, hb = { x: back.x + rx.x * hw, y: back.y + rx.y * hw }; if (cx.windows.some((w) => [0, 0.25, 0.5, 0.75, 1].some((t) => segDist({ x: ha.x + (hb.x - ha.x) * t, y: ha.y + (hb.y - ha.y) * t }, w.a, w.b) < 450) && Math.min(Math.max(proj1(w.a, rx), proj1(w.b, rx)), Math.max(proj1(ha, rx), proj1(hb, rx))) - Math.max(Math.min(proj1(w.a, rx), proj1(w.b, rx)), Math.min(proj1(ha, rx), proj1(hb, rx))) > 150)) note(800, "изголовье под окном"); }
        const sides: [number, Pt][] = [[1, rx], [-1, { x: -rx.x, y: -rx.y }]];
        const free = sides.map(([, ax]) => { const c = { x: an.it.pos.x + ax.x * (hw + 325), y: an.it.pos.y + ax.y * (hw + 325) }; const pts = sampleRect(c, ax, f, 650, hd * 1.4, 3, 5), bad = pts.filter(blocked).length / pts.length; return bad; });
        if (dbl) note((free[0]! + free[1]!) * 700, "нет подхода к двуспальной кровати"); else note(Math.min(free[0]!, free[1]!) * 900, "нет подхода к кровати");
        note(Math.max(0, 600 - (blockedDepth(frontC, f, rx, hw, blocked, 900))) * 0.5, "мало места в ногах");
        break;
      }
      case "wardrobe": case "bookshelf": {
        if (!onWall(back, 40)) note(450, `«${an.it.name}» не у стены`);
        zone({ x: frontC.x + f.x * 400, y: frontC.y + f.y * 400 }, rx, f, hw * 2, 800, 1500, `нет места перед «${an.it.name}»`);
        break;
      }
      case "desk": case "table": case "table_round": {
        if (g.kind === "desk" && !onWall({ x: an.it.pos.x - f.x * hd, y: an.it.pos.y - f.y * hd }, 40) && !onWall(an.it.pos, hw + 40)) note(350, "стол не у стены");
        const ch = list.find((m) => small(m.kind, m.it) && m !== an);
        if (g.kind === "desk" && ch) { const cf = { x: f.x, y: f.y }; zone({ x: ch.it.pos.x + cf.x * 450, y: ch.it.pos.y + cf.y * 450 }, rx, cf, 900, 900, 1200, "нет места отодвинуть стул"); }
        if (g.kind !== "desk") { const all4: [Pt, Pt][] = [[f, rx], [{ x: -f.x, y: -f.y }, rx], [rx, f], [{ x: -rx.x, y: -rx.y }, f]]; for (const [dir, ax] of all4) { const ext = Math.abs(dir.x * f.x + dir.y * f.y) > 0.5 ? hd : hw; zone({ x: an.it.pos.x + dir.x * (ext + 400), y: an.it.pos.y + dir.y * (ext + 400) }, ax, dir, ext === hd ? hw * 2 : hd * 2, 800, 500, "тесно вокруг стола"); } }
        if (cx.kids && g.kind === "desk") { const d = Math.min(...cx.windows.map((w) => Math.min(...an.pts.map((q) => segDist(q, w.a, w.b)))), 1e9); if (d > 1500) note(Math.min(600, (d - 1500) / 3), "стол далеко от окна"); }
        break;
      }
      case "sofa": {
        if (!onWall(back, 80)) note(150, "диван не у стены");
        for (const tv of cx.tvs) { const v = { x: tv.x - an.it.pos.x, y: tv.y - an.it.pos.y }, l = Math.hypot(v.x, v.y) || 1, cos = (v.x * f.x + v.y * f.y) / l; if (cos < Math.cos(rad(25))) note(1500, "диван смотрит не на телевизор"); if (l < 2000 || l > 3800) note(300, "расстояние до ТВ вне 2–3,8 м"); }
        zone({ x: frontC.x + f.x * 350, y: frontC.y + f.y * 350 }, rx, f, hw * 1.4, 700, 400, "нет места перед диваном");
        break;
      }
      case "tv_stand": if (!onWall(back, 80)) note(250, "ТВ-тумба не у стены"); break;
      default: if (an.it.h > 500 && !onWall(back, 80)) note(60, "не у стены");
    }
  }
  // проходимость и свободное пятно
  { const g = makeGrid(outline, all.filter((o) => o.hard && !small(o.kind, o.it) && o.z0 < 300 && o.it.h >= 300).map((o) => o.pts), cx.step), dist = distanceField(g);
    if (cx.landings.length) { const seen = reach(g, dist, 290 + g.step / 2, [cellOf(g, cx.landings[0]!)]); for (const l of cx.landings.slice(1)) { const [ci, cj] = cellOf(g, l); let ok = false; for (let dj = -2; dj <= 2 && !ok; dj++) for (let di = -2; di <= 2; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && seen[j * g.nx + i]) { ok = true; break; } } if (!ok) note(3000, "путь между дверями перекрыт"); }
      for (const g2 of cx.groups) if (["wardrobe", "desk", "bed", "bookshelf"].includes(g2.kind)) { const an = gp.get(g2.id)![0]!, pose = poses.get(g2.id)!, f = frontOf(g2, pose.theta), fp = { x: an.it.pos.x + f.x * (Math.max(...an.pts.map((q) => Math.abs((q.x - an.it.pos.x) * f.x + (q.y - an.it.pos.y) * f.y))) + 350), y: an.it.pos.y + f.y * (Math.max(...an.pts.map((q) => Math.abs((q.x - an.it.pos.x) * f.x + (q.y - an.it.pos.y) * f.y))) + 350) }; if (!pointInPoly(fp, outline)) continue; const [ci, cj] = cellOf(g, fp); let ok = false; for (let dj = -2; dj <= 2 && !ok; dj++) for (let di = -2; di <= 2; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && seen[j * g.nx + i]) { ok = true; break; } } if (!ok) note(900, `к «${an.it.name}» не подойти`); } }
    const sq = largestSquare(g); note(Math.max(0, (cx.kids ? 1400 : 1000) - sq) * (cx.kids ? 1.2 : 0.5), "мало свободного пола"); cost -= Math.min(sq, 2200) / 40; }
  // небольшая «память»: не уходить далеко от исходного положения, если нет причины
  for (const g of cx.groups) { const pose = poses.get(g.id)!, org = cx.origin.get(g.id)!; cost += Math.hypot(pose.pos.x - org.pos.x, pose.pos.y - org.pos.y) / 40 + (pose.theta !== 0 ? 6 : 0); }
  return cost;
}
const polyDistPt = (pt: Pt, poly: Pt[]) => (pointInPoly(pt, poly) ? 0 : Math.min(...poly.map((q, i) => segDist(pt, q, poly[(i + 1) % poly.length]!))));
const proj1 = (q: Pt, ax: Pt) => q.x * ax.x + q.y * ax.y;
const rectAround = (a: Pt, b: Pt, r: number): Pt[] => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, dx = (b.x - a.x) / l, dy = (b.y - a.y) / l, nx = -dy, ny = dx; return [{ x: a.x + nx * r, y: a.y + ny * r }, { x: b.x + nx * r, y: b.y + ny * r }, { x: b.x - nx * r, y: b.y - ny * r }, { x: a.x - nx * r, y: a.y - ny * r }]; };
const blockedDepth = (from: Pt, f: Pt, rx: Pt, hw: number, blocked: (p: Pt) => boolean, max: number): number => { let d = 0; for (; d < max; d += 50) { const c = { x: from.x + f.x * d, y: from.y + f.y * d }; if ([-0.8, 0, 0.8].some((s) => blocked({ x: c.x + rx.x * hw * s, y: c.y + rx.y * hw * s }))) break; } return d; };

export interface SolveOptions { room: string; movable?: string[]; passes?: number; step?: number; starts?: number; seed?: number }
export interface Move { id: string; name: string; from: Pt; to: Pt; theta: number }
export interface SolveResult { project: Project; moves: Move[]; before: number; after: number; detailBefore: string[]; detailAfter: string[] }

function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function makeContext(p: Project, opt: SolveOptions): Ctx {
  const room = p.rooms.find((r) => r.id === opt.room); if (!room?.outline) throw new Error(`комната ${opt.room} не найдена`);
  const { groups, fixed } = buildGroups(p, opt.room, opt.movable), kinds = new Map<string, string>(), { polys } = layout(p, p.items.filter((i) => i.stage !== "demolition"));
  for (const q of polys) kinds.set(q.item.id, q.kind);
  const doors = p.openings.filter((o) => (o.kind === "door") && o.room === room.id && room.walls.includes(o.wall));
  const swings = doors.map((o) => doorOpensInto(p, o)?.poly).filter(Boolean) as Pt[][];
  const landings = p.openings.filter((o) => (o.kind === "door" || o.kind === "passage") && room.walls.includes(o.wall)).map((o) => doorLanding(p, o, room.id, 350)).filter(Boolean) as Pt[];
  const zones = p.openings.filter((o) => (o.kind === "door" || o.kind === "passage") && room.walls.includes(o.wall)).map((o) => doorZone(p, o, room.id)).filter(Boolean) as Pt[][];
  const points = p.devices.filter((d) => /^(socket|socket2|switch|passthrough|tv|lan)$/.test(d.type) && "wall" in d.host && (d.host.room ? d.host.room === room.id : room.walls.includes(d.host.wall))).map((d) => devicePos3(p, d)).filter(Boolean) as Pt3[];
  const wallM = new Map(p.walls.map((w) => [w.id, w]));
  const windows = p.openings.filter((o) => o.kind === "window" && (o.room ? o.room === room.id : room.walls.includes(o.wall))).map((o) => { const w = wallM.get(o.wall)!, L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L; return { a: { x: w.a.x + dx * o.offset, y: w.a.y + dy * o.offset }, b: { x: w.a.x + dx * (o.offset + o.width), y: w.a.y + dy * (o.offset + o.width) }, sill: o.sill, h: o.height }; });
  const tvs = polys.filter((q) => q.kind === "tv" && pointInPoly(q.item.pos, room.outline!)).map((q) => q.item.pos);
  const kids = /детск/i.test(room.name) || groups.some((g) => g.kind === "bed" && Math.min(g.anchor.w, g.anchor.d) <= 1300);
  const origin = new Map(groups.map((g) => [g.id, { pos: { ...g.anchor.pos }, theta: 0 }]));
  return { p, room, groups, fixed, kinds, swings, landings, zones, points, windows, tvs, kids, origin, step: opt.step ?? 100 };
}

/** Кандидаты положения группы: прижать к каждой стене комнаты в четырёх поворотах (шаг вдоль стены 150 мм) + текущее положение. */
function candidates(cx: Ctx, g: Group, cur: Pose): Pose[] {
  const outline = cx.room.outline!, out: Pose[] = [cur], org = cx.origin.get(g.id)!;
  for (const theta of [0, 90, 180, 270]) {
    const items = placed(g, org, { pos: { x: 0, y: 0 }, theta });
    // габарит группы в локальных координатах (якорь в нуле); только предметы, стоящие на полу или на столе
    const pts = items.flatMap((it) => rectPts(it.pos, it.w, it.d, it.rot ?? 0)), x0 = Math.min(...pts.map((q) => q.x)), x1 = Math.max(...pts.map((q) => q.x)), y0 = Math.min(...pts.map((q) => q.y)), y1 = Math.max(...pts.map((q) => q.y));
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i]!, b = outline[(i + 1) % outline.length]!, L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 300) continue;
      const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
      if (Math.abs(dx) > 0.01 && Math.abs(dy) > 0.01) continue; // только ортогональные стены
      for (let t = 0; t <= L; t += 150) {
        const along = { x: a.x + dx * t, y: a.y + dy * t };
        // нормаль внутрь комнаты
        let nx = dy, ny = -dx; if (!pointInPoly({ x: along.x + nx * 200, y: along.y + ny * 200 }, outline)) { nx = -nx; ny = -ny; }
        // сдвигаем габарит так, чтобы его сторона, обращённая к стене, касалась стены (зазор 5 мм), центр по стене = along
        let px: number, py: number;
        if (Math.abs(nx) > 0.5) { px = nx > 0 ? a.x + 5 - x0 : a.x - 5 - x1; py = along.y - (y0 + y1) / 2; } else { py = ny > 0 ? a.y + 5 - y0 : a.y - 5 - y1; px = along.x - (x0 + x1) / 2; }
        out.push({ pos: { x: Math.round(px), y: Math.round(py) }, theta });
      }
    }
  }
  return out;
}

export function solveRoom(p: Project, opt: SolveOptions): SolveResult {
  const cx = makeContext(p, opt), rnd = mulberry(opt.seed ?? 7);
  const base = new Map<string, Pose>(cx.groups.map((g) => [g.id, { pos: { ...g.anchor.pos }, theta: 0 }]));
  const detailBefore: string[] = [], before = arrangementCost(cx, base, detailBefore);
  let bestPoses = base, bestCost = before;
  const starts = Math.max(1, opt.starts ?? 2);
  for (let s = 0; s < starts; s++) {
    const poses = new Map(base); const order = cx.groups.map((g) => g.id);
    if (s > 0) for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    if (s > 0) for (const id of order) { const g = cx.groups.find((x) => x.id === id)!, cs = candidates(cx, g, poses.get(id)!); poses.set(id, cs[Math.floor(rnd() * cs.length)]!); } // случайный старт: другая «топология» расстановки
    let cur = arrangementCost(cx, poses);
    for (let pass = 0; pass < (opt.passes ?? 3); pass++) {
      let improved = false;
      for (const id of order) {
        const g = cx.groups.find((x) => x.id === id)!;
        for (const cand of candidates(cx, g, poses.get(id)!)) {
          const prev = poses.get(id)!; poses.set(id, cand); const c = arrangementCost(cx, poses);
          if (c < cur - 1e-6) { cur = c; improved = true; } else poses.set(id, prev);
        }
        // тонкая подгонка: сдвиги ±50/100/200 по осям
        for (const st of [200, 100, 50]) for (const [dx, dy] of [[st, 0], [-st, 0], [0, st], [0, -st]] as const) { const prev = poses.get(id)!, cand = { pos: { x: prev.pos.x + dx, y: prev.pos.y + dy }, theta: prev.theta }; poses.set(id, cand); const c = arrangementCost(cx, poses); if (c < cur - 1e-6) { cur = c; improved = true; } else poses.set(id, prev); }
      }
      if (!improved) break;
    }
    if (cur < bestCost - 1e-6) { bestCost = cur; bestPoses = new Map(poses); }
  }
  const detailAfter: string[] = []; const after = arrangementCost(cx, bestPoses, detailAfter);
  const moved = new Map<string, Item>(), moves: Move[] = [];
  for (const g of cx.groups) {
    const pose = bestPoses.get(g.id)!, org = cx.origin.get(g.id)!;
    if (pose.theta === 0 && Math.hypot(pose.pos.x - org.pos.x, pose.pos.y - org.pos.y) < 1) continue;
    const f = frontOf(g, pose.theta); const items = placed(g, org, pose);
    items.forEach((it, i) => { const m = g.members[i]!; const out: Item = { ...it, pos: { x: Math.round(it.pos.x), y: Math.round(it.pos.y) } }; if (i === 0 && !m.it.faceTo) out.faceTo = { x: Math.round(it.pos.x + f.x * 1000), y: Math.round(it.pos.y + f.y * 1000) }; if (it.faceTo) out.faceTo = { x: Math.round(it.faceTo.x), y: Math.round(it.faceTo.y) }; moved.set(it.id, out); });
    moves.push({ id: g.anchor.id, name: g.anchor.name, from: g.anchor.pos, to: { x: Math.round(pose.pos.x), y: Math.round(pose.pos.y) }, theta: pose.theta });
  }
  const project: Project = { ...p, items: p.items.map((i) => moved.get(i.id) ?? i) };
  return { project, moves, before, after, detailBefore, detailAfter };
}
