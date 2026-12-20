import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, audit, curtainItems, curtainSpots, hasCurtain, inferKind, layout, polyGap } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const rule = (p: Project, id: string) => audit(p).findings.filter((f) => f.ruleId === id);
const it_ = (p: Project, id: string) => p.items.find((i) => i.id === id)!;

describe("кухня: верхние шкафы над холодильником, мойкой и плитой", () => {
  it("«Шкаф над плитой» и «Антресоль над холодильником» — это шкафы, а не техника", () => {
    expect(inferKind("Шкаф над плитой (встроенная выдвижная вытяжка)", 1600, 600)).toBe("wall_cabinet");
    expect(inferKind("Антресоль над холодильником", 1800, 600)).toBe("wall_cabinet");
    expect(inferKind("Верхний шкаф над мойкой", 1500, 700)).toBe("wall_cabinet");
    expect(inferKind("Выдвижная вытяжка", 1550, 50)).toBe("hood_slider");
    expect(inferKind("Холодильник SBS", 0, 1780)).toBe("fridge");
    expect(inferKind("Мойка", 0, 900)).toBe("kitchen_sink");
  });
  it("в демо над всем есть шкафы", () => { expect(rule(load(), "KIT-07")).toEqual([]); });
  it("убрали шкаф над холодильником, мойкой или плитой — правило называет, чего не хватает", () => {
    for (const [id, word] of [["i76", "холодильником"], ["i74", "мойкой"], ["i25", "плитой"]] as const) {
      const p = load(); p.items = p.items.filter((i) => i.id !== id);
      const f = rule(p, "KIT-07"); expect(f.length, id).toBe(1); expect(f[0]!.message).toContain(word);
    }
  });
  it("над плитой шкаф стоит выше варочной не меньше чем на 650 мм, а выдвижная вытяжка под ним", () => {
    const p = load(), hob = it_(p, "i19"), cab = it_(p, "i25"), hood = it_(p, "i75");
    expect(hood.z - (hob.z + hob.h)).toBeGreaterThanOrEqual(650);
    expect(cab.z).toBeGreaterThanOrEqual(hood.z + hood.h);
    expect(Math.abs(hood.pos.y - hob.pos.y)).toBeLessThan(100);
  });
  it("антресоль над холодильником стоит на его высоте и перекрывает его по плану", () => {
    const p = load(), fr = it_(p, "i23"), cab = it_(p, "i76");
    expect(cab.z).toBeGreaterThanOrEqual(fr.z + fr.h);
    expect(Math.abs(cab.pos.y - fr.pos.y)).toBeLessThan(100);
  });
});

describe("шторы: на каждом окне, с зазором до мебели", () => {
  it("у каждого окна в демо есть штора, штора шире окна", () => {
    const p = load(), spots = curtainSpots(p);
    expect(spots.length).toBeGreaterThanOrEqual(7); // o26 — не окно, а недорисованная стена: убран (ответ пользователя)
    for (const s of spots) expect(hasCurtain(p, s), `${s.opening.id} ${s.room.name}`).toBe(true);
    expect(rule(p, "CURT-01")).toEqual([]);
  });
  it("без шторы правило CURT-01 называет комнату; генератор возвращает штору обратно", () => {
    const p = load(), n = p.items.length; p.items = p.items.filter((i) => i.kind !== "curtain");
    const f = rule(p, "CURT-01"); expect(f.length).toBe(curtainSpots(p).length);
    expect(f.some((x) => x.message.includes("Кабинет"))).toBe(true);
    const add = curtainItems(p); expect(p.items.length + add.length).toBe(n);
    p.items.push(...add); expect(rule(p, "CURT-01")).toEqual([]);
  });
  it("шторы не дублируются, если окно уже закрыто", () => { expect(curtainItems(load())).toEqual([]); });
  it("между шторой и диваном мини-зазор 20–100 мм", () => {
    const p = load(), polys = layout(p, p.items).polys, sofa = polys.find((q) => q.item.id === "i10")!;
    const gaps = polys.filter((q) => q.kind === "curtain").map((c) => polyGap(c.pts, sofa.pts)).filter((g) => g < 300);
    expect(gaps.length).toBeGreaterThan(0);
    for (const g of gaps) { expect(g).toBeGreaterThanOrEqual(20); expect(g).toBeLessThanOrEqual(100); }
    expect(rule(p, "CURT-02")).toEqual([]);
  });
  it("диван вплотную к шторе — предупреждение, диван внутри шторы — ошибка", () => {
    const tight = load(); it_(tight, "i10").pos.y = 70 + 50 + 5 + 450 - 1; // край дивана в 5 мм от шторы
    // край дивана (rot 90: длина 1800 вдоль Y) = pos.y - 900; делаем зазор 5 мм
    it_(tight, "i10").pos.y = 120 + 5 + 800;
    expect(rule(tight, "CURT-02").some((f) => f.severity === "warn")).toBe(true);
    const inside = load(); it_(inside, "i10").pos.y = 70 + 800;
    expect(rule(inside, "CURT-02").some((f) => f.severity === "error")).toBe(true);
  });
  it("низкая мебель у окна: штора короче и начинается выше стола; высокая — обходится сбоку", () => {
    const p = load(), desk = it_(p, "i7");
    const cab = p.items.find((i) => i.kind === "curtain" && i.name.includes("Кабинет") && Math.abs(i.pos.y - 11420) < 5)!;
    expect(cab.z).toBeGreaterThanOrEqual(desk.h);           // над столом
    const kit = p.items.find((i) => i.id === "i77")!;       // над угловыми шкафами кухни
    expect(kit.pos.x - kit.w / 2).toBeGreaterThanOrEqual(350); // обходит навесной шкаф i24 (до x=350)
  });
});
