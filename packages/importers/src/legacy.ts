import { createProject, Project, type Pt } from "@rpai/core";

/* Импорт старого project.json (Квартира): комнаты — внутренние контуры, стены выводятся.
   Алгоритм: стены-«тела» (solids) → стены; противолежащие рёбра соседних комнат → одна стена
   толщиной в зазор; остальное → тонкая стена по умолчанию. Только ортогональная геометрия. */

type Num = number;
interface LRoom { id: string; name: string; height?: Num; poly: [Num, Num][] }
interface LOpening { room: string; wall: Num; type: "door" | "window" | "opening"; offset: Num; width: Num; height?: Num; sill?: Num; hinge?: "start" | "end" }
interface LPoint { room?: string; wall?: Num; offset?: Num; z?: Num; type?: string; x?: Num; y?: Num; l?: string; grp?: string; name?: string; flag?: string }
interface LItem { name: string; x: Num; y: Num; w: Num; d: Num; rot?: Num; h?: Num; z?: Num; color?: string; kind?: string }
interface Legacy {
  name?: string; wall?: Num; rooms: LRoom[]; openings?: LOpening[]; items?: LItem[]; points?: LPoint[];
  solids?: { rect: [Num, Num, Num, Num]; kind?: string }[];
  lines?: Record<string, { kw: Num; a: Num; ch?: string; cable: string }>;
}

type Iv = [Num, Num];
interface Edge {
  room: string; idx: number; horiz: boolean; c: Num; lo: Num; hi: Num;
  nrm: 1 | -1; dir: 1 | -1; rem: Iv[]; open: Iv[]; segs: { lo: Num; hi: Num; wall: string }[];
}

const EPS = 1;
const MAX_PARTITION = 700;

function subtract(list: Iv[], cut: Iv): Iv[] {
  const out: Iv[] = [];
  for (const [a, b] of list) {
    const lo = Math.max(a, cut[0]), hi = Math.min(b, cut[1]);
    if (hi - lo <= EPS) { out.push([a, b]); continue; }
    if (lo - a > EPS) out.push([a, lo]);
    if (b - hi > EPS) out.push([hi, b]);
  }
  return out;
}
const overlap = (a: Iv, b: Iv): Iv | null => {
  const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
  return hi - lo > EPS ? [lo, hi] : null;
};

