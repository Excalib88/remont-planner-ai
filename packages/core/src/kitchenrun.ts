import type { Item, Project, Pt } from "./schema.js";
import { layout, polyGap, type Poly } from "./knowledge.js";
import { devicePos } from "./render2d.js";
import { stackTop } from "./roomrules.js";
import { pointInPoly } from "./freespace.js";

/** Оптимизатор кухонной линии: переставляет модули (мойка, плита, холодильник, посудомойка, колонна с духовкой, рабочие модули) вдоль стены перебором всех порядков и выбирает лучший по правилам эргономики. Верхние шкафы, вытяжки, духовка со СВЧ и привязанные к стене устройства (мойка, розетки) переезжают вместе с модулем. */

export type KKind = "work" | "pmm" | "sink" | "hob" | "fridge" | "col" | "fill";
interface Unit { id: string; kind: KKind; base: Item; extras: Item[]; w: number; start: number }
export interface KitchenRunResult { project: Project; order: string[]; before: number; after: number; moves: { id: string; name: string; delta: number }[]; notes: string[]; devicesMoved: string[] }

const sizeAlong = (it: Item, axis: "x" | "y") => ((((it.rot ?? 0) % 180) + 180) % 180 === 0 ? (axis === "x" ? it.w : it.d) : axis === "x" ? it.d : it.w);
const setSizeAlong = (it: Item, axis: "x" | "y", v: number): Item => ((((it.rot ?? 0) % 180) + 180) % 180 === 0 ? (axis === "x" ? { ...it, w: v } : { ...it, d: v }) : axis === "x" ? { ...it, d: v } : { ...it, w: v });

const kkind = (q: Poly, all: Poly[]): KKind | null => {
  if (q.kind === "fridge") return "fridge";
  if (q.kind === "kitchen_sink") return "sink";
  if (q.kind === "kitchen_hob") return "hob";
  if (q.kind === "dishwasher") return "pmm";
  if (q.kind === "kitchen_base") return stackTop(q, all) >= 1500 ? "col" : Math.max(q.w, q.d) < 300 || Math.min(q.w, q.d) < 300 ? "fill" : "work";
  return null;
};

/** Штраф порядка модулей линии (чем меньше, тем лучше). Ширины подряд идущих рабочих модулей считаются столешницей. */
export function scoreRun(order: { kind: KKind; w: number }[], origStart?: Map<number, number>, opts: { lead?: number; fridgeOpposite?: boolean } = {}): number {
  const lead = opts.lead ?? 0;
  let pen = 0, x = 0; const seg = order.map((u, i) => { const s = x; x += u.w; return { ...u, s, e: x, i }; });
  const find = (k: KKind) => seg.find((u) => u.kind === k);
  const counter = (u: { i: number }, dir: 1 | -1) => { let w = 0, j = u.i + dir; for (; j >= 0 && j < seg.length; j += dir) { const o = seg[j]!; if (o.kind === "work" || o.kind === "fill") w += o.w; else return w; } return j < 0 ? w + lead : w; };
  const hob = find("hob"), sink = find("sink"), fr = find("fridge"), pmm = find("pmm");
  if (hob && sink) {
    const lo = Math.min(hob.i, sink.i), hi = Math.max(hob.i, sink.i); let between = 0, blocked = false;
    for (let j = lo + 1; j < hi; j++) { const o = seg[j]!; if (o.kind === "work" || o.kind === "fill") between += o.w; else blocked = true; }
    if (blocked) between = 0; pen += Math.max(0, 600 - between) * 1.0 + Math.max(0, 900 - between) * 0.1;
    const dist = Math.abs((hob.s + hob.e) / 2 - (sink.s + sink.e) / 2); if (dist > 2400) pen += (dist - 2400) * 0.1;
  }
  if (hob) { const a = counter(hob, 1), b = counter(hob, -1); pen += Math.max(0, 300 - Math.min(a, b)) * 1.5 + Math.max(0, 400 - Math.max(a, b)) * 1.0; }
  if (sink) { const best = Math.max(counter(sink, 1), counter(sink, -1)); pen += Math.max(0, 400 - best) * 1.2 + Math.max(0, 600 - best) * 0.15; }
  if (fr) {
    const best = Math.max(counter(fr, 1), counter(fr, -1)); if (!opts.fridgeOpposite) pen += Math.max(0, 300 - best) * 3.0;
    if (hob) { const lo = Math.min(hob.i, fr.i), hi = Math.max(hob.i, fr.i); let between = 0; for (let j = lo + 1; j < hi; j++) between += seg[j]!.w; if (between < 300) pen += 500; }
  }
  if (hob && sink && fr) { const a = hob.i, b = sink.i, c = fr.i; if (!((a < b && b < c) || (c < b && b < a))) pen += 900; } // мойка между плитой и холодильником
  if (pmm && sink) { const gap = Math.abs(pmm.i - sink.i) === 1 ? 0 : Math.abs((pmm.s + pmm.e) / 2 - (sink.s + sink.e) / 2); if (gap) pen += 200 + gap / 5; }
  for (const u of seg) if ((u.kind === "fridge" || u.kind === "col") && u.i > 0 && u.i < seg.length - 1) pen += 150; // высокие модули — по краям линии
  if (hob) { const tall = seg.filter((u) => u.kind === "col" || u.kind === "fridge"); for (const t of tall) if (Math.abs(t.i - hob.i) === 1) pen += 250; } // не вплотную к плите
  if (origStart) for (const u of seg) { const o = origStart.get(u.i); if (o !== undefined) pen += Math.abs(u.s - o) / 20; }
  return pen;
}

