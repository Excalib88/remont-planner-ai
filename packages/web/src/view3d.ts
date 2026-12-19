import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildModel, buildDevice, buildDoor, glbModel } from "./models3d.js";
import { floorTexture, wallTexture, userTexture, libParams, tileTexture } from "./textures.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { DEVICE_INFO, inferKind, parseTile, tileLayout, wallTileAnchor, FIXTURES, PIPE_COLOR, PIPE_NAME, devicePos3, fixtureBox, wallBoxes, type Project } from "@rpai/core";

const DEV_COLOR: Record<string, number> = {
  socket: 0xcc0000, socket2: 0xcc0000, switch: 0x0066cc, passthrough: 0x0066cc, tv: 0x880088, lan: 0x880088,
  light_ceiling: 0xee9900, light_wall: 0xee9900, panel: 0x111111, lowv: 0x880088, pe_box: 0x008800,
};
const CIRCUIT_COLORS = [0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x008080, 0x9a6324, 0x800000, 0x808000, 0x000075];

export interface View3D { syncBtn(): void; fly(on?: boolean): boolean; isFlying(): boolean; move(forward: number, right: number, fast?: boolean): void; zoom(k: number): void; turn(deg: number): void; top(): void; home(): void; goto(x: number, y: number, z: number, tx: number, ty: number, tz: number): void; update(p: Project): void; resize(): void; setOpts(o: Partial<Opts>): void; el: HTMLCanvasElement }
interface Opts { wallsOpacity: number; heights: boolean; cables: boolean; furniture: boolean; pipes: boolean; ceilings: boolean; lights: boolean }

/** Проект (мм, Y вниз, Z вверх) → three (X, Y=вверх, Z=вниз по плану), единицы — метры. */
const M = 0.001;
const KIND_COLOR: Record<string, string> = { bed: "#a9bdd1", sofa: "#8fa6bd", wardrobe: "#e9e4da", kitchen_base: "#f3f1ec", wall_cabinet: "#f3f1ec", table: "#b58a5b", desk: "#b58a5b", side_table: "#c9a275", nightstand: "#d8c3a5", tv_stand: "#8a6a4a", pouf: "#c47a5a", swing: "#7aa37a", ladder: "#c9a275" };

/** Текстура плитки, сдвинутая так, чтобы швы лежали на сетке раскладки (origin — левый верхний угол плитки в мм). */
function alignedTile(col: string, t: { w: number; h: number; joint: number }, origin: { x: number; y: number }): THREE.Texture {
  const base = tileTexture(col, t.w, t.h, t.joint), c = base.clone(); c.needsUpdate = true;
  c.offset.set(-((origin.x - t.joint / 2) / 1000) * c.repeat.x, -((origin.y - t.joint / 2) / 1000) * c.repeat.y); return c;
}
function alignedWallTile(col: string, an: { w: number; h: number; joint: number; tLeft: number; vstart: "floor" | "top"; bond: number; flipped: boolean; H: number }): THREE.Texture {
  const bond = an.bond ? (an.flipped ? 1 - an.bond : an.bond) : 0, base = tileTexture(col, an.w, an.h, an.joint, bond, an.vstart === "floor" ? 0 : 1), c = base.clone(); c.needsUpdate = true;
  const yb = an.vstart === "floor" ? -an.joint / 2 : an.H + an.joint / 2;
  c.offset.set(-((an.tLeft - an.joint / 2) / 1000) * c.repeat.x, -(yb / 1000) * c.repeat.y); return c;
}

