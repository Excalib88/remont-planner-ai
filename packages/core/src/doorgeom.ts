import type { Opening, Project, Pt, Room } from "./schema.js";
import { pointInPoly } from "./freespace.js";

/** Геометрия распашной двери: петля, направление закрытого полотна, куда открывается, и многоугольник зоны открывания (четверть круга радиусом в ширину полотна). */
export interface DoorSwing { hinge: Pt; leaf: Pt; nIn: Pt; width: number; poly: Pt[]; room: Room; wallDir: Pt }

export function doorOpensInto(p: Project, o: Opening, roomId?: string): DoorSwing | null {
  const w = p.walls.find((x) => x.id === o.wall); if (!w) return null;
  const rid = roomId ?? o.room, room = rid ? p.rooms.find((r) => r.id === rid) : undefined; if (!room?.outline) return null;
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, hs = (o.hinge ?? "start") === "start";
  const off = hs ? o.offset : o.offset + o.width, hinge = { x: w.a.x + dx * off, y: w.a.y + dy * off }, leaf = hs ? { x: dx, y: dy } : { x: -dx, y: -dy };
  const t = w.thickness / 2 + 150, n1 = { x: -dy, y: dx }, mid = { x: w.a.x + dx * (o.offset + o.width / 2), y: w.a.y + dy * (o.offset + o.width / 2) };
  const inside = pointInPoly({ x: mid.x + n1.x * t, y: mid.y + n1.y * t }, room.outline), nIn = inside ? n1 : { x: -n1.x, y: -n1.y };
  const poly: Pt[] = [hinge];
  for (let a = 0; a <= 90; a += 15) { const r = (a * Math.PI) / 180; poly.push({ x: hinge.x + o.width * (Math.cos(r) * leaf.x + Math.sin(r) * nIn.x), y: hinge.y + o.width * (Math.cos(r) * leaf.y + Math.sin(r) * nIn.y) }); }
  return { hinge, leaf, nIn, width: o.width, poly, room, wallDir: { x: dx, y: dy } };
}

/** Точка перед дверью внутри комнаты (для проверки подхода), `depth` мм от оси стены. */
export function doorLanding(p: Project, o: Opening, roomId: string, depth = 450): Pt | null {
  const w = p.walls.find((x) => x.id === o.wall), room = p.rooms.find((r) => r.id === roomId); if (!w || !room?.outline) return null;
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, mid = { x: w.a.x + dx * (o.offset + o.width / 2), y: w.a.y + dy * (o.offset + o.width / 2) };
  for (const s of [1, -1]) { const q = { x: mid.x - dy * s * (w.thickness / 2 + depth), y: mid.y + dx * s * (w.thickness / 2 + depth) }; if (pointInPoly(q, room.outline)) return q; }
  return null;
}

/** Комнаты по обе стороны проёма. */
export function roomsAround(p: Project, o: Opening): Room[] {
  const w = p.walls.find((x) => x.id === o.wall); if (!w) return [];
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, mid = { x: w.a.x + dx * (o.offset + o.width / 2), y: w.a.y + dy * (o.offset + o.width / 2) }, t = w.thickness / 2 + 200;
  const out: Room[] = [];
  for (const s of [1, -1]) { const q = { x: mid.x - dy * s * t, y: mid.y + dx * s * t }, r = p.rooms.find((x) => x.outline && pointInPoly(q, x.outline)); if (r && !out.includes(r)) out.push(r); }
  return out;
}

/** Свободная зона перед проёмом внутри комнаты: ширина проёма, глубина `depth` мм от стены (прямоугольник). */
export function doorZone(p: Project, o: Opening, roomId: string, depth = 500): Pt[] | null {
  const w = p.walls.find((x) => x.id === o.wall), room = p.rooms.find((r) => r.id === roomId); if (!w || !room?.outline) return null;
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, a = { x: w.a.x + dx * (o.offset + 40), y: w.a.y + dy * (o.offset + 40) }, b = { x: w.a.x + dx * (o.offset + o.width - 40), y: w.a.y + dy * (o.offset + o.width - 40) };
  for (const s of [1, -1]) { const n = { x: -dy * s, y: dx * s }, mid = { x: (a.x + b.x) / 2 + n.x * (w.thickness / 2 + 250), y: (a.y + b.y) / 2 + n.y * (w.thickness / 2 + 250) }; if (!pointInPoly(mid, room.outline)) continue; const o0 = w.thickness / 2 + 30; return [{ x: a.x + n.x * o0, y: a.y + n.y * o0 }, { x: b.x + n.x * o0, y: b.y + n.y * o0 }, { x: b.x + n.x * (o0 + depth), y: b.y + n.y * (o0 + depth) }, { x: a.x + n.x * (o0 + depth), y: a.y + n.y * (o0 + depth) }]; }
  return null;
}
