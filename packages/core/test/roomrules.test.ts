import { describe, expect, it } from "vitest";
import { audit, KB } from "../src/index.js";
import { mkRoom, item, door, window_, device } from "./helpers.js";

const f = (p: ReturnType<typeof mkRoom>, id: string) => audit(p).findings.filter((x) => x.ruleId === id);

describe("правила комнат объявлены", () => {
  for (const id of ["KIT-08", "KIT-09", "KIT-10", "KIT-11", "KIT-12", "KIT-13", "BED-03", "KID-01", "KID-02", "ROOM-04", "PATH-01", "WIN-03", "RAD-01", "DOOR-03", "WC-08", "WC-09", "WC-10"])
    it(`${id} есть в базе и автоматическое`, () => { const r = KB.find((x) => x.id === id); expect(r, id).toBeTruthy(); expect(r!.auto).toBe(true); });
});

// кухня: линия по северной стене, y от 0 (стена) вглубь; модули 600×600, лицом в комнату (на юг)
const kitchen = () => mkRoom("Кухня", 4200, 3000);
const S = (x: number) => ({ faceTo: { x, y: 9000 } });
const base = (p: ReturnType<typeof mkRoom>, name: string, x: number, o = {}) => item(p, name, x, 300, 600, 600, 900, { ...S(x), ...o });
const hobAt = (p: ReturnType<typeof mkRoom>, x: number) => item(p, "Варочная", x, 300, 600, 600, 900, S(x));
const sinkAt = (p: ReturnType<typeof mkRoom>, x: number) => item(p, "Мойка", x, 300, 600, 600, 900, S(x));
const fridgeAt = (p: ReturnType<typeof mkRoom>, x: number) => item(p, "Холодильник", x, 330, 600, 660, 1900, S(x));
const pmmAt = (p: ReturnType<typeof mkRoom>, x: number) => item(p, "ПММ", x, 300, 600, 600, 900, S(x));

describe("KIT-08: варочная — столешница по бокам", () => {
  it("варочная в углу без столешницы — нарушение", () => { const p = kitchen(); hobAt(p, 300); base(p, "Рабочая зона", 900); base(p, "Ящик", 1500); expect(f(p, "KIT-08").length).toBe(1); });
  it("варочная между двумя модулями — норма", () => { const p = kitchen(); base(p, "Рабочая зона", 300); hobAt(p, 900); base(p, "Рабочая зона 2", 1500); expect(f(p, "KIT-08")).toEqual([]); });
  it("с одной стороны только 250 мм — нарушение", () => { const p = kitchen(); item(p, "Б-250", 125, 300, 250, 600, 900, S(125)); hobAt(p, 550); base(p, "Рабочая зона", 1150); expect(f(p, "KIT-08").length).toBe(1); });
});
describe("KIT-09: у мойки есть столешница", () => {
  it("мойка зажата посудомойкой и колонной — нарушение", () => { const p = kitchen(); pmmAt(p, 300); sinkAt(p, 900); item(p, "Ящик", 1500, 300, 600, 600, 800, S(1500)); item(p, "Духовка", 1500, 300, 600, 600, 600, { z: 800 }); item(p, "СВЧ", 1500, 300, 600, 450, 450, { z: 1400 }); item(p, "Антресоль", 1500, 300, 600, 600, 350, { z: 1850 }); expect(f(p, "KIT-09").length).toBe(1); });
  it("с одной стороны рабочая зона 600 — норма", () => { const p = kitchen(); pmmAt(p, 300); sinkAt(p, 900); base(p, "Рабочая зона", 1500); expect(f(p, "KIT-09")).toEqual([]); });
});
describe("KIT-10/11: холодильник", () => {
  it("рядом нет столешницы — нарушение", () => { const p = kitchen(); fridgeAt(p, 300); sinkAt(p, 900); expect(f(p, "KIT-10").length).toBe(1); });
  it("рядом столешница 600 — норма", () => { const p = kitchen(); fridgeAt(p, 300); base(p, "Рабочая зона", 900); sinkAt(p, 1500); expect(f(p, "KIT-10")).toEqual([]); });
  it("вплотную к варочной — нарушение", () => { const p = kitchen(); base(p, "Рабочая зона", 300); fridgeAt(p, 900); hobAt(p, 1500); expect(f(p, "KIT-10").some((x) => x.message.includes("от варочной"))).toBe(true); });
  it("перед холодильником шкаф в 500 мм — нарушение дверцы", () => { const p = mkRoom("Кухня", 4200, 1300); fridgeAt(p, 300); expect(f(p, "KIT-11").length).toBe(1); });
  it("перед холодильником 2 м — норма", () => { const p = kitchen(); fridgeAt(p, 300); expect(f(p, "KIT-11")).toEqual([]); });
});
describe("KIT-12/13", () => {
  it("посудомойка далеко от мойки — замечание", () => { const p = kitchen(); sinkAt(p, 300); base(p, "Рабочая зона", 900); base(p, "Ящик", 1500); pmmAt(p, 2100); expect(f(p, "KIT-12").length).toBe(1); });
  it("посудомойка рядом с мойкой — норма", () => { const p = kitchen(); sinkAt(p, 300); pmmAt(p, 900); expect(f(p, "KIT-12")).toEqual([]); });
  it("всего 1200 мм модулей — замечание, 3000 мм — норма", () => { const a = kitchen(); base(a, "Рабочая зона", 300); base(a, "Ящик", 900); expect(f(a, "KIT-13").length).toBe(1); const b = kitchen(); for (let i = 0; i < 5; i++) base(b, `Рабочая зона ${i}`, 300 + i * 600); expect(f(b, "KIT-13")).toEqual([]); });
});

