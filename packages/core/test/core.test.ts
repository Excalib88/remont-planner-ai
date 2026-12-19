import { describe, expect, it } from "vitest";
import { Store, OpError, createProject, polygonArea, wallLength, wallPolygon, Project } from "../src/index.js";

const wall = (id: string, ax: number, ay: number, bx: number, by: number) => ({
  op: "add" as const, collection: "walls" as const,
  element: { id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: 100 },
});

describe("модель", () => {
  it("создаёт пустой проект с видами и валидной схемой", () => {
    const p = createProject("T");
    expect(Project.safeParse(p).success).toBe(true);
    expect(p.views.map((v) => v.id)).toContain("rough");
  });
  it("геометрия стены", () => {
    expect(wallLength({ a: { x: 0, y: 0 }, b: { x: 3000, y: 4000 } })).toBe(5000);
    const poly = wallPolygon({ a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, thickness: 200 });
    expect(polygonArea(poly)).toBeCloseTo(1000 * 200);
  });
});

describe("операции и история", () => {
  it("добавляет, обновляет, удаляет и откатывает", () => {
    const s = new Store();
    s.apply([wall("w1", 0, 0, 4000, 0)], "стена");
    expect(s.project.walls).toHaveLength(1);
    expect(s.project.walls[0]!.height).toBe(2700); // значение по умолчанию из схемы
    s.apply([{ op: "update", collection: "walls", id: "w1", patch: { thickness: 200 } }], "толщина");
    expect(s.project.walls[0]!.thickness).toBe(200);
    s.undo();
    expect(s.project.walls[0]!.thickness).toBe(100);
    s.redo();
    expect(s.project.walls[0]!.thickness).toBe(200);
    s.apply([{ op: "remove", collection: "walls", id: "w1" }]);
    expect(s.project.walls).toHaveLength(0);
    s.undo();
    expect(s.project.walls).toHaveLength(1);
  });
  it("транзакция атомарна: ошибка не оставляет следов", () => {
    const s = new Store();
    expect(() => s.apply([wall("w1", 0, 0, 1, 0), wall("w1", 0, 0, 1, 0)])).toThrow(OpError);
    expect(s.project.walls).toHaveLength(0);
    expect(s.history()).toHaveLength(0);
  });
  it("отклоняет неверные данные", () => {
    const s = new Store();
    expect(() => s.apply([{ op: "add", collection: "walls", element: { id: "x", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, thickness: -5 } }])).toThrow(OpError);
  });
  it("одна транзакция откатывается целиком", () => {
    const s = new Store();
    s.apply([wall("a", 0, 0, 1000, 0), wall("b", 1000, 0, 1000, 1000)], "две стены");
    expect(s.project.walls).toHaveLength(2);
    s.undo();
    expect(s.project.walls).toHaveLength(0);
  });
  it("уведомляет подписчиков", () => {
    const s = new Store();
    const seen: string[] = [];
    s.subscribe((_, l) => seen.push(l));
    s.apply([wall("a", 0, 0, 1, 0)], "стена");
    s.undo();
    expect(seen).toEqual(["стена", "отмена: стена"]);
  });
});

