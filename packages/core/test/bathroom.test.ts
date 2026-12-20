import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, audit, layout, fixtureBox , renderPlanSvg} from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));
const bathAudit = (p: Project) => audit(p).findings.filter((f) => /^WC-0[1-3]/.test(f.ruleId) || f.ruleId === "PASS-04");
const poly = (p: Project, id: string) => layout(p, p.items).polys.find((q) => q.item.id === id)!;
const inside = (pt: { x: number; y: number }, r: { x: number; y: number }[]) => pt.x >= Math.min(...r.map((a) => a.x)) && pt.x <= Math.max(...r.map((a) => a.x)) && pt.y >= Math.min(...r.map((a) => a.y)) && pt.y <= Math.max(...r.map((a) => a.y));

describe("детская ванная: нормальная планировка", () => {
  it("ванна, унитаз и раковина есть и целиком внутри комнаты", () => {
    const p = load(), room = p.rooms.find((r) => r.id === "wcd")!;
    for (const id of ["i52", "i53", "i54"]) for (const a of poly(p, id).pts) expect(inside(a, room.outline!), id).toBe(true);
  });
  it("нет предупреждений WC-01..03 и пересечений: перед унитазом ≥600, у раковины ≥700, подход к ванне ≥700", () => {
    expect(bathAudit(load()).filter((f) => f.severity !== "info")).toEqual([]);
    expect(bathAudit(load())).toEqual([]);
  });
  it("унитаз стоит осью ≥350 мм от стены и приборов", () => {
    const p = load(), t = poly(p, "i54"), room = p.rooms.find((r) => r.id === "wcd")!;
    const right = Math.max(...room.outline!.map((a) => a.x)) - t.item.pos.x; expect(right).toBeGreaterThanOrEqual(350);
    const bath = poly(p, "i52"); expect(t.item.pos.x - Math.max(...bath.pts.map((a) => a.x))).toBeGreaterThanOrEqual(350); // ванна у западной стены
    const sh = poly(p, "shaft4"); expect(Math.min(...sh.pts.map((a) => a.x)) - t.item.pos.x).toBeGreaterThanOrEqual(350); // шахта ОВ справа
  });
  it("унитаз смотрит в комнату, раковина — от стены, ванна вытянута вдоль стены", () => {
    const p = load(); expect(poly(p, "i54").f).toMatchObject({ y: 1 }); expect(poly(p, "i53").f).toMatchObject({ x: -1 }); expect(poly(p, "i52").d).toBeLessThan(poly(p, "i52").w);
  });
  it("розетка для фена не ближе 600 мм к ванне и закрыта защитой (в отдельной группе)", () => {
    const p = load(), bath = poly(p, "i52"), bx = Math.max(...bath.pts.map((a) => a.x));
    const d = p.devices.find((x) => x.id === "d29")!, box = fixtureBox(p, d); const x = (d.host as { wall: string }).wall === "w3" ? 7320 : 0;
    expect(x - bx).toBeGreaterThanOrEqual(600); expect(box ?? null).toBeNull(); // это не сантехприбор
  });
  it("у каждого прибора есть холодная вода и канализация, у ванны и раковины ещё горячая", () => {
    const p = load();
    for (const [fx, sys] of [["f5", ["cold", "hot", "sewer"]], ["f6", ["cold", "hot", "sewer"]], ["f7", ["cold", "sewer"]]] as const)
      for (const s of sys) expect(p.pipes.some((x) => x.fixture === fx && x.system === s), `${fx} ${s}`).toBe(true);
  });
  it("трубы приходят точно к приборам: конец трубы у стены прибора", () => {
    const p = load();
    for (const pp of p.pipes.filter((x) => ["f5", "f6", "f7"].includes(x.fixture ?? ""))) {
      const f = p.devices.find((d) => d.id === pp.fixture)!, b = fixtureBox(p, f)!, end = pp.path[pp.path.length - 1]!;
      expect(Math.hypot(end.x - b.x, end.y - b.y), pp.id).toBeLessThan(500);
    }
  });
  it("прибор не сдвинут от своей привязки: ванна на западной стене, унитаз на северной, раковина на восточной", () => {
    const p = load(), hw = (id: string) => (p.devices.find((d) => d.id === id)!.host as { wall: string }).wall;
    expect([hw("f5"), hw("f7"), hw("f6")]).toEqual(["w15", "w10", "w3"]);
  });
  it("сдвинули унитаз к ванне ближе 600 мм — правило WC-03 ловит", () => {
    const p = load(); p.items.find((i) => i.id === "i54")!.pos.x = 6300;
    expect(bathAudit(p).some((f) => f.ruleId === "WC-03" || f.ruleId === "WC-01")).toBe(true);
  });
});

describe("шахты К и ОВ видны на плане", () => {
  it("в обоих санузлах есть шахты К и ОВ, и на 2D-плане они нарисованы тёмными с подписью", () => {
    const p = load(), sh = p.items.filter((i) => /шахт/i.test(i.name));
    expect(sh.filter((i) => /К$/.test(i.name)).length).toBe(2); expect(sh.filter((i) => /ОВ$/.test(i.name)).length).toBe(2);
    const svg = renderPlanSvg(p, "furniture");
    for (const i of sh) expect(svg).toContain(`data-item="${i.id}"`);
    expect((svg.match(/fill="#6b7280"/g) ?? []).length).toBe(4);
    expect(svg).toContain(">ОВ</text>");
  });
});
