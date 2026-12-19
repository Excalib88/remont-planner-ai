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

/** Цепочка устройств цепи (от щита или первого, ближайший сосед) → кабели между соседями. Возвращает новые кабели, существующие трассы цепи не трогает. */
export function routeCircuit(p: Project, circuitId: string, ceilingZ = 2700): Cable[] {
  const circ = p.circuits.find((c) => c.id === circuitId);
  if (!circ) throw new Error(`цепь ${circuitId} не найдена`);
  const devs = p.devices.filter((d) => d.circuit === circuitId).map((d) => ({ d, pos: devicePos3(p, d) })).filter((x): x is { d: typeof x.d; pos: Pt3 } => !!x.pos);
  if (!devs.length) return [];
  const panel = p.devices.find((d) => d.type === "panel");
  const panelPos = panel ? devicePos3(p, panel) : null;
  const left = [...devs];
  let curPos: Pt3 = panelPos ?? left[0]!.pos;
  const cables: Cable[] = [];
  let prevId = panel?.id ?? left.shift()!.d.id;
  let k = p.cables.length;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((x, i) => { const dd = Math.abs(x.pos.x - curPos.x) + Math.abs(x.pos.y - curPos.y); if (dd < bd) { bd = dd; bi = i; } });
    const next = left.splice(bi, 1)[0]!;
    cables.push({ id: `k${++k}`, level: "L1", stage: "rough", circuit: circuitId, cable: circ.cable, laying: "ceiling", path: routePath(curPos, next.pos, ceilingZ) });
    curPos = next.pos; prevId = next.d.id;
  }
  void prevId;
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
