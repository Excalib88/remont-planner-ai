import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, audit, KB } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const by = (p: Project, id: string) => audit(p).findings.filter((f) => f.ruleId === id);
const win = (p: Project, id: string) => p.openings.find((o) => o.id === id)!;

describe("WIN-02: окна не меньше 1/8 площади пола", () => {
  it("правило есть и автоматическое", () => { const r = KB.find((x) => x.id === "WIN-02")!; expect(r.auto).toBe(true); expect(r.severity).toBe("warn"); });
  it("демо: узкое окно 550 мм в спальне Артура даёт замечание, остальные комнаты в норме", () => {
    const f = by(load(), "WIN-02"); expect(f.length).toBe(1); expect(f[0]!.message).toContain("Спальня Артура");
  });
  it("расширили окно до 1500 мм — замечание уходит", () => { const p = load(); win(p, "o22").width = 1500; expect(by(p, "WIN-02")).toEqual([]); });
  it("сузили окно мастер-спальни до 400 мм — замечание появляется", () => { const p = load(); win(p, "o19").width = 400; expect(by(p, "WIN-02").some((x) => x.message.includes("Мастер-спальня"))).toBe(true); });
  it("окна считаются по комнате, а не по стене: большие окна кухни на общей стене не спасают соседнюю спальню", () => {
    const p = load(); win(p, "o5").width = 300; const f = by(p, "WIN-02"); expect(f.some((x) => x.message.includes("Спальня Амали"))).toBe(true);
  });
});

describe("ROOM-03: спальня не проходная", () => {
  it("правило есть, автоматическое", () => { expect(KB.find((x) => x.id === "ROOM-03")!.auto).toBe(true); });
  it("демо: в кабинет проходят через мастер-спальню, в зону отдыха — через спальню Артура", () => {
    const m = by(load(), "ROOM-03").map((f) => f.message).join("|"); expect(m).toContain("Кабинет"); expect(m).toContain("Зона отдыха");
  });
  it("комната не названа спальней — нет замечания", () => {
    const p = load(); p.rooms.find((r) => r.id === "amal")!.name = "Игровая"; expect(by(p, "ROOM-03").some((f) => f.message.includes("Зона отдыха"))).toBe(false);
  });
});

describe("WC-07: санузел отапливается", () => {
  it("демо: в обоих санузлах нет прибора отопления", () => { expect(by(load(), "WC-07").length).toBe(2); });
  it("добавили полотенцесушитель в детскую ванную — замечание только по одному санузлу", () => {
    const p = load(); p.devices.push({ id: "f99", level: "L1", stage: "rough", type: "radiator", host: { wall: "w15", offset: 600, z: 800, room: "wcd" } } as never);
    const f = by(p, "WC-07"); expect(f.length).toBe(1); expect(f[0]!.message).toContain("Санузел мастер-спальни");
  });
});
