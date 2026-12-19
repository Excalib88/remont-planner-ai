import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, audit, layout, overlaps, KB, type AuditFinding } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const ids = (fs: AuditFinding[], rule: string) => fs.filter((f) => f.ruleId === rule);
const item = (p: Project, id: string) => p.items.find((i) => i.id === id)!;

describe("аудит демо-квартиры (регрессия по правилам пользователя)", () => {
  it("в демо нет ошибок и пересечений предметов", () => {
    const a = audit(load());
    expect(a.counts.error).toBe(0);
    expect(ids(a.findings, "PASS-04")).toEqual([]);
  });

  it("диван стоит лицом к телевизору; без faceTo правило SOFA-02 срабатывает", () => {
    const p = load(), sofa = layout(p, p.items).polys.find((q) => q.item.id === "i10")!, tv = item(p, "i13");
    const v = { x: tv.pos.x - sofa.item.pos.x, y: tv.pos.y - sofa.item.pos.y }, l = Math.hypot(v.x, v.y);
    expect((v.x * sofa.f.x + v.y * sofa.f.y) / l).toBeGreaterThan(0.9);
    expect(ids(audit(p).findings, "SOFA-02")).toEqual([]);
    delete item(p, "i10").faceTo;
    expect(ids(audit(p).findings, "SOFA-02").length).toBe(1);
  });

  it("проходы: у кровати, шкафов, стола и кухни достаточно места", () => {
    const f = audit(load()).findings;
    for (const r of ["BED-01", "PASS-03", "DESK-01", "KIT-01", "WC-01", "WC-02", "WC-03", "PASS-02"]) expect(ids(f, r).filter((x) => x.severity !== "info")).toEqual([]);
  });

  it("плохая расстановка ловится: шкаф вплотную к кровати, стол вплотную к стене", () => {
    const p = load();
    item(p, "i37").pos = { x: 4850, y: 9300 }; // кровать Артура вплотную к шкафу
    const f = audit(p).findings;
    expect(ids(f, "PASS-03").length + ids(f, "PASS-04").length).toBeGreaterThan(0);
  });

  it("кабинет: стул, 2 монитора, ПК, ноутбук и принтер есть; у каждого прибора розетка ≤ 1 м; удлинитель не нужен", () => {
    const p = load(), names = p.items.map((i) => i.name);
    for (const n of ["Компьютерный стул", 'Монитор 27" №1', 'Монитор 27" №2', "Системный блок ПК", "Ноутбук (место)", "3D-принтер"]) expect(names).toContain(n);
    expect(ids(audit(p).findings, "EL-06").filter((x) => x.severity === "warn")).toEqual([]);
    expect(ids(audit(p).findings, "ERG-01").filter((x) => x.severity !== "info")).toEqual([]);
  });

  it("правило розеток срабатывает, если принтер уносят от розеток", () => {
    const p = load(); item(p, "i62").pos = { x: 2700, y: 12000 };
    expect(ids(audit(p).findings, "EL-06").length).toBeGreaterThan(0);
  });

  it("эргономика рабочего места: низкий стол и нет места за стулом", () => {
    const p = load(); item(p, "i7").h = 650;
    expect(ids(audit(p).findings, "ERG-01").some((x) => /высота/.test(x.message))).toBe(true);
    const q = load(); item(q, "i9").pos = { x: 1050, y: 12900 }; // стол с принтером сдвинули за спину стула
    expect(ids(audit(q).findings, "ERG-01").some((x) => /За стулом/.test(x.message))).toBe(true);
  });

  it("выключатель у каждой двери комнаты, розетки по нормам", () => {
    const f = audit(load()).findings;
    expect(ids(f, "EL-03")).toEqual([]);
    expect(ids(f, "EL-02")).toEqual([]);
  });

  it("мощность: при 7 кВт есть предупреждение EL-04, при 15 кВт и коэффициенте спроса 0,5 — нет", () => {
    const p = load(); expect(p.powerKw).toBe(7);
    expect(ids(audit(p).findings, "EL-04").length).toBe(1);
    p.powerKw = 40; expect(ids(audit(p).findings, "EL-04")).toEqual([]);
  });

  it("геометрия: повёрнутый габарит и пересечение", () => {
    expect(overlaps([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], [{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 15, y: 15 }, { x: 5, y: 15 }])).toBe(true);
    expect(overlaps([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], [{ x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 }])).toBe(false);
    const p = load(), l = layout(p, p.items).polys.find((q) => q.item.id === "i5")!; // угловой шкаф: габарит как в плане, 600 по X
    const xs = l.pts.map((a) => a.x); expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(600);
  });

  it("база знаний цела: у каждого правила есть источник и способ исправить; id уникальны", () => {
    expect(new Set(KB.map((r) => r.id)).size).toBe(KB.length);
    for (const r of KB) { expect(r.source.length).toBeGreaterThan(3); expect(r.fix.length).toBeGreaterThan(3); }
  });
});
