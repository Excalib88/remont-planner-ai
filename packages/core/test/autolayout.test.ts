import { describe, expect, it } from "vitest";
import { audit, optimizeKitchenRun, scoreRun, solveRoom, optimizeDoors, doorCost, buildGroups, arrangementCost, makeContext } from "../src/index.js";
import { mkRoom, item, door, window_, device, ids } from "./helpers.js";

const S = (x: number) => ({ faceTo: { x, y: 9000 } });
const find = (p: ReturnType<typeof mkRoom>, rule: string) => audit(p).findings.filter((f) => f.ruleId === rule);

describe("оптимизатор кухонной линии", () => {
  const bad = () => {
    // линия по северной стене, 6000 мм: посудомойка, мойка, колонна, три рабочие зоны, плита, холодильник — плохой порядок
    const p = mkRoom("Кухня", 6000, 3000); let x = 0; const at = (w: number) => { const c = x + w / 2; x += w; return c; };
    item(p, "ПММ", at(600), 300, 600, 600, 900, S(0)); item(p, "Мойка", at(600), 300, 600, 600, 900, S(0));
    const cx = at(600); item(p, "Ящик", cx, 300, 600, 600, 800, S(0)); item(p, "Духовка", cx, 300, 600, 600, 600, { z: 800 }); item(p, "СВЧ", cx, 300, 600, 450, 450, { z: 1400 }); item(p, "Антресоль", cx, 300, 600, 600, 350, { z: 1850 });
    item(p, "Рабочая зона", at(600), 300, 600, 600, 900, S(0)); item(p, "Рабочая зона 2", at(600), 300, 600, 600, 900, S(0)); item(p, "Рабочая зона 3", at(600), 300, 600, 600, 900, S(0)); item(p, "Варочная", at(600), 300, 600, 600, 900, S(0)); item(p, "Холодильник", at(700), 330, 700, 660, 1900, S(0));
    item(p, "Верхний над мойкой", 900, 175, 600, 350, 700, { z: 1500 });
    return p;
  };
  it("до оптимизации у мойки нет столешницы, у плиты нет бокового места (правила видят проблему)", () => { const p = bad(); expect(find(p, "KIT-09").length + find(p, "KIT-08").length).toBeGreaterThan(0); });
  it("после оптимизации замечаний KIT-08 / KIT-09 / KIT-10 нет", () => {
    const r = optimizeKitchenRun(bad(), "r1"); expect(r.after).toBeLessThan(r.before);
    for (const id of ["KIT-08", "KIT-09", "KIT-10", "KIT-12"]) expect(find(r.project, id), id).toEqual([]);
  });
  it("мойка оказывается между плитой и холодильником, между мойкой и плитой есть столешница", () => {
    const r = optimizeKitchenRun(bad(), "r1"), at = (n: string) => r.project.items.find((i) => i.name === n)!.pos.x;
    expect((at("Мойка") - at("Варочная")) * (at("Мойка") - at("Холодильник"))).toBeLessThan(0);
    expect(Math.abs(at("Мойка") - at("Варочная"))).toBeGreaterThanOrEqual(1200);
  });
  it("модули не пересекаются и не вылезают за стену, верхний шкаф переехал вместе с модулем", () => {
    const r = optimizeKitchenRun(bad(), "r1"); expect(find(r.project, "PASS-04")).toEqual([]);
    for (const i of r.project.items) { expect(i.pos.x - i.w / 2).toBeGreaterThanOrEqual(-1); expect(i.pos.x + i.w / 2).toBeLessThanOrEqual(6001); }
    const sink = r.project.items.find((i) => i.name === "Мойка")!, up = r.project.items.find((i) => i.name === "Верхний над мойкой")!;
    expect(Math.abs(up.pos.x - sink.pos.x)).toBeLessThan(2);
  });
  it("устройства на стене (подключение мойки) сдвигаются вместе с мойкой", () => {
    const p = bad(); const d = device(p, "kitchen_sink", "w1", 900, 500); const r = optimizeKitchenRun(p, "r1"), sink = r.project.items.find((i) => i.name === "Мойка")!, dev = r.project.devices.find((x) => x.id === d.id)!;
    expect(Math.abs((dev.host as { offset: number }).offset - sink.pos.x)).toBeLessThan(2);
  });
  it("оценка порядка: мойка между плитой и холодильником лучше, чем с краю", () => {
    const U = (kind: any, w = 600) => ({ kind, w });
    expect(scoreRun([U("fridge", 700), U("work"), U("sink"), U("work"), U("hob"), U("work")])).toBeLessThan(scoreRun([U("sink"), U("hob"), U("fridge", 700), U("work"), U("work"), U("work")]));
  });
});