import { snapPoint, constrainOrtho, gridStep, hitWall, openingOffset, wallPolygonJoined, withLength, rectCorners, calibrationFactor } from "../src/index.js";
describe("редактор: привязки и построение", () => {
  const walls = [{ id: "w1", a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 100 }] as never;
  it("узел сильнее сетки", () => {
    const s = snapPoint({ x: 3950, y: 30 }, { walls }, { radius: 100, grid: 100 });
    expect(s.kind).toBe("node"); expect(s.p).toEqual({ x: 4000, y: 0 });
    expect(snapPoint({ x: 1234, y: 777 }, { walls }, { radius: 20, grid: 100 }).p).toEqual({ x: 1200, y: 800 });
  });
  it("ортогонализация", () => {
    expect(constrainOrtho({ x: 0, y: 0 }, { x: 1000, y: 30 })).toEqual({ x: 1000, y: 0 });
    expect(constrainOrtho({ x: 0, y: 0 }, { x: 1000, y: 400 })).toEqual({ x: 1000, y: 400 });
    expect(constrainOrtho({ x: 0, y: 0 }, { x: 1000, y: 400 }, { force: true })).toEqual({ x: 1000, y: 0 });
  });
  it("длина с клавиатуры и прямоугольник", () => {
    expect(withLength({ x: 0, y: 0 }, { x: 10, y: 0 }, 3450)).toEqual({ x: 3450, y: 0 });
    expect(rectCorners({ x: 0, y: 0 }, { x: 4, y: 3 })).toHaveLength(4);
  });
  it("шаг сетки по масштабу", () => {
    expect(gridStep(1)).toBe(10); expect(gridStep(0.1)).toBe(100); expect(gridStep(0.01)).toBe(1000);
  });
  it("попадание в стену и положение проёма", () => {
    expect(hitWall({ walls }, { x: 1500, y: 40 }, 20)).toMatchObject({ wall: "w1", offset: 1500 });
    expect(hitWall({ walls }, { x: 1500, y: 400 }, 20)).toBeNull();
    expect(openingOffset(4000, 100, 900)).toBe(0);
    expect(openingOffset(4000, 3900, 900)).toBe(3100);
  });
  it("угол достраивается", () => {
    const L = [
      { id: "a", a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, thickness: 200 },
      { id: "b", a: { x: 1000, y: 0 }, b: { x: 1000, y: 1000 }, thickness: 100 },
    ] as never;
    const xs = wallPolygonJoined((L as unknown as never[])[0]!, L).map((q: { x: number }) => q.x);
    expect(Math.max(...xs)).toBe(1050);
  });
  it("калибровка подложки", () => {
    expect(calibrationFactor({ x: 0, y: 0 }, { x: 100, y: 0 }, 3000)).toBe(30);
  });
});

import { routePath, pathLength, routeCircuit, cableTotals, wallBoxes, devicePos3 } from "../src/index.js";
describe("электрика и 3D", () => {
  it("трасса идёт вверх, по потолку и вниз", () => {
    const path = routePath({ x: 0, y: 0, z: 300 }, { x: 3000, y: 2000, z: 900 }, 2700);
    expect(path[1]!.z).toBe(2600);
    expect(pathLength(path)).toBeCloseTo(2300 + 3000 + 2000 + 1700);
  });
  it("цепь собирается цепочкой и считаются метры", () => {
    const s = new Store();
    s.apply([
      { op: "add", collection: "walls", element: { id: "w1", a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 100 } },
      { op: "add", collection: "circuits", element: { id: "С1", name: "розетки", kw: 2, breakerA: 16, cable: "ВВГнг 3×2,5" } },
      { op: "add", collection: "devices", element: { id: "d1", type: "socket", host: { wall: "w1", offset: 1000, z: 300 }, circuit: "С1" } },
      { op: "add", collection: "devices", element: { id: "d2", type: "socket", host: { wall: "w1", offset: 4000, z: 300 }, circuit: "С1" } },
    ]);
    const cables = routeCircuit(s.project, "С1");
    expect(cables).toHaveLength(1);
    s.apply(cables.map((c) => ({ op: "add" as const, collection: "cables" as const, element: c })));
    const t = cableTotals(s.project, 10, 150);
    expect(t.byCable["ВВГнг 3×2,5"]!.count).toBe(1);
    expect(t.totalMeters).toBeGreaterThan(5);
  });
  it("стена режется вокруг проёма", () => {
    const s = new Store();
    s.apply([
      { op: "add", collection: "walls", element: { id: "w1", a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 100 } },
      { op: "add", collection: "openings", element: { id: "o1", wall: "w1", kind: "window", offset: 1000, width: 1000, height: 1400, sill: 900 } },
    ]);
    const kinds = wallBoxes(s.project, s.project.walls[0]!).map((b) => b.kind).sort();
    expect(kinds).toEqual(["lintel", "sill", "wall", "wall"]);
    expect(devicePos3(s.project, { id: "x", type: "socket", host: { wall: "w1", offset: 500, z: 300 } } as never)!.z).toBe(300);
  });
});

