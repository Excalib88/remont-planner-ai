import type { Cable, Project, Pt3 } from "./schema.js";
import { devicePos3 } from "./solid3d.js";

const dist3 = (a: Pt3, b: Pt3) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
export const pathLength = (path: Pt3[]): number => path.reduce((s, q, i) => (i ? s + dist3(path[i - 1]!, q) : 0), 0);

/** Трасса между двумя точками: вертикально до потолочной полосы, по потолку «лесенкой» (x, затем y), вертикально вниз. */
export function routePath(a: Pt3, b: Pt3, ceilingZ: number): Pt3[] {
  const rz = ceilingZ - 100; // полоса трасс под потолком
  const pts: Pt3[] = [a, { x: a.x, y: a.y, z: rz }, { x: b.x, y: a.y, z: rz }, { x: b.x, y: b.y, z: rz }, b];
  return pts.filter((q, i) => i === 0 || dist3(q, pts[i - 1]!) > 0.5);
}

/** Длина маршрута: сумма манхэттенских расстояний в плане (трасса идёт по потолку «лесенкой») плюс вертикальные спуски. */
const manh = (a: Pt3, b: Pt3) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z);
export const chainLength = (start: Pt3, pts: Pt3[], order: number[]): number => { let L = 0, cur = start; for (const i of order) { L += manh(cur, pts[i]!); cur = pts[i]!; } return L; };
/** Порядок обхода точек цепи от щита с наименьшей длиной кабеля: ближайший сосед, затем улучшение 2-opt и перестановкой точек (для цепочки из ≤ 8 точек — полный перебор). */
export function optimalChain(start: Pt3, pts: Pt3[]): number[] {
  const n = pts.length; if (n <= 1) return pts.map((_, i) => i);
  if (n <= 8) { let best: number[] = [], bl = Infinity; const rec = (cur: number[], rest: number[]) => { if (!rest.length) { const l = chainLength(start, pts, cur); if (l < bl - 1e-9) { bl = l; best = cur; } return; } for (let i = 0; i < rest.length; i++) rec([...cur, rest[i]!], [...rest.slice(0, i), ...rest.slice(i + 1)]); }; rec([], pts.map((_, i) => i)); return best; }
  const left = pts.map((_, i) => i), order: number[] = []; let cur = start;
  while (left.length) { let bi = 0, bd = Infinity; left.forEach((j, ii) => { const d = manh(cur, pts[j]!); if (d < bd) { bd = d; bi = ii; } }); const j = left.splice(bi, 1)[0]!; order.push(j); cur = pts[j]!; }
  for (let improved = true, guard = 0; improved && guard < 50; guard++) { improved = false; for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) { const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)]; if (chainLength(start, pts, cand) < chainLength(start, pts, order) - 1e-9) { order.splice(0, n, ...cand); improved = true; } } }
  return order;
}

/** Цепочка устройств цепи (от щита или первого, ближайший сосед) → кабели между соседями. Возвращает новые кабели, существующие трассы цепи не трогает. */
export function routeCircuit(p: Project, circuitId: string, ceilingZ = 2700): Cable[] {
  const circ = p.circuits.find((c) => c.id === circuitId);
  if (!circ) throw new Error(`цепь ${circuitId} не найдена`);
  const devs = p.devices.filter((d) => d.circuit === circuitId).map((d) => ({ d, pos: devicePos3(p, d) })).filter((x): x is { d: typeof x.d; pos: Pt3 } => !!x.pos);
  if (!devs.length) return [];
  const panel = p.devices.find((d) => d.type === "panel");
  const panelPos = panel ? devicePos3(p, panel) : null;
  let curPos: Pt3 = panelPos ?? devs[0]!.pos;
  const cables: Cable[] = [];
  let k = p.cables.length;
  const start: Pt3 = curPos, list = panelPos ? devs : devs.slice(1);
  const order = optimalChain(start, list.map((x) => x.pos));
  for (const i of order) {
    const next = list[i]!;
    cables.push({ id: `k${++k}`, level: "L1", stage: "rough", circuit: circuitId, cable: circ.cable, laying: "ceiling", path: routePath(curPos, next.pos, ceilingZ) });
    curPos = next.pos;
  }
  return cables;
}

