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

import { FIXTURES } from "./devices.js";
import type { Pipe, PipeSystem } from "./schema.js";

/** Габаритный ящик прибора: центр (x,y), размеры вдоль стены/от стены, поворот так, чтобы глубина шла от стены в комнату. */
export function fixtureBox(p: Project, d: Device): { x: number; y: number; w: number; d: number; rot: number; z0: number; h: number } | null {
  const f = FIXTURES[d.type]; if (!f) return null;
  const host = d.host;
  if ("pos" in host) return { x: host.pos.x, y: host.pos.y, w: f.w, d: f.d, rot: 0, z0: f.z0, h: f.h };
  const w = p.walls.find((x) => x.id === host.wall); if (!w) return null;
  const dir = wallDir(w);
  const n = { x: -dir.y, y: dir.x };
  const room = host.room ? p.rooms.find((r) => r.id === host.room) : undefined;
  let sign = 1;
  const mx = w.a.x + dir.x * host.offset, my = w.a.y + dir.y * host.offset;
  if (room?.outline) {
    const cx = room.outline.reduce((s, q) => s + q.x, 0) / room.outline.length, cy = room.outline.reduce((s, q) => s + q.y, 0) / room.outline.length;
    sign = (cx - mx) * n.x + (cy - my) * n.y >= 0 ? 1 : -1;
  }
  const off = w.thickness / 2 + f.d / 2;
  return { x: mx + n.x * sign * off, y: my + n.y * sign * off, w: f.w, d: f.d, rot: Math.atan2(dir.y, dir.x) + (sign < 0 ? Math.PI : 0), z0: f.z0, h: f.h };
}

/** Точка подключения системы у прибора (на лицевой грани стены), мм. */
export function fixtureConnection(p: Project, d: Device, system: PipeSystem): Pt3 | null {
  const f = FIXTURES[d.type]; const need = f?.needs[system]; if (!f || !need) return null;
  const a = devicePos3(p, { ...d, host: "pos" in d.host ? d.host : { ...d.host, z: need.z } } as Device);
  return a ? { ...a, z: need.z } : null;
}

export function pipeFixtureSystems(d: Device): PipeSystem[] { return Object.keys(FIXTURES[d.type]?.needs ?? {}) as PipeSystem[]; }
export type { Pipe };
