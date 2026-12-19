import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DEVICE_INFO, FIXTURES, PIPE_COLOR, PIPE_NAME, devicePos3, fixtureBox, wallBoxes, type Project } from "@rpai/core";

const DEV_COLOR: Record<string, number> = {
  socket: 0xcc0000, socket2: 0xcc0000, switch: 0x0066cc, passthrough: 0x0066cc, tv: 0x880088, lan: 0x880088,
  light_ceiling: 0xee9900, light_wall: 0xee9900, panel: 0x111111, lowv: 0x880088, pe_box: 0x008800,
};
const CIRCUIT_COLORS = [0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x008080, 0x9a6324, 0x800000, 0x808000, 0x000075];

export interface View3D { syncBtn(): void; fly(on?: boolean): boolean; isFlying(): boolean; move(forward: number, right: number, fast?: boolean): void; zoom(k: number): void; turn(deg: number): void; top(): void; home(): void; update(p: Project): void; resize(): void; setOpts(o: Partial<Opts>): void; el: HTMLCanvasElement }
interface Opts { wallsOpacity: number; heights: boolean; cables: boolean; furniture: boolean; pipes: boolean }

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
  const opts: Opts = { wallsOpacity: 1, heights: true, cables: true, furniture: true, pipes: true };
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
      const fx = FIXTURES[d.type];
      if (fx) {
        const b = fixtureBox(p, d); if (!b) continue;
        const m = new THREE.Mesh(new THREE.BoxGeometry(b.w * M, b.h * M, b.d * M), new THREE.MeshLambertMaterial({ color: fx.color }));
        m.position.copy(P(b.x, b.y, b.z0 + b.h / 2)); m.rotation.y = -b.rot;
        root.add(tag(m, `${fx.name}${d.label ? ` · ${d.label}` : ""}`));
        continue;
      }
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
    const hit = ray.intersectObjects(root.children, false).find((h) => h.object.userData.tip);
    tip.style.display = hit ? "block" : "none";
    if (hit) { tip.textContent = hit.object.userData.tip; tip.style.left = e.clientX - r.left + 12 + "px"; tip.style.top = e.clientY - r.top + 12 + "px"; }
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
