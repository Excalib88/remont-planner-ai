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
