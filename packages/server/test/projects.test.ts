import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "@rpai/core";
import { ProjectManager } from "../src/projects.js";

describe("проекты и пресеты", () => {
  it("создание, переключение, автосохранение, удаление", () => {
    const dir = mkdtempSync(join(tmpdir(), "rpai-"));
    const store = new Store(); const m = new ProjectManager(store, dir, join(dir, "a.rpai.json"));
    store.apply([{ op: "add", collection: "walls", element: { id: "w1", a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, thickness: 100 } }]);
    m.create("Вторая");
    expect(store.project.walls.length).toBe(0); expect(m.list().length).toBe(2);
    m.open("a"); expect(store.project.walls.length).toBe(1);
    expect(() => m.remove("a")).toThrow(/Текущий/);
    m.remove("Вторая"); expect(m.list().length).toBe(1);
    m.saveAs("Копия"); expect(store.project.walls.length).toBe(1); expect(existsSync(join(dir, "Копия.rpai.json"))).toBe(true);
  });
  it("пользовательские пресеты", () => {
    const dir = mkdtempSync(join(tmpdir(), "rpai-")); const m = new ProjectManager(new Store(), dir, join(dir, "a.rpai.json"));
    const p = m.savePreset({ name: "Мой стол", kind: "desk", w: 1500, d: 700, h: 740 });
    expect(m.presets().user.map((x) => x.name)).toEqual(["Мой стол"]); expect(m.presets().builtin.length).toBeGreaterThan(30);
    m.deletePreset(p.id); expect(m.presets().user.length).toBe(0);
  });
});
