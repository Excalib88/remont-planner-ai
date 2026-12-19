import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DEVICE_INFO, devicePos3, wallBoxes, type Project } from "@rpai/core";

const DEV_COLOR: Record<string, number> = {
  socket: 0xcc0000, socket2: 0xcc0000, switch: 0x0066cc, passthrough: 0x0066cc, tv: 0x880088, lan: 0x880088,
  light_ceiling: 0xee9900, light_wall: 0xee9900, panel: 0x111111, lowv: 0x880088, pe_box: 0x008800,
};
const CIRCUIT_COLORS = [0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x008080, 0x9a6324, 0x800000, 0x808000, 0x000075];

export interface View3D { walk(on?: boolean, at?: { x: number; z: number }): boolean; move(forward: number, right: number, fast?: boolean): void; zoom(k: number): void; turn(deg: number): void; top(): void; home(): void; update(p: Project): void; resize(): void; setOpts(o: Partial<Opts>): void; el: HTMLCanvasElement }
interface Opts { wallsOpacity: number; heights: boolean; cables: boolean; furniture: boolean }

/** Проект (мм, Y вниз, Z вверх) → three (X, Y=вверх, Z=вниз по плану), единицы — метры. */
const M = 0.001;
export function mount3d(host: HTMLElement): View3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf2f2f2);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  camera.position.set(6, 14, 22);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(4, 0, 6);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(10, 20, 5); scene.add(sun);
  const root = new THREE.Group(); scene.add(root);
  const opts: Opts = { wallsOpacity: 1, heights: true, cables: true, furniture: true };
  let last: Project | null = null;
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const tip = document.createElement("div");
  tip.style.cssText = "position:absolute;pointer-events:none;background:#000c;color:#fff;padding:2px 6px;font:12px Arial;border-radius:3px;display:none";
  host.appendChild(tip);
  let wb!: HTMLButtonElement;
  const pad = document.createElement("div");
  pad.style.cssText = "position:absolute;left:10px;bottom:10px;display:grid;grid-template-columns:repeat(5,34px);gap:3px;font:16px Arial";
  const btn = (t: string, title: string, f: () => void, col?: string, row?: string) => { const b = document.createElement("button"); b.textContent = t; b.title = title; b.style.cssText = `height:30px;${col ? `grid-column:${col};` : ""}${row ? `grid-row:${row};` : ""}`; let timer = 0; b.onpointerdown = () => { f(); if (t !== "🚶") timer = window.setInterval(f, 60); }; const stop = () => clearInterval(timer); if (t === "🚶") wb = b; b.onpointerup = b.onpointerleave = stop; pad.appendChild(b); return b; };
  btn("↑", "Вперёд (стрелка вверх)", () => api.move(1, 0), "2", "1"); btn("↶", "Повернуть влево (Q)", () => api.turn(-3), "1", "1"); btn("↷", "Повернуть вправо (E)", () => api.turn(3), "3", "1");
  btn("←", "Влево (стрелка влево)", () => api.move(0, -1), "1", "2"); btn("↓", "Назад (стрелка вниз)", () => api.move(-1, 0), "2", "2"); btn("→", "Вправо (стрелка вправо)", () => api.move(0, 1), "3", "2");
  btn("＋", "Приблизить (+)", () => api.zoom(1.06), "4", "1"); btn("－", "Отдалить (−)", () => api.zoom(1 / 1.06), "4", "2");
  btn("⬒", "Сверху", () => api.top(), "5", "1"); btn("⌂", "Сбросить камеру (Home)", () => api.home(), "5", "2");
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
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xd9d4c9, transparent: opts.wallsOpacity < 1, opacity: opts.wallsOpacity });
    const glass = new THREE.MeshLambertMaterial({ color: 0x9cd0ff, transparent: true, opacity: 0.45 });
    for (const r of p.rooms) {
      if (!r.outline) continue;
      const shape = new THREE.Shape(r.outline.map((q) => new THREE.Vector2(q.x * M, q.y * M)));
      const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2); // (x,y)->(x,0,y)
      { const fm = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xc9a27e, side: THREE.DoubleSide })); fm.userData.floor = true; root.add(tag(fm, r.name)); }
    }
    for (const w of p.walls) {
      for (const b of wallBoxes(p, w)) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(b.len * M, b.h * M, b.thick * M), wallMat);
        m.position.copy(P(b.x, b.y, b.z0 + b.h / 2)); m.rotation.y = -b.rot;
        root.add(tag(m, `стена ${w.id} · ${w.thickness} мм`));
      }
    }
    for (const o of p.openings) {
      const w = p.walls.find((x) => x.id === o.wall); if (!w) continue;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L, c = o.offset + o.width / 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.width * M, o.height * M, (o.kind === "window" ? 40 : 40) * M), o.kind === "window" ? glass : new THREE.MeshLambertMaterial({ color: o.kind === "door" ? 0x8b6b4a : 0xffffff, transparent: o.kind === "passage", opacity: o.kind === "passage" ? 0 : 1 }));
      m.position.copy(P(w.a.x + dx * c, w.a.y + dy * c, o.sill + o.height / 2)); m.rotation.y = -Math.atan2(dy, dx);
      if (o.kind !== "passage") root.add(tag(m, `${o.kind === "window" ? "окно" : "дверь"} ${o.width}×${o.height}, подоконник ${o.sill}`));
    }
    if (opts.furniture) for (const it of p.items) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(it.w * M, it.h * M, it.d * M), new THREE.MeshLambertMaterial({ color: it.color ?? "#cccccc" }));
      m.position.copy(P(it.pos.x, it.pos.y, it.z + it.h / 2)); m.rotation.y = -((it.rot ?? 0) * Math.PI) / 180;
      root.add(tag(m, `${it.name} ${it.w}×${it.d}×${it.h}, низ ${it.z}`));
    }
    for (const d of p.devices) {
      const q = devicePos3(p, d); if (!q) continue;
      const big = d.type === "panel";
      const m = new THREE.Mesh(new THREE.BoxGeometry((big ? 500 : 80) * M, (big ? 700 : 80) * M, (big ? 150 : 40) * M), new THREE.MeshBasicMaterial({ color: DEV_COLOR[d.type] ?? 0x333333 }));
      m.position.copy(P(q.x, q.y, q.z));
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
  }
  function resize() {
    const r = host.getBoundingClientRect();
    renderer.setSize(r.width, r.height); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
  }
  renderer.domElement.addEventListener("pointermove", (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(root.children, false).find((h) => h.object.userData.tip);
    tip.style.display = hit ? "block" : "none";
    if (hit) { tip.textContent = hit.object.userData.tip; tip.style.left = e.clientX - r.left + 12 + "px"; tip.style.top = e.clientY - r.top + 12 + "px"; }
  });
  new ResizeObserver(() => resize()).observe(host);
  const flat = () => { const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; return f.lengthSq() < 1e-6 ? new THREE.Vector3(0, 0, -1) : f.normalize(); };
  let homePos: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  let walking = false, yaw = 0, pitch = 0;
  const inPoly = (x: number, y: number, o: { x: number; y: number }[]) => { let c = false; for (let i = 0; i < o.length; i++) { const a = o[i]!, b = o[(i + 1) % o.length]!; if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
  /** Точка в комнате: ближайшая к текущему центру обзора (ищем центр комнаты, лежащий внутри контура). */
  const roomAt = () => {
    const rooms = (last?.rooms ?? []).filter((r) => r.outline);
    const tx = controls.target.x / M, ty = controls.target.z / M;
    return rooms.find((r) => inPoly(tx, ty, r.outline!)) ?? rooms.map((r) => { const c = r.outline!.reduce((a, q) => ({ x: a.x + q.x / r.outline!.length, y: a.y + q.y / r.outline!.length }), { x: 0, y: 0 }); return { r, d: Math.hypot(c.x - tx, c.y - ty) }; }).sort((a, b) => a.d - b.d)[0]?.r;
  };
  const spawnPoint = () => {
    const r = roomAt();
    if (!r?.outline) return { x: controls.target.x, z: controls.target.z };
    // центр ограничивающего прямоугольника, если внутри; иначе первая вершина, сдвинутая к центру масс
    const xs = r.outline.map((q) => q.x), ys = r.outline.map((q) => q.y);
    let cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    if (!inPoly(cx, cy, r.outline)) { const q = r.outline[0]!; const g = r.outline.reduce((a, p) => ({ x: a.x + p.x / r.outline!.length, y: a.y + p.y / r.outline!.length }), { x: 0, y: 0 }); cx = q.x + (g.x - q.x) * 0.5; cy = q.y + (g.y - q.y) * 0.5; }
    return { x: cx * M, z: cy * M };
  };
  const farthestCorner = (from: { x: number; z: number }) => {
    const r = roomAt(); if (!r?.outline) return null;
    return r.outline.map((q) => ({ x: q.x * M, z: q.y * M })).sort((a, b) => Math.hypot(b.x - from.x, b.z - from.z) - Math.hypot(a.x - from.x, a.z - from.z))[0] ?? null;
  };
  const applyLook = () => {
    const f = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(camera.position.clone().add(f));
  };
  const api = {
    walk(on?: boolean, at?: { x: number; z: number }) {
      const want = on ?? !walking;
      if (want && walking && at) { camera.position.set(at.x, 1.6, at.z); applyLook(); return true; }
      if (want === walking) return walking;
      walking = want; controls.enabled = !walking;
      if (walking) {
        const f = flat(); yaw = Math.atan2(f.x, -f.z); pitch = 0;
        const spawn = at ?? spawnPoint();
        // смотрим в сторону самой дальней стены комнаты, чтобы сразу было что видеть
        camera.position.set(spawn.x, 1.6, spawn.z);
        if (!at) { const far = farthestCorner(spawn); if (far) yaw = Math.atan2(far.x - spawn.x, -(far.z - spawn.z)); }
        applyLook();
      } else {
        const f = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
        controls.target.copy(camera.position).add(f.multiplyScalar(4)).setY(1); camera.position.y = 6; camera.fov = 50; camera.updateProjectionMatrix();
      }
      return walking;
    },
    move(forward: number, right: number, fast = false) {
      if (walking) { // идём туда, куда смотрим (по горизонтали)
        const step = 0.08 * (fast ? 3 : 1);
        const f = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)), r = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
        camera.position.add(f.multiplyScalar(forward * step)).add(r.multiplyScalar(right * step)); applyLook(); return;
      }
      const dist = camera.position.distanceTo(controls.target);
      const step = Math.max(0.15, dist * 0.06) * (fast ? 3 : 1);
      // летим туда, куда смотрим (с учётом наклона взгляда), шаг вбок — перпендикулярно взгляду
      const f = new THREE.Vector3(); camera.getWorldDirection(f);
      const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
      const d = f.multiplyScalar(forward * step).add(r.multiplyScalar(right * step));
      camera.position.add(d); controls.target.add(d);
    },
    zoom(k: number) { // k>1 — приблизить
      if (walking) { camera.fov = Math.max(15, Math.min(100, camera.fov / k)); camera.updateProjectionMatrix(); return; }
      const off = camera.position.clone().sub(controls.target);
      const len = Math.max(0.5, Math.min(80, off.length() / k));
      camera.position.copy(controls.target).add(off.setLength(len));
    },
    turn(deg: number) {
      if (walking) { yaw += (deg * Math.PI) / 180; applyLook(); return; }
      const off = camera.position.clone().sub(controls.target); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
      camera.position.copy(controls.target).add(off);
    },
    top() { if (walking) api.walk(false); const l = camera.position.distanceTo(controls.target); camera.position.set(controls.target.x, controls.target.y + l, controls.target.z + 0.01); },
    home() { if (walking) api.walk(false); camera.fov = 50; camera.updateProjectionMatrix(); if (homePos) { camera.position.copy(homePos.p); controls.target.copy(homePos.t); } },
  };
  // двойной клик по полу — встать сюда и идти от первого лица
  renderer.domElement.addEventListener("dblclick", (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(root.children, false).find((h) => h.object.userData.floor);
    if (hit) api.walk(true, { x: hit.point.x, z: hit.point.z });
  });
  // осмотр мышью в режиме ходьбы
  let look: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { if (walking) { look = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); } });
  renderer.domElement.addEventListener("pointerup", () => (look = null));
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (!walking || !look) return;
    yaw += (e.clientX - look.x) * 0.004; pitch = Math.max(-1.4, Math.min(1.4, pitch - (e.clientY - look.y) * 0.004)); look = { x: e.clientX, y: e.clientY }; applyLook();
  });
  const loop = () => { requestAnimationFrame(loop); if (host.offsetParent) { controls.update(); renderer.render(scene, camera); } };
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
