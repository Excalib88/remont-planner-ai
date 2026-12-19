import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Project, toDxf, ffeLibraryCsv, FFE_HEADER } from "../src/index.js";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
const load = (): Project => Project.parse(JSON.parse(readFileSync(file, "utf-8")));

/** Разбор CSV по RFC 4180 (для проверки наших же кавычек). */
function parse(csv: string): string[][] {
  const out: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < csv.length; i++) { const c = csv[i]!;
    if (q) { if (c === '"') { if (csv[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\r") { /* skip */ } else if (c === "\n") { row.push(f); out.push(row); row = []; f = ""; } else f += c; }
  return out;
}

describe("экспорт для внешних инструментов", () => {
  it("ffe: ровно 33 колонки, точный заголовок Skills for Architects, CRLF, без BOM", () => {
    expect(FFE_HEADER.length).toBe(33);
    const csv = ffeLibraryCsv(load(), "2026-12-19T00:00:00Z");
    expect(csv.charCodeAt(0)).not.toBe(0xfeff); expect(csv.endsWith("\r\n")).toBe(true);
    const rows = parse(csv).filter((r) => r.length > 1);
    expect(rows[0]).toEqual([...FFE_HEADER]);
    for (const r of rows) expect(r.length, r[4]).toBe(33);
  });
  it("ffe: по строке на каждый предмет, категории из словаря, размеры в мм, ничего не выдумано", () => {
    const p = load(), rows = parse(ffeLibraryCsv(p)).filter((r) => r.length > 1).slice(1);
    expect(rows.length).toBe(p.items.length);
    const cats = new Set(["Chair", "Table", "Sofa", "Bed", "Light", "Storage", "Desk", "Shelving", "Rug", "Mirror", "Accessory", "Tabletop", "Kitchen", "Bath", "Window", "Door", "Outdoor Furniture", "Textile", "Acoustic", "Planter", "Partition", "Other"]);
    const col = (n: string) => FFE_HEADER.indexOf(n as never);
    for (const r of rows) { expect(cats.has(r[0]!), r[4]).toBe(true); expect(r[col("Unit")]).toBe("mm"); expect(r[col("Status")]).toBe("saved"); expect(r[col("Source")]).toBe("product-data-import"); for (const n of ["Brand", "SKU", "List Price", "Link", "Currency"]) expect(r[col(n)], n).toBe(""); }
    expect(rows.find((r) => r[4]!.startsWith("Унитаз"))![0]).toBe("Bath");
    expect(rows.find((r) => r[4]!.startsWith("Холодильник"))![0]).toBe("Kitchen");
    expect(rows.find((r) => r[4]!.includes("Г-стол") || r[4]!.toLowerCase().includes("стол"))).toBeTruthy();
  });
  it("ffe: названия с запятыми и кавычками не ломают таблицу", () => {
    const p = load(); p.items[0]!.name = 'Шкаф "Лофт", белый'; const rows = parse(ffeLibraryCsv(p)).filter((r) => r.length > 1);
    expect(rows[1]![4]).toBe('Шкаф "Лофт", белый'); expect(rows[1]!.length).toBe(33);
  });
  it("ffe: предмет отнесён к комнате (в тегах имя комнаты и id)", () => {
    const p = load(), rows = parse(ffeLibraryCsv(p)).filter((r) => r.length > 1).slice(1), t = rows.find((r) => r[FFE_HEADER.indexOf("Tags")]!.startsWith("i54,"))!;
    expect(t[FFE_HEADER.indexOf("Tags")]).toContain("Ванная детская");
  });
  it("DXF плана: непустой, с секциями и слоями, пригодный для floorplan-to-3d-house", () => {
    const d = toDxf(load()); expect(d).toContain("SECTION"); expect(d).toContain("ENTITIES"); expect(d.trim().endsWith("EOF")).toBe(true);
    const layers = new Set([...d.matchAll(/\n8\r?\n(\w+)/g)].map((m) => m[1])); for (const l of ["WALLS", "DOORS", "WINDOWS", "ROOM_OUTLINE", "FURNITURE", "PLUMBING"]) expect(layers.has(l), l).toBe(true);
    expect((d.match(/\n(LINE|LWPOLYLINE|POLYLINE)\r?\n/g) ?? []).length).toBeGreaterThan(20);
  });
});

describe("данные: проёмы не дублируются", () => {
  it("в демо нет двух проёмов с одинаковыми стеной, отступом и шириной", () => {
    const p = load(), keys = p.openings.map((o) => `${o.wall}|${o.offset}|${o.width}`);
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i); expect(dup).toEqual([]);
  });
  it("проёмы на одной стене не перекрываются", () => {
    const p = load();
    for (const w of p.walls) { const os = p.openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset); for (let i = 1; i < os.length; i++) expect(os[i - 1]!.offset + os[i - 1]!.width, `${os[i - 1]!.id}/${os[i]!.id}`).toBeLessThanOrEqual(os[i]!.offset); }
  });
});
