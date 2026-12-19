import type { Project } from "./schema.js";
import { inferKind } from "./devices.js";

/** Точные 33 колонки product-library.csv (Skills for Architects, schema/product-schema.md v2.0). */
export const FFE_HEADER = ["Category", "Brand", "Vendor", "Thumbnail", "Product Name", "Designer", "Indoor/Outdoor", "Description", "SKU", "Link", "Collection", "W", "D", "H", "Seat H", "Unit", "Weight", "Materials", "Colors/Finishes", "Selected Color/Finish", "List Price", "Sale Price", "Currency", "Lead Time", "Warranty", "Certifications", "COM/COL", "Clipped At", "Image URL", "Tags", "Notes", "Status", "Source"] as const;

const CATEGORY: Record<string, string> = {
  armchair: "Chair", chair: "Chair", office_chair: "Chair", stool: "Chair", sofa: "Sofa", bed: "Bed", desk: "Desk", table_round: "Table", table: "Table", side_table: "Table", tv_stand: "Storage", wardrobe: "Storage", wall_cabinet: "Storage", bookshelf: "Shelving",
  curtain: "Window", toilet: "Bath", toilet_wall: "Bath", sink: "Bath", sink_wall: "Bath", sink_pedestal: "Bath", sink_vessel: "Bath", sink_counter: "Bath", bath: "Bath", shower: "Bath",
  kitchen_sink: "Kitchen", kitchen_hob: "Kitchen", kitchen_base: "Kitchen", fridge: "Kitchen", oven: "Kitchen", microwave: "Kitchen", dishwasher: "Kitchen", hood: "Kitchen", hood_slider: "Kitchen", washer: "Kitchen",
  tv: "Accessory", monitor: "Accessory", pc: "Accessory", laptop: "Accessory", printer3d: "Accessory", mirror: "Mirror",
};

/** RFC 4180: поле с запятой, кавычкой или переводом строки — в кавычках, кавычки удваиваются. */
const cell = (v: string | number): string => { const s = String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const inPoly = (pt: { x: number; y: number }, poly: { x: number; y: number }[]): boolean => {
  let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c;
};

/** Ведомость мебели и техники в формате product-library.csv: одна строка на предмет, без выдуманных брендов и цен. */
export function ffeLibraryCsv(p: Project, clippedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z")): string {
  const rows = p.items.map((it) => {
    const kind = inferKind(it.name, it.z, it.h), room = p.rooms.find((r) => r.outline && inPoly(it.pos, r.outline));
    const cat = CATEGORY[kind] ?? "Other";
    const tags = [it.id, room?.name].filter(Boolean).join(", ");
    const notes = `Экспорт из remont-planner-ai; позиция x=${Math.round(it.pos.x)}, y=${Math.round(it.pos.y)} мм; высота подвеса z=${Math.round(it.z)} мм${it.variant ? `; вариант ${it.variant}` : ""}`;
    const row: Record<string, string | number> = { Category: cat, "Product Name": it.name, "Indoor/Outdoor": "Indoor", W: it.w, D: it.d, H: it.h, Unit: "mm", "Selected Color/Finish": it.color ?? "", "Clipped At": clippedAt, Tags: tags, Notes: notes, Status: "saved", Source: "product-data-import" };
    return FFE_HEADER.map((h) => cell(row[h] ?? "")).join(",");
  });
  return [FFE_HEADER.map(cell).join(","), ...rows].join("\r\n") + "\r\n";
}