describe("оптимизатор дверей", () => {
  it("дверь, бьющая по шкафу, переворачивается или открывается в другую сторону", () => {
    const p = mkRoom("Комната", 4000, 3000); const d = door(p, "w1", 1500, 800, { room: "r1", hinge: "start" }); item(p, "Тумба-шкаф", 1600, 700, 200, 200, 1800);
    expect(find(p, "PASS-02").length).toBe(1); const r = optimizeDoors(p); expect(r.changes.length).toBe(1);
    expect(find(r.project, "PASS-02")).toEqual([]); expect(r.changes[0]!.costAfter).toBeLessThan(r.changes[0]!.costBefore); void d;
  });
  it("дверь, которая никому не мешает, не меняется", () => {
    const p = mkRoom("Комната", 4000, 3000); door(p, "w1", 200, 800, { room: "r1", hinge: "end" }); expect(optimizeDoors(p).changes).toEqual([]);
  });
  it("выключатель на стороне петель оказывается за открытой дверью — оптимизатор переносит петли", () => {
    const p = mkRoom("Комната", 4000, 3000); const d = door(p, "w1", 1500, 800, { room: "r1", hinge: "start" }); device(p, "switch", "w1", 1300, 1000);
    const before = doorCost(p, d), r = optimizeDoors(p); expect(r.changes.length).toBe(1); expect(r.changes[0]!.after.hinge).toBe("end"); expect(r.changes[0]!.costAfter).toBeLessThan(before);
  });
  it("две двери, открывающиеся навстречу друг другу, разводятся", () => {
    const p = mkRoom("Комната", 3000, 3000); door(p, "w1", 100, 800, { room: "r1", hinge: "start" }); door(p, "w4", 1600, 800, { room: "r1", hinge: "start" });
    expect(find(p, "DOOR-03").length).toBe(1); expect(find(optimizeDoors(p).project, "DOOR-03")).toEqual([]);
  });
  it("раздвижные двери и проёмы не трогаются", () => { const p = mkRoom("Комната", 4000, 3000); door(p, "w1", 200, 800, { room: "r1", style: "sliding" }); item(p, "Шкаф", 600, 500, 1200, 500, 2200); expect(optimizeDoors(p).changes).toEqual([]); });
});

