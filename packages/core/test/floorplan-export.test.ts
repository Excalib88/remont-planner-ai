import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project } from "../src/index.js";
import { toFloorplan } from "../../../scripts/export-floorplan.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));

describe("экспорт во входные файлы floorplan-to-3d-house", () => {
  const { layout, project, site } = toFloorplan(load());
  it("метры, стены по осям, ничего лишнего: 40 стен, 10 комнат", () => {
    expect(layout.walls.length).toBe(40); expect(layout.rooms.length).toBe(10);
    for (const w of layout.walls) { expect(w.a[0] === w.b[0] || w.a[1] === w.b[1], String(w.tag)).toBe(true); expect(w.t).toBeGreaterThanOrEqual(0.01); expect(w.t).toBeLessThan(0.6); expect(w.h).toBeCloseTo(2.7, 3); }
  });
  it("в проёмах нет дублей (плагин падает на двух проёмах в одном месте)", () => {
    for (const w of layout.walls) { const keys = (w.ops as { o: number; w: number }[]).map((o) => `${o.o}|${o.w}`); expect(new Set(keys).size, String(w.tag)).toBe(keys.length); }
  });
  it("у каждой двери есть петля и сторона открывания в допустимых буквах, у окон и проёмов — нет", () => {
    for (const w of layout.walls) for (const o of w.ops as Record<string, unknown>[]) {
      if (o.kind === "door") { expect("nsew".includes(String(o.hinge))).toBe(true); expect("nsew".includes(String(o.side))).toBe(true); } else { expect(o.hinge).toBeUndefined(); }
      expect((o.head as number) - (o.sill as number)).toBeGreaterThan(0.3);
    }
  });
  it("дверь в детскую ванную открывается в прихожую (комната из данных проёма)", () => {
    const p = load(), o9 = p.openings.find((o) => o.id === "o9")!, w = layout.walls.find((x) => x.tag === o9.wall)!, op = (w.ops as { o: number; side?: string }[]).find((x) => x.o === o9.offset / 1000)!;
    expect(op.side).toBe("s"); // прихожая южнее стены w14
  });
  it("мебель — только напольная, прямоугольники в метрах внутри габаритов квартиры", () => {
    expect(layout.furniture.length).toBeGreaterThan(20);
    for (const f of layout.furniture) { expect(f.b[2]!).toBeGreaterThan(f.b[0]!); expect(f.b[3]!).toBeGreaterThan(f.b[1]!); expect(f.y0).toBeLessThan(0.5); expect(f.b[0]!).toBeGreaterThan(-1); expect(f.b[2]!).toBeLessThan(8.5); }
  });
  it("широта задана (без неё плагин не строит страницу), адрес не передаётся", () => {
    expect(project.location.lat).not.toBeNull(); expect(project.location.address).toBeNull(); expect(project.show_address_on_page).toBe(false);
    expect(site.boundary.length).toBe(4);
  });
  it("рельеф плоский и конечный (иначе в 3D NaN)", () => {
    for (const v of Object.values(layout.grading)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe("камеры изнутри для страницы плагина", () => {
  const { project } = toFloorplan(load()) as unknown as { project: { views: Record<string, { pos: number[]; tgt: number[] }>; walk_spawn: number[] } };
  it("обход стартует внутри квартиры (в прихожей), а не на улице", () => {
    const [x, z] = project.walk_spawn as [number, number]; expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(7.32); expect(z).toBeGreaterThan(0); expect(z).toBeLessThan(13.15);
  });
  it("виды «Кухня-гостиная» и «Прихожая» — на уровне глаз внутри габаритов, взгляд направлен внутрь", () => {
    for (const k of ["street", "garden"]) { const v = project.views[k]!; expect(v.pos[1]).toBeCloseTo(1.6, 3); expect(v.pos[0]!).toBeGreaterThan(0); expect(v.pos[0]!).toBeLessThan(7.32); expect(v.pos[2]!).toBeGreaterThan(0); expect(v.pos[2]!).toBeLessThan(13.15); }
  });
  it("общий вид и «сверху» смотрят на центр квартиры", () => {
    for (const k of ["aerial", "interior", "top"]) { const t = project.views[k]!.tgt; expect(t[0]!).toBeCloseTo(3.66, 1); expect(t[2]!).toBeCloseTo(6.575, 1); }
  });
});
