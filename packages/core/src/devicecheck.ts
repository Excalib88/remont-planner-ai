import { wallDir } from "./geometry.js";
import { inferKind } from "./devices.js";
import type { Device, Opening, Project, Pt, Room, Wall } from "./schema.js";

/** Точка на стене: розетка, выключатель, ТВ, LAN. */
export interface WallPoint { dev: Device; wall: Wall; room: Room | undefined; /** смещение от начала оси стены */ off: number; z: number; /** нормаль внутрь комнаты */ n: Pt; len: number }
export const POINT_TYPES = ["socket", "socket2", "switch", "passthrough", "tv", "lan"];
export const isSwitch = (t: string) => t === "switch" || t === "passthrough";

const pip = (pt: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };

/** Все настенные точки с комнатой и стороной стены (внутрь комнаты). */
export function wallPoints(p: Project): WallPoint[] {
  const out: WallPoint[] = [];
  for (const d of p.devices) {
    if (!POINT_TYPES.includes(d.type) || !("wall" in d.host)) continue;
    const h = d.host as { wall: string; offset: number; z: number; room?: string }, w = p.walls.find((x) => x.id === h.wall); if (!w) continue;
    const dir = wallDir(w), len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), q = { x: w.a.x + dir.x * h.offset, y: w.a.y + dir.y * h.offset };
    let room = h.room ? p.rooms.find((r) => r.id === h.room) : undefined, n = { x: -dir.y, y: dir.x };
    const probe = (sg: number) => ({ x: q.x + n.x * sg * (w.thickness / 2 + 200), y: q.y + n.y * sg * (w.thickness / 2 + 200) });
    if (room?.outline) { if (!pip(probe(1), room.outline)) n = { x: -n.x, y: -n.y }; }
    else { const r = p.rooms.find((x) => x.outline && pip(probe(1), x.outline)) ?? p.rooms.find((x) => x.outline && pip(probe(-1), x.outline)); room = r; if (r?.outline && !pip(probe(1), r.outline)) n = { x: -n.x, y: -n.y }; }
    out.push({ dev: d, wall: w, room, off: h.offset, z: h.z, n, len });
  }
  return out;
}

/** Расстояние по оси стены от центра точки до ближайшего края проёма (отрицательное — точка внутри проёма). */
export function edgeGap(pt: WallPoint, o: Opening): number {
  const a = o.offset, b = o.offset + o.width;
  return pt.off < a ? a - pt.off : pt.off > b ? pt.off - b : -Math.min(pt.off - a, b - pt.off);
}
const openingsOf = (p: Project, pt: WallPoint) => p.openings.filter((o) => o.wall === pt.wall.id && (o.kind === "door" || o.kind === "passage" || o.kind === "window"));

/** Расстояние от точки до ближайшего внутреннего угла комнаты вдоль её стены, мм. */
export function cornerGap(pt: WallPoint): number {
  const out = pt.room?.outline; if (!out) return Infinity;
  const dir = wallDir(pt.wall), q = { x: pt.wall.a.x + dir.x * pt.off, y: pt.wall.a.y + dir.y * pt.off };
  const face = { x: q.x + pt.n.x * pt.wall.thickness / 2, y: q.y + pt.n.y * pt.wall.thickness / 2 };
  let best = Infinity;
  for (let i = 0; i < out.length; i++) {
    const a = out[(i + out.length - 1) % out.length]!, v = out[i]!, b = out[(i + 1) % out.length]!;
    const cross = Math.abs((v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x)); if (cross < 1e3) continue; // не угол
    best = Math.min(best, Math.hypot(v.x - face.x, v.y - face.y));
  }
  return best;
}

export interface PointIssue { kind: "corner" | "opening" | "door-side" | "behind-door" | "switch-far" | "height" | "hidden"; message: string }
const R = { corner: 100, opening: 70, switchMin: 70, switchMax: 600, behindDoor: 350 };