import { routePipes, pipeTotals, fixtureBox } from "../src/index.js";
describe("вода и отопление", () => {
  it("трубы идут от стояка к приборам, считаются метры", () => {
    const s = new Store();
    s.apply([
      { op: "add", collection: "walls", element: { id: "w1", a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 100 } },
      { op: "add", collection: "devices", element: { id: "r1", type: "riser", host: { pos: { x: 100, y: 500, z: 0 } } } },
      { op: "add", collection: "devices", element: { id: "t1", type: "toilet", host: { wall: "w1", offset: 3000, z: 300 } } },
      { op: "add", collection: "devices", element: { id: "b1", type: "bath", host: { wall: "w1", offset: 1000, z: 300 } } },
    ]);
    const pipes = routePipes(s.project);
    expect(pipes.map((x) => x.system).sort()).toEqual(["cold", "cold", "hot", "sewer", "sewer"]);
    expect(pipes.find((x) => x.system === "sewer" && x.fixture === "t1")!.d).toBe(110);
    s.apply(pipes.map((x) => ({ op: "add" as const, collection: "pipes" as const, element: x })));
    expect(pipeTotals(s.project).bySystem.cold!.meters).toBeGreaterThan(5);
    expect(fixtureBox(s.project, s.project.devices[2]!)!.w).toBe(1700);
  });
  it("без стояка — понятная ошибка", () => {
    expect(() => routePipes(new Store().project)).toThrow(/стояк/);
  });
});

import { tileLayout, checkProject, panelCalc, sizeCircuit, drawingPackageHtml, toDxf } from "../src/index.js";
function roomProject() {
  const s = new Store();
  const W = (id: string, a: [number, number], b: [number, number]) => ({ op: "add" as const, collection: "walls" as const, element: { id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 100 } });
  s.apply([W("a", [0, 0], [3000, 0]), W("b", [3000, 0], [3000, 2000]), W("c", [3000, 2000], [0, 2000]), W("d", [0, 2000], [0, 0]),
    { op: "add", collection: "rooms", element: { id: "r", name: "Ванная", walls: ["a", "b", "c", "d"], outline: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 2000 }, { x: 0, y: 2000 }] } }]);
  return s;
}
describe("плитка, нормы, щит, чертежи", () => {
  it("раскладка плитки 600×600 в 3×2 м: от угла 5×4 с подрезкой", () => {
    const t = tileLayout(roomProject().project, "r", { w: 600, h: 600, joint: 0, start: "corner", reservePct: 10 });
    expect(t.full).toBe(15); expect(t.cut).toBe(5); expect(t.withReserve).toBe(Math.ceil(20 * 1.1));
    const c = tileLayout(roomProject().project, "r", { w: 600, h: 600, joint: 2, start: "center" });
    expect(c.cut).toBeGreaterThan(0);
  });
  it("щит: автомат подбирается по мощности", () => {
    expect(sizeCircuit(3.5).breakerA).toBe(20); expect(sizeCircuit(7.2).breakerA).toBe(40);
    const s = roomProject(); s.apply([{ op: "add", collection: "circuits", element: { id: "K1", name: "Розетки", kw: 3.5, breakerA: 10, curve: "C", cable: "ВВГнг(А)-LS 3×2,5" } }]);
    const calc = panelCalc(s.project); expect(calc.warnings.length).toBe(1); expect(calc.phases).toBe(1);
  });
  it("нормы: автомат больше кабеля и розетка у ванны — ошибки", () => {
    const s = roomProject();
    s.apply([{ op: "add", collection: "circuits", element: { id: "K1", name: "Розетки", kw: 3, breakerA: 32, curve: "C", cable: "ВВГнг(А)-LS 3×2,5" } },
      { op: "add", collection: "devices", element: { id: "b", type: "bath", host: { wall: "a", offset: 1000, z: 300, room: "r" } } },
      { op: "add", collection: "devices", element: { id: "s", type: "socket", circuit: "K1", host: { wall: "a", offset: 1100, z: 300, room: "r" } } }]);
    const f = checkProject(s.project);
    expect(f.some((x) => x.severity === "error" && /автомат/.test(x.message))).toBe(true);
    expect(f.some((x) => x.severity === "error" && /0,6 м/.test(x.message))).toBe(true);
  });
  it("комплекты чертежей и DXF формируются", () => {
    const s = roomProject();
    for (const r of ["electrician", "plumber", "tiler", "doors", "all"] as const) expect(drawingPackageHtml(s.project, r)).toContain("<svg");
    expect(toDxf(s.project)).toContain("WALLS");
  });
});

