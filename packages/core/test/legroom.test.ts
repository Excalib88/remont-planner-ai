import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, audit, KB } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const erg2 = (p: Project) => audit(p).findings.filter((f) => f.ruleId === "ERG-02");
const it_ = (p: Project, id: string) => p.items.find((i) => i.id === id)!;

describe("ERG-02: зона ног у стола свободна (правило пользователя: «системный блок не может стоять в ногах»)", () => {
  it("правило есть в базе знаний, автоматическое, уровень «ошибка»", () => {
    const r = KB.find((x) => x.id === "ERG-02")!;
    expect(r).toBeTruthy(); expect(r.auto).toBe(true); expect(r.severity).toBe("error");
  });
  it("в демо ноги свободны: системник сбоку, тумба у ножки", () => { expect(erg2(load())).toEqual([]); });
  it("системный блок по центру стула — ошибка, и сообщение называет его", () => {
    const p = load(); it_(p, "i60").pos = { x: it_(p, "i57").pos.x, y: 11650 };
    const f = erg2(p); expect(f.length).toBe(1); expect(f[0]!.message).toContain("Системный блок");
  });
  it("системный блок чуть сбоку, но всё ещё под ногами (в пределах 300 мм от оси) — ошибка", () => {
    const p = load(); it_(p, "i60").pos = { x: it_(p, "i57").pos.x + 250, y: 11650 };
    expect(erg2(p).length).toBe(1);
  });
  it("тумба или принтер в зоне ног — тоже ошибка", () => {
    const a = load(); it_(a, "i85").pos.x = it_(a, "i57").pos.x; expect(erg2(a).some((f) => f.message.includes("Тумба"))).toBe(true);
    const b = load(); const pr = it_(b, "i62"); pr.pos = { x: it_(b, "i57").pos.x, y: 11650 }; pr.z = 0; expect(erg2(b).some((f) => f.message.includes("принтер"))).toBe(true);
  });
  it("системник у края (слева от зоны ног, 400 мм от оси и дальше) — норма", () => {
    const p = load(); it_(p, "i60").pos = { x: it_(p, "i57").pos.x - 600, y: 11650 };
    expect(erg2(p)).toEqual([]);
  });
  it("то, что стоит на столешнице (монитор, ноутбук), зону ног не занимает", () => {
    const p = load(); it_(p, "i58").pos.x = it_(p, "i57").pos.x; expect(it_(p, "i58").z).toBeGreaterThanOrEqual(750);
    expect(erg2(p)).toEqual([]);
  });
  it("стул отодвинули от стола — правило не придирается к предметам под столом", () => {
    const p = load(); it_(p, "i57").pos = { x: 1000, y: 12900 }; it_(p, "i60").pos = { x: 1000, y: 11650 };
    expect(erg2(p)).toEqual([]);
  });
});