function inside(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

export interface ImportResult { project: Project; warnings: string[] }

export function importLegacy(src: Legacy): ImportResult {
  const warnings: string[] = [];
  const project = createProject(src.name ?? "Импорт");
  const defT = src.wall ?? 100;
  let wid = 0;
  const newWall = (a: Pt, b: Pt, thickness: Num, extra: Record<string, unknown> = {}) => {
    const id = `w${++wid}`;
    project.walls.push({ id, level: "L1", stage: "existing", a, b, thickness, height: 2700, material: "unknown", loadBearing: "unknown", ...extra } as never);
    return id;
  };

  // 1. рёбра комнат
  const edges: Edge[] = [];
  const outlines = new Map<string, Pt[]>();
  for (const r of src.rooms) {
    const P = r.poly.map(([x, y]) => ({ x, y }));
    outlines.set(r.id, P);
    for (let i = 0; i < P.length; i++) {
      const A = P[i]!, B = P[(i + 1) % P.length]!;
      const horiz = Math.abs(A.y - B.y) < EPS, vert = Math.abs(A.x - B.x) < EPS;
      if (!horiz && !vert) { warnings.push(`${r.id}: ребро ${i} не ортогонально, пропущено`); continue; }
      const c = horiz ? A.y : A.x;
      const a0 = horiz ? A.x : A.y, a1 = horiz ? B.x : B.y;
      const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
      const probe = horiz ? { x: mid.x, y: mid.y + 1 } : { x: mid.x + 1, y: mid.y };
      const nrm: 1 | -1 = inside(probe, P) ? -1 : 1; // наружу
      edges.push({ room: r.id, idx: i, horiz, c, lo: Math.min(a0, a1), hi: Math.max(a0, a1), nrm, dir: a1 > a0 ? 1 : -1, rem: [[Math.min(a0, a1), Math.max(a0, a1)]], open: [], segs: [] });
    }
  }

  // 2. тела (наружные стены, пилон, шахта)
  for (const s of src.solids ?? []) {
    const [x0, y0, x1, y1] = s.rect;
    if (s.kind === "shaft") {
      project.items.push({ id: `shaft${project.items.length + 1}`, level: "L1", stage: "existing", name: "Шахта", pos: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, z: 0, w: x1 - x0, d: y1 - y0, h: 2700, rot: 0 } as never);
    }
    const alongX = x1 - x0 >= y1 - y0;
    const wallId = s.kind === "shaft" ? null : alongX
      ? newWall({ x: x0, y: (y0 + y1) / 2 }, { x: x1, y: (y0 + y1) / 2 }, y1 - y0, { material: "concrete", loadBearing: "unknown" })
      : newWall({ x: (x0 + x1) / 2, y: y0 }, { x: (x0 + x1) / 2, y: y1 }, x1 - x0, { material: "concrete", loadBearing: "unknown" });
    for (const e of edges) {
      const touches = e.horiz
        ? (e.nrm === 1 ? Math.abs(y0 - e.c) <= EPS : Math.abs(y1 - e.c) <= EPS) && overlap([e.lo, e.hi], [x0, x1])
        : (e.nrm === 1 ? Math.abs(x0 - e.c) <= EPS : Math.abs(x1 - e.c) <= EPS) && overlap([e.lo, e.hi], [y0, y1]);
      if (!touches) continue;
      const ov = overlap([e.lo, e.hi], e.horiz ? [x0, x1] : [y0, y1])!;
      e.rem = subtract(e.rem, ov);
      if (wallId) e.segs.push({ lo: ov[0], hi: ov[1], wall: wallId });
      else e.segs.push({ lo: ov[0], hi: ov[1], wall: "shaft" });
    }
  }

  // 3. перегородки между комнатами
  const mk = (horiz: boolean, c: Num, lo: Num, hi: Num, t: Num): [Pt, Pt] =>
    horiz ? [{ x: lo, y: c }, { x: hi, y: c }] : [{ x: c, y: lo }, { x: c, y: hi }];
  for (const e1 of edges) {
    if (e1.nrm !== 1) continue; // пары строим от ребра, смотрящего в + сторону
    for (const e2 of edges) {
      if (e2.horiz !== e1.horiz || e2.nrm !== -1 || e2.room === e1.room && false) continue;
      const gap = e2.c - e1.c;
      if (gap < 0 || gap > MAX_PARTITION) continue;
      for (const iv1 of [...e1.rem]) for (const iv2 of [...e2.rem]) {
        const ov = overlap(iv1, iv2);
        if (!ov) continue;
        e1.rem = subtract(e1.rem, ov);
        e2.rem = subtract(e2.rem, ov);
        if (gap <= EPS) { e1.open.push(ov); e2.open.push(ov); continue; } // комнаты смыкаются: стены нет
        const [a, b] = mk(e1.horiz, (e1.c + e2.c) / 2, ov[0], ov[1], gap);
        const id = newWall(a, b, gap);
        e1.segs.push({ lo: ov[0], hi: ov[1], wall: id });
        e2.segs.push({ lo: ov[0], hi: ov[1], wall: id });
      }
    }
  }

  // 4. остаток — тонкая стена по умолчанию снаружи ребра
  for (const e of edges) {
    for (const [lo, hi] of e.rem) {
      const [a, b] = mk(e.horiz, e.c + e.nrm * (defT / 2), lo, hi, defT);
      const id = newWall(a, b, defT);
      e.segs.push({ lo, hi, wall: id });
      warnings.push(`${e.room}: участок ребра ${e.idx} без пары, стена ${defT} мм по умолчанию`);
    }
    e.rem = [];
  }

  // 5. комнаты
  for (const r of src.rooms) {
    const ids = new Set<string>();
    for (const e of edges) if (e.room === r.id) for (const s of e.segs) if (s.wall !== "shaft") ids.add(s.wall);
    project.rooms.push({ id: r.id, level: "L1", name: r.name, walls: [...ids], outline: outlines.get(r.id)! });
  }

  // 6. привязка точки ребра → стена
  const edgeOf = (room: string, idx: number) => edges.find((e) => e.room === room && e.idx === idx);
  const locate = (room: string, idx: number, offset: Num) => {
    const e = edgeOf(room, idx);
    if (!e) return null;
    const P = outlines.get(room)!;
    const A = P[idx]!;
    const s = (e.horiz ? A.x : A.y) + e.dir * offset;
    let seg = e.segs.find((g) => s >= g.lo - EPS && s <= g.hi + EPS && g.wall !== "shaft");
    if (!seg) {
      // проход между смыкающимися комнатами: условная граница 10 мм, создаётся по требованию
      const iv = e.open.find(([lo, hi]) => s >= lo - EPS && s <= hi + EPS);
      if (!iv) return null;
      const [a, b] = mk(e.horiz, e.c, iv[0], iv[1], 10);
      const id = newWall(a, b, 10, { material: "unknown" });
      for (const other of edges) if (other.horiz === e.horiz && Math.abs(other.c - e.c) <= EPS && overlap(other.open.find((o) => overlap(o, iv)) ?? [0, 0], iv)) other.segs.push({ lo: iv[0], hi: iv[1], wall: id });
      seg = { lo: iv[0], hi: iv[1], wall: id };
      const r = project.rooms.find((x) => x.id === room);
      if (r && !r.walls.includes(id)) r.walls.push(id);
    }
    const w = project.walls.find((x) => x.id === seg.wall)!;
    const wa = e.horiz ? Math.min(w.a.x, w.b.x) : Math.min(w.a.y, w.b.y);
    return { e, wall: w.id, s, wa };
  };

  // 7. проёмы
  let oid = 0;
  for (const o of src.openings ?? []) {
    const e = edgeOf(o.room, o.wall);
    if (!e) { warnings.push(`проём ${o.room}/${o.wall}: ребро не найдено`); continue; }
    const mid = o.offset + o.width / 2;
    const loc = locate(o.room, o.wall, mid);
    if (!loc) { warnings.push(`проём ${o.room}/${o.wall}@${o.offset}: стена не найдена`); continue; }
    const lo = loc.s - e.dir * (mid - o.offset) * 0 - o.width / 2;
    const hinge = o.hinge && (e.dir === 1 ? o.hinge : o.hinge === "start" ? "end" : "start");
    project.openings.push({
      id: `o${++oid}`, level: "L1", stage: "existing", wall: loc.wall, room: o.room,
      kind: o.type === "opening" ? "passage" : o.type,
      offset: Math.max(0, lo - loc.wa), width: o.width, height: o.height ?? (o.type === "window" ? 1400 : 2100),
      sill: o.sill ?? 0, ...(hinge ? { hinge } : {}),
    } as never);
  }

  // 8. мебель
  for (const [i, it] of (src.items ?? []).entries()) {
    project.items.push({
      id: `i${i + 1}`, level: "L1", stage: "furniture", name: it.name, pos: { x: it.x, y: it.y },
      z: it.z ?? 0, w: it.w, d: it.d, h: it.h ?? 750, rot: it.rot ?? 0, ...(it.color ? { color: it.color } : {}),
    } as never);
  }

  // 9. линии → цепи
  for (const [id, l] of Object.entries(src.lines ?? {})) {
    project.circuits.push({ id, name: id, kw: l.kw, breakerA: l.a, curve: (l.ch as "B" | "C" | "D") ?? "C", cable: l.cable });
  }

  // 10. точки
  const KNOWN = new Set(["socket", "socket2", "switch", "tv", "lan", "light_wall", "panel", "lowv"]);
  const typeOf = (t: string): string => {
    const first = t.split("+")[0]!;
    if (first === "switch2") return "switch";
    if (first === "pass" || first === "pass2" || first === "cross") return "passthrough";
    if (first === "kup") return "pe_box";
    if (first === "out") return "socket";
    return KNOWN.has(first) ? first : "socket";
  };
  let did = 0;
  for (const p of src.points ?? []) {
    const id = `d${++did}`;
    const circuit = p.grp && src.lines?.[p.grp] ? p.grp : undefined;
    if (p.wall !== undefined && p.room) {
      const loc = locate(p.room, p.wall, p.offset ?? 0);
      if (!loc) { warnings.push(`точка ${p.room}/${p.wall}@${p.offset}: стена не найдена`); continue; }
      project.devices.push({
        id, level: "L1", stage: "rough", type: typeOf(p.type ?? "socket"), frame: p.type,
        host: { wall: loc.wall, offset: Math.max(0, loc.s - loc.wa), z: p.z ?? 300, room: p.room },
        ...(circuit ? { circuit } : {}), ...(p.name ? { label: p.name } : {}), ...(p.flag ? { note: p.flag } : {}),
      } as never);
    } else if (p.x !== undefined && p.y !== undefined) {
      project.devices.push({
        id, level: "L1", stage: "rough", type: "light_ceiling", host: { pos: { x: p.x, y: p.y, z: 2700 } },
        ...(circuit ? { circuit } : {}), ...(p.name ? { label: p.name } : {}), ...(p.l ? { note: `буква ${p.l}` } : {}),
      } as never);
    }
  }

  const parsed = Project.safeParse(project);
  if (!parsed.success) throw new Error(`Импорт дал неверный проект: ${parsed.error.message}`);
  return { project: parsed.data, warnings };
}