/** Профиль плинтуса: точки (от стены, вверх) в метрах. */
function skirtProfile(type: string): [number, number][] {
  switch (type) {
    case "flat60": return [[0, 0], [0.012, 0], [0.012, 0.06], [0, 0.06]];
    case "classic": return [[0, 0], [0.018, 0], [0.018, 0.07], [0.014, 0.078], [0.01, 0.092], [0.004, 0.1], [0, 0.1]];
    case "tall": return [[0, 0], [0.02, 0], [0.02, 0.085], [0.017, 0.093], [0.017, 0.101], [0.011, 0.108], [0.006, 0.117], [0, 0.12]];
    case "modern": return [[0, 0], [0.01, 0], [0.01, 0.04], [0, 0.04]];
    case "shadow": return [[0, 0], [0.014, 0], [0.014, 0.018], [0.004, 0.018], [0.004, 0.046], [0.014, 0.046], [0.014, 0.06], [0, 0.06]];
    case "cable": return [[0, 0], [0.02, 0], [0.02, 0.048], [0.018, 0.05], [0.02, 0.052], [0.02, 0.066], [0.016, 0.07], [0, 0.07]];
    default: return [[0, 0], [0.014, 0], [0.014, 0.076], [0.011, 0.08], [0, 0.08]]; // flat80
  }
}
function skirtGeo(pts: [number, number][], len: number, areaPos: boolean): THREE.BufferGeometry {
  const sh = new THREE.Shape(pts.map(([o, y]) => new THREE.Vector2(areaPos ? -o : o, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }); g.rotateY(Math.PI / 2); return g;
}

export function mount3d(host: HTMLElement): View3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf2f2f2);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  camera.position.set(6, 14, 22);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(4, 0, 6);
  { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55; }
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9488, 0.7));
  const sun = new THREE.DirectionalLight(0xfff3e0, 1.6); sun.position.set(10, 20, 5); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
  const hemi = scene.children.find((c) => c instanceof THREE.HemisphereLight) as THREE.HemisphereLight;
  const root = new THREE.Group(); scene.add(root);
  const opts: Opts = { wallsOpacity: 1, heights: true, cables: true, furniture: true, pipes: true, ceilings: false, lights: false };
  let last: Project | null = null;
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const tip = document.createElement("div");
  tip.style.cssText = "position:absolute;pointer-events:none;background:#000c;color:#fff;padding:2px 6px;font:12px Arial;border-radius:3px;display:none";
  host.appendChild(tip);
  const pad = document.createElement("div");
  pad.style.cssText = "position:absolute;left:10px;bottom:10px;display:grid;grid-template-columns:repeat(5,34px);gap:3px;font:16px Arial";
  let fb!: HTMLButtonElement;
  const btn = (t: string, title: string, f: () => void, col?: string, row?: string, once = false) => { const b = document.createElement("button"); b.textContent = t; b.title = title; b.style.cssText = `height:30px;${col ? `grid-column:${col};` : ""}${row ? `grid-row:${row};` : ""}`; let timer = 0; b.onpointerdown = () => { f(); if (!once) timer = window.setInterval(f, 60); }; const stop = () => clearInterval(timer); b.onpointerup = b.onpointerleave = stop; pad.appendChild(b); return b; };
  btn("↑", "Вперёд (стрелка вверх)", () => api.move(1, 0), "2", "1"); btn("↶", "Повернуть влево (Q)", () => api.turn(-3), "1", "1"); btn("↷", "Повернуть вправо (E)", () => api.turn(3), "3", "1");
  btn("←", "Влево (стрелка влево)", () => api.move(0, -1), "1", "2"); btn("↓", "Назад (стрелка вниз)", () => api.move(-1, 0), "2", "2"); btn("→", "Вправо (стрелка вправо)", () => api.move(0, 1), "3", "2");
  btn("＋", "Приблизить (+)", () => api.zoom(1.06), "4", "1"); btn("－", "Отдалить (−)", () => api.zoom(1 / 1.06), "4", "2");
  fb = btn("🎮", "Полёт как в играх (F)", () => { const on = api.fly(); fb.style.background = on ? "#ffd54a" : ""; }, "5", "3", true); btn("⬒", "Сверху", () => api.top(), "5", "1"); btn("⌂", "Сбросить камеру (Home)", () => api.home(), "5", "2");
  host.appendChild(pad);
  const tag = (o: THREE.Object3D, t: string) => { o.userData.tip = t; return o; };

  const sprite = (text: string) => {
    const c = document.createElement("canvas"); c.width = 128; c.height = 48;
    const x = c.getContext("2d")!; x.fillStyle = "#fffd"; x.fillRect(0, 0, 128, 48); x.fillStyle = "#000"; x.font = "bold 30px Arial"; x.textAlign = "center"; x.fillText(text, 64, 35);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: true }));
    s.scale.set(0.26, 0.1, 1); return s;
  };
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x * M, z * M, y * M);

  function build() {
    root.clear();
    const p = last; if (!p) return;
    const S = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
    const wallMat = S(0xe9e5dc, { transparent: opts.wallsOpacity < 1, opacity: opts.wallsOpacity });
    const glass = S(0xaad4f5, { transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1 });
    const tex = (id?: string) => { const t = id ? p.textures.find((x) => x.id === id) : undefined; return t ? userTexture(t.data) : null; };
    const bb = { minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };
    for (const w of p.walls) for (const q of [w.a, w.b]) { bb.minX = Math.min(bb.minX, q.x); bb.maxX = Math.max(bb.maxX, q.x); bb.minY = Math.min(bb.minY, q.y); bb.maxY = Math.max(bb.maxY, q.y); }
    if (bb.minX < 1e8) {
      const cx = ((bb.minX + bb.maxX) / 2) * M, cz = ((bb.minY + bb.maxY) / 2) * M, half = Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY) * M * 0.75 + 2;
      sun.position.set(cx + half * 0.6, half * 1.4, cz + half * 0.4); sun.target.position.set(cx, 0, cz); sun.target.updateMatrixWorld();
      const sc = sun.shadow.camera; sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = half * 4; sc.updateProjectionMatrix();
    }
    for (const r of p.rooms) {
      if (!r.outline) continue;
      const shape = new THREE.Shape(r.outline.map((q) => new THREE.Vector2(q.x * M, q.y * M)));
      const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2); // (x,y)->(x,0,y)
      {
        const type = r.floorType ?? (/ванн|санузел|туалет|wc/i.test(r.name) ? "tile" : "laminate");
        const col = r.floorColor ?? (type === "tile" ? "#d9dde0" : type === "carpet" ? "#9b9187" : type === "concrete" ? "#9a9a98" : "#c8a27a");
        const lib = type.startsWith("lib:") ? libParams(type.slice(4)) : null;
        const ft = parseTile(r.floorTile), map = lib ? null : type === "custom" ? tex(r.floorTexture) : type === "tile" ? alignedTile(col, ft, tileLayout(p, r.id, { w: ft.w, h: ft.h, joint: ft.joint, start: r.floorTileStart === "corner" || r.floorTileStart === "door" ? r.floorTileStart : "center" }).origin) : floorTexture(type, col);
        const fm = new THREE.Mesh(g, S(map || lib ? 0xffffff : col, lib ? { ...lib, roughness: 1, side: THREE.DoubleSide } : { map, roughness: type === "tile" ? 0.25 : 0.55, side: THREE.DoubleSide }));
        fm.receiveShadow = true; fm.userData.floor = true; root.add(tag(fm, `${r.name}: пол`));
      }
      { // обшивка стен комнаты: цвет, обои, плитка — с вырезами под окна и двери
        const wtype = r.wallType ?? "paint", wcol = r.wallColor ?? "#ece8df", wlib = wtype.startsWith("lib:") ? libParams(wtype.slice(4)) : null, wt = parseTile(r.wallTile, "300x600x2"), map = wlib ? null : wtype === "custom" ? tex(r.wallTexture) : wtype === "tile" ? tileTexture(wcol, wt.w, wt.h, wt.joint) : wallTexture(wtype, wcol);
        const H = Math.max(...r.walls.map((id) => p.walls.find((w) => w.id === id)?.height ?? 2700), 2400);
        const o = r.outline, area = o.reduce((s2, q, i) => s2 + (q.x * o[(i + 1) % o.length]!.y - o[(i + 1) % o.length]!.x * q.y), 0);
        const mat = S(map || wlib ? 0xffffff : wcol, { ...(wlib ?? {}), map: wlib?.map ?? map, roughness: wlib ? 1 : wtype === "tile" ? 0.2 : 0.92, side: THREE.DoubleSide, transparent: opts.wallsOpacity < 1, opacity: opts.wallsOpacity, depthWrite: opts.wallsOpacity >= 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        for (let i = 0; i < o.length; i++) {
          const a = o[i]!, b2 = o[(i + 1) % o.length]!, L = Math.hypot(b2.x - a.x, b2.y - a.y); if (L < 150) continue;
          const dx = (b2.x - a.x) / L, dy = (b2.y - a.y) / L, nx = area > 0 ? -dy : dy, ny = area > 0 ? dx : -dx; // внутрь комнаты (в плане Y вниз; area>0 — по часовой)
          const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(L * M, 0), new THREE.Vector2(L * M, H * M), new THREE.Vector2(0, H * M)]);
          const cuts: [number, number][] = [];
          for (const op of p.openings) {
            const w = p.walls.find((x) => x.id === op.wall); if (!w) continue;
            const wl = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), wx = (w.b.x - w.a.x) / wl, wy = (w.b.y - w.a.y) / wl;
            const t0 = (w.a.x + wx * op.offset - a.x) * dx + (w.a.y + wy * op.offset - a.y) * dy, t1 = t0 + (wx * dx + wy * dy) * op.width;
            const perp = Math.abs((w.a.x + wx * (op.offset + op.width / 2) - a.x) * -dy + (w.a.y + wy * (op.offset + op.width / 2) - a.y) * dx);
            if (perp > w.thickness / 2 + 60) continue;
            const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(L, Math.max(t0, t1)); if (hi - lo < 50) continue;
            const z0 = op.kind === "passage" || op.kind === "door" ? 0 : op.sill; if (op.kind === "passage" || op.kind === "door") cuts.push([lo, hi]);
            const hole = new THREE.Path([new THREE.Vector2(lo * M, Math.max(0.001, z0 * M)), new THREE.Vector2(hi * M, Math.max(0.001, z0 * M)), new THREE.Vector2(hi * M, Math.min(H, op.sill + op.height) * M), new THREE.Vector2(lo * M, Math.min(H, op.sill + op.height) * M)]);
            sh.holes.push(hole);
          }
          const g2 = new THREE.ShapeGeometry(sh);
          let em = mat;
          if (wtype === "tile" && !wlib) { const an = wallTileAnchor(p, r.id, i); if (an) { em = mat.clone(); em.map = alignedWallTile(wcol, an); } }
          const mesh = new THREE.Mesh(g2, em); mesh.receiveShadow = true;
          // локально: X вдоль ребра, Y вверх; перенос в мир
          mesh.rotation.y = -Math.atan2(dy, dx); mesh.position.copy(P(a.x + nx * 3, a.y + ny * 3, 0));
          root.add(tag(mesh, `${r.name}: стены`));
          // плинтус
          const bt = r.baseType ?? "flat80", prof = bt === "none" ? null : skirtProfile(bt), base = S(r.baseColor ?? (bt === "shadow" ? "#b9bec4" : "#f4f2ec"), { roughness: bt === "shadow" ? 0.3 : 0.5, metalness: bt === "shadow" ? 0.8 : 0, side: THREE.DoubleSide }); let cur = 0;
          if (prof) for (const [lo, hi] of [...cuts].sort((x, y) => x[0] - y[0]).concat([[L, L]])) {
            if (lo - cur > 60) {
              const g3 = skirtGeo(prof, (lo - cur) * M, area > 0), bx = new THREE.Mesh(g3, base); bx.castShadow = bx.receiveShadow = true;
              bx.position.copy(P(a.x + dx * cur + nx * 4, a.y + dy * cur + ny * 4, 0)); bx.rotation.y = -Math.atan2(dy, dx); root.add(bx);
            }
            cur = Math.max(cur, hi);
          }
        }
      }
    }
    if (opts.ceilings) for (const r of p.rooms) {
      if (!r.outline || r.ceilingType === "none") continue;
      const H = Math.max(...r.walls.map((id) => p.walls.find((w) => w.id === id)?.height ?? 2700), 2400);
      const g = new THREE.ShapeGeometry(new THREE.Shape(r.outline.map((q) => new THREE.Vector2(q.x * M, q.y * M)))); g.rotateX(Math.PI / 2);
      const cm = new THREE.Mesh(g, S(r.ceilingColor ?? "#f7f7f4", { roughness: r.ceilingType === "stretch" ? 0.2 : 0.95, side: THREE.DoubleSide, transparent: opts.wallsOpacity < 1, opacity: Math.max(0.15, opts.wallsOpacity) }));
      cm.position.y = H * M - 0.002; root.add(tag(cm, `${r.name}: потолок`));
    }
    let nl = 0;
    for (const d of p.devices) if (opts.lights && (d.type === "light_ceiling" || d.type === "light_wall") && nl < 28) { const q = devicePos3(p, d); if (!q) continue; const pl = new THREE.PointLight(0xffe2b0, 3.2, 6, 1.6); pl.position.copy(P(q.x, q.y, q.z - 120)); root.add(pl); nl++; }
    hemi.intensity = opts.lights ? 0.12 : 0.7; sun.intensity = opts.lights ? 0.15 : 1.6; scene.environmentIntensity = opts.lights ? 0.12 : 0.55;
    for (const w of p.walls) {
      for (const b of wallBoxes(p, w)) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(b.len * M, b.h * M, b.thick * M), wallMat);
        m.position.copy(P(b.x, b.y, b.z0 + b.h / 2)); m.rotation.y = -b.rot; m.castShadow = m.receiveShadow = true;
        root.add(tag(m, `стена ${w.id} · ${w.thickness} мм`));
      }
    }
    for (const o of p.openings) {
      const w = p.walls.find((x) => x.id === o.wall); if (!w) continue;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, c = o.offset + o.width / 2;
      const m = new THREE.Group();
      const fr = S(o.kind === "window" ? 0xf5f5f2 : 0xf0ece4, { roughness: 0.4 }), W2 = o.width * M, H2 = o.height * M, T = Math.max(0.05, (w.thickness + 20) * M), f = 0.06;
      const part = (x: number, y: number, z: number, sx: number, sy: number, sz: number, mt: THREE.Material) => { const q = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mt); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; m.add(q); };
      if (o.kind === "door") { const dm = buildDoor(W2, H2, T, o.style ?? "flat", o.color ?? "#e8e3d8", o.hinge !== "end"); dm.position.copy(P(w.a.x + dx * c, w.a.y + dy * c, o.sill + o.height / 2)); dm.rotation.y = -Math.atan2(dy, dx); root.add(tag(dm, `дверь ${o.width}×${o.height} (${o.style ?? "flat"})`)); continue; }
      if (o.kind !== "passage") {
        part(-W2 / 2 + f / 2, 0, 0, f, H2, T, fr); part(W2 / 2 - f / 2, 0, 0, f, H2, T, fr); part(0, H2 / 2 - f / 2, 0, W2, f, T, fr);
        if (o.kind === "window") { part(0, -H2 / 2 + f / 2, 0, W2, f, T, fr); part(0, 0, 0, 0.04, H2 - f * 2, 0.04, fr); part(0, -H2 / 2 - 0.02, T / 2 + 0.06, W2 + 0.1, 0.04, 0.2, fr); part(0, 0, 0, W2 - f * 2, H2 - f * 2, 0.012, glass); }
        else { part(0, -f / 2, 0, W2 - f * 2, H2 - f, 0.04, S(o.kind === "door" ? 0xb98d63 : 0xffffff, { roughness: 0.55 })); part(W2 / 2 - 0.12, -f / 2, 0.04, 0.03, 0.12, 0.05, S(0xc0c4c8, { metalness: 0.9, roughness: 0.25 })); }
      }
      m.position.copy(P(w.a.x + dx * c, w.a.y + dy * c, o.sill + o.height / 2)); m.rotation.y = -Math.atan2(dy, dx);
      if (o.kind !== "passage") root.add(tag(m, `${o.kind === "window" ? "окно" : "дверь"} ${o.width}×${o.height}, подоконник ${o.sill}`));
    }
    const nearestWallDir = (x: number, y: number) => { // направление «от ближайшей стены» в плане
      let best = 1e12, dir = { x: 0, y: 1 };
      for (const w of p.walls) {
        const vx = w.b.x - w.a.x, vy = w.b.y - w.a.y, l2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((x - w.a.x) * vx + (y - w.a.y) * vy) / l2));
        const cx = w.a.x + vx * t, cy = w.a.y + vy * t, d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 < best) { best = d2; const l = Math.sqrt(d2) || 1; dir = { x: (x - cx) / l, y: (y - cy) / l }; }
      }
      return dir;
    };
    if (opts.furniture) for (const it of p.items) {
      const kind = it.kind ?? inferKind(it.name, it.z, it.h);
      const col = it.color ?? KIND_COLOR[kind] ?? "#cfcfcf";
      const bed = kind === "bed", flat = kind === "tv" || kind === "mirror", swap = (bed && it.w > it.d) || (flat && it.d > it.w);
      const mdl = kind.startsWith("glb:") ? glbModel(kind.slice(4), it.w * M, it.d * M, it.h * M) : buildModel(kind, (swap ? it.d : it.w) * M, (swap ? it.w : it.d) * M, it.h * M, col, true, it.variant);
      let th = ((it.rot ?? 0) + (swap ? 90 : 0)) * Math.PI / 180;
      let n = nearestWallDir(it.pos.x, it.pos.y); if (it.faceTo) { const l = Math.hypot(it.faceTo.x - it.pos.x, it.faceTo.y - it.pos.y) || 1; n = { x: (it.faceTo.x - it.pos.x) / l, y: (it.faceTo.y - it.pos.y) / l }; } let bk = 0, bd = -2;
      for (let k = 0; k < 4; k++) { const a2 = th + (k * Math.PI) / 2, dp = -Math.sin(a2) * n.x + Math.cos(a2) * n.y; if (dp > bd + 1e-6) { bd = dp; bk = k; } }
      th += (bk * Math.PI) / 2;
      const ilib = it.texture?.startsWith("lib:") ? libParams(it.texture.slice(4)) : null, tx = ilib ? null : tex(it.texture);
      if (tx || ilib) mdl.traverse((o) => { const me = o as THREE.Mesh; const mm = me.material as THREE.MeshStandardMaterial | undefined; if (me.isMesh && mm && mm.color && !mm.transparent && mm.metalness < 0.5 && me.userData.keep !== true) { mm.color.set(0xffffff); if (ilib) { mm.map = ilib.map; mm.normalMap = ilib.normalMap; if (ilib.roughnessMap) mm.roughnessMap = ilib.roughnessMap; } else mm.map = tx; mm.needsUpdate = true; } });
      mdl.position.copy(P(it.pos.x, it.pos.y, it.z)); mdl.rotation.y = -th;
      root.add(tag(mdl, `${it.name || kind} ${it.w}×${it.d}×${it.h}, низ ${it.z}`));
    }
    for (const d of p.devices) {
      const fx = FIXTURES[d.type];
      if (fx) {
        const b = fixtureBox(p, d); if (!b) continue;
        if (p.items.some((it) => (it.kind ?? inferKind(it.name, it.z, it.h)).replace(/_(wall|pedestal|vessel|counter)$/, "") === d.type && Math.hypot(it.pos.x - b.x, it.pos.y - b.y) < 900)) continue; // предмет плана уже рисует эту модель
        const m = buildModel(d.type, b.w * M, b.d * M, b.h * M, fx.color);
        m.position.copy(P(b.x, b.y, b.z0)); m.rotation.y = -b.rot;
        root.add(tag(m, `${fx.name}${d.label ? ` · ${d.label}` : ""}`));
        continue;
      }
      const q = devicePos3(p, d); if (!q) continue;
      const m = buildDevice(d.type, DEV_COLOR[d.type] ?? 0x333333, d.style ?? "white", d.frame ?? "");
      m.position.copy(P(q.x, q.y, q.z));
      if (!("pos" in d.host)) { const hw = p.walls.find((x) => x.id === (d.host as { wall: string }).wall); if (hw) {
        const wl = Math.hypot(hw.b.x - hw.a.x, hw.b.y - hw.a.y), wx = (hw.b.x - hw.a.x) / wl, wy = (hw.b.y - hw.a.y) / wl;
        const room = (d.host as { room?: string }).room ? p.rooms.find((r) => r.id === (d.host as { room?: string }).room) : p.rooms.find((r) => r.outline && r.walls.includes(hw.id));
        let sg = 1; if (room?.outline) { const cx = room.outline.reduce((s2, k) => s2 + k.x, 0) / room.outline.length, cy = room.outline.reduce((s2, k) => s2 + k.y, 0) / room.outline.length; sg = (cx - q.x) * -wy + (cy - q.y) * wx >= 0 ? 1 : -1; }
        const ang = Math.atan2(wy, wx) + (sg < 0 ? Math.PI : 0); m.rotation.y = -ang; m.position.add(new THREE.Vector3(-wy * sg, 0, wx * sg).multiplyScalar(hw.thickness / 2 * M + 0.001));
      } }
      root.add(tag(m, `${DEVICE_INFO[d.type]?.name ?? d.type}${d.frame ? ` (${d.frame})` : ""} · высота ${Math.round(q.z)} мм${d.circuit ? ` · ${d.circuit}` : ""}${d.label ? ` · ${d.label}` : ""}`));
      if (opts.heights && d.type !== "light_ceiling") { const s = sprite(String(Math.round(q.z))); s.position.copy(P(q.x, q.y, q.z + 160)); root.add(s); }
    }
    if (opts.cables) {
      const ids = [...new Set(p.cables.map((c) => c.circuit))];
      for (const c of p.cables) {
        const color = CIRCUIT_COLORS[ids.indexOf(c.circuit) % CIRCUIT_COLORS.length]!;
        const curve = new THREE.CatmullRomCurve3(c.path.map((q) => P(q.x, q.y, q.z)), false, "catmullrom", 0);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(2, c.path.length * 4), 0.012, 6, false), new THREE.MeshBasicMaterial({ color }));
        root.add(tag(tube, `кабель ${c.circuit} · ${c.cable}`));
      }
    }
    if (opts.pipes) for (const pp of p.pipes) {
      const curve = new THREE.CatmullRomCurve3(pp.path.map((q) => P(q.x, q.y, q.z)), false, "catmullrom", 0);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(2, pp.path.length * 4), (pp.d / 2) * M * 1.2, 8, false), new THREE.MeshBasicMaterial({ color: PIPE_COLOR[pp.system] }));
      root.add(tag(tube, `${PIPE_NAME[pp.system]} Ø${pp.d}`));
    }
  }
  function resize() {
    const r = host.getBoundingClientRect();
    renderer.setSize(r.width, r.height); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
  }
  renderer.domElement.addEventListener("pointermove", (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hits = ray.intersectObjects(root.children, true); let tipText = ""; for (const h of hits) { let o: THREE.Object3D | null = h.object; while (o && !o.userData.tip) o = o.parent; if (o) { tipText = o.userData.tip; break; } }
    const hit = tipText ? hits[0] : undefined;
    tip.style.display = hit ? "block" : "none";
    if (hit) { tip.textContent = tipText; tip.style.left = e.clientX - r.left + 12 + "px"; tip.style.top = e.clientY - r.top + 12 + "px"; }
  });
  new ResizeObserver(() => resize()).observe(host);
  const flat = () => { const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; return f.lengthSq() < 1e-6 ? new THREE.Vector3(0, 0, -1) : f.normalize(); };
  let homePos: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  // ---- свободный полёт как в играх (CS): мышь — взгляд, WASD — лететь туда, куда смотришь ----
  let flying = false, yaw = 0, pitch = 0, speed = 4; // speed, м/с
  const keys = new Set<string>();
  const dirOf = () => new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  const applyLook = () => camera.lookAt(camera.position.clone().add(dirOf()));
  const canvas = renderer.domElement;
  const hint = document.createElement("div");
  hint.style.cssText = "position:absolute;left:50%;top:12px;transform:translateX(-50%);background:#000b;color:#fff;padding:6px 12px;border-radius:4px;font:13px Arial;pointer-events:none;display:none;text-align:center;width:max-content;max-width:90%";
  host.appendChild(hint);
  const showHint = () => {
    hint.style.display = flying ? "block" : "none";
    hint.innerHTML = "<b>зажмите правую кнопку мыши</b> и двигайте — смотреть · W A S D / стрелки — лететь туда, куда смотрите · Пробел — вверх · C — вниз · Shift — быстро · колесо — скорость";
  };
  const api = {
    isFlying: () => flying,
    /** Камера в точку плана (мм) со взглядом на цель; включает полёт. */
    goto(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
      if (!flying) api.fly(true);
      camera.position.copy(P(x, y, z)); const d = P(tx, ty, tz).sub(camera.position).normalize();
      yaw = Math.atan2(d.x, -d.z); pitch = Math.asin(d.y); applyLook();
    },
    syncBtn() { fb.style.background = flying ? "#ffd54a" : ""; },
    fly(on?: boolean) {
      const want = on ?? !flying;
      if (want === flying) return flying;
      flying = want; controls.enabled = !flying; keys.clear();
      if (flying) {
        const d = new THREE.Vector3(); camera.getWorldDirection(d);
        yaw = Math.atan2(d.x, -d.z); pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
      } else {
        const d = dirOf(); controls.target.copy(camera.position).add(d.multiplyScalar(Math.max(3, camera.position.y * 1.2))); camera.fov = 50; camera.updateProjectionMatrix();
      }
      showHint(); api.syncBtn();
      return flying;
    },
    move(forward: number, right: number, fast = false) {
      const dist = camera.position.distanceTo(controls.target);
      const step = flying ? 0.25 * (fast ? 3 : 1) : Math.max(0.15, dist * 0.06) * (fast ? 3 : 1);
      const f = flying ? dirOf() : (() => { const v = new THREE.Vector3(); camera.getWorldDirection(v); return v; })();
      const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
      const d = f.multiplyScalar(forward * step).add(r.multiplyScalar(right * step));
      camera.position.add(d); if (!flying) controls.target.add(d); else applyLook();
    },
    zoom(k: number) { // k>1 — приблизить
      if (flying) { camera.fov = Math.max(15, Math.min(100, camera.fov / k)); camera.updateProjectionMatrix(); return; }
      const off = camera.position.clone().sub(controls.target);
      const len = Math.max(0.5, Math.min(80, off.length() / k));
      camera.position.copy(controls.target).add(off.setLength(len));
    },
    turn(deg: number) {
      if (flying) { yaw += (deg * Math.PI) / 180; applyLook(); return; }
      const off = camera.position.clone().sub(controls.target); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
      camera.position.copy(controls.target).add(off);
    },
    top() { if (flying) api.fly(false); const l = camera.position.distanceTo(controls.target); camera.position.set(controls.target.x, controls.target.y + l, controls.target.z + 0.01); },
    home() { if (flying) api.fly(false); camera.fov = 50; camera.updateProjectionMatrix(); if (homePos) { camera.position.copy(homePos.p); controls.target.copy(homePos.t); } },
  };
  // взгляд — только пока зажата правая кнопка мыши (как в редакторах игровых движков)
  let looking = false;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => { if (flying && e.button === 2) { looking = true; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing"; } });
  canvas.addEventListener("pointerup", (e) => { if (e.button === 2 && looking) { looking = false; canvas.style.cursor = ""; } });
  canvas.addEventListener("pointermove", (e) => {
    if (!flying || !looking) return;
    yaw += e.movementX * 0.0035; pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * 0.0035)); applyLook();
  });
  canvas.addEventListener("wheel", (e) => { if (!flying) return; e.preventDefault(); speed = Math.max(0.5, Math.min(30, speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2))); hint.textContent = `скорость ${speed.toFixed(1)} м/с`; setTimeout(showHint, 800); }, { passive: false });
  const KEYMAP: Record<string, string> = { KeyW: "f", ArrowUp: "f", KeyS: "b", ArrowDown: "b", KeyA: "l", ArrowLeft: "l", KeyD: "r", ArrowRight: "r", Space: "u", KeyC: "d", ControlLeft: "d", ShiftLeft: "fast", ShiftRight: "fast" };
  window.addEventListener("keydown", (e) => { if (flying && host.offsetParent && KEYMAP[e.code]) { keys.add(KEYMAP[e.code]!); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener("keyup", (e) => { if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]!); }, true);
  let lastT = performance.now();
  const tick = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (!flying || !keys.size) return;
    const v = speed * (keys.has("fast") ? 3 : 1) * dt, f = dirOf(), r = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const d = new THREE.Vector3();
    if (keys.has("f")) d.add(f); if (keys.has("b")) d.addScaledVector(f, -1); if (keys.has("r")) d.add(r); if (keys.has("l")) d.addScaledVector(r, -1);
    if (keys.has("u")) d.y += 1; if (keys.has("d")) d.y -= 1;
    if (d.lengthSq() > 0) { camera.position.addScaledVector(d.normalize(), v); applyLook(); }
  };
  const loop = () => { requestAnimationFrame(loop); if (host.offsetParent) { tick(); if (!flying) controls.update(); renderer.render(scene, camera); } };
  loop();
  return {
    el: renderer.domElement, resize, ...api,
    update(p) {
      const first = !last; last = p; build();
      if (first && p.walls.length) {
        const xs = p.walls.flatMap((w) => [w.a.x, w.b.x]), ys = p.walls.flatMap((w) => [w.a.y, w.b.y]);
        const cx = ((Math.min(...xs) + Math.max(...xs)) / 2) * M, cy = ((Math.min(...ys) + Math.max(...ys)) / 2) * M, span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * M;
        controls.target.set(cx, 1, cy); camera.position.set(cx + span * 0.4, span * 0.9, cy + span * 0.9); homePos = { p: camera.position.clone(), t: controls.target.clone() };
      }
    },
    setOpts(o) { Object.assign(opts, o); build(); },
  };
}