describe("BED-03: изголовье у стены, не под окном", () => {
  const room = () => mkRoom("Спальня", 3600, 4000);
  const bed = (p: ReturnType<typeof mkRoom>, x: number, y: number) => item(p, "Кровать 160×200", x, y, 1600, 2000, 500, { faceTo: { x, y: 4000 } });
  it("изголовье под окном — нарушение", () => { const p = room(); window_(p, "w1", 1000, 1600); bed(p, 1800, 1000); expect(f(p, "BED-03").length).toBe(1); });
  it("окно сбоку от кровати — норма", () => { const p = room(); window_(p, "w2", 1000, 1200); bed(p, 1800, 1000); expect(f(p, "BED-03")).toEqual([]); });
});

describe("KID-01/02: детская", () => {
  const kids = () => mkRoom("Детская", 3000, 3600);
  it("кровать, стол и шкаф заняли всё — нет места играть", () => { const p = kids(); item(p, "Кровать 120×200", 700, 1300, 1200, 2000, 500); item(p, "Шкаф", 2650, 1800, 600, 2000, 2400); item(p, "Стол", 1500, 3200, 1200, 600, 750); item(p, "Комод", 1500, 300, 1200, 500, 900); expect(f(p, "KID-01").length).toBe(1); });
  it("мебель вдоль стен, в центре свободно — норма", () => { const p = kids(); item(p, "Кровать 120×200", 700, 1100, 1200, 2000, 500); item(p, "Шкаф", 2700, 600, 600, 1200, 2400); expect(f(p, "KID-01")).toEqual([]); });
  it("стол в 2 м от окна — нарушение, у окна — норма", () => {
    const a = kids(); window_(a, "w1", 800, 1400); item(a, "Кровать 120×200", 700, 2600, 1200, 2000, 500); item(a, "Стол", 2000, 3300, 1200, 600, 750); expect(f(a, "KID-02").length).toBe(1);
    const b = kids(); window_(b, "w1", 800, 1400); item(b, "Кровать 120×200", 700, 2600, 1200, 2000, 500); item(b, "Стол", 1500, 400, 1200, 600, 750); expect(f(b, "KID-02")).toEqual([]);
  });
});

describe("ROOM-04: свободный пол", () => {
  it("спальня забита — меньше 35%", () => { const p = mkRoom("Спальня", 3000, 3000); item(p, "Кровать", 1000, 1000, 1600, 2000, 500); item(p, "Шкаф", 2400, 1500, 1200, 2400, 2400); item(p, "Комод", 1500, 2700, 1800, 500, 900); expect(f(p, "ROOM-04").length).toBe(1); });
  it("просторная спальня — норма", () => { const p = mkRoom("Спальня", 4000, 4000); item(p, "Кровать", 1000, 1000, 1600, 2000, 500); expect(f(p, "ROOM-04")).toEqual([]); });
});

describe("PATH-01: проходимость", () => {
  it("шкафы поперёк комнаты перегородили путь между дверями", () => {
    const p = mkRoom("Комната", 4000, 3000); door(p, "w1", 300, 800, { room: "r1" }); door(p, "w3", 2900, 800, { room: "r1", hinge: "end" });
    item(p, "Шкаф", 2000, 1500, 4000, 500, 2400); expect(f(p, "PATH-01").length).toBeGreaterThan(0);
  });
  it("проход по центру 900 мм — норма", () => {
    const p = mkRoom("Комната", 4000, 3000); door(p, "w1", 300, 800, { room: "r1" }); door(p, "w3", 2900, 800, { room: "r1", hinge: "end" });
    item(p, "Шкаф", 600, 1500, 1200, 500, 2400); expect(f(p, "PATH-01")).toEqual([]);
  });
});

describe("WIN-03: мебель не закрывает окно", () => {
  it("шкаф вплотную к окну — нарушение", () => { const p = mkRoom("Спальня", 3600, 3600); window_(p, "w1", 1000, 1400); item(p, "Шкаф", 1700, 300, 1600, 500, 2200); expect(f(p, "WIN-03").length).toBe(1); });
  it("низкий стол ниже подоконника — норма", () => { const p = mkRoom("Спальня", 3600, 3600); window_(p, "w1", 1000, 1400); item(p, "Стол", 1700, 300, 1600, 600, 750); expect(f(p, "WIN-03")).toEqual([]); });
  it("шкаф сбоку от окна — норма", () => { const p = mkRoom("Спальня", 3600, 3600); window_(p, "w1", 1800, 1400); item(p, "Шкаф", 600, 300, 1000, 500, 2200); expect(f(p, "WIN-03")).toEqual([]); });
});

