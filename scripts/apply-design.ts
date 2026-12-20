// Применяет к проекту решатели: двери, расстановка спален, кухонная линия; перекладывает трубы и кабели.
// tsx scripts/apply-design.ts <project.json> [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { renderPlanSvg, Project, optimizeDoors, solveRoom, routePipes, routeCircuit, audit, type Item } from "@rpai/core";
const file = process.argv[2] ?? "examples/kv337/project.json", write = process.argv.includes("--write");
const raw = JSON.parse(readFileSync(file, "utf-8")); let p = Project.parse(raw); const orig = p;
const log = (s: string) => console.log(s);

const patchItem = (id: string, f: (i: Item) => Item) => { p = { ...p, items: p.items.map((i) => (i.id === id ? f(i) : i)) }; };
const setP = (id: string, x: number, y: number, rot: number, faceTo?: { x: number; y: number }) => patchItem(id, (i) => ({ ...i, pos: { x, y }, rot, ...(faceTo ? { faceTo } : {}) }));
const setD = (id: string, host: object) => { p = { ...p, devices: p.devices.map((d) => (d.id === id ? { ...d, host: { ...(d.host as object), ...host } as typeof d.host } : d)) }; };
// ===== Кухня-гостиная: угловая кухня (как на исходной планировке), ТВ на западной стене, диван у восточной =====
// западная нитка (стена x=0, лицом на восток): угол, мойка, ПММ, рабочая зона, колонна с духовкой; южная нитка (y=4190, лицом на север): плита, рабочая зона, холодильник
patchItem("i31", (i) => ({ ...i, name: "Угловой модуль", w: 600, d: 600 })); setP("i31", 300, 3890, 0, { x: 1500, y: 2700 });
patchItem("i22", (i) => ({ ...i, d: 450 })); patchItem("i73", (i) => ({ ...i, d: 450 }));
setP("i21", 300, 3290, 0); setP("i22", 300, 2765, 0); setP("i20", 300, 2215, 0);
for (const id of ["i27", "i28", "i29", "i30"]) setP(id, 300, 1590, 0);
setP("i74", 175, 3290, 0); setP("i73", 175, 2765, 0); setP("i26", 175, 2215, 0); setP("i24", 175, 4015, 0);
const N = (x: number) => ({ x, y: 3000 });
setP("i19", 1400, 3890, 90, N(1400)); patchItem("i23", (i) => ({ ...i, w: 700, d: 920 })); setP("i23", 2510, 3840, 90, N(2510));
if (!p.items.some((i) => i.id === "i95")) p = { ...p, items: [...p.items, { ...p.items.find((i) => i.id === "i20")!, id: "i95", name: "Рабочая зона 2" }] };
if (!p.items.some((i) => i.id === "i96")) p = { ...p, items: [...p.items, { ...p.items.find((i) => i.id === "i20")!, id: "i96", name: "Б-350" }] };
patchItem("i96", (i) => ({ ...i, d: 350, name: "Б-350" })); setP("i96", 1875, 3890, 90, N(1875));
patchItem("i95", (i) => ({ ...i, d: 500 })); setP("i95", 850, 3890, 90, N(850));
setP("i25", 1400, 4015, 90, N(1400)); setP("i75", 1400, 3950, 90, N(1400)); setP("i76", 2510, 3890, 90, N(2510));
// розетки и приборы переехали вместе с мебелью
const W2 = (id: string, offset: number, z?: number) => setD(id, { wall: "w2", offset, ...(z !== undefined ? { z } : {}) }), W9 = (id: string, offset: number, z?: number) => setD(id, { wall: "w9", offset, ...(z !== undefined ? { z } : {}) });
W9("d1", 2250, 300); W2("d2", 1590, 300); W2("d3", 1590, 1950); W2("d4", 2300, 300); W9("d5", 900, 150); W9("d6", 900, 2350); W2("d7", 2200, 1100); W2("d8", 2765, 1100); W2("d9", 2200, 2300);
setD("f8", { wall: "w2", offset: 3290, z: 300 }); setD("f9", { wall: "w2", offset: 2765, z: 300 });
setD("d16", { wall: "w8", offset: 3450 }); setD("d17", { wall: "w8", offset: 3050 }); setD("d18", { wall: "w8", offset: 3250 }); setD("d10", { wall: "w8", offset: 1450, z: 1100 });
setD("d11", { wall: "w8", offset: 700, z: 1200 }); setD("d12", { wall: "w8", offset: 1250, z: 1200 }); setD("d13", { wall: "w8", offset: 1650, z: 300 });
// ТВ на западной стене (тумба 1200 мм), диван спинкой к восточной стене лицом к ТВ, обеденный стол 1500×900 у окон
patchItem("i12", (i) => ({ ...i, d: 900 })); setP("i12", 4030, 1050, 180); patchItem("i13", (i) => ({ ...i, d: 900 })); setP("i13", 4200, 1050, 180); // ТВ строго напротив дивана
patchItem("i10", (i) => ({ ...i, w: 1600 })); setP("i10", 2770, 1015, 270, { x: 4230, y: 1050 }); p = { ...p, items: p.items.filter((i) => i.id !== "i11") }; // журнальный столик перед ТВ убран по просьбе
// стол 1800×800 вплотную к спинке дивана (диван x 1700..2600, стол x 2600..3400), стулья с востока и с юга
patchItem("i14", (i) => ({ ...i, w: 1700, d: 800 })); setP("i14", 1920, 1050, 90);
setP("i15", 1310, 500, 90, { x: 1920, y: 500 }); setP("i16", 1310, 1000, 90, { x: 1920, y: 1000 }); setP("i17", 1720, 2160, 0, { x: 1720, y: 1050 }); setP("i18", 2120, 2160, 0, { x: 2120, y: 1050 });
// ===== Санузел мастер-спальни: как на исходной схеме (шахта К/ОВ вдоль северной стены, унитаз слева, раковина под шахтой), но с ванной вместо душа =====
patchItem("shaft1", (i) => ({ ...i, name: "Шахта К", w: 250, d: 400 })); setP("shaft1", 125, 4510, 0);
const addShaft = (id: string, name: string, x: number, y: number, w: number, d: number) => { if (!p.items.some((i) => i.id === id)) p = { ...p, items: [...p.items, { ...p.items.find((i) => i.id === "shaft1")!, id }] }; patchItem(id, (i) => ({ ...i, name, w, d })); setP(id, x, y, 0); };
addShaft("shaft2", "Шахта ОВ", 475, 4510, 450, 400); // санузел мастер-спальни: стояки К и ОВ у северной стены, как на исходной схеме
// ===== Детская ванная как на схеме: ванна у западной стены, шахты К и ОВ справа сверху, унитаз у шахты, раковина у восточной стены =====
// (унитаз и раковина строго под шахтой, как на схеме, перегородили бы подход к ванне 700 мм в комнате 2,37 м: зеркало прежней проверенной планировки)
addShaft("shaft3", "Шахта К", 7245, 4310, 150, 400); addShaft("shaft4", "Шахта ОВ", 7065, 4310, 210, 400);
patchItem("i52", (i) => ({ ...i, w: 750, d: 1700 })); setP("i52", 5325, 4960, 0);
patchItem("i53", (i) => ({ ...i, w: 450, d: 600 })); setP("i53", 7095, 5500, 0, { x: 6000, y: 5500 });
patchItem("i86", (i) => ({ ...i, w: 150, d: 600 })); setP("i86", 7245, 5500, 0);
setP("i54", 6595, 4435, 0);
setD("f5", { wall: "w15", offset: 850, z: 300 }); setD("f6", { wall: "w3", offset: 5500, z: 300 }); setD("f7", { wall: "w10", offset: 1645, z: 300 });
setD("d28", { wall: "w3", offset: 5500, z: 2050 }); setD("d29", { wall: "w3", offset: 4950, z: 1000 }); setD("d64", { wall: "w14", offset: 400, z: 300 });
patchItem("i48", (i) => ({ ...i, w: 1700, d: 750 })); setP("i48", 2495, 5160, 90);
setP("i49", 1090, 4535, 0, { x: 1090, y: 5800 }); setP("i50", 325, 5170, 270, { x: 1500, y: 5170 }); setP("i51", 300, 6130, 0, { x: 1500, y: 6130 });
if (!p.items.some((i) => i.id === "i97")) p = { ...p, items: [...p.items, { ...p.items.find((i) => i.id === "i47")!, id: "i97", name: "Зеркало", pos: { x: 1090, y: 4335 }, w: 600, d: 40, h: 800, z: 1100, rot: 0 }] };
setD("f1", { wall: "w12", offset: 600, z: 300 }); setD("f2", { wall: "w2", offset: 5170, z: 300 }); setD("f3", { wall: "w9", offset: 590, z: 300 }); setD("f4", { wall: "w13", offset: 300, z: 300 });
setD("d25", { wall: "w9", offset: 590, z: 2050 }); setD("d26", { wall: "w13", offset: 1800, z: 1000 }); setD("d27", { wall: "w13", offset: 300, z: 1000 });
const k = { devicesMoved: ["f8", "f9", "f1", "f2", "f3", "f4", "f5", "f6", "f7"] };
// 2) расстановка комнат
// ===== Спальня Артура: кровать у восточной стены, ТВ напротив, шкаф-угол, рабочий стол от подоконника в угловой шкаф =====
setP("i37", 5150, 9250, 0, { x: 5150, y: 10500 }); setP("i38", 4350, 8455, 0); setP("i4", 3280, 10850, 270, { x: 4280, y: 10850 }); patchItem("i4", (i) => ({ ...i, w: 1200 }));
setP("i39", 3180, 10050, 0); // тумба у ТВ
patchItem("i40", (i) => ({ ...i, pos: { x: 4725, y: 11750 }, w: 850, d: 600, rot: 0, faceTo: { x: 4725, y: 11000 } })); setP("i41", 4725, 11150, 0);
if (!p.items.some((i) => i.id === "i93")) { const t = p.items.find((i) => i.id === "i33")!; p = { ...p, items: [...p.items, { ...t, id: "i93", name: "Тумба угловая", pos: { x: 5450, y: 11750 }, w: 600, d: 600, h: 750, faceTo: { x: 4450, y: 11750 } }] }; }
if (!p.items.some((i) => i.id === "i90")) p = { ...p, items: [...p.items, { ...p.items.find((i) => i.id === "i45")!, id: "i90", name: "ТВ 43\"", pos: { x: 3010, y: 9300 }, d: 960 }] };
p = { ...p, devices: p.devices.map((d) => (d.id === "d50" ? { ...d, host: { ...(d.host as object), wall: "w5", offset: 2400, z: 300 } as typeof d.host } : d.id === "d53" ? { ...d, label: "За телевизором", frame: "socket2+tv+lan", host: { ...(d.host as object), offset: 1050, z: 1100 } as typeof d.host } : d.id === "d47" ? { ...d, host: { ...(d.host as object), wall: "w17", offset: 150 } as typeof d.host } : d.id === "f14" ? { ...d, host: { ...(d.host as object), wall: "w22", offset: 1000, z: 300 } as typeof d.host } : d)) };
// ===== Спальня Амали: стол от подоконника на всю северную стену в угловые тумбы =====
setP("i32", 6315, 1400, 0, { x: 5315, y: 1400 }); setP("i33", 7115, 2200, 0); setP("i34", 4575, 800, 0);
patchItem("i35", (i) => ({ ...i, pos: { x: 5835, y: 300 }, w: 1970, d: 600, faceTo: { x: 5835, y: 1300 } })); setP("i36", 5100, 900, 0);
if (!p.items.some((i) => i.id === "i91")) { const t = p.items.find((i) => i.id === "i33")!; p = { ...p, items: [...p.items, { ...t, id: "i91", name: "Тумба угловая", pos: { x: 4600, y: 300 }, w: 500, d: 600, h: 750, faceTo: { x: 4600, y: 1300 } }, { ...t, id: "i92", name: "Тумба угловая", pos: { x: 7070, y: 400 }, w: 500, d: 800, h: 750, faceTo: { x: 6070, y: 400 } }] }; }
p = { ...p, devices: p.devices.map((d) => (d.id === "d19" ? { ...d, host: { ...(d.host as object), offset: 4900 } as typeof d.host } : d.id === "d20" ? { ...d, host: { ...(d.host as object), offset: 2700 } as typeof d.host } : d.id === "d22" ? { ...d, host: { ...(d.host as object), offset: 2200, z: 700 } as typeof d.host } : d.id === "f12" ? { ...d, host: { ...(d.host as object), wall: "w8", offset: 1500, z: 300 } as typeof d.host } : d)) };
// мастер-спальня: полноценный столик в углу у двери (пользователь: нарушение прохода в углу не критично)
patchItem("i46", (i) => ({ ...i, name: "Туалетный столик", pos: { x: 2670, y: 10775 }, w: 400, d: 750, rot: 0, faceTo: undefined })); patchItem("i47", (i) => ({ ...i, pos: { x: 2850, y: 10775 }, w: 40, d: 600, rot: 0 }));
patchItem("i42", (i) => ({ ...i, pos: { x: 1000, y: 9750 } }));
// кабинет: o26 — не окно, а недорисованная стена (по ответу пользователя), стена сплошная
p = { ...p, openings: p.openings.filter((o) => o.id !== "o26"), items: p.items.filter((i) => i.id !== "i83") };
// 3) двери
const d = optimizeDoors(p); p = d.project; for (const c of d.changes) log(`дверь ${c.id}: ${c.before.hinge}/${c.before.room} → ${c.after.hinge}/${c.after.room} (${c.costBefore} → ${c.costAfter}) ${c.why.join("; ")}`);
// розетка «у стола» Артура переезжает вместе со столом: южная стена, справа от окна (стол у окна, под ним розетку не поставить)
p = { ...p, devices: p.devices.map((d) => (d.id === "d52" ? { ...d, host: { ...(d.host as object), wall: "w24", offset: 2070, z: 850 } as typeof d.host } : d)) };
// 4) трубы: заново для приборов, у которых сдвинулись подключения
const moved = new Set(k.devicesMoved), np = routePipes(p); const pipes = [...p.pipes];
for (const n of np) if (n.fixture && moved.has(n.fixture)) { const i = pipes.findIndex((o) => o.fixture === n.fixture && o.system === n.system); if (i >= 0) pipes[i] = { ...n, id: pipes[i]!.id }; else pipes.push({ ...n, id: `p_${n.fixture}_${n.system}` }); }
p = { ...p, pipes };
// 5) кабели по оптимальному порядку
const tmp = { ...p, cables: [] as Project["cables"] }; for (const c of p.circuits) for (const kb of routeCircuit(tmp, c.id)) tmp.cables.push(kb); log(`кабели: ${orig.cables.reduce((s, c) => s + c.path.length, 0)} → ${tmp.cables.length} трасс`); p = { ...p, cables: tmp.cables };
const a = audit(p); log(`аудит: ошибок ${a.counts.error}, предупреждений ${a.counts.warn}, рекомендаций ${a.counts.info}`); for (const f of a.findings.filter((x) => x.severity !== "info")) log(`  [${f.severity}] ${f.ruleId} ${f.message}`);
if (process.argv.includes("--svg")) {
  const crop = (svg: string, x: number, y: number, w: number, h: number) => svg.replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${w} ${h}"`).replace(/width="[^"]*"/, `width="${Math.round(w / 5)}"`).replace(/height="[^"]*"/, `height="${Math.round(h / 5)}"`);
  const dir = "C:/Projects/tools/floorplan-run/kv337/", R: Record<string, number[]> = { kg: [-300, -300, 4800, 4800], amal: [2800, 8100, 3100, 4200], art: [4200, -300, 3300, 4400], mst: [-200, 8100, 3300, 3400] };
  for (const [k, r] of Object.entries(R)) { writeFileSync(dir + `new_${k}.svg`, crop(renderPlanSvg(p, "furniture"), r[0]!, r[1]!, r[2]!, r[3]!)); writeFileSync(dir + `old_${k}.svg`, crop(renderPlanSvg(orig, "furniture"), r[0]!, r[1]!, r[2]!, r[3]!)); }
}
if (write) {
  const byId = <T extends { id: string }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
  const im = byId(p.items), dm = byId(p.devices), om = byId(p.openings);
  raw.items = [...raw.items.filter((i: any) => im.has(i.id)).map((i: any) => { const n = im.get(i.id)!; const o = { ...i, name: n.name, pos: n.pos, w: n.w, d: n.d, rot: n.rot }; if (n.faceTo) o.faceTo = n.faceTo; else delete o.faceTo; return o; }), ...p.items.filter((n) => !raw.items.some((i: any) => i.id === n.id))];
  raw.devices = raw.devices.map((x: any) => { const n = dm.get(x.id)!; return { ...x, host: n.host, label: n.label, frame: n.frame }; });
  raw.openings = raw.openings.filter((x: any) => om.has(x.id)).map((x: any) => { const n = om.get(x.id)!; const o = { ...x }; if (n.hinge) o.hinge = n.hinge; if (n.room) o.room = n.room; return o; });
  raw.pipes = p.pipes; raw.cables = p.cables;
  writeFileSync(file, JSON.stringify(raw, null, 1) + "\n", "utf-8"); log("записано " + file);
}
