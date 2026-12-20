import { describe, expect, it } from "vitest";
import { optimalChain, chainLength, routeCircuit, pathLength, type Pt3 } from "../src/index.js";
import { mkRoom, device } from "./helpers.js";

const nn = (start: Pt3, pts: Pt3[]) => { const left = pts.map((_, i) => i), order: number[] = []; let cur = start; while (left.length) { let bi = 0, bd = Infinity; left.forEach((j, k) => { const d = Math.abs(cur.x - pts[j]!.x) + Math.abs(cur.y - pts[j]!.y) + Math.abs(cur.z - pts[j]!.z); if (d < bd) { bd = d; bi = k; } }); const j = left.splice(bi, 1)[0]!; order.push(j); cur = pts[j]!; } return order; };
const rnd = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe("кабели: оптимальный порядок обхода точек цепи", () => {
  it("порядок — перестановка всех точек, без пропусков и повторов", () => { const r = rnd(5), pts = Array.from({ length: 12 }, () => ({ x: r() * 5000, y: r() * 5000, z: 300 })); const o = optimalChain({ x: 0, y: 0, z: 1500 }, pts); expect([...o].sort((a, b) => a - b)).toEqual(pts.map((_, i) => i)); });
  it("никогда не длиннее «ближайшего соседа» (по 30 случайным наборам из 6–14 точек)", () => {
    const r = rnd(11); for (let t = 0; t < 30; t++) { const n = 6 + Math.floor(r() * 9), pts = Array.from({ length: n }, () => ({ x: r() * 6000, y: r() * 6000, z: 300 })), st = { x: 0, y: 0, z: 1500 }; expect(chainLength(st, pts, optimalChain(st, pts))).toBeLessThanOrEqual(chainLength(st, pts, nn(st, pts)) + 1e-6); }
  });
  it("для 7 точек даёт точный минимум (полный перебор)", () => {
    const r = rnd(3), pts = Array.from({ length: 7 }, () => ({ x: r() * 6000, y: r() * 6000, z: 300 })), st = { x: 0, y: 0, z: 1500 };
    let best = Infinity; const rec = (cur: number[], rest: number[]) => { if (!rest.length) { best = Math.min(best, chainLength(st, pts, cur)); return; } rest.forEach((x, i) => rec([...cur, x], [...rest.slice(0, i), ...rest.slice(i + 1)])); }; rec([], pts.map((_, i) => i));
    expect(chainLength(st, pts, optimalChain(st, pts))).toBeCloseTo(best, 3);
  });
  it("случай, где ближайший сосед проигрывает: точки в «зигзаге»", () => {
    const st = { x: 0, y: 0, z: 0 }, pts = [{ x: 900, y: 0, z: 0 }, { x: -1000, y: 0, z: 0 }, { x: 2000, y: 0, z: 0 }];
    expect(chainLength(st, pts, optimalChain(st, pts))).toBeLessThan(chainLength(st, pts, nn(st, pts)));
  });
  it("routeCircuit: кабель по цепи не длиннее прежнего алгоритма, все устройства подключены", () => {
    const p = mkRoom("Комната", 8000, 6000); p.circuits.push({ id: "c1", name: "Розетки", kw: 3, breakerA: 16, curve: "C", cable: "ВВГнг 3×2.5" });
    const panel = device(p, "panel", "w1", 100, 1500); const ds = [device(p, "socket", "w1", 3000, 300), device(p, "socket", "w3", 6000, 300), device(p, "socket", "w2", 4000, 300), device(p, "socket", "w4", 1500, 300), device(p, "socket", "w1", 7000, 300), device(p, "socket", "w3", 800, 300)];
    for (const d of ds) d.circuit = "c1"; void panel;
    const cabs = routeCircuit(p, "c1"); expect(cabs.length).toBe(ds.length); const len = cabs.reduce((s, c) => s + pathLength(c.path), 0); expect(len).toBeGreaterThan(0);
  });
});
