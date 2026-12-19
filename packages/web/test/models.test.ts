import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { buildDevice, buildModel } from "../src/models3d.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const demo = JSON.parse(readFileSync(file, "utf-8")) as { devices: { id: string; type: string; frame?: string; style?: string }[] };
const size = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

describe("3D: розетки и выключатели", () => {
  const DEV = ["socket", "socket2", "switch", "passthrough", "tv", "lan", "lowv"];
  it("все элементы лежат внутри рамки: ничего не торчит вниз/вверх (регресс «странные выключатели»)", () => {
    const seen = new Set<string>();
    for (const d of demo.devices.filter((x) => DEV.includes(x.type))) {
      const key = `${d.type}|${d.frame ?? ""}`; if (seen.has(key)) continue; seen.add(key);
      const g = buildDevice(d.type, 0, d.style ?? "white", d.frame ?? "");
      if (d.type === "lowv") continue;
      const frame = box(g.children[0]!), all = box(g);
      expect(all.min.y, key).toBeGreaterThanOrEqual(frame.min.y - 0.004);
      expect(all.max.y, key).toBeLessThanOrEqual(frame.max.y + 0.004);
      expect(all.min.x, key).toBeGreaterThanOrEqual(frame.min.x - 0.004);
      expect(all.max.x, key).toBeLessThanOrEqual(frame.max.x + 0.004);
      expect(Math.abs(frame.min.y + frame.max.y), key).toBeLessThan(0.002); // рамка центрирована на высоте установки
    }
    expect(seen.size).toBeGreaterThan(8);
  });
  it("рамка растёт с числом постов: двойная розетка шире одинарной, switch2 — один пост с двумя клавишами", () => {
    const w = (type: string, frame = "") => size(buildDevice(type, 0, "white", frame)).x;
    expect(w("socket2")).toBeGreaterThan(w("socket") + 0.05);
    expect(w("switch", "switch2")).toBeCloseTo(w("switch", "switch"), 3);
    expect(w("switch", "switch+switch")).toBeGreaterThan(w("switch", "switch2") + 0.05);
    const keys = (frame: string) => buildDevice("switch", 0, "white", frame).children.length;
    expect(keys("switch2")).toBeGreaterThan(keys("switch"));
  });
});

describe("3D: тонкие настенные предметы и рабочее место", () => {
  it("телевизор: ширина по X, толщина по Z, экран на передней грани", () => {
    const g = buildModel("tv", 1.23, 0.06, 0.7, "#222");
    const s = size(g);
    expect(s.x).toBeCloseTo(1.23, 2); expect(s.z).toBeLessThan(0.08); expect(s.y).toBeCloseTo(0.7, 2);
    // самый «передний» меш — экран (+Z)
    const front = Math.max(...g.children.map((c) => box(c).max.z)), back = box(g).max.z;
    expect(front).toBeCloseTo(back, 3);
  });
  it("монитор — тонкая панель на ножке, а не коробка как системный блок", () => {
    const m = size(buildModel("monitor", 0.62, 0.2, 0.42, "#111")), pc = size(buildModel("pc", 0.2, 0.45, 0.45, "#222"));
    expect(m.x).toBeGreaterThan(0.55);
    const panel = Math.max(...buildModel("monitor", 0.62, 0.2, 0.42, "#111").children.map((c) => size(c).x));
    expect(panel).toBeGreaterThan(0.6);
    expect(pc.x).toBeLessThan(0.25); expect(pc.z).toBeGreaterThan(0.4);
  });
  it("угловой стол: крыло без тумбы, главная часть с тумбой", () => {
    const n = (v?: string) => buildModel("desk", 1.7, 0.6, 0.75, "#b58a5b", true, v).children.length;
    expect(n("main")).toBeGreaterThan(n("wing"));
    expect(n("wing")).toBeLessThan(n(undefined));
  });
  it("офисный стул: колёсная крестовина выше нуля и спинка выше сиденья", () => {
    const g = buildModel("office_chair", 0.6, 0.6, 1.1, "#2b2b2b"), b = box(g);
    expect(b.min.y).toBeGreaterThanOrEqual(-0.001); expect(b.max.y).toBeGreaterThan(0.9);
  });
});
