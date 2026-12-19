import type { Device, Project, Room } from "./schema.js";
import { polygonArea } from "./geometry.js";

export const CEILING_TYPES: Record<string, string> = { paint: "Покраска/шпаклёвка", stretch: "Натяжной", gypsum: "Гипсокартон", none: "Не показывать" };

/** Нормы освещённости, лк (СП 52.13330 / практика) и тип помещения по названию. */
export function targetLux(name: string): number {
  if (/ванн|санузел|туалет|wc|душ/i.test(name)) return 200;
  if (/кухн/i.test(name)) return 200;
  if (/кабинет|детск/i.test(name)) return 300;
  if (/коридор|прихож|холл|гардероб/i.test(name)) return 100;
  return 150;
}

export interface LightPlan { room: string; name: string; areaM2: number; luxTarget: number; lumensNeeded: number; fixtures: number; lumensEach: number; points: { x: number; y: number }[]; existing: number; ok: boolean }

/** Сетка светильников: число по световому потоку (коэф. использования 0,45, запас 1,2), точки — равномерная сетка внутри контура. */
export function planLighting(p: Project, roomId: string, lumensEach = 500): LightPlan {
  const r = p.rooms.find((x) => x.id === roomId) as Room | undefined;
  if (!r?.outline) throw new Error(`Комната ${roomId} без контура`);
  const area = polygonArea(r.outline) / 1e6, lux = targetLux(r.name), need = (lux * area * 1.2) / 0.45;
  const n = Math.max(1, Math.ceil(need / lumensEach));
  const xs = r.outline.map((q) => q.x), ys = r.outline.map((q) => q.y), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const inside = (x: number, y: number) => { let c = false; for (let i = 0, j = r.outline!.length - 1; i < r.outline!.length; j = i++) { const a = r.outline![i]!, b = r.outline![j]!; if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
  const pts: { x: number; y: number }[] = [];
  for (let cols = 1; cols <= 12 && pts.length < n; cols++) for (let rows = 1; rows <= 12; rows++) {
    if (cols * rows < n) continue;
    const g: { x: number; y: number }[] = [];
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const x = minX + ((i + 0.5) * (maxX - minX)) / cols, y = minY + ((j + 0.5) * (maxY - minY)) / rows; if (inside(x, y)) g.push({ x: Math.round(x), y: Math.round(y) }); }
    if (g.length >= n) { pts.length = 0; pts.push(...g.slice(0, Math.max(n, 1))); break; }
  }
  if (!pts.length) pts.push({ x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2) });
  const existing = p.devices.filter((d) => d.type === "light_ceiling" && "pos" in d.host && inside(d.host.pos.x, d.host.pos.y) && true).length;
  return { room: r.id, name: r.name, areaM2: +area.toFixed(2), luxTarget: lux, lumensNeeded: Math.round(need), fixtures: pts.length, lumensEach, points: pts, existing, ok: existing * lumensEach * 0.45 / 1.2 >= lux * area };
}

/** Светильники на потолке для комнат, где их ещё нет (circuit — цепь освещения). */
export function lightingDevices(p: Project, circuit = "Л1", ceilingZ = 2700, lumensEach = 500): Device[] {
  const out: Device[] = []; let n = p.devices.length + 1000;
  for (const r of p.rooms) {
    if (!r.outline) continue;
    const pl = planLighting(p, r.id, lumensEach);
    if (pl.existing > 0) continue;
    for (const q of pl.points) out.push({ id: `lt${n++}`, level: "L1", stage: "rough", type: "light_ceiling", host: { pos: { x: q.x, y: q.y, z: ceilingZ } }, circuit, label: r.name } as Device);
  }
  return out;
}