function permutations<T>(a: T[]): T[][] { if (a.length <= 1) return [a]; const out: T[][] = []; a.forEach((x, i) => { for (const r of permutations([...a.slice(0, i), ...a.slice(i + 1)])) out.push([x, ...r]); }); return out; }

export function optimizeKitchenRun(p: Project, roomId: string): KitchenRunResult {
  const room = p.rooms.find((r) => r.id === roomId); if (!room?.outline) throw new Error(`комната ${roomId} не найдена`);
  const items = p.items.filter((i) => i.stage !== "demolition" && pointInPoly(i.pos, room.outline!)), { polys } = layout(p, items);
  const floorMods = polys.filter((q) => (q.item.z ?? 0) < 100 && kkind(q, polys));
  if (floorMods.length < 3) throw new Error("в комнате меньше трёх кухонных модулей");
  // направление линии: по большинству модулей; поперечная координата — медианная
  const axisOf = (q: Poly): "x" | "y" => (Math.abs(q.rx.x) > 0.5 ? "x" : "y");
  const nx = floorMods.filter((q) => axisOf(q) === "x").length, axis: "x" | "y" = nx >= floorMods.length - nx ? "x" : "y", lat = axis === "x" ? "y" : "x";
  const lats = floorMods.map((q) => q.item.pos[lat]).sort((a, b) => a - b), med = lats[Math.floor(lats.length / 2)]!;
  const run = floorMods.filter((q) => axisOf(q) === axis && Math.abs(q.item.pos[lat] - med) <= 200);
  const baseOf = (q: Poly) => { const w = sizeAlong(q.item, axis); void w; return q; };
  const units: Unit[] = run.map((q) => { const w = Math.max(...q.pts.map((a) => a[axis])) - Math.min(...q.pts.map((a) => a[axis])), start = Math.min(...q.pts.map((a) => a[axis])); return { id: q.item.id, kind: kkind(baseOf(q), polys)!, base: q.item, extras: [], w, start }; }).sort((a, b) => a.start - b.start);
  // всё, что стоит над/в колонне модуля: верхние шкафы, вытяжки, духовка, СВЧ, антресоль
  const used = new Set(units.map((u) => u.id));
  for (const q of polys) {
    if (used.has(q.item.id)) continue; const c = q.item.pos[axis], l = q.item.pos[lat];
    const u = units.find((v) => c >= v.start - 30 && c <= v.start + v.w + 30 && Math.abs(l - v.base.pos[lat]) <= 450 && ((q.item.z ?? 0) >= 700 || q.kind === "oven" || q.kind === "microwave"));
    if (u) { u.extras.push(q.item); used.add(q.item.id); }
  }
  // угловая заглушка поперёк линии у начала: сдвигает начало линии и сама служит столешницей рядом с первым модулем
  let s0 = Math.min(...units.map((u) => u.start)), lead = 0;
  for (const q of floorMods) { if (axisOf(q) === axis || q.kind !== "kitchen_base" || Math.abs(q.item.pos[lat] - med) > 450) continue; const a0 = Math.min(...q.pts.map((a) => a[axis])), a1 = Math.max(...q.pts.map((a) => a[axis])); if (a0 <= s0 + 20 && a1 > s0 - 150 && a1 - a0 < 900) { s0 = Math.max(s0, a1); lead = Math.max(lead, a1 - a0); } }
  const runEnd = Math.max(...units.map((u) => u.start + u.w));
  // конец линии — до стены/проёма: не дальше 400 мм от последнего модуля
  const dirv: Pt = axis === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 }; let s1 = runEnd;
  for (let t = 50; t <= 400; t += 50) { const pt = { x: units[0]!.base.pos.x, y: units[0]!.base.pos.y }; pt[axis] = runEnd + t; pt[lat] = med; if (pointInPoly(pt, room.outline!)) s1 = runEnd + t; else break; } void dirv;
  s1 = Math.min(s1, runEnd + 300);
  // поверхность напротив холодильника (стол или столешница в 0,6–1,4 м перед дверцей) заменяет столешницу рядом
  const frU = units.find((u) => u.kind === "fridge"), frP = frU ? polys.find((q) => q.item.id === frU.id) : undefined;
  const fridgeOpposite = !!frP && polys.some((t) => t !== frP && ["table", "table_round", "desk"].includes(t.kind) && (t.item.z ?? 0) < 100 && t.item.h >= 650 && t.item.h <= 950 && (() => { const g = polyGap(frP.pts, t.pts), v = { x: t.item.pos.x - frP.item.pos.x, y: t.item.pos.y - frP.item.pos.y }, l = Math.hypot(v.x, v.y) || 1; return g >= 600 && g <= 1400 && (v.x * frP.f.x + v.y * frP.f.y) / l > 0.6; })());
  const fillers = units.filter((u) => u.kind === "fill"), movable = units.filter((u) => u.kind !== "fill");
  const origIdx = new Map<string, number>(); units.forEach((u, i) => origIdx.set(u.id, i));
  const startFill = fillers.filter((u) => u.start < (s0 + runEnd) / 2), endFill = fillers.filter((u) => !startFill.includes(u));
  const widths = (ord: Unit[], extra: number) => { const nW = ord.filter((u) => u.kind === "work").length; return ord.map((u) => u.w + (u.kind === "work" && nW ? Math.min(extra / nW, 600) : 0)); };
  const total = (s1 - s0), fixedW = fillers.reduce((s, u) => s + u.w, 0), mw = movable.reduce((s, u) => s + u.w, 0), slack = Math.max(0, total - fixedW - mw);
  const build = (ord: Unit[]) => [...startFill, ...ord, ...endFill];
  const before = scoreRun(units.map((u) => ({ kind: u.kind, w: u.w })), new Map(units.map((u, i) => [i, u.start - s0])), { lead, fridgeOpposite });
  let best: Unit[] = movable, bestScore = Infinity;
  for (const perm of permutations(movable)) {
    const full = build(perm), ws = widths(full, slack), origStart = new Map<number, number>(); full.forEach((u, i) => origStart.set(i, u.start - s0));
    const sc = scoreRun(full.map((u, i) => ({ kind: u.kind, w: ws[i]! })), origStart, { lead, fridgeOpposite });
    if (sc < bestScore - 1e-6) { bestScore = sc; best = perm; }
  }
  const full = build(best), ws = widths(full, slack);
  // размещение: подряд от s0; фиксированные заглушки в начале остаются, остаток — в конец
  const place = new Map<string, { start: number; w: number }>(); let x = s0;
  full.forEach((u, i) => { place.set(u.id, { start: x, w: ws[i]! }); x += ws[i]!; });
  // применяем
  const changed = new Map<string, Item>(), moves: KitchenRunResult["moves"] = [];
  for (const u of units) {
    const to = place.get(u.id)!, delta = to.start - u.start, grow = to.w - u.w;
    if (Math.abs(delta) < 1 && Math.abs(grow) < 1) continue;
    const upd = (it: Item): Item => { let o = { ...it, pos: { ...it.pos } }; const sz = sizeAlong(it, axis); const widen = Math.abs(grow) > 1 && Math.abs(sz - u.w) <= 60; if (widen) o = setSizeAlong(o, axis, sz + grow); o.pos[axis] = it.pos[axis] + delta + (widen ? grow / 2 : 0); if (o.faceTo) o.faceTo = { ...o.faceTo, [axis]: o.faceTo[axis] + delta }; return o; };
    changed.set(u.base.id, upd(u.base)); for (const e of u.extras) changed.set(e.id, upd(e));
    moves.push({ id: u.base.id, name: u.base.name, delta });
  }
  // устройства на стенах линии (мойка, розетки, ПММ): сдвигаются вместе с модулем под ними
  const wallM = new Map(p.walls.map((w) => [w.id, w])), devicesMoved: string[] = [];
  const devices = p.devices.map((d) => {
    if (!("wall" in d.host)) return d; const w = wallM.get(d.host.wall); if (!w) return d; const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, wd = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    if (Math.abs(wd[axis]) < 0.9) return d; // стена не параллельна линии
    const pos = devicePos(d, wallM); if (!pos || Math.abs(pos[lat] - med) > 900) return d; const t = pos[axis];
    const u = units.find((v) => t >= v.start - 20 && t <= v.start + v.w + 20); if (!u) return d; const to = place.get(u.id)!, delta = to.start - u.start; if (Math.abs(delta) < 1) return d;
    devicesMoved.push(d.id); return { ...d, host: { ...d.host, offset: Math.max(0, d.host.offset + Math.sign(wd[axis]) * delta) } };
  });
  const project: Project = { ...p, items: p.items.map((i) => changed.get(i.id) ?? i), devices };
  const names: Record<KKind, string> = { work: "рабочая зона", pmm: "посудомойка", sink: "мойка", hob: "плита", fridge: "холодильник", col: "колонна (духовка)", fill: "заглушка" };
  return { project, order: full.map((u) => `${names[u.kind]} (${u.base.name})`), before, after: bestScore, moves, notes: [`ось линии: ${axis}, старт ${Math.round(s0)}, длина ${Math.round(total)} мм, запас ${Math.round(slack)} мм`], devicesMoved };
}
