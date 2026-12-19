import { wallDir, wallLength, wallPolygonJoined } from "./geometry.js";
import type { Device, Project, Pt, Pt3, Wall } from "./schema.js";

/** Параллелепипед в проекте (мм): центр (x,y), низ z0, размеры вдоль стены/поперёк/по высоте, поворот вокруг вертикали (рад). */
export interface Box { id: string; wall: string; kind: "wall" | "lintel" | "sill"; x: number; y: number; z0: number; len: number; thick: number; h: number; rot: number }

/** Стена разрезается на коробки вокруг проёмов: сегменты по длине, перемычки над проёмами и подоконные участки. */
export function wallBoxes(p: Project, w: Wall): Box[] {
  const L = wallLength(w), d = wallDir(w), rot = Math.atan2(d.y, d.x);
  const ops = p.openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset);
  const mk = (s: number, e: number, z0: number, z1: number, kind: Box["kind"], n: number): Box | null => {
    if (e - s < 1 || z1 - z0 < 1) return null;
    const c = (s + e) / 2;
    return { id: `${w.id}-${n}`, wall: w.id, kind, x: w.a.x + d.x * c, y: w.a.y + d.y * c, z0, len: e - s, thick: w.thickness, h: z1 - z0, rot };
  };
  const out: (Box | null)[] = [];
  let cur = 0, n = 0;
  for (const o of ops) {
    out.push(mk(cur, o.offset, 0, w.height, "wall", n++));
    const top = Math.min(w.height, o.sill + o.height);
    out.push(mk(o.offset, o.offset + o.width, top, w.height, "lintel", n++));
    out.push(mk(o.offset, o.offset + o.width, 0, o.sill, "sill", n++));
    cur = o.offset + o.width;
  }
  out.push(mk(cur, L, 0, w.height, "wall", n++));
  return out.filter((b): b is Box => !!b);
}

/** Мировая позиция устройства; для настенных сдвигается на лицевую грань стены в сторону своей комнаты. */
export function devicePos3(p: Project, d: Device): Pt3 | null {
  const host = d.host;
  if ("pos" in host) return host.pos;
  const w = p.walls.find((x) => x.id === host.wall);
  if (!w) return null;
  const dir = wallDir(w);
  const n = { x: -dir.y, y: dir.x };
  const room = host.room ? p.rooms.find((r) => r.id === host.room) : undefined;
  let sign = 1;
  if (room?.outline) {
    const cx = room.outline.reduce((s, q) => s + q.x, 0) / room.outline.length, cy = room.outline.reduce((s, q) => s + q.y, 0) / room.outline.length;
    const mx = w.a.x + dir.x * host.offset, my = w.a.y + dir.y * host.offset;
    sign = (cx - mx) * n.x + (cy - my) * n.y >= 0 ? 1 : -1;
  }
  const k = w.thickness / 2 + 5;
  return { x: w.a.x + dir.x * host.offset + n.x * sign * k, y: w.a.y + dir.y * host.offset + n.y * sign * k, z: host.z };
}

export type { Pt };
export { wallPolygonJoined };