/** Замечания по размещению одной точки. */
export function pointIssues(p: Project, pt: WallPoint): PointIssue[] {
  const t = pt.dev.type, sw = isSwitch(t), res: PointIssue[] = [];
  const cg = cornerGap(pt); if (cg < R.corner) res.push({ kind: "corner", message: `в ${Math.round(cg)} мм от угла (нужно не ближе ${R.corner}: рамка упирается в стену)` });
  for (const o of openingsOf(p, pt)) {
    // окно мешает только точке на его высоте: розетка под подоконником (радиатор, стол) — норма
    if (o.kind === "window" && (pt.z < (o.sill ?? 900) - 100 || pt.z > (o.sill ?? 900) + o.height + 100)) continue;
    const g = edgeGap(pt, o);
    if (g < 0) res.push({ kind: "opening", message: `стоит в проёме ${o.id}` });
    else if (g < R.opening) res.push({ kind: "opening", message: `в ${Math.round(g)} мм от проёма ${o.id} (наличник — нужно не ближе ${R.opening})` });
    if (o.kind !== "door") continue;
    // сторона петель: у door hinge "start" — петли у начала проёма, ручка у конца
    const hingeAtStart = (o.hinge ?? "start") === "start", hingeEdge = hingeAtStart ? o.offset : o.offset + o.width;
    const dist = Math.abs(pt.off - hingeEdge);
    const sgn = pt.off < o.offset ? -1 : pt.off > o.offset + o.width ? 1 : 0;
    const hingeSide = sgn === (hingeAtStart ? -1 : 1);
    // за дверью: на стороне петель, пока полотно открыто на 90–180° (в пределах ширины полотна), на той же стороне, куда открывается дверь
    const d = wallDir(pt.wall), swingN = { x: -d.y, y: d.x }, onSwingSide = pt.n.x * swingN.x + pt.n.y * swingN.y > 0;
    if (sgn !== 0 && hingeSide && onSwingSide && dist <= R.behindDoor && !sw) res.push({ kind: "behind-door", message: `за открытой дверью ${o.id}: полотно закроет точку` });
    if (sw && sgn !== 0 && Math.abs(pt.off - (o.offset + (sgn < 0 ? 0 : o.width))) <= 1500) {
      const g2 = edgeGap(pt, o);
      const handleFree = handleSideFree(p, pt, o, hingeAtStart);
      if (!handleFree) { /* со стороны ручки нет стены (окно, угол, другой проём) — выключатель остаётся у петель */ }
      else if (hingeSide && onSwingSide && g2 <= R.behindDoor) res.push({ kind: "behind-door", message: `за открытой дверью ${o.id}: выключатель нужен со стороны ручки` });
      else if (hingeSide && g2 <= R.behindDoor) res.push({ kind: "door-side", message: `у двери ${o.id} выключатель со стороны петель — нужен со стороны ручки` });
      else if (g2 > R.switchMax) res.push({ kind: "switch-far", message: `в ${Math.round(g2)} мм от двери ${o.id}: у двери выключатель ставят в ${R.switchMin}–${R.switchMax} мм от проёма` });
    }
  }
  if (sw && (pt.z < 900 || pt.z > 1100)) res.push({ kind: "height", message: `высота ${Math.round(pt.z)} мм (выключатель на 900–1100)` });
  const blocker = hiddenBehind(p, pt); if (blocker) res.push({ kind: "hidden", message: `закрыта «${blocker}» (мебель встала перед точкой)` });
  if ((t === "socket" || t === "socket2") && pt.z < 150) res.push({ kind: "height", message: `высота ${Math.round(pt.z)} мм — ниже 150 мм заливает и бьёт пылесосом` });
  return res;
}

// кухонная техника и модули питаются именно от этих розеток; подвесное и мелкое не закрывает
const NOT_BLOCKING = new Set(["curtain", "swing", "mirror", "tv", "ladder", "chair", "stool", "armchair", "pouf", "office_chair", "kitchen_base", "kitchen_sink", "kitchen_hob", "fridge", "oven", "microwave", "dishwasher", "washer", "wall_cabinet", "hood", "hood_slider", "radiator"]);
const EQUIPMENT = /монитор|ноутбук|системн|принтер|^тв|телевиз|компьютер|штор|зеркал|картин/i;
/** Мебель, закрывающая точку: на её высоте, в пределах 300 мм от стены, перед самой точкой. Техника, питающаяся от этой точки, не в счёт. */
export function hiddenBehind(p: Project, pt: WallPoint): string | null {
  const d = wallDir(pt.wall), q = { x: pt.wall.a.x + d.x * pt.off, y: pt.wall.a.y + d.y * pt.off }, face = pt.wall.thickness / 2, t = { x: d.x, y: d.y };
  for (const it of p.items) {
    const kind = it.kind ?? inferKind(it.name, it.z, it.h);
    if (it.stage === "demolition" || EQUIPMENT.test(it.name) || NOT_BLOCKING.has(kind) || !it.name.trim()) continue;
    const a = ((it.rot ?? 0) * Math.PI) / 180, rx = { x: Math.cos(a), y: Math.sin(a) }, ry = { x: -Math.sin(a), y: Math.cos(a) };
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: it.pos.x + rx.x * i! * it.w / 2 + ry.x * j! * it.d / 2, y: it.pos.y + rx.y * i! * it.w / 2 + ry.y * j! * it.d / 2 }));
    const pn = pts.map((v) => (v.x - q.x) * pt.n.x + (v.y - q.y) * pt.n.y - face), pa = pts.map((v) => (v.x - q.x) * t.x + (v.y - q.y) * t.y);
    if (Math.min(...pn) > 300 || Math.max(...pn) < 0 || Math.min(...pa) > 40 || Math.max(...pa) < -40) continue;
    if (pt.z < 600 && ["desk", "table", "table_round"].includes(kind)) continue; // розетка под столом — норма (системник, зарядки)
    const z0 = it.z ?? 0, z1 = z0 + it.h; if (z1 < pt.z + 20 || z0 > pt.z - 20) continue; // предмет должен перекрывать высоту точки
    return it.name || it.id;
  }
  return null;
}

/** Есть ли со стороны ручки двери свободный участок стены под выключатель (70–400 мм от проёма, не ближе 150 мм к углу). */
function handleSideFree(p: Project, pt: WallPoint, o: Opening, hingeAtStart: boolean): boolean {
  const he = hingeAtStart ? o.offset + o.width : o.offset, s = hingeAtStart ? 1 : -1;
  const a = he + s * R.switchMin, b = he + s * 400, lo = Math.min(a, b), hi = Math.max(a, b);
  if (lo < 150 || hi > pt.len - 150) return false;
  return !p.openings.some((x) => x.id !== o.id && x.wall === pt.wall.id && x.offset < hi + 70 && x.offset + x.width > lo - 70);
}
