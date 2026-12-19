import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { polygonArea, wallLength } from "@rpai/core";
import { importLegacy } from "../src/index.js";

const src = JSON.parse(readFileSync(new URL("../../../examples/kv337/project.legacy.json", import.meta.url), "utf-8"));

describe("импорт старого project.json", () => {
  const { project, warnings } = importLegacy(src);
  it("переносит все комнаты, проёмы, мебель и точки", () => {
    expect(project.rooms).toHaveLength(src.rooms.length);
    expect(project.items.length).toBeGreaterThanOrEqual(src.items.length);
    expect(warnings.filter((w) => w.includes("не найден"))).toEqual([]);
    expect(project.openings).toHaveLength(src.openings.length);
    expect(project.devices).toHaveLength(src.points.length);
  });
  it("площади комнат совпадают с исходными", () => {
    for (const r of src.rooms) {
      const orig = polygonArea(r.poly.map(([x, y]: number[]) => ({ x, y })));
      const got = polygonArea(project.rooms.find((x) => x.id === r.id)!.outline!);
      expect(got).toBeCloseTo(orig, 0);
    }
  });
  it("стены ортогональны, толщины разумны, проёмы укладываются в стену", () => {
    for (const w of project.walls) {
      expect(w.a.x === w.b.x || w.a.y === w.b.y).toBe(true);
      expect(w.thickness).toBeGreaterThan(0);
      expect(w.thickness).toBeLessThanOrEqual(700);
    }
    for (const o of project.openings) {
      const w = project.walls.find((x) => x.id === o.wall)!;
      expect(o.offset + o.width).toBeLessThanOrEqual(wallLength(w) + 1);
    }
  });
  it("у каждой комнаты не меньше трёх стен", () => {
    for (const r of project.rooms) expect(r.walls.length).toBeGreaterThanOrEqual(3);
  });
});

import { billOfMaterials, routeCircuit } from "@rpai/core";
describe("ведомость материалов", () => {
  it("считает пол, стены и кабель по демо-квартире", () => {
    const { project } = importLegacy(src);
    for (const c of project.circuits) project.cables.push(...routeCircuit(project, c.id));
    const bill = billOfMaterials(project);
    const get = (s: string) => bill.find((l) => l.item.startsWith(s))!;
    expect(get("Покрытие пола").qty).toBeGreaterThan(50);
    expect(get("Плитка пола").qty).toBeGreaterThan(5);
    expect(get("Плинтус").qty).toBeGreaterThan(30);
    expect(bill.some((l) => l.item.startsWith("Кабель"))).toBe(true);
    expect(get("Двери").qty + get("Проходы").qty).toBeGreaterThan(5);
  });
});
