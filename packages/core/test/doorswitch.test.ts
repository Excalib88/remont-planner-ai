import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, audit, KB, wallPoints, pointIssues } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const el8 = (p: Project) => audit(p).findings.filter((f) => f.ruleId === "EL-08");
const dev = (p: Project, id: string) => p.devices.find((d) => d.id === id)!;
const door = (p: Project, id: string) => p.openings.find((o) => o.id === id)!;

describe("EL-08: выключатель не за открытой дверью (правило пользователя, важное)", () => {
  it("правило есть, автоматическое, уровень «ошибка»", () => {
    const r = KB.find((x) => x.id === "EL-08")!; expect(r.auto).toBe(true); expect(r.severity).toBe("error");
  });
  it("в демо ни один выключатель не за дверью", () => {
    const p = load(); expect(el8(p)).toEqual([]);
    for (const pt of wallPoints(p).filter((x) => ["switch", "passthrough"].includes(x.dev.type))) expect(pointIssues(p, pt).filter((i) => i.kind === "behind-door"), pt.dev.id).toEqual([]);
  });
  it("кабинет: выключатель d82 у двери o23 стоит со стороны ручки", () => {
    const p = load(), o = door(p, "o23"), h = dev(p, "d82").host as { offset: number };
    expect(o.hinge).toBe("start");                       // петли у начала проёма
    expect(h.offset).toBeGreaterThan(o.offset + o.width); // выключатель за концом проёма = сторона ручки
    expect(h.offset - (o.offset + o.width)).toBeLessThanOrEqual(300);
  });
  it("перевернули петли — выключатель оказывается за открытой дверью, правило срабатывает", () => {
    const p = load(); door(p, "o23").hinge = "end";
    const f = el8(p); expect(f.some((x) => x.message.includes("o23") && x.severity === "error")).toBe(true);
  });
  it("выключатель на стороне петель в пределах ширины полотна — ошибка; сразу за полотном — тоже ещё ошибка", () => {
    const p = load(), o = door(p, "o23"); o.hinge = "end"; const hingeEdge = o.offset + o.width;
    for (const dist of [100, 200, 280]) { (dev(p, "d82").host as { offset: number }).offset = hingeEdge + dist; expect(el8(p).length, `dist ${dist}`).toBeGreaterThan(0); }
  });
  it("дальше ширины полотна от петель — уже не за дверью", () => {
    const p = load(), o = door(p, "o23"); o.hinge = "end";
    (dev(p, "d82").host as { offset: number }).offset = o.offset + o.width + o.width + 100;
    expect(pointIssues(p, wallPoints(p).find((x) => x.dev.id === "d82")!).some((i) => i.kind === "behind-door")).toBe(false);
  });
  it("со стороны ручки — норма при любой стороне петель", () => {
    for (const hinge of ["start", "end"] as const) {
      const p = load(), o = door(p, "o23"); o.hinge = hinge;
      (dev(p, "d82").host as { offset: number }).offset = hinge === "start" ? o.offset + o.width + 150 : o.offset - 150;
      expect(pointIssues(p, wallPoints(p).find((x) => x.dev.id === "d82")!).some((i) => i.kind === "behind-door" || i.kind === "door-side"), hinge).toBe(false);
    }
  });
  it("дверь открывается в другую комнату — выключатель на этой стороне стены не за дверью", () => {
    const p = load(), o = door(p, "o23"); o.hinge = "end";
    const d = dev(p, "d82"); (d.host as { offset: number; room?: string }).offset = o.offset + o.width + 100; (d.host as { room?: string }).room = "mst"; // с другой стороны стены
    expect(pointIssues(p, wallPoints(p).find((x) => x.dev.id === "d82")!).some((i) => i.kind === "behind-door")).toBe(false);
  });
  it("розетка за дверью тоже ловится (в пределах 350 мм от петель), дальше — норма", () => {
    const p = load(), o = door(p, "o23"); o.hinge = "end"; const d = dev(p, "d86"); // LAN-розетка
    (d.host as { offset: number }).offset = o.offset + o.width + 200;
    // LAN — не розетка 220 В; проверяем настоящую розетку
    const s = dev(p, "d84"); (s.host as { offset: number }).offset = o.offset + o.width + 200;
    expect(pointIssues(p, wallPoints(p).find((x) => x.dev.id === "d84")!).some((i) => i.kind === "behind-door")).toBe(true);
    (s.host as { offset: number }).offset = o.offset + o.width + 600;
    expect(pointIssues(p, wallPoints(p).find((x) => x.dev.id === "d84")!).some((i) => i.kind === "behind-door")).toBe(false);
  });
});
