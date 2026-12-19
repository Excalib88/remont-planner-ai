import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, planElements, planLayers, deviceLayer } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const svg = (p: Project, hide: string[] = []) => planElements(p, "all", { hide }).els.join("");
const ALL = ["rooms", "labels", "walls", "openings", "furniture", "sockets", "switches", "lights", "lowv", "panel", "cables", "cold", "hot", "sewer", "heating", "fixtures"];

describe("слои 2D-плана: включение и выключение", () => {
  it("список слоёв только непустые, у каждого есть цвет, пояснение и счётчик", () => {
    const ls = planLayers(load());
    expect(ls.length).toBeGreaterThan(5);
    for (const l of ls) { expect(l.count).toBeGreaterThan(0); expect(l.color).toMatch(/^#/); expect(l.about.length).toBeGreaterThan(5); expect(ALL).toContain(l.id); }
  });
  it("отключённый слой пропадает из плана, остальные остаются", () => {
    const p = load();
    const full = svg(p);
    expect(full).toContain("data-wall");
    expect(full).toContain("data-item");
    expect(svg(p, ["walls"])).not.toContain("data-wall");
    expect(svg(p, ["walls"])).toContain("data-item");
    expect(svg(p, ["furniture"])).not.toContain("data-item");
    expect(svg(p, ["furniture"])).toContain("data-wall");
    expect(svg(p, ["openings"])).not.toContain("data-open");
    expect(svg(p, ["sockets"]).match(/data-dev=/g)?.length ?? 0).toBeLessThan(full.match(/data-dev=/g)!.length);
  });
  it("кабели (красные линии) отдельным слоем с подсказкой", () => {
    const p = planLayers(load());
    const cab = p.find((l) => l.id === "cables");
    if (cab) {
      const pr = load();
      const e = planElements(pr, "all").els.join("");
      expect(e).toContain("Кабель");
      expect(planElements(pr, "all", { hide: ["cables"] }).els.join("")).not.toContain("Кабель");
    }
  });
  it("если скрыть все слои, остаётся пустой план", () => {
    const p = load();
    const e = planElements(p, "all", { hide: ALL }).els.join("");
    expect(e).not.toContain("<polygon");
    expect(e).not.toContain("<circle");
    expect(e).not.toContain("<rect");
    expect(e).not.toContain("<polyline");
    expect(e).not.toContain("<text");
  });
  it("устройства раскладываются по слоям", () => {
    expect(deviceLayer("socket")).toBe("sockets");
    expect(deviceLayer("socket2")).toBe("sockets");
    expect(deviceLayer("switch")).toBe("switches");
    expect(deviceLayer("light_ceiling")).toBe("lights");
    expect(deviceLayer("lan")).toBe("lowv");
    expect(deviceLayer("toilet")).toBe("fixtures");
    expect(deviceLayer("panel")).toBe("panel");
  });
  it("без hide план такой же, как раньше (по умолчанию всё видно)", () => {
    const p = load();
    expect(planElements(p, "all", { hide: [] }).els).toEqual(planElements(p, "all").els);
  });
});

import { inferKind, layout, audit } from "../src/index.js";

describe("кабинет: рабочее место (замечания пользователя)", () => {
  const it_ = (p: Project, id: string) => p.items.find((i) => i.id === id)!;
  it("мониторы, системник, ноутбук и принтер имеют свои виды, а не «коробка»", () => {
    expect(inferKind('Монитор 27" №1', 750, 420)).toBe("monitor");
    expect(inferKind("Системный блок ПК", 0, 450)).toBe("pc");
    expect(inferKind("Ноутбук (место)", 750, 25)).toBe("laptop");
    expect(inferKind("3D-принтер", 750, 450)).toBe("printer3d");
    expect(inferKind("Компьютерный стул", 0, 1150)).toBe("office_chair");
    // стол для принтера остаётся столом
    expect(inferKind("Стол для 3D-принтера", 0, 750)).toBe("table");
  });
  it("в демо у каждого предмета рабочего места свой вид", () => {
    const p = load();
    for (const [id, k] of [["i57", "office_chair"], ["i58", "monitor"], ["i59", "monitor"], ["i60", "pc"], ["i61", "laptop"], ["i62", "printer3d"]] as const)
      expect(it_(p, id).kind ?? inferKind(it_(p, id).name, it_(p, id).z, it_(p, id).h)).toBe(k);
  });
  it("стол кабинета угловой: главная часть и боковое крыло, стыкуются без зазора", () => {
    const p = load(), a = it_(p, "i7"), b = it_(p, "i8");
    expect(a.variant).toBe("main"); expect(b.variant).toBe("wing");
    expect(a.h).toBe(b.h);
    const aBottom = a.pos.y + a.d / 2, bTop = b.pos.y - b.d / 2;
    expect(Math.abs(aBottom - bTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.pos.x - a.w / 2 - (b.pos.x - b.w / 2))).toBeLessThanOrEqual(1); // общая западная кромка
  });
  it("стул смотрит на мониторы, а не на окно; ошибка ловится, если развернуть", () => {
    const p = load(), chair = it_(p, "i57"), mon = it_(p, "i58");
    const c = layout(p, p.items).polys.find((q) => q.item.id === "i57")!;
    const v = { x: mon.pos.x - chair.pos.x, y: mon.pos.y - chair.pos.y }, l = Math.hypot(v.x, v.y);
    expect((v.x * c.f.x + v.y * c.f.y) / l).toBeGreaterThan(0.9);
    // если стул развернуть к окну (на север стена с окном — он смотрел бы на стену) — скалярное произведение падает
    chair.faceTo = { x: chair.pos.x, y: chair.pos.y + 1000 };
    const c2 = layout(p, p.items).polys.find((q) => q.item.id === "i57")!;
    expect((v.x * c2.f.x + v.y * c2.f.y) / l).toBeLessThan(0);
  });
  it("мониторы и системник повёрнуты экраном к стулу", () => {
    const p = load(), chair = it_(p, "i57");
    const pc = layout(p, p.items).polys.find((x) => x.item.id === "i60")!;
    expect(pc.f.y).toBeGreaterThan(0.9); // системник под столом: лицо в комнату (на юг), а не в стену
    for (const id of ["i58", "i59"]) {
      const m = it_(p, id), q = layout(p, p.items).polys.find((x) => x.item.id === id)!;
      const v = { x: chair.pos.x - m.pos.x, y: chair.pos.y - m.pos.y }, l = Math.hypot(v.x, v.y);
      expect((v.x * q.f.x + v.y * q.f.y) / l, id).toBeGreaterThan(0.9);
    }
  });
  it("аудит после замены видов: ошибок нет", () => { expect(audit(load()).counts.error).toBe(0); });
});

describe("2D по умолчанию показывает всё (замечание: «не вижу мебель и сантехнику»)", () => {
  it("вид all: стены, мебель, сантехника, розетки, кабели, трубы; демонтаж скрыт", () => {
    const p = load(), e = planElements(p, "all").els.join("");
    expect(e).toContain("data-wall"); expect(e).toContain("data-item"); expect(e).toContain("data-dev"); expect(e).toContain("Кабель");
    expect(e).toMatch(/Унитаз|Ванна|Раковина/); // сантехприборы (подсказки title)
    expect(e).toContain("<polyline"); // трубы и кабели
  });
  it("вид «Чистовой» без мебели — это его определение, а не вид по умолчанию; «Мебель» без электрики", () => {
    const p = load();
    expect(planElements(p, "finish").els.join("")).not.toContain("data-item");
    expect(planElements(p, "furniture").els.join("")).toContain("data-item");
  });
  it("вид all не показывает демонтируемые стены", () => {
    const p = load(); p.walls[0]!.stage = "demolition";
    expect(planElements(p, "all").els.join("")).not.toContain(`data-wall="${p.walls[0]!.id}"`);
  });
});
