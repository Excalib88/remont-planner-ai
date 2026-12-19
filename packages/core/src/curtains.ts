import { wallDir } from "./geometry.js";
import { inferKind } from "./devices.js";
import type { Item, Opening, Project, Pt, Room, Wall } from "./schema.js";

export interface CurtainSpot { opening: Opening; wall: Wall; room: Room; /** центр окна на оси стены */ mid: Pt; /** нормаль внутрь комнаты */ n: Pt; /** расстояние от оси стены до внутренней грани */ face: number; angle: number }

const pip = (pt: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
/** Расстояние вдоль луча от o в направлении n до ближайшего ребра контура. */
function rayToOutline(o: Pt, n: Pt, poly: Pt[]): number | null {
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ex = b.x - a.x, ey = b.y - a.y, den = n.x * ey - n.y * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den, u = ((a.x - o.x) * n.y - (a.y - o.y) * n.x) / den;
    if (t > 0 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}

export const CURTAIN_DEPTH = 100;
export const CURTAIN_WALL_GAP = 20;
const isCurtain = (it: Item) => it.kind === "curtain" || /штор/i.test(it.name);

/** Окна, у каждого из которых известны комната и сторона комнаты (куда вешать штору). */
export function curtainSpots(p: Project): CurtainSpot[] {
  const out: CurtainSpot[] = [];
  for (const o of p.openings) {
    if (o.kind !== "window") continue;
    const w = p.walls.find((x) => x.id === o.wall); if (!w) continue;
    const d = wallDir(w), mid = { x: w.a.x + d.x * (o.offset + o.width / 2), y: w.a.y + d.y * (o.offset + o.width / 2) };
    for (const sg of [1, -1]) {
      const n = { x: -d.y * sg, y: d.x * sg };
      const room = p.rooms.find((r) => r.outline && pip({ x: mid.x + n.x * (w.thickness / 2 + 300), y: mid.y + n.y * (w.thickness / 2 + 300) }, r.outline));
      if (!room?.outline) continue;
      out.push({ opening: o, wall: w, room, mid, n, face: rayToOutline(mid, n, room.outline) ?? w.thickness / 2, angle: (Math.atan2(d.y, d.x) * 180) / Math.PI });
      break;
    }
  }
  return out;
}

/** Есть ли штора, закрывающая это окно. */
export function hasCurtain(p: Project, s: CurtainSpot): boolean {
  const t = { x: -s.n.y, y: s.n.x };
  return p.items.some((it) => isCurtain(it) && Math.abs((it.pos.x - s.mid.x) * t.x + (it.pos.y - s.mid.y) * t.y) < it.w / 2 + 200 && Math.abs((it.pos.x - s.mid.x) * s.n.x + (it.pos.y - s.mid.y) * s.n.y) < s.face + 400 && it.w >= s.opening.width);
}

/** Прямоугольник предмета на плане. */
const rect = (it: Item): Pt[] => { const t = ((it.rot ?? 0) * Math.PI) / 180, rx = { x: Math.cos(t), y: Math.sin(t) }, ry = { x: -Math.sin(t), y: Math.cos(t) }; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: it.pos.x + rx.x * a! * it.w / 2 + ry.x * b! * it.d / 2, y: it.pos.y + rx.y * a! * it.w / 2 + ry.y * b! * it.d / 2 })); };
const SKIP_KINDS = new Set(["curtain", "swing", "mirror", "tv", "radiator"]);

/**
 * Шторы для окон, где их ещё нет: у внутренней грани стены, шире окна по 180 мм с каждой стороны, от потолка.
 * Низкая мебель у окна (стол, тумба до 1,4 м) — штора короче и заканчивается над ней; высокую мебель и навесные шкафы штора обходит сбоку.
 */
export function curtainItems(p: Project, color = "#d8d0c0"): Item[] {
  let n = p.items.reduce((m, i) => Math.max(m, Number(/^i(\d+)$/.exec(i.id)?.[1] ?? 0)), 0);
  const out: Item[] = [], TOP = 2520, ZMIN = 20;
  for (const s of curtainSpots(p)) {
    if (hasCurtain(p, s)) continue;
    const dist = s.face + CURTAIN_WALL_GAP + CURTAIN_DEPTH / 2, c = { x: s.mid.x + s.n.x * dist, y: s.mid.y + s.n.y * dist }, t = { x: -s.n.y, y: s.n.x };
    let lo = -(s.opening.width / 2 + 180), hi = s.opening.width / 2 + 180, z = ZMIN;
    const nLo = s.face + CURTAIN_WALL_GAP - 10, nHi = s.face + CURTAIN_WALL_GAP + CURTAIN_DEPTH + 10;
    for (const it of p.items) {
      if (isCurtain(it) || it.stage === "demolition" || SKIP_KINDS.has(it.kind ?? inferKind(it.name, it.z, it.h))) continue;
      const pts = rect(it), pn = pts.map((q) => (q.x - s.mid.x) * s.n.x + (q.y - s.mid.y) * s.n.y), pt = pts.map((q) => (q.x - s.mid.x) * t.x + (q.y - s.mid.y) * t.y);
      if (Math.max(...pn) <= nLo || Math.min(...pn) >= nHi || Math.max(...pt) <= lo || Math.min(...pt) >= hi) continue;
      const bottom = it.z ?? 0, top = bottom + it.h;
      if (bottom < 500 && top <= 1400) z = Math.max(z, Math.ceil((top + 50) / 10) * 10);                 // низкая мебель: штора над ней
      else { const a = Math.min(...pt) - 20, b = Math.max(...pt) + 20; if (a - lo >= hi - b) hi = Math.min(hi, a); else lo = Math.max(lo, b); } // высокая: штора обходит сбоку
    }
    if (hi - lo < s.opening.width) lo = hi - Math.max(hi - lo, s.opening.width);
    const mid = (lo + hi) / 2, pos = { x: Math.round(c.x + t.x * mid), y: Math.round(c.y + t.y * mid) };
    if (out.some((q) => Math.hypot(q.pos.x - pos.x, q.pos.y - pos.y) < 1)) continue; // дубль окна в данных
    out.push({ id: `i${++n}`, level: p.levels[0]?.id ?? "L1", stage: "furniture", name: `Штора (${s.room.name})`, pos, z, w: Math.round(hi - lo), d: CURTAIN_DEPTH, h: TOP - z, rot: Math.round(s.angle * 100) / 100, color, kind: "curtain", faceTo: { x: pos.x + Math.round(s.n.x * 1000), y: pos.y + Math.round(s.n.y * 1000) } } as Item);
  }
  return out;
}
export { isCurtain };