describe("RAD-01: радиатор не закрыт", () => {
  it("шкаф вплотную к радиатору — нарушение", () => { const p = mkRoom("Спальня", 3600, 3600); device(p, "radiator", "w1", 1800, 200); item(p, "Шкаф", 1800, 300, 1600, 500, 2200); expect(f(p, "RAD-01").length).toBe(1); });
  it("мебель в 600 мм — норма", () => { const p = mkRoom("Спальня", 3600, 3600); device(p, "radiator", "w1", 1800, 200); item(p, "Шкаф", 1800, 900, 1600, 500, 2200); expect(f(p, "RAD-01")).toEqual([]); });
});

describe("DOOR-03: двери не бьют друг друга", () => {
  it("две двери рядом открываются навстречу — нарушение", () => { const p = mkRoom("Комната", 3000, 3000); door(p, "w1", 100, 800, { room: "r1", hinge: "end" }); door(p, "w4", 2100, 800, { room: "r1" }); expect(f(p, "DOOR-03").length).toBe(1); });
  it("петли в разные стороны, двери далеко — норма", () => { const p = mkRoom("Комната", 5000, 3000); door(p, "w1", 200, 800, { room: "r1" }); door(p, "w1", 3500, 800, { room: "r1", hinge: "end" }); expect(f(p, "DOOR-03")).toEqual([]); });
});

describe("санузел: WC-08/09/10", () => {
  const bath = () => mkRoom("Ванная", 2400, 2000);
  it("стиралка вплотную к ванне — нарушение WC-08", () => { const p = bath(); item(p, "Стир.", 300, 1000, 600, 600, 850, { faceTo: { x: 2400, y: 1000 } }); item(p, "Тумба", 800, 1000, 400, 400, 850); expect(f(p, "WC-08").length).toBe(1); });
  it("перед стиралкой 1,5 м — норма", () => { const p = bath(); item(p, "Стир.", 300, 300, 600, 600, 850, { faceTo: { x: 300, y: 2000 } }); expect(f(p, "WC-08")).toEqual([]); });
  it("негде встать — нарушение WC-09, есть пятно 700×700 — норма", () => {
    const a = mkRoom("Ванная", 1700, 1700); item(a, "Ванна 170", 850, 350, 1700, 700, 600); item(a, "Унитаз", 400, 1350, 380, 650, 400); item(a, "Раковина", 1300, 1350, 450, 600, 850); expect(f(a, "WC-09").length).toBe(1);
    const b = mkRoom("Ванная", 2400, 2000); item(b, "Ванна 170", 1050, 350, 1700, 700, 600); expect(f(b, "WC-09")).toEqual([]);
  });
  it("раковина без зеркала — замечание, с зеркальным шкафом — нет", () => {
    const a = bath(); item(a, "Раковина", 600, 300, 600, 450, 850); expect(f(a, "WC-10").length).toBe(1);
    const b = bath(); item(b, "Раковина", 600, 300, 600, 450, 850); item(b, "Шкаф над раковиной (зеркальный)", 600, 100, 600, 150, 700, { z: 1300 }); expect(f(b, "WC-10")).toEqual([]);
  });
});

import { newConflicts } from "../src/index.js";
describe("newConflicts: что принесла правка", () => {
  it("предмет, вставленный в другой, даёт PASS-04; безобидная правка — пусто", () => {
    const a = mkRoom("Спальня", 4000, 4000); item(a, "Кровать 160×200", 2000, 1400, 1600, 2000, 500);
    const b = structuredClone(a); item(b, "Шкаф", 2000, 1600, 1500, 600, 2400); expect(newConflicts(a, b).some((x) => x.ruleId === "PASS-04")).toBe(true);
    const c = structuredClone(a); item(c, "Тумба", 300, 3600, 400, 400, 550); expect(newConflicts(a, c).filter((x) => x.severity === "error")).toEqual([]);
  });
});

describe("PATH-02: главный проход 900 мм в кухне-гостиной", () => {
  const room = (tx: number, ty: number) => {
    const p = mkRoom("Кухня-гостиная", 4200, 4200);
    door(p, "w3", 3000, 900, { kind: "passage" }); door(p, "w2", 1500, 800);
    sinkAt(p, 300); hobAt(p, 900); fridgeAt(p, 1530);
    item(p, "Обеденный стол", tx, ty, 1200, 800, 750);
    return p;
  };
  it("стол вплотную к линии (между ним и плитой 500 мм) — PATH-02", () => { expect(f(room(900, 1350), "PATH-02").length).toBeGreaterThan(0); });
  it("стол в стороне от входа и линии — PATH-02 нет", () => { expect(f(room(2800, 2700), "PATH-02")).toEqual([]); });
});
