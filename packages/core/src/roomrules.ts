import type { Project, Pt, Room, Opening } from "./schema.js";
import type { Poly, Sev } from "./knowledge.js";
import { overlaps, polyGap } from "./knowledge.js";
import { devicePos } from "./render2d.js";
import { distanceField, largestSquare, makeGrid, pointInPoly, reach, cellOf } from "./freespace.js";
import { polygonArea } from "./geometry.js";
import { doorLanding, doorOpensInto, doorZone } from "./doorgeom.js";

export interface RoomRuleCtx {
  polys: Poly[]; roomOf: (pt: Pt) => Room | undefined;
  add: (id: string, message: string, ref?: string, sev?: Sev) => void;
  front: (q: Poly, skip?: (q: Poly) => boolean) => number;
}

const FLOORED = (q: Poly) => (q.item.z ?? 0) < 500;
const IGN = new Set(["mirror", "wall_cabinet", "hood", "hood_slider", "tv", "ladder", "swing", "curtain", "radiator"]);
const isSmall = (q: Poly) => ["chair", "stool", "armchair", "pouf", "office_chair"].includes(q.kind) || !q.item.name || /стул|табурет|кресл/i.test(q.item.name);
const isWet = (r: Room) => /ванн|санузел|туалет|wc/i.test(r.name);
const isKitchen = (r: Room) => /кухн/i.test(r.name);
const isBedroom = (r: Room) => /спальн|детск/i.test(r.name) && !/гостин|ванн|санузел|туалет/i.test(r.name);
const nm = (q: Poly) => q.item.name || q.kind;
const proj = (pts: Pt[], ax: Pt): [number, number] => { const v = pts.map((q) => q.x * ax.x + q.y * ax.y); return [Math.min(...v), Math.max(...v)]; };
/** Верх стопки предметов, стоящих друг на друге (ящик → духовка → СВЧ → антресоль): колонна «в потолок». */
export function stackTop(q: Poly, all: Poly[]): number {
  let top = (q.item.z ?? 0) + q.item.h; const seen = new Set<Poly>([q]);
  for (let guard = 0; guard < 6; guard++) { const nx = all.find((o) => !seen.has(o) && Math.abs((o.item.z ?? 0) - top) <= 80 && Math.hypot(o.item.pos.x - q.item.pos.x, o.item.pos.y - q.item.pos.y) < Math.max(q.w, q.d) * 0.6); if (!nx) break; seen.add(nx); top = (nx.item.z ?? 0) + nx.item.h; }
  return top;
}
const segPoly = (a: Pt, b: Pt, poly: Pt[]) => { let m = 1e12; for (let i = 0; i < 9; i++) { const t = i / 8, s = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; for (let k = 0; k < poly.length; k++) { const p1 = poly[k]!, p2 = poly[(k + 1) % poly.length]!, vx = p2.x - p1.x, vy = p2.y - p1.y, l2 = vx * vx + vy * vy || 1, u = Math.max(0, Math.min(1, ((s.x - p1.x) * vx + (s.y - p1.y) * vy) / l2)); m = Math.min(m, Math.hypot(s.x - p1.x - vx * u, s.y - p1.y - vy * u)); } } return m; };

/** Модуль кухни: низ на полу, вид — кухонный. */
const KMOD = ["kitchen_base", "kitchen_sink", "kitchen_hob", "dishwasher", "fridge", "washer"];

/** Столешница, примыкающая к модулю `q` с одной стороны (sgn = ±1 вдоль его ширины): сумма ширин подряд идущих рабочих модулей без разрывов. Мойка, плита, посудомойка, холодильник и колонны столешницей не считаются. */
export function worktopBeside(q: Poly, sgn: 1 | -1, mods: Poly[], all: Poly[]): { width: number; blocker?: Poly } {
  const ax = { x: q.rx.x * sgn, y: q.rx.y * sgn }; let [lo, hi] = proj(q.pts, ax), edge = hi, width = 0; void lo;
  const [f0, f1] = proj(q.pts, q.f), used = new Set<Poly>([q]);
  for (let guard = 0; guard < 8; guard++) {
    let best: Poly | undefined, bs = 1e9;
    for (const m of mods) { if (used.has(m)) continue; const [m0, m1] = proj(m.pts, ax), [g0, g1] = proj(m.pts, q.f); if (m0 - edge > 120 || m0 - edge < -80 || Math.min(f1, g1) - Math.max(f0, g0) < 150) continue; if (m0 < bs) { bs = m0; best = m; } }
    if (!best) return { width };
    const tall = stackTop(best, all) >= 1500, work = best.kind === "kitchen_base" && !tall;
    if (!work) return { width, blocker: best };
    const [m0, m1] = proj(best.pts, ax); width += m1 - Math.max(m0, edge); edge = m1; used.add(best);
  }
  return { width };
}