import { estimate, DEFAULT_PRICES, estimateToCsv } from "../src/index.js";
describe("смета", () => {
  it("считает материалы и работы по ведомости, учитывает ручные позиции и отделку стен", () => {
    const s = roomProject();
    s.apply([{ op: "add", collection: "rooms", element: { id: "k", name: "Спальня", walls: ["a", "b", "c", "d"], outline: [{ x: 0, y: 3000 }, { x: 3000, y: 3000 }, { x: 3000, y: 5000 }, { x: 0, y: 5000 }] } },
      { op: "add", collection: "extras", element: { id: "x1", name: "Вывоз мусора", qty: 1, price: 15000, unit: "рейс", type: "work", section: "Прочее" } }]);
    const e = estimate(s.project, DEFAULT_PRICES, { wall: "paint", contingencyPct: 10 });
    expect(e.lines.some((l) => l.rule === "m-floor" && l.sum > 0)).toBe(true);
    expect(e.lines.some((l) => l.rule === "w-floor-tile")).toBe(true);
    expect(e.lines.some((l) => l.rule === "m-wallpaper")).toBe(false);
    expect(estimate(s.project, DEFAULT_PRICES, { wall: "wallpaper" }).lines.some((l) => l.rule === "m-wallpaper")).toBe(true);
    expect(e.total).toBe(e.materials + e.works + e.contingency);
    expect(e.lines.find((l) => l.manual)!.sum).toBe(15000);
    expect(estimateToCsv(e)).toContain("ИТОГО");
  });
});

import { wallTileLayouts } from "../src/index.js";
describe("плитка по стенам", () => {
  it("делит стены комнаты на листы, вычитает дверной проём и считает подрезку", () => {
    const s = roomProject();
    const r = s.project.rooms[0]!;
    const sheets = wallTileLayouts(s.project, r.id, { w: 300, h: 600, joint: 2, start: "corner", vstart: "floor", bond: 0 });
    expect(sheets.length).toBeGreaterThanOrEqual(3);
    for (const sh of sheets) { expect(sh.total).toBe(sh.full + sh.cut); expect(sh.cells.length).toBe(sh.total); expect(sh.length).toBeGreaterThan(300); }
    const withDoor = sheets.find((x) => x.openings.some((o) => o.kind === "door"));
    if (withDoor) expect(withDoor.cells.every((c) => !(c.u >= withDoor.openings[0]!.u0 && c.u + c.w <= withDoor.openings[0]!.u1 && c.v + c.h <= withDoor.openings[0]!.v1))).toBe(true);
  });
});

import { wallTileAnchor } from "../src/index.js";
describe("привязка плитки 3D к листам", () => {
  it("сетка текстуры совпадает с плитками на листе (по модулю шага)", () => {
    const s = roomProject(); const r = s.project.rooms[0]!;
    for (const start of ["center", "corner"] as const) {
      s.apply([{ op: "update", collection: "rooms", id: r.id, patch: { wallTileStart: start, wallTile: "300x600x2" } }]);
      const sheets = wallTileLayouts(s.project, r.id);
      for (const sh of sheets) {
        const edge = r.outline!.findIndex((q) => q.x === sh.a.x && q.y === sh.a.y), an = wallTileAnchor(s.project, r.id, edge)!;
        const sx = 302;
        for (const c of sh.cells.filter((x) => x.v === 0)) {
          const tLeft = sh.flipped ? sh.length - (c.u + c.w) : c.u, d = (((tLeft - an.tLeft) % sx) + sx) % sx;
          expect(Math.min(d, sx - d)).toBeLessThan(0.01);
        }
      }
    }
  });
});

import { audit, KB } from "../src/index.js";
describe("аудит планировки", () => {
  it("правила уникальны, у каждой автоматической проверки есть источник, аудит работает на тестовом проекте", () => {
    expect(new Set(KB.map((r) => r.id)).size).toBe(KB.length);
    for (const r of KB) { expect(r.source.length).toBeGreaterThan(3); expect(r.fix.length).toBeGreaterThan(3); }
    const a = audit(roomProject().project);
    expect(a.counts.error + a.counts.warn + a.counts.info).toBe(a.findings.length);
    expect(a.manual.every((m) => !m.auto)).toBe(true);
  });
});