export interface CableTotals { byCable: Record<string, { meters: number; withReserve: number; count: number }>; totalMeters: number }

/** Длина кабеля по маркам. Запас: 15 см на каждый конец в коробках/подрозетниках + общий запас reservePct (по умолчанию 10%). */
export function cableTotals(p: Project, reservePct = 10, endReserveMm = 150): CableTotals {
  const byCable: CableTotals["byCable"] = {};
  for (const c of p.cables) {
    const m = (pathLength(c.path) + 2 * endReserveMm) / 1000;
    const e = (byCable[c.cable] ??= { meters: 0, withReserve: 0, count: 0 });
    e.meters += m; e.count++;
  }
  let total = 0;
  for (const e of Object.values(byCable)) { e.meters = +e.meters.toFixed(2); e.withReserve = +(e.meters * (1 + reservePct / 100)).toFixed(2); total += e.withReserve; }
  return { byCable, totalMeters: +total.toFixed(2) };
}

import { FIXTURES } from "./devices.js";
import { fixtureConnection } from "./solid3d.js";
import type { Pipe, PipeSystem } from "./schema.js";

const FLOOR_Z: Record<PipeSystem, number> = { cold: 70, hot: 100, sewer: 40, heat_supply: 130, heat_return: 160 };
const LATERAL: Record<PipeSystem, number> = { cold: 0, hot: 40, sewer: -60, heat_supply: 80, heat_return: 120 };

/** Трубы от стояка/коллектора к приборам: по полу (в стяжке) «лесенкой», затем вертикально к выводу прибора. */
export function routePipes(p: Project): Pipe[] {
  const riser = p.devices.find((d) => d.type === "riser");
  if (!riser) throw new Error("Нет стояка: добавьте устройство riser (стояк/коллектор) — от него считаются трубы");
  const src = devicePos3(p, riser)!;
  const out: Pipe[] = [];
  let n = 0;
  for (const d of p.devices) {
    const f = FIXTURES[d.type]; if (!f || d.type === "riser") continue;
    for (const [sys, need] of Object.entries(f.needs) as [PipeSystem, { z: number; d: number }][]) {
      const to = fixtureConnection(p, d, sys); if (!to) continue;
      const fz = FLOOR_Z[sys], lat = LATERAL[sys];
      const a = { x: src.x + lat, y: src.y + lat, z: fz };
      const path = [
        { x: a.x, y: a.y, z: 0 }, a, { x: to.x + lat, y: a.y, z: fz }, { x: to.x + lat, y: to.y + lat, z: fz }, { x: to.x, y: to.y, z: fz }, to,
      ].filter((q, i, arr) => i === 0 || Math.hypot(q.x - arr[i - 1]!.x, q.y - arr[i - 1]!.y, q.z - arr[i - 1]!.z) > 0.5);
      out.push({ id: `p${++n}_${sys}`, level: "L1", stage: "rough", system: sys, d: need.d, path, fixture: d.id });
    }
  }
  return out;
}

export interface PipeTotals { bySystem: Record<string, { meters: number; withReserve: number; d: number[] }>; fittings: number }
export function pipeTotals(p: Project, reservePct = 10): PipeTotals {
  const bySystem: PipeTotals["bySystem"] = {};
  let fittings = 0;
  for (const pp of p.pipes) {
    const e = (bySystem[pp.system] ??= { meters: 0, withReserve: 0, d: [] });
    e.meters += pathLength(pp.path) / 1000; if (!e.d.includes(pp.d)) e.d.push(pp.d);
    fittings += Math.max(0, pp.path.length - 2);
  }
  for (const e of Object.values(bySystem)) { e.meters = +e.meters.toFixed(2); e.withReserve = +(e.meters * (1 + reservePct / 100)).toFixed(2); }
  return { bySystem, fittings };
}