export function roomRules(p: Project, c: RoomRuleCtx): void {
  const { polys, roomOf, add } = c, wallM = new Map(p.walls.map((w) => [w.id, w]));
  const inRoom = (r: Room) => polys.filter((q) => roomOf(q.item.pos)?.id === r.id);
  const windowsOf = (r: Room) => p.openings.filter((o) => o.kind === "window" && (o.room ? o.room === r.id : r.walls.includes(o.wall)));
  const winSeg = (o: Opening): [Pt, Pt] | null => { const w = wallM.get(o.wall); if (!w) return null; const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L; return [{ x: w.a.x + dx * o.offset, y: w.a.y + dy * o.offset }, { x: w.a.x + dx * (o.offset + o.width), y: w.a.y + dy * (o.offset + o.width) }]; };

  for (const r of p.rooms) {
    if (!r.outline) continue;
    const here = inRoom(r), blockers = here.filter((q) => FLOORED(q) && !IGN.has(q.kind) && !isSmall(q) && !(q.kind === "side_table" && /туалетн/i.test(q.item.name)) && q.item.h >= 300 && (q.item.z ?? 0) < 300);

    // ---------- кухня ----------
    if (isKitchen(r)) {
      const mods = here.filter((q) => KMOD.includes(q.kind) && (q.item.z ?? 0) < 100 && Math.min(q.w, q.d) >= 240);
      for (const h of mods.filter((q) => q.kind === "kitchen_hob")) {
        const a = worktopBeside(h, 1, mods, here).width, b = worktopBeside(h, -1, mods, here).width;
        if (Math.min(a, b) < 300 || Math.max(a, b) < 400) add("KIT-08", `Варочная в «${r.name}»: столешницы по бокам ${Math.round(a)} и ${Math.round(b)} мм, нужно не менее 300 с каждой стороны (и 400 хотя бы с одной).`, h.item.id);
      }
      for (const s of mods.filter((q) => q.kind === "kitchen_sink")) {
        const a = worktopBeside(s, 1, mods, here).width, b = worktopBeside(s, -1, mods, here).width, best = Math.max(a, b);
        if (best < 400) add("KIT-09", `Мойка в «${r.name}»: рядом столешницы ${Math.round(a)} и ${Math.round(b)} мм (посудомойка и колонна не считаются), нужно не менее 400 с одной стороны.`, s.item.id);
        else if (best < 600) add("KIT-09", `Мойка в «${r.name}»: рабочая поверхность рядом ${Math.round(best)} мм — допустимо, удобнее 600.`, s.item.id, "info");
      }
      for (const f of mods.filter((q) => q.kind === "fridge")) {
        const a = worktopBeside(f, 1, mods, here).width, b = worktopBeside(f, -1, mods, here).width;
        // поверхность напротив (стол или столешница в 0,6–1,4 м перед дверцей) тоже годится, чтобы выложить продукты
        const opposite = here.some((t) => t !== f && ["table", "table_round", "desk", "kitchen_base"].includes(t.kind) && (t.item.z ?? 0) < 100 && t.item.h >= 650 && t.item.h <= 950 && (() => { const g = polyGap(f.pts, t.pts), v = { x: t.item.pos.x - f.item.pos.x, y: t.item.pos.y - f.item.pos.y }, l = Math.hypot(v.x, v.y) || 1; return g >= 600 && g <= 1400 && (v.x * f.f.x + v.y * f.f.y) / l > 0.6; })());
        if (Math.max(a, b) < 300 && !opposite) add("KIT-10", `Холодильник в «${r.name}»: рядом столешницы ${Math.round(a)} и ${Math.round(b)} мм и нет стола напротив — продукты некуда поставить, нужно не менее 300 с одной стороны.`, f.item.id);
        for (const h of mods.filter((q) => q.kind === "kitchen_hob")) { const g = polyGap(f.pts, h.pts); if (g < 300) add("KIT-10", `Холодильник стоит в ${Math.round(g)} мм от варочной, нужно не менее 300: он греется, а плита забрызгивается.`, f.item.id); }
        const fr = c.front(f); if (fr < 750) add("KIT-11", `Холодильник в «${r.name}»: перед ним свободно ${fr} мм, нужно не менее 750 для открытой дверцы.`, f.item.id, fr < 550 ? "error" : undefined);
      }
      const sink = mods.find((q) => q.kind === "kitchen_sink");
      if (sink) for (const d of mods.filter((q) => q.kind === "dishwasher")) { const g = polyGap(d.pts, sink.pts); if (g > 600) add("KIT-12", `Посудомойка «${nm(d)}» в ${Math.round(g)} мм от мойки, лучше вплотную (общий слив и подвод).`, d.item.id); }
      const len = mods.filter((q) => ["kitchen_base", "kitchen_sink", "kitchen_hob", "dishwasher"].includes(q.kind) && stackTop(q, here) < 1500).reduce((sum, q) => sum + Math.max(q.w, q.d), 0), area = polygonArea(r.outline) / 1e6;
      if (mods.length && len < (area < 9 ? 1800 : 2400)) add("KIT-13", `Кухня «${r.name}»: суммарная длина нижних модулей ${Math.round(len)} мм, нужно не менее ${area < 9 ? 1800 : 2400}.`, r.id);
    }

    // ---------- спальня и детская ----------
    const beds = here.filter((q) => q.kind === "bed");
    const kids = /детск/i.test(r.name) || beds.some((b) => Math.min(b.item.w, b.item.d) <= 1300);
    for (const b of beds) {
      const head = { x: b.item.pos.x - b.f.x * b.d / 2, y: b.item.pos.y - b.f.y * b.d / 2 }, ha = { x: head.x - b.rx.x * b.w / 2, y: head.y - b.rx.y * b.w / 2 }, hb = { x: head.x + b.rx.x * b.w / 2, y: head.y + b.rx.y * b.w / 2 };
      const underWin = windowsOf(r).find((o) => { const s = winSeg(o); if (!s) return false; const [t0, t1] = proj([s[0], s[1]], b.rx), [h0, h1] = proj([ha, hb], b.rx); if (Math.min(t1, h1) - Math.max(t0, h0) < 150) return false; return Math.min(segPoly(s[0], s[1], [ha, hb]), segPoly(ha, hb, [s[0], s[1]])) < 450; });
      if (underWin) add("BED-03", `Изголовье кровати «${nm(b)}» под окном ${underWin.id} (${underWin.width} мм): сквозняк и свет в лицо.`, b.item.id);
    }
    if (isBedroom(r) || /гостин|кабинет/i.test(r.name) && !isKitchen(r)) {
      const g = makeGrid(r.outline, blockers.map((q) => q.pts), 50), cells = g.free.reduce((s, v) => s + v, 0), all = makeGrid(r.outline, [], 50).free.reduce((s, v) => s + v, 0), share = all ? cells / all : 1, need = /гостин/i.test(r.name) ? 0.4 : isBedroom(r) ? 0.35 : 0.3;
      if (!isKitchen(r) && share < need) add("ROOM-04", `«${r.name}»: свободного пола ${Math.round(share * 100)}% площади, нужно не менее ${Math.round(need * 100)}%.`, r.id);
      if (kids && isBedroom(r)) { const sq = largestSquare(g); if (sq < 1200) add("KID-01", `«${r.name}»: самое большое свободное пятно ${Math.round(sq)}×${Math.round(sq)} мм, для игры нужно не менее 1200×1200 (лучше 1400).`, r.id); }
    }
    if (kids && isBedroom(r)) {
      const wins = windowsOf(r);
      for (const d of here.filter((q) => (q.kind === "desk" || (q.kind === "table" && q.item.h >= 650 && q.item.h <= 800)) && FLOORED(q) && !/обеден/i.test(q.item.name))) {
        const segs = wins.map(winSeg).filter(Boolean) as [Pt, Pt][]; if (!segs.length) continue;
        const dist = Math.min(...segs.map((s) => Math.min(segPoly(s[0], s[1], d.pts), 1e9)));
        if (dist > 1500) add("KID-02", `Стол «${nm(d)}» в ${Math.round(dist)} мм от окна, для занятий нужно не дальше 1500: дневной свет.`, d.item.id);
      }
    }

    // ---------- окна и радиаторы ----------
    for (const o of windowsOf(r)) {
      const w = wallM.get(o.wall); if (!w) continue; const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dir = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, nrm = { x: -dir.y, y: dir.x };
      const base = w.a.x * nrm.x + w.a.y * nrm.y;
      for (const q of here) {
        if (["curtain", "radiator", "mirror", "tv", "swing", "ladder"].includes(q.kind) || isSmall(q) || q.item.h < 200) continue;
        const z0 = q.item.z ?? 0, z1 = z0 + q.item.h; if (z1 <= o.sill + 50 || z0 >= o.sill + o.height) continue;
        const [a0, a1] = proj(q.pts, dir), start = w.a.x * dir.x + w.a.y * dir.y + o.offset; if (Math.min(a1, start + o.width) - Math.max(a0, start) < 100) continue;
        const [n0, n1] = proj(q.pts, nrm), dn = Math.min(Math.abs(n0 - base), Math.abs(n1 - base)) - w.thickness / 2; if (dn < 300 && q.pts.some((pt) => pointInPoly(pt, r.outline!)) ) add("WIN-03", `«${nm(q)}» стоит в ${Math.max(0, Math.round(dn))} мм от окна ${o.id} и выше подоконника (${Math.round(z1)} мм над полом): окно закрыто.`, q.item.id);
      }
    }
    for (const d of p.devices.filter((x) => x.type === "radiator" && "wall" in x.host && (x.host.room ? x.host.room === r.id : r.walls.includes(x.host.wall)))) {
      const pos = devicePos(d, wallM); if (!pos) continue; const w = wallM.get((d.host as { wall: string }).wall)!; const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, dir = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, nrm = { x: -dir.y, y: dir.x }, zr = (d.host as { z: number }).z;
      for (const q of here) { if (IGN.has(q.kind) || q.kind === "curtain" || isSmall(q) || (q.item.z ?? 0) + q.item.h < zr + 100 || (q.item.z ?? 0) > zr + 400) continue; const [a0, a1] = proj(q.pts, dir), c0 = pos.x * dir.x + pos.y * dir.y; if (Math.min(a1, c0 + 500) - Math.max(a0, c0 - 500) < 100) continue; const [n0, n1] = proj(q.pts, nrm), base = w.a.x * nrm.x + w.a.y * nrm.y, dn = Math.min(Math.abs(n0 - base), Math.abs(n1 - base)) - w.thickness / 2; if (dn < 150) add("RAD-01", `«${nm(q)}» стоит в ${Math.max(0, Math.round(dn))} мм от радиатора ${d.id}: теплоотдача падает.`, q.item.id); }
    }

    // ---------- двери не бьют друг друга ----------
    const doors = p.openings.filter((o) => o.kind === "door" && o.room === r.id && r.walls.includes(o.wall)).map((o) => ({ o, s: doorOpensInto(p, o) })).filter((x) => x.s) as { o: Opening; s: NonNullable<ReturnType<typeof doorOpensInto>> }[];
    for (let i = 0; i < doors.length; i++) for (let j = i + 1; j < doors.length; j++) if (overlaps(doors[i]!.s.poly, doors[j]!.s.poly)) add("DOOR-03", `Двери ${doors[i]!.o.id} и ${doors[j]!.o.id} открываются в «${r.name}» навстречу и задевают друг друга.`, doors[i]!.o.id);

    // ---------- проходимость ----------
    {
      const open = p.openings.filter((o) => (o.kind === "door" || o.kind === "passage") && r.walls.includes(o.wall));
      for (const o of open) { const z = doorZone(p, o, r.id); if (!z) continue; const hit = blockers.find((q) => q.item.h >= 300 && overlaps(z, q.pts)); if (hit) add("PATH-01", `Проём ${o.id} в «${r.name}» загорожен: «${nm(hit)}» стоит в 500 мм перед ним.`, o.id); }
      const pts = open.map((o) => ({ o, q: doorLanding(p, o, r.id, 350) })).filter((x) => x.q) as { o: Opening; q: Pt }[];
      if (pts.length) {
        const g = makeGrid(r.outline, blockers.map((q) => q.pts), 50), dist = distanceField(g), seen = reach(g, dist, 290 + g.step / 2, [cellOf(g, pts[0]!.q)]);
        const got = (q: Pt, tol = 400) => { const [ci, cj] = cellOf(g, q), R = Math.ceil(tol / g.step); for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && seen[j * g.nx + i] && Math.hypot(di, dj) * g.step <= tol) return true; } return false; };
        for (const x of pts.slice(1)) if (!got(x.q, 250)) add("PATH-01", `В «${r.name}» нет прохода шириной 600 мм между дверями ${pts[0]!.o.id} и ${x.o.id}: путь перекрыт мебелью.`, x.o.id);
        if (/кухн|гостин/i.test(r.name) && pts.length > 1) { // главный проход 900 мм от самого широкого входа до приборов и других дверей
          const wide = pts.reduce((a, b) => (b.o.width > a.o.width ? b : a)), R9 = 450 + g.step / 2, [ci, cj] = cellOf(g, wide.q), seeds: [number, number][] = [];
          for (let dj = -12; dj <= 12; dj++) for (let di = -12; di <= 12; di++) { const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && dist[j * g.nx + i]! >= R9) seeds.push([i, j]); }
          if (seeds.length) {
            const s9 = reach(g, dist, R9, seeds), got9 = (q: Pt, tol: number) => { const [a, b] = cellOf(g, q), Rr = Math.ceil(tol / g.step); for (let dj = -Rr; dj <= Rr; dj++) for (let di = -Rr; di <= Rr; di++) { const i = a + di, j = b + dj; if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && s9[j * g.nx + i] && Math.hypot(di, dj) * g.step <= tol) return true; } return false; };
            for (const q of here.filter((z) => ["kitchen_hob", "kitchen_sink", "fridge"].includes(z.kind) && FLOORED(z))) { const fp = { x: q.item.pos.x + q.f.x * (q.d / 2 + 450), y: q.item.pos.y + q.f.y * (q.d / 2 + 450) }; if (pointInPoly(fp, r.outline) && !got9(fp, 450)) add("PATH-02", `В «${r.name}» нет прохода 900 мм от входа к «${nm(q)}»: мебель сужает путь.`, q.item.id); }
            for (const x of pts) if (x !== wide && !got9(x.q, 650)) add("PATH-02", `В «${r.name}» нет прохода 900 мм от входа ${wide.o.id} к двери ${x.o.id}.`, x.o.id);
          }
        }
        for (const q of here.filter((z) => ["wardrobe", "desk", "sink", "sink_pedestal", "sink_wall", "sink_counter", "toilet", "toilet_wall", "washer", "kitchen_sink", "kitchen_hob", "fridge"].includes(z.kind) && FLOORED(z) && (z.item.z ?? 0) < 100)) {
          const fp = { x: q.item.pos.x + q.f.x * (q.d / 2 + 350), y: q.item.pos.y + q.f.y * (q.d / 2 + 350) }; if (!pointInPoly(fp, r.outline)) continue;
          if (!got(fp, 300)) add("PATH-01", `К «${nm(q)}» в «${r.name}» не подойти: перед ним нет прохода шириной 600 мм от двери.`, q.item.id, "warn");
        }
      }
    }

    // ---------- санузел ----------
    if (isWet(r)) {
      for (const w of here.filter((q) => q.kind === "washer")) { const f = c.front(w); if (f < 600) add("WC-08", `Стиральная машина в «${r.name}»: перед ней свободно ${f} мм, нужно не менее 600 для загрузки.`, w.item.id, f < 450 ? "error" : undefined); }
      const g = makeGrid(r.outline, here.filter((q) => FLOORED(q) && (q.item.z ?? 0) < 300 && q.item.h >= 300 && !IGN.has(q.kind)).map((q) => q.pts), 50), sq = largestSquare(g);
      if (sq < 700) add("WC-09", `«${r.name}»: свободного места встать ${Math.round(sq)}×${Math.round(sq)} мм, нужно не менее 700×700.`, r.id);
      if (here.some((q) => q.kind.startsWith("sink")) && !here.some((q) => q.kind === "mirror" || /зеркал/i.test(q.item.name))) add("WC-10", `«${r.name}»: над раковиной нет зеркала или зеркального шкафа.`, r.id);
    }
  }
}