describe("решатель расстановки комнаты", () => {
  const kids = () => {
    const p = mkRoom("Детская", 3000, 4000); window_(p, "w1", 800, 1400); door(p, "w4", 3000, 800, { room: "r1", hinge: "start" });
    item(p, "Кровать 120×200", 1500, 2000, 1200, 2000, 500); item(p, "Шкаф", 1500, 3700, 1500, 600, 2400); item(p, "Стол", 2300, 1800, 600, 1200, 750);
    return p;
  };
  it("группы: кровать и тумбочка, стол и стул/монитор двигаются вместе", () => {
    const p = kids(); item(p, "Тумба", 700, 1000, 400, 400, 550); item(p, "Монитор", 2300, 1800, 400, 100, 400, { z: 750 }); item(p, "", 2300, 2600, 400, 400, 450);
    const { groups } = buildGroups(p, "r1"), bed = groups.find((g) => g.kind === "bed")!, desk = groups.find((g) => g.kind === "desk")!;
    expect(bed.members.map((m) => m.it.name)).toContain("Тумба"); expect(desk.members.length).toBe(3);
  });
  it("после решения штраф не больше исходного, нет пересечений, всё внутри комнаты, дверь не заперта", () => {
    const p = kids(), r = solveRoom(p, { room: "r1", starts: 3 }); expect(r.after).toBeLessThanOrEqual(r.before);
    for (const id of ["PASS-04", "PASS-02", "PATH-01", "WIN-03"]) expect(find(r.project, id), id).toEqual([]);
    for (const i of r.project.items) { expect(i.pos.x - Math.max(i.w, i.d) / 2).toBeGreaterThanOrEqual(-1); expect(i.pos.x + Math.max(i.w, i.d) / 2).toBeLessThanOrEqual(3001); }
  });
  it("решатель исправляет заведомо плохую расстановку: кровать посреди комнаты, шкаф у двери", () => {
    const p = mkRoom("Спальня", 3600, 4000); door(p, "w4", 3000, 800, { room: "r1" }); item(p, "Кровать 160×200", 1800, 2000, 1600, 2000, 500); item(p, "Шкаф", 600, 3500, 1500, 600, 2400); item(p, "Шкаф 2", 1800, 3300, 800, 600, 2400);
    const cx = makeContext(p, { room: "r1" }); void cx; const r = solveRoom(p, { room: "r1", starts: 4 }); expect(r.after).toBeLessThan(r.before * 0.6);
    const bed = r.project.items.find((i) => i.name.startsWith("Кровать"))!; const near = Math.min(bed.pos.x - 800, 3600 - bed.pos.x - 800, bed.pos.y - 1000, 4000 - bed.pos.y - 1000, bed.pos.x - 1000, 3600 - bed.pos.x - 1000, bed.pos.y - 800, 4000 - bed.pos.y - 800);
    expect(near).toBeLessThan(60); // кровать прижата к стене
  });
  it("диван разворачивается к телевизору", () => {
    const p = mkRoom("Гостиная", 4500, 4000); item(p, "ТВ", 4430, 2000, 60, 1200, 700, { z: 1000 }); item(p, "ТВ-тумба", 4300, 2000, 400, 1400, 450); item(p, "Диван", 1500, 1000, 2000, 900, 850);
    const r = solveRoom(p, { room: "r1", starts: 4 }); expect(find(r.project, "SOFA-02")).toEqual([]);
  });
  it("предмет, который не должен двигаться (не в movable), остаётся на месте", () => {
    const p = kids(), bed = p.items.find((i) => i.name.startsWith("Кровать"))!; const r = solveRoom(p, { room: "r1", movable: [p.items.find((i) => i.name === "Шкаф")!.id] });
    expect(r.project.items.find((i) => i.id === bed.id)!.pos).toEqual(bed.pos);
  });
  it("arrangementCost: пересечение даёт тысячи, нормальная расстановка — единицы-сотни", () => {
    const a = mkRoom("Спальня", 3600, 4000); item(a, "Кровать", 1800, 2000, 1600, 2000, 500); item(a, "Шкаф", 1800, 2300, 1500, 600, 2400);
    const b = mkRoom("Спальня", 3600, 4000); item(b, "Кровать", 1800, 1000, 1600, 2000, 500, { faceTo: { x: 1800, y: 9000 } }); item(b, "Шкаф", 1800, 3700, 1500, 600, 2400);
    const ca = makeContext(a, { room: "r1" }), cb = makeContext(b, { room: "r1" });
    const pose = (c: ReturnType<typeof makeContext>) => new Map(c.groups.map((g) => [g.id, { pos: { ...g.anchor.pos }, theta: 0 }]));
    expect(arrangementCost(ca, pose(ca))).toBeGreaterThan(3000); expect(arrangementCost(cb, pose(cb))).toBeLessThan(900);
  });
});
void ids;
