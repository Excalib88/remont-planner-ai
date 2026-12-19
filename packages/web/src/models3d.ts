import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { grainTexture } from "./textures.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** Процедурные модели мебели и сантехники. Метры. Начало — центр основания; ширина по X, глубина по Z, высота по Y; «перед» — +Z, «зад» — −Z. */
const mat = (color: string | number, o: { rough?: number; metal?: number; tr?: number; emissive?: number } = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0, transparent: o.tr !== undefined, opacity: o.tr ?? 1, ...(o.emissive ? { emissive: new THREE.Color(color), emissiveIntensity: o.emissive } : {}) });

class B {
  g = new THREE.Group();
  box(w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, r = 0) {
    const geo = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d);
    const me = new THREE.Mesh(geo, m); me.position.set(x, y + h / 2, z); me.castShadow = me.receiveShadow = true; this.g.add(me); return me;
  }
  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, m: THREE.Material, axis: "y" | "z" | "x" = "y", seg = 24) {
    const me = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); me.castShadow = me.receiveShadow = true;
    if (axis === "z") me.rotation.x = Math.PI / 2; if (axis === "x") me.rotation.z = Math.PI / 2;
    me.position.set(x, y + (axis === "y" ? h / 2 : 0), z); this.g.add(me); return me;
  }
}

const WHITE = () => mat("#f5f6f7", { rough: 0.25 }), STEEL = () => mat("#b9bec4", { rough: 0.3, metal: 0.8 }), DARK = () => mat("#1b1d20", { rough: 0.3, metal: 0.2 });
const lighten = (c: string, k: number) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;


/** Контур чаши в плане: сзади прямой, спереди закруглён. Длина l по Z (перед +Z), ширина w по X. */
function bowlShape(w: number, l: number, inset = 0): THREE.Shape {
  const hw = w / 2 - inset, back = -l / 2 + inset, front = l / 2 - inset, r = Math.min(hw, (front - back) * 0.62), sh = new THREE.Shape();
  sh.moveTo(-hw, back); sh.lineTo(hw, back); sh.lineTo(hw, front - r); sh.absarc(0, front - r, hw, 0, Math.PI, false);
  if (hw < r) sh.lineTo(-hw, front - r); sh.lineTo(-hw, back); return sh;
}
/** Выдавливание контура вверх: (x, z) в плане → объём высотой h, низ на y0. */
function solid(shape: THREE.Shape, h: number, y0: number, m: THREE.Material, bevel = 0.012, hole?: THREE.Shape): THREE.Mesh {
  if (hole) shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, h - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 24 });
  g.rotateX(-Math.PI / 2); // shape (x,y) → (x, 0, -y); depth → +Y
  g.scale(1, 1, -1); // вернуть z вперёд (+Z)
  for (const name of ["position", "normal", "uv"]) { // зеркало меняет обход треугольников — вернуть лицевую сторону наружу
    const at = g.getAttribute(name) as THREE.BufferAttribute | undefined; if (!at) continue; const n2 = at.itemSize, arr = at.array as Float32Array;
    for (let t = 0; t < at.count; t += 3) for (let k = 0; k < n2; k++) { const i1 = (t + 1) * n2 + k, i2 = (t + 2) * n2 + k, tmp = arr[i1]!; arr[i1] = arr[i2]!; arr[i2] = tmp; }
    at.needsUpdate = true;
  }
  const me = new THREE.Mesh(g, m); me.position.y = y0 + bevel; me.castShadow = me.receiveShadow = true; return me;
}
const CHROME = () => mat("#d4d8dc", { rough: 0.12, metal: 1 });
function mixer(b: B, x: number, y: number, z: number, tall = false) {
  const c = CHROME(); b.cyl(0.016, 0.02, tall ? 0.22 : 0.1, x, y, z, c); b.cyl(0.011, 0.011, tall ? 0.12 : 0.1, x, y + (tall ? 0.22 : 0.09), z + (tall ? 0.06 : 0.05), c, "z"); b.cyl(0.011, 0.011, 0.03, x, y + (tall ? 0.2 : 0.07), z + (tall ? 0.115 : 0.095), c);
  b.box(0.012, 0.012, 0.07, x, y + (tall ? 0.2 : 0.09), z - 0.04, c, 0.004);
}
function basin(b: B, w: number, d: number, y: number, h: number, cz: number, m: THREE.Material) {
  b.g.add(solid(bowlShape(w, d, 0), h, y, m, 0.018)); // корпус
  const hole = bowlShape(w - 0.08, d - 0.08, 0); const cav = solid(hole, 0.01, y + h - 0.004, mat("#dfe6ea", { rough: 0.05, metal: 0.1 }), 0, undefined); cav.position.z = cz; b.g.add(cav);
  b.cyl(0.02, 0.02, 0.004, 0, y + h + 0.003, cz + d * 0.05, mat("#8a9096", { rough: 0.3, metal: 0.8 }));
}

function faucet(b: B, x: number, y: number, z: number) {
  const s = STEEL(); b.cyl(0.012, 0.014, 0.16, x, y, z, s); b.cyl(0.008, 0.008, 0.12, x, y + 0.16, z + 0.05, s, "z");
}

export function buildModel(kind: string, W: number, D: number, H: number, color: string, headBack = true, variant?: string): THREE.Group {
  const b = new B(), c = color;
  switch (kind) {
    case "bed": { // длинная сторона — вдоль Z, изголовье у −Z
      const frame = mat(lighten(c, 0.8), { rough: 0.7 }), matt = mat("#f2efe9", { rough: 0.9 }), linen = mat(c, { rough: 0.95 }), pillow = mat("#ffffff", { rough: 0.95 });
      const dw = W, dl = D;
      b.box(dw, 0.22, dl, 0, 0.1, 0, frame, 0.02);
      b.box(dw - 0.06, 0.2, dl - 0.1, 0, 0.3, 0.02, matt, 0.07);
      b.box(dw - 0.05, 0.07, dl * 0.62, 0, 0.5, dl * 0.16, linen, 0.04);
      b.box(dw, Math.min(1.1, H + 0.55), 0.07, 0, 0.1, -dl / 2 + 0.035, mat(lighten(c, 0.65), { rough: 0.8 }), 0.03);
      const n = dw > 1.3 ? 2 : 1;
      for (let i = 0; i < n; i++) b.box((dw - 0.2) / n - 0.06, 0.12, 0.4, (i - (n - 1) / 2) * (dw / n), 0.5, -dl / 2 + 0.38, pillow, 0.05);
      break;
    }
    case "sofa": {
      const fab = mat(c, { rough: 0.95 }), dark = mat(lighten(c, 0.85), { rough: 0.95 });
      b.box(W, 0.18, D, 0, 0.08, 0, mat("#3a3a3a"), 0.02);
      const n = W > 1.6 ? 3 : 2;
      for (let i = 0; i < n; i++) b.box((W - 0.3) / n - 0.01, 0.2, D - 0.25, -W / 2 + 0.15 + ((W - 0.3) / n) * (i + 0.5), 0.26, 0.06, fab, 0.07);
      b.box(W, 0.45, 0.22, 0, 0.26, -D / 2 + 0.11, dark, 0.08);
      b.box(0.15, 0.3, D, -W / 2 + 0.075, 0.26, 0, dark, 0.07); b.box(0.15, 0.3, D, W / 2 - 0.075, 0.26, 0, dark, 0.07);
      for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) for (const z of [-D / 2 + 0.1, D / 2 - 0.1]) b.cyl(0.025, 0.02, 0.08, x, 0, z, mat("#222"));
      break;
    }
    case "table": case "desk": {
      const top = mat(c, { rough: 0.4 });
      b.box(W, 0.04, D, 0, H - 0.04, 0, top, 0.01);
      const leg = mat(lighten(c, 0.6), { rough: 0.5 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        if (kind === "desk" && variant === "wing" && sz === -1) continue; // крыло стыкуется с главной частью по стороне −Z
        if (kind === "desk" && variant === "main" && sx === -1 && sz === 1) continue; // угол, где стол продолжается крылом
        b.box(0.06, H - 0.04, 0.06, sx * (W / 2 - 0.06), 0, sz * (D / 2 - 0.06), leg);
      }
      if (kind === "desk" && (variant === "main" || variant === "wing")) { /* тумба — отдельный предмет в плане */ }
      else if (kind === "desk" && !variant && W > 0.9) { b.box(0.4, H - 0.05, D - 0.1, W / 2 - 0.25, 0, 0, mat(lighten(c, 0.9)), 0.01); for (let i = 0; i < 3; i++) b.box(0.3, 0.008, 0.02, W / 2 - 0.25, 0.15 + i * 0.2, D / 2 - 0.04, STEEL()); }
      break;
    }
    case "monitor": { // экран смотрит в +Z; W — ширина панели, D — глубина подставки
      const panelH = Math.min(H, W * 0.58), y0 = H - panelH;
      b.box(W, panelH, 0.028, 0, y0, 0, mat("#0b0b0d", { rough: 0.2 }), 0.004);
      b.box(W - 0.02, panelH - 0.02, 0.004, 0, y0 + 0.01, 0.015, mat("#0e1a2a", { rough: 0.04, metal: 0.3, emissive: 0.15 }));
      b.box(0.06, y0 + 0.02, 0.03, 0, 0, -0.01, DARK());
      b.box(Math.min(0.28, W * 0.45), 0.012, Math.min(0.2, D), 0, 0, 0.02, DARK(), 0.004);
      break;
    }
    case "pc": { // боковая панель с вентиляцией, фронт — +Z
      b.box(W, H, D, 0, 0, 0, mat("#202327", { rough: 0.35, metal: 0.3 }), 0.008);
      b.box(W - 0.04, H - 0.08, 0.006, 0, 0.04, D / 2 + 0.002, mat("#111418", { rough: 0.2 }));
      b.box(0.012, 0.012, 0.01, W / 2 - 0.03, H - 0.04, D / 2 + 0.006, mat("#33d17a", { emissive: 0.6 }));
      for (let i = 0; i < 4; i++) b.box(W - 0.08, 0.006, 0.006, 0, H * 0.35 + i * 0.03, D / 2 + 0.006, STEEL());
      break;
    }
    case "laptop": { // база на столе, экран у задней кромки (−Z), клавиатура к +Z
      b.box(W, 0.018, D, 0, 0, 0, mat("#9aa0a6", { rough: 0.3, metal: 0.7 }), 0.004);
      b.box(W - 0.04, 0.004, D * 0.4, 0, 0.018, D * 0.1, mat("#2a2d31", { rough: 0.5 }));
      b.box(W, D * 0.75, 0.01, 0, 0.018, -D / 2 + 0.01, mat("#9aa0a6", { rough: 0.3, metal: 0.7 }), 0.003);
      break;
    }
    case "printer3d": { // рама-куб, стол печати, портал; фронт — +Z
      const fr = mat("#2b2d31", { rough: 0.4, metal: 0.4 }), acc = mat("#ff7a1a", { rough: 0.5 });
      b.box(W, 0.03, D, 0, 0, 0, fr, 0.004);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.025, H - 0.03, 0.025, sx * (W / 2 - 0.02), 0.03, sz * (D / 2 - 0.02), fr);
      b.box(W - 0.06, 0.012, D - 0.06, 0, H * 0.18, 0, mat("#444a50", { rough: 0.4, metal: 0.6 }));
      b.box(W * 0.55, 0.02, 0.02, 0, H * 0.7, 0, acc, 0.004); b.box(0.04, 0.05, 0.05, 0, H * 0.66, 0, acc, 0.005);
      b.box(W, 0.02, D, 0, H - 0.02, 0, fr, 0.004);
      b.box(W - 0.05, H - 0.07, 0.004, 0, 0.04, D / 2 - 0.003, mat("#9fb4c4", { rough: 0.05, tr: 0.28 }));
      break;
    }
    case "office_chair": { // спинка у −Z, лицо +Z: пятилучевая крестовина на колёсиках, газлифт, сиденье, наклонная спинка, тонкие подлокотники
      const fab = mat(c, { rough: 0.85 }), pl = mat("#17181a", { rough: 0.5 }), seatY = Math.min(0.5, H * 0.44), sw = Math.min(W * 0.82, 0.5), sd = Math.min(D * 0.8, 0.48);
      b.cyl(0.028, 0.034, seatY - 0.12, 0, 0.07, 0, STEEL(), "y", 14);
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5 + Math.PI / 10, lx = Math.sin(a) * 0.15, lz = Math.cos(a) * 0.15, arm = b.box(0.3, 0.022, 0.04, lx, 0.055, lz, pl, 0.008); arm.rotation.y = a - Math.PI / 2;
        b.cyl(0.022, 0.022, 0.04, Math.sin(a) * 0.29, 0.0, Math.cos(a) * 0.29, pl, "y", 10);
      }
      b.box(0.2, 0.05, 0.2, 0, seatY - 0.12, 0, pl, 0.02);                                          // механизм под сиденьем
      b.box(sw, 0.07, sd, 0, seatY - 0.07, 0.02, fab, 0.03);                                         // сиденье
      const back = b.box(sw - 0.04, H - seatY - 0.18, 0.06, 0, seatY + 0.07, -sd / 2 - 0.01, fab, 0.03); back.rotation.x = -0.1; // спинка с наклоном
      b.box(0.04, 0.22, 0.04, 0, seatY - 0.04, -sd / 2 + 0.01, pl, 0.01);                          // стойка спинки
      for (const sx of [-1, 1]) { b.box(0.025, 0.2, 0.025, sx * (sw / 2 + 0.01), seatY, -0.02, pl, 0.008); b.box(0.06, 0.03, 0.26, sx * (sw / 2 + 0.01), seatY + 0.2, 0.04, pl, 0.012); } // подлокотники
      break;
    }
    case "chair": case "stool": {
      const wood = mat(c, { rough: 0.55 }), seatH = kind === "stool" ? H : Math.min(0.46, H * 0.5);
      b.box(W, 0.04, D, 0, seatH - 0.04, 0, mat(lighten(c, 1.05), { rough: 0.6 }), 0.012);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.035, seatH - 0.04, 0.035, sx * (W / 2 - 0.03), 0, sz * (D / 2 - 0.03), wood);
      if (kind === "chair") { b.box(W - 0.02, H - seatH - 0.02, 0.03, 0, seatH, -D / 2 + 0.03, wood, 0.01); for (const sx of [-1, 1]) b.box(0.03, H - seatH, 0.03, sx * (W / 2 - 0.03), seatH, -D / 2 + 0.03, wood); }
      else b.cyl(Math.min(W, D) / 2, Math.min(W, D) / 2, 0.005, 0, H * 0.3, 0, wood);
      break;
    }
    case "armchair": {
      const fab = mat(c, { rough: 0.95 }), dark = mat(lighten(c, 0.85), { rough: 0.95 });
      b.box(W, 0.12, D, 0, 0.08, 0, mat("#3a3a3a"), 0.02);
      b.box(W - 0.3, 0.2, D - 0.25, 0, 0.2, 0.06, fab, 0.07);
      b.box(W, 0.5, 0.22, 0, 0.2, -D / 2 + 0.11, dark, 0.08);
      for (const sx of [-1, 1]) b.box(0.15, 0.3, D, sx * (W / 2 - 0.075), 0.2, 0, dark, 0.07);
      for (const x of [-W / 2 + 0.08, W / 2 - 0.08]) for (const z of [-D / 2 + 0.08, D / 2 - 0.08]) b.cyl(0.025, 0.02, 0.08, x, 0, z, mat("#222"));
      break;
    }
    case "table_round": {
      const top = mat(c, { rough: 0.4 });
      b.cyl(W / 2, W / 2, 0.04, 0, H - 0.04, 0, top, "y", 40); b.cyl(0.05, 0.08, H - 0.08, 0, 0, 0, mat(lighten(c, 0.6)));
      b.cyl(W * 0.22, W * 0.22, 0.03, 0, 0, 0, mat(lighten(c, 0.6)));
      break;
    }
    case "bookshelf": {
      const m = mat(c, { rough: 0.6 }); const rows = Math.max(3, Math.round(H / 0.38));
      b.box(0.025, H, D, -W / 2 + 0.0125, 0, 0, m); b.box(0.025, H, D, W / 2 - 0.0125, 0, 0, m); b.box(W, H, 0.01, 0, 0, -D / 2 + 0.005, mat(lighten(c, 0.8)));
      for (let i = 0; i <= rows; i++) b.box(W - 0.05, 0.022, D - 0.01, 0, i * ((H - 0.022) / rows), 0, m);
      const cols = ["#c0504d", "#4f81bd", "#9bbb59", "#8064a2", "#f79646", "#4bacc6"]; let k = 0;
      for (let i = 0; i < rows; i += 2) { let x = -W / 2 + 0.06; const y = i * ((H - 0.022) / rows) + 0.022; while (x < W / 2 - 0.12) { const bw = 0.025 + ((k * 7) % 3) * 0.01, bh = 0.2 + ((k * 5) % 4) * 0.025; b.box(bw, Math.min(bh, (H - 0.022) / rows - 0.04), D * 0.7, x + bw / 2, y, 0, mat(cols[k % cols.length]!, { rough: 0.8 })); x += bw + 0.004; k++; } }
      break;
    }
    case "kitchen_hob": {
      b.box(W, H - 0.04, D, 0, 0, 0, mat(c, { rough: 0.55 }), 0.005);
      const front = D / 2 + 0.004; b.box(W - 0.01, H * 0.6, 0.018, 0, 0.1, front, mat(lighten(c, 1.04), { rough: 0.4 }), 0.004); b.box(W * 0.6, 0.012, 0.02, 0, H - 0.12, front + 0.018, STEEL());
      b.box(W + 0.01, 0.04, D + 0.02, 0, H - 0.04, 0.01, mat("#2d2f33", { rough: 0.25 }), 0.004);
      b.box(W - 0.08, 0.008, D - 0.1, 0, H, 0, mat("#101215", { rough: 0.08, metal: 0.3 }));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.cyl(0.07, 0.07, 0.004, x * W * 0.2, H + 0.008, z * D * 0.2, mat("#444"));
      break;
    }
    case "side_table": case "pouf": case "nightstand": {
      const bodyMat = mat(c, { rough: kind === "pouf" ? 0.95 : 0.5 });
      if (kind === "pouf") { b.cyl(Math.min(W, D) / 2, Math.min(W, D) / 2 - 0.02, H, 0, 0, 0, bodyMat); break; }
      b.box(W, H - 0.04, D, 0, 0, 0, bodyMat, 0.01); b.box(W + 0.02, 0.03, D + 0.02, 0, H - 0.035, 0, mat(lighten(c, 1.1)), 0.008);
      b.box(W - 0.08, 0.16, 0.012, 0, H * 0.5, D / 2 - 0.004, mat(lighten(c, 0.88)), 0.004); b.box(0.1, 0.012, 0.014, 0, H * 0.58, D / 2 + 0.006, STEEL());
      break;
    }
    case "wardrobe": case "wall_cabinet": case "kitchen_base": {
      const body = mat(kind === "wardrobe" ? lighten(c, 0.97) : c, { rough: 0.55 }), door = mat(lighten(c, 1.04), { rough: 0.4 });
      const plinth = kind === "wall_cabinet" ? 0 : 0.08;
      b.box(W, H - plinth, D, 0, plinth, 0, body, 0.005);
      const front = D / 2 + 0.004, doors = Math.max(1, Math.round(Math.max(W, 0.01) / (kind === "wardrobe" ? 0.6 : 0.45)));
      if (W >= D || kind === "wardrobe") { // фасад по большей стороне, смотрит в +Z
        for (let i = 0; i < doors; i++) {
          const dw = W / doors; b.box(dw - 0.006, H - plinth - 0.012, 0.018, -W / 2 + dw * (i + 0.5), plinth + 0.006, front, door, 0.004);
          b.box(0.012, Math.min(0.5, H * 0.25), 0.02, -W / 2 + dw * (i + (i % 2 ? 0.12 : 0.88)), kind === "kitchen_base" ? H - 0.28 : H * 0.5, front + 0.018, STEEL());
        }
      }
      if (kind === "kitchen_base") b.box(W + 0.01, 0.04, D + 0.02, 0, H - 0.04, 0.01, mat("#2d2f33", { rough: 0.25 }), 0.004);
      if (kind === "kitchen_base" || kind === "wall_cabinet" || kind === "wardrobe") b.box(W, 0.008, D, 0, H, 0, body);
      if (kind === "kitchen_base") b.box(W - 0.02, 0.06, 0.01, 0, 0, D / 2 - 0.04, DARK());
      break;
    }
    case "fridge": { // фронт +Z; широкий (≥ 850 мм) — side-by-side, узкий — морозилка снизу
      const s = mat("#d7dadd", { rough: 0.22, metal: 0.65 }), gap = mat("#2a2d31", { rough: 0.6 }), steel = STEEL();
      b.box(W, H, D, 0, 0, 0, gap, 0.012);                                  // корпус (тёмные щели между дверями)
      b.box(W - 0.02, 0.06, 0.02, 0, 0, D / 2 - 0.02, gap);                 // цоколь
      const fz = D / 2 + 0.001, y0 = 0.06, hh = H - y0 - 0.01;
      if (W >= 0.85) {
        const dw = (W - 0.03) / 2;
        for (const sx of [-1, 1]) b.box(dw, hh, 0.04, sx * (dw / 2 + 0.005), y0, fz - 0.02, s, 0.008);
        for (const sx of [-1, 1]) b.box(0.022, H * 0.38, 0.03, sx * 0.04, H * 0.42, fz + 0.03, steel, 0.008);       // длинные ручки у центра
        b.box(0.17, 0.26, 0.006, -dw / 2 - 0.005, H * 0.58, fz + 0.022, mat("#12161b", { rough: 0.1, metal: 0.3 })); // панель с дозатором воды/льда
        b.box(0.1, 0.05, 0.006, -dw / 2 - 0.005, H * 0.58 + 0.12, fz + 0.026, mat("#4bb4ff", { emissive: 0.7 }));
      } else {
        const topH = hh * 0.64, lowH = hh - topH - 0.012;
        b.box(W - 0.02, lowH, 0.04, 0, y0, fz - 0.02, s, 0.008); b.box(W - 0.02, topH, 0.04, 0, y0 + lowH + 0.012, fz - 0.02, s, 0.008);
        b.box(0.022, H * 0.34, 0.03, W / 2 - 0.06, y0 + lowH + 0.05, fz + 0.03, steel, 0.008); b.box(W * 0.5, 0.02, 0.03, 0, y0 + lowH - 0.06, fz + 0.03, steel, 0.008);
      }
      break;
    }
    case "hood_slider": { // плоская выдвижная панель под шкафом: металл, решётка, передний бортик
      const m = mat("#c9cdd1", { rough: 0.3, metal: 0.75 });
      b.box(W, H, D, 0, 0, 0, m, 0.004);
      for (let i = 0; i < 6; i++) b.box(W * 0.5, 0.004, 0.006, 0, 0, -D * 0.3 + i * 0.03 + 0.04, DARK());
      b.box(W, 0.03, 0.012, 0, H - 0.03, D / 2 - 0.006, STEEL(), 0.003);
      break;
    }
    case "curtain": { // ширина вдоль стены; карниз у потолка, две раздвинутые портьеры по краям со складками
      const fab = mat(c, { rough: 0.95 }), fab2 = mat(lighten(c, 0.9), { rough: 0.95 });
      const panelW = Math.min(W * 0.32, 0.9), rodY = H - 0.04;
      b.cyl(0.012, 0.012, W, 0, rodY, -D / 2 + 0.03, STEEL(), "x", 12);
      for (const sx of [-1, 1]) {
        const x0 = sx * (W / 2 - panelW / 2), n = Math.max(6, Math.round(panelW / 0.075));
        for (let i = 0; i < n; i++) b.box(panelW / n + 0.005, H - 0.1, 0.012, x0 - panelW / 2 + (i + 0.5) * (panelW / n), 0.0, (i % 2 ? 1 : -1) * D * 0.28, i % 2 ? fab : fab2);
        b.box(0.06, 0.012, D * 0.9, sx * (W / 2 - panelW - 0.03), 0.85, 0, fab2);
      }
      for (let i = 0; i < 14; i++) b.cyl(0.018, 0.018, 0.012, -W / 2 + (i + 0.5) * (W / 14), rodY - 0.012, -D / 2 + 0.03, STEEL(), "z", 8);
      break;
    }
    case "hood": {
      b.box(W, 0.12, D, 0, H - 0.12, 0, mat("#cfd3d7", { rough: 0.3, metal: 0.7 }), 0.01);
      b.box(W * 0.45, 0.5, D * 0.5, 0, 0, -D * 0.18, mat("#cfd3d7", { rough: 0.3, metal: 0.7 }));
      break;
    }
    case "oven": { b.box(W, H, D, 0, 0, 0, DARK(), 0.01); b.box(W - 0.08, H - 0.16, 0.012, 0, 0.06, D / 2 + 0.004, mat("#222a33", { rough: 0.05, metal: 0.5 })); b.box(W - 0.1, 0.015, 0.025, 0, H - 0.05, D / 2 + 0.02, STEEL()); break; }
    case "microwave": { b.box(W, H, D, 0, 0, 0, mat("#c9cdd1", { rough: 0.3, metal: 0.7 }), 0.01); b.box(W * 0.65, H - 0.1, 0.01, -W * 0.1, 0.05, D / 2 + 0.003, mat("#15191e", { rough: 0.05 })); break; }
    case "tv": { // тонкая панель: экран на передней грани (+Z), W — ширина, D — толщина
      b.box(W, H, D, 0, 0, 0, mat("#0b0b0d", { rough: 0.15 }), 0.004);
      b.box(W - 0.03, H - 0.03, 0.004, 0, 0.015, D / 2 - 0.001, Math.max(W, H) > 0.5 ? mat("#10141a", { rough: 0.05, metal: 0.3 }) : DARK());
      break;
    }
    case "tv_stand": { b.box(W, H, D, 0, 0, 0, mat(c, { rough: 0.5 }), 0.01); b.box(W - 0.04, 0.012, D - 0.04, 0, H, 0, mat(lighten(c, 1.1))); break; }
    case "mirror": { b.box(W, H, D, 0, 0, 0, mat("#8c7a62"), 0.004); b.box(W - 0.02, H - 0.02, D + 0.004, 0, 0.01, 0, mat("#cfe3ee", { rough: 0.02, metal: 1 })); break; }
    case "swing": { b.cyl(Math.min(W, D) / 2, Math.min(W, D) / 2 - 0.05, H * 0.45, 0, H * 0.25, 0, mat(c, { rough: 0.9 })); b.cyl(0.005, 0.005, H * 0.3, 0, H * 0.7, 0, DARK()); break; }
    case "ladder": { for (let i = 0; i < 12; i++) b.box(W, 0.03, D, 0, 0.1 + (H - 0.2) * (i / 11), 0, mat(lighten(c, 1.1))); b.box(W, H, 0.04, 0, 0, -D / 2 + 0.02, mat(c)); b.box(W, H, 0.04, 0, 0, D / 2 - 0.02, mat(c)); break; }
    case "shaft": { b.box(W, H, D, 0, 0, 0, mat("#b9b3a8", { rough: 0.95 })); break; }
    // ---- сантехника ----
    case "bath": {
      const w = WHITE();
      b.box(W, H, D, 0, 0, 0, w, 0.06);
      b.box(W - 0.14, 0.04, D - 0.14, 0, H - 0.005, 0, mat("#cfe8f5", { rough: 0.05, metal: 0.1 }), 0.05);
      faucet(b, 0, H, -D / 2 + 0.06);
      break;
    }
    case "shower": {
      b.box(W, 0.08, D, 0, 0, 0, WHITE(), 0.02);
      b.box(W, H, 0.01, 0, 0.08, D / 2, mat("#bfe3f5", { rough: 0.02, tr: 0.28 })); b.box(0.01, H, D, W / 2, 0.08, 0, mat("#bfe3f5", { rough: 0.02, tr: 0.28 }));
      b.cyl(0.01, 0.01, 0.4, -W / 2 + 0.08, 1.8, -D / 2 + 0.08, STEEL()); b.cyl(0.09, 0.09, 0.02, -W / 2 + 0.2, 2.2, -D / 2 + 0.2, STEEL());
      break;
    }
    case "toilet": case "toilet_wall": {
      const w = WHITE(), seat = mat("#fafafa", { rough: 0.2 }), wall = kind === "toilet_wall", bw = Math.min(W, 0.37), bl = Math.min(D - 0.08, wall ? 0.54 : 0.55);
      const zc = -D / 2 + (wall ? 0.16 : 0.09) + bl / 2 + (wall ? 0.0 : 0.1);
      if (wall) {
        // инсталляция: короб, лицевая панель с клавишами смыва, подвесная чаша
        const cH = Math.min(H, 1.15), cw = Math.max(W, 0.5);
        b.box(cw, cH, 0.16, 0, 0, -D / 2 + 0.08, mat("#d9d4c8", { rough: 0.85 }), 0.004);
        b.box(0.5, 0.32, 0.012, 0, 0.82, -D / 2 + 0.166, mat("#f3f3f1", { rough: 0.2 }), 0.004);
        b.box(0.2, 0.09, 0.008, -0.1, 0.96, -D / 2 + 0.176, CHROME(), 0.004); b.box(0.2, 0.09, 0.008, 0.1, 0.96, -D / 2 + 0.176, CHROME(), 0.004);
        const bowl = solid(bowlShape(bw, bl, 0), 0.2, 0.2, w, 0.03); bowl.position.z = zc + 0.03; b.g.add(bowl);
        const ring = solid(bowlShape(bw - 0.04, bl - 0.04, 0), 0.012, 0.408, seat, 0.004, bowlShape(bw - 0.2, bl - 0.22, 0)); ring.position.z = zc + 0.03; b.g.add(ring);
      } else {
        // напольный: чаша на постаменте и бачок
        b.box(0.24, 0.22, 0.3, 0, 0, -D / 2 + 0.3, w, 0.05); b.box(0.3, 0.03, 0.4, 0, 0, -D / 2 + 0.3, w, 0.012);
        const bowl = solid(bowlShape(bw, bl, 0), 0.22, 0.18, w, 0.03); bowl.position.z = zc; b.g.add(bowl);
        const ring2 = solid(bowlShape(bw - 0.01, bl - 0.01, 0), 0.025, 0.4, seat, 0.006, bowlShape(bw - 0.2, bl - 0.2, 0)); ring2.position.z = zc; b.g.add(ring2);
        b.box(bw, 0.36, 0.17, 0, 0.4, -D / 2 + 0.1, w, 0.03); b.box(bw + 0.01, 0.022, 0.18, 0, 0.76, -D / 2 + 0.1, mat("#fbfbfb", { rough: 0.2 }), 0.008); b.cyl(0.022, 0.022, 0.02, 0, 0.782, -D / 2 + 0.1, CHROME());
      }
      break;
    }
    case "sink_pedestal": case "sink_wall": case "sink": {
      const w = WHITE(), ped = kind !== "sink_wall", bd = Math.min(D, 0.46), bh = 0.16;
      const bw = Math.min(W, 0.65), by = H - bh;
      const cz = -D / 2 + bd / 2 + 0.01;
      const basinG = new B(); basin(basinG, bw, bd, by, bh, 0, w); basinG.g.position.z = cz; b.g.add(basinG.g);
      if (ped) { b.cyl(0.07, 0.1, by - 0.01, 0, 0, -D / 2 + 0.14, w); b.box(0.2, 0.05, 0.02, 0, 0, -D / 2 + 0.11, w); }
      else { b.cyl(0.02, 0.02, 0.2, -0.02, by - 0.35, -D / 2 + 0.08, CHROME(), "y", 12); b.cyl(0.03, 0.03, 0.12, 0, by - 0.16, -D / 2 + 0.1, CHROME(), "y", 12); b.cyl(0.015, 0.015, 0.2, 0, by - 0.16, -D / 2 + 0.17, CHROME(), "z", 12); }
      mixer(b, 0, H, -D / 2 + 0.07);
      break;
    }
    case "sink_vessel": case "sink_counter": {
      const w = WHITE(), wood = mat(color, { rough: 0.45 }), vh = H - 0.14, vd = D, vw = W;
      b.box(vw, vh - 0.04, vd - 0.02, 0, 0.12, 0, wood, 0.008); b.box(vw - 0.04, 0.1, vd - 0.06, 0, 0.02, -0.01, mat("#2b2b2b"));
      b.box(vw / 2 - 0.015, vh - 0.1, 0.018, -vw / 4, 0.14, vd / 2 - 0.01, mat(lighten(color, 1.08), { rough: 0.4 }), 0.004); b.box(vw / 2 - 0.015, vh - 0.1, 0.018, vw / 4, 0.14, vd / 2 - 0.01, mat(lighten(color, 1.08), { rough: 0.4 }), 0.004);
      b.box(0.14, 0.012, 0.012, -0.08, vh - 0.08, vd / 2 + 0.006, CHROME()); b.box(0.14, 0.012, 0.012, 0.08, vh - 0.08, vd / 2 + 0.006, CHROME());
      b.box(vw + 0.02, 0.035, vd + 0.02, 0, vh - 0.0, 0, mat("#e8e5df", { rough: 0.25 }), 0.006);
      if (kind === "sink_vessel") {
        const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.21, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), w); bowl.scale.set(Math.min(1, (vw * 0.7) / 0.42), 0.55, 0.95); bowl.rotation.x = Math.PI; bowl.position.set(0, H - 0.0 + 0.115, 0.02); bowl.castShadow = true; b.g.add(bowl);
        b.cyl(0.19 * Math.min(1, (vw * 0.7) / 0.42), 0.19, 0.012, 0, H + 0.11, 0.02, mat("#ffffff", { rough: 0.15 })); mixer(b, 0, H, -vd / 2 + 0.07, true);
      } else {
        const ib = new B(); basin(ib, Math.min(vw * 0.62, 0.5), vd * 0.6, H - 0.045, 0.045, 0, w); ib.g.position.z = 0.02; b.g.add(ib.g); mixer(b, 0, H, -vd / 2 + 0.06);
      }
      break;
    }
    case "kitchen_sink": {
      b.box(W, H - 0.04, D, 0, 0, 0, mat("#e9e6df", { rough: 0.5 }), 0.005);
      b.box(W + 0.01, 0.04, D + 0.02, 0, H - 0.04, 0.01, mat("#2d2f33", { rough: 0.25 }), 0.004);
      b.box(W * 0.62, 0.012, D * 0.62, 0, H - 0.007, 0.02, mat("#aeb5bb", { rough: 0.25, metal: 0.9 }));
      faucet(b, 0, H, -D / 2 + 0.1);
      b.box(W - 0.02, 0.5, 0.018, 0, 0.18, D / 2 + 0.004, mat("#f1eee7", { rough: 0.4 }), 0.004);
      break;
    }
    case "washer": case "dishwasher": {
      const body = mat(kind === "washer" ? "#f1f2f3" : "#cfd3d7", { rough: 0.3, metal: kind === "washer" ? 0.1 : 0.6 });
      b.box(W, H, D, 0, 0, 0, body, 0.012);
      if (kind === "washer") { const r = Math.min(W, H) * 0.32; b.cyl(r, r, 0.04, 0, H * 0.45, D / 2 + 0.005, mat("#23282e", { rough: 0.05, metal: 0.4 }), "z", 32); b.cyl(r + 0.02, r + 0.02, 0.02, 0, H * 0.45, D / 2 + 0.01, STEEL(), "z", 32); b.box(W - 0.1, 0.07, 0.01, 0, H - 0.1, D / 2 + 0.003, mat("#2b3138")); }
      else { b.box(W - 0.1, 0.02, 0.025, 0, H - 0.12, D / 2 + 0.02, STEEL()); b.box(W - 0.1, 0.05, 0.01, 0, H - 0.07, D / 2 + 0.003, DARK()); }
      break;
    }
    case "radiator": {
      const m = mat("#f5f5f5", { rough: 0.35 });
      b.box(W, H, 0.03, 0, 0, 0, m, 0.004);
      const n = Math.max(4, Math.round(W / 0.08)); for (let i = 0; i < n; i++) b.box(W / n - 0.012, H - 0.04, D * 0.85, -W / 2 + (W / n) * (i + 0.5), 0.02, D * 0.3, m, 0.006);
      break;
    }
    case "riser": { b.cyl(0.055, 0.055, H, 0, 0, 0, mat("#6f7a85", { rough: 0.5, metal: 0.4 })); b.cyl(0.075, 0.075, 0.06, 0, 0.3, 0, mat("#55606b")); b.cyl(0.075, 0.075, 0.06, 0, 1.2, 0, mat("#55606b")); break; }
    default: b.box(W, H, D, 0, 0, 0, mat(c, { rough: 0.6 }), 0.01);
  }
  return b.g;
}

/** Светильник/розетка/выключатель — аккуратные изделия вместо цветных ящиков. */
/** Реалистичная дверь: коробка, наличники, полотно по стилю, ручки с розетками, петли. Начало — центр проёма; X вдоль стены, Y вверх, Z сквозь стену. Метры. */
export function buildDoor(W: number, H: number, T: number, style: string, color: string, hingeStart: boolean): THREE.Group {
  const b = new B(), c = new THREE.Color(color), luma = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b, wood = luma < 0.72;
  const leafMat = (entry = false) => { const m = mat(entry ? "#3b3f45" : color, { rough: entry ? 0.45 : wood ? 0.5 : 0.4, metal: entry ? 0.5 : 0 }); if (wood && !entry) { m.map = grainTexture(color); m.color.set(0xffffff); } return m; };
  const trim = mat(lighten(color, wood ? 0.9 : 1), { rough: 0.45 }), frameM = trim;
  const hh = H / 2, f = 0.045, cas = 0.075, sliding = style === "sliding", entry = style === "entry";
  if (!sliding) {
    b.box(f, H - f, T, -W / 2 + f / 2, -hh, 0, frameM); b.box(f, H - f, T, W / 2 - f / 2, -hh, 0, frameM); b.box(W, f, T, 0, hh - f, 0, frameM);
    for (const sz of [-1, 1]) { // наличники
      b.box(cas, H + cas - f, 0.014, -W / 2 - cas / 2 + 0.012, -hh, sz * (T / 2 + 0.007), trim, 0.003); b.box(cas, H + cas - f, 0.014, W / 2 + cas / 2 - 0.012, -hh, sz * (T / 2 + 0.007), trim, 0.003);
      b.box(W + cas * 2 - 0.024, cas, 0.014, 0, hh - 0.012, sz * (T / 2 + 0.007), trim, 0.003);
    }
  }
  const lw = sliding ? W + 0.12 : W - f * 2 - 0.008, lh = sliding ? H + 0.02 : H - f - 0.012, th = entry ? 0.06 : 0.04, ly = -hh + (sliding ? 0.02 : 0.012), lz = sliding ? T / 2 + 0.05 : 0, lx = sliding ? 0.0 : 0;
  const lm = leafMat(entry);
  if (style === "glass") { // рамка + стёкла
    const st = 0.1, rail = 0.12;
    b.box(st, lh, th, lx - lw / 2 + st / 2, ly, lz, lm, 0.004); b.box(st, lh, th, lx + lw / 2 - st / 2, ly, lz, lm, 0.004);
    b.box(lw, rail, th, lx, ly + lh - rail, lz, lm, 0.004); b.box(lw, rail * 1.6, th, lx, ly, lz, lm, 0.004); b.box(lw, 0.07, th, lx, ly + lh * 0.45, lz, lm, 0.004);
    const gm = mat("#cfe3ee", { rough: 0.05, tr: 0.35 }), gh = lh * 0.45 - rail - 0.02, gy = ly + lh * 0.45 + 0.07 + 0.0, ph = lh - rail - (gy - ly) - 0.0;
    const cols = 2, cw = (lw - st * 2 - 0.05) / cols;
    for (let i = 0; i < cols; i++) b.box(cw, Math.max(0.1, ph), 0.01, lx - lw / 2 + st + 0.0 + cw * (i + 0.5) + 0.025 * i, gy, lz, gm);
    for (let i = 0; i < cols; i++) b.box(cw, Math.max(0.1, gh - 0.1), 0.012, lx - lw / 2 + st + cw * (i + 0.5) + 0.025 * i, ly + rail * 1.6 + 0.02, lz, lm, 0.004);
  } else {
    b.box(lw, lh, th, lx, ly, lz, lm, 0.004);
    if (style === "panel") for (const sz of [-1, 1]) {
      const st = 0.13, rows = [[0.62, 0.36], [0.2, 0.38]]; const cw = (lw - st * 2 - 0.07) / 2;
      for (const [yy, hhh] of [[0.57, 0.36], [0.14, 0.38]] as [number, number][]) for (let i = 0; i < 2; i++) b.box(cw, lh * hhh * 1.15, 0.012, lx - lw / 2 + st + cw * (i + 0.5) + 0.07 * i, ly + lh * yy * 1.0 + 0.0, lz + sz * (th / 2 + 0.004), mat(lighten(color, 0.93), { rough: 0.5 }), 0.004);
      void rows;
    }
    if (style === "flat" && wood) for (const sz of [-1, 1]) for (let i = 1; i < 4; i++) b.box(0.004, lh * 0.94, 0.002, lx - lw / 2 + (lw * i) / 4, ly + lh * 0.03, lz + sz * (th / 2 + 0.001), mat("#000000", { rough: 0.9, tr: 0.25 }));
    if (entry) {
      for (let i = 0; i < 5; i++) b.box(lw - 0.2, 0.02, 0.008, lx, ly + lh * (0.15 + i * 0.16), lz + th / 2 + 0.004, mat("#2b2e33", { rough: 0.4, metal: 0.6 }), 0.003);
      b.cyl(0.011, 0.011, 0.012, lx, ly + lh * 0.82, lz + th / 2 + 0.004, STEEL(), "z", 16);
      b.box(0.03, 0.6, 0.04, lx + (hingeStart ? 1 : -1) * (lw / 2 - 0.12), ly + lh * 0.38, lz + th / 2 + 0.03, STEEL(), 0.012);
    }
  }
  // ручки (с двух сторон) и петли
  const hx = lx + (hingeStart ? 1 : -1) * (lw / 2 - 0.055), hy = -hh + Math.min(1.0, H * 0.46), ch = CHROME();
  if (!entry) for (const sz of [-1, 1]) {
    const zf = lz + sz * (th / 2 + 0.012);
    b.cyl(0.026, 0.026, 0.01, hx, hy, zf - sz * 0.006, ch, "z", 20); b.cyl(0.009, 0.009, 0.05, hx, hy, zf + sz * 0.025, ch, "z", 12);
    b.box(0.13, 0.017, 0.017, hx + (hingeStart ? -1 : 1) * 0.055, hy - 0.008, zf + sz * 0.05, ch, 0.007);
  }
  if (!sliding) for (const k of [0.15, 0.5, 0.85]) b.cyl(0.009, 0.009, 0.1, lx + (hingeStart ? -1 : 1) * (lw / 2 + 0.002), ly + lh * k - 0.05, lz, mat("#9aa0a6", { rough: 0.3, metal: 0.9 }), "y", 12);
  else { b.cyl(0.012, 0.012, lw + 0.5, lx, ly + lh + 0.06, lz + 0.03, mat("#1b1d20", { rough: 0.4, metal: 0.6 }), "x", 12); for (const k of [-0.35, 0.35]) b.cyl(0.04, 0.04, 0.02, lx + lw * k, ly + lh + 0.06, lz + 0.055, mat("#1b1d20", { rough: 0.4, metal: 0.6 }), "z", 16); }
  return b.g;
}

const SERIES: Record<string, [string, string]> = { white: ["#f7f7f2", "#fbfbf8"], ivory: ["#eee4c9", "#f3ecd8"], black: ["#1d1f22", "#2c2f33"], alu: ["#aeb4ba", "#c7ccd1"], graphite: ["#4a4e53", "#5a5f65"] };
export function buildDevice(type: string, color: number, style = "white", frame = ""): THREE.Group {
  const b = new B();
  if (type === "light_ceiling") { b.cyl(0.07, 0.07, 0.03, 0, -0.015, 0, mat("#fff4cc", { rough: 0.3, emissive: 1.4 })); b.cyl(0.085, 0.085, 0.012, 0, 0, 0, STEEL()); return b.g; }
  if (type === "light_wall") { b.box(0.12, 0.25, 0.1, 0, -0.12, 0, mat("#fff4cc", { emissive: 0.9 }), 0.03); return b.g; }
  if (type === "panel") { b.box(0.5, 0.7, 0.14, 0, -0.35, 0, mat("#dfe3e6", { rough: 0.4, metal: 0.4 }), 0.01); b.box(0.46, 0.66, 0.01, 0, -0.33, 0.075, mat("#c4cace")); return b.g; }
  const [fc, ic] = SERIES[style] ?? SERIES.white!, fm = mat(fc, { rough: 0.3 }), im = mat(ic, { rough: 0.35 }), dk = mat("#15171a", { rough: 0.6 }), metal = mat("#b9bec4", { rough: 0.3, metal: 0.9 });
  // токены рамки → посты: socket2 = две розетки; switch2/pass2 = один механизм с двумя клавишами; cross = перекрёстный; out = вывод кабеля
  type Post = { k: string; keys: number };
  const posts: Post[] = (frame || (type === "socket2" ? "socket2" : type)).split("+").flatMap((x): Post[] => x === "socket2" ? [{ k: "socket", keys: 1 }, { k: "socket", keys: 1 }] : x === "switch2" ? [{ k: "switch", keys: 2 }] : x === "pass2" ? [{ k: "passthrough", keys: 2 }] : x === "pass" ? [{ k: "passthrough", keys: 1 }] : x === "cross" ? [{ k: "cross", keys: 1 }] : [{ k: x, keys: 1 }]), pw = 0.071, fw = pw * posts.length + 0.015, fh = 0.086;
  b.box(fw, fh, 0.01, 0, -fh / 2, 0, fm, 0.005); b.box(fw - 0.012, fh - 0.012, 0.004, 0, -fh / 2 + 0.006, 0.008, mat(lighten(fc, 0.96), { rough: 0.3 }), 0.003);
  posts.forEach(({ k, keys }, i) => {
    const x = (i - (posts.length - 1) / 2) * pw, z0 = 0.011;
    const kh = fh - 0.022; // все элементы центрируются на середине рамки (y = 0)
    if (k === "switch" || k === "passthrough" || k === "cross") { // клавиша (или две) с наклоном
      for (let n = 0; n < keys; n++) {
        const kw = (pw - 0.014) / keys - (keys > 1 ? 0.002 : 0), kx = x + (n - (keys - 1) / 2) * ((pw - 0.014) / keys);
        const key = b.box(kw, kh, 0.006, kx, -kh / 2, z0, im, 0.004); key.rotation.x = -0.05;
        b.box(kw - 0.006, 0.002, 0.002, kx, -0.001, z0 + 0.0045, mat(lighten(ic, 0.9)), 0.001);
        if (k === "passthrough") b.box(0.004, 0.004, 0.003, kx, -fh / 2 + 0.012, z0 + 0.004, mat("#e6b84a", { emissive: 0.4 }));
        if (k === "cross") b.box(0.004, 0.004, 0.003, kx, -fh / 2 + 0.012, z0 + 0.004, mat("#e65a4a", { emissive: 0.4 }));
      }
    } else if (k === "out") { b.cyl(0.027, 0.027, 0.003, x, 0, z0, im, "z", 28); b.cyl(0.008, 0.008, 0.005, x, 0, z0 + 0.001, dk, "z", 14);
    } else if (k === "tv") { b.cyl(0.02, 0.02, 0.004, x, 0, z0, im, "z", 24); b.cyl(0.012, 0.012, 0.006, x, 0, z0, metal, "z", 20); b.cyl(0.004, 0.004, 0.008, x, 0, z0, dk, "z", 8); }
    else if (k === "lan") { b.box(0.036, 0.034, 0.004, x, -0.017, z0, im, 0.003); b.box(0.026, 0.016, 0.006, x, -0.008, z0 + 0.002, dk, 0.002); b.box(0.03, 0.01, 0.003, x, 0.012, z0 + 0.002, mat(lighten(ic, 0.92)), 0.002); }
    else { // розетка с заземлением (евро): круглая лицевая часть, два штыревых отверстия, боковые заземляющие контакты
      const hole = mat("#0d0e10", { rough: 0.9 });
      b.cyl(0.0295, 0.0295, 0.0035, x, 0, z0 + 0.00175, mat(lighten(fc, 0.93), { rough: 0.35 }), "z", 36);   // кольцо-обод
      b.cyl(0.0255, 0.0255, 0.0046, x, 0, z0 + 0.0023, im, "z", 36);                                       // лицевой диск
      for (const dx of [-0.0095, 0.0095]) b.cyl(0.0037, 0.0037, 0.0006, x + dx, 0, z0 + 0.0049, hole, "z", 14); // отверстия под вилку
      for (const sy of [-1, 1]) b.box(0.012, 0.0032, 0.0052, x, sy * 0.0235, z0 + 0.0026, metal);            // заземляющие контакты
    }
  });
  void color; return b.g;
}

const glbCache = new Map<string, Promise<THREE.Object3D>>();
/** Загруженная 3D-модель (.glb): вписывается в габариты W×D×H (метры), низ по центру в начале координат, «перед» — +Z. Пока грузится — прозрачный каркас. */
export function glbModel(id: string, W: number, D: number, H: number, onLoad?: () => void): THREE.Group {
  const g = new THREE.Group();
  const ph = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), new THREE.MeshBasicMaterial({ color: 0x8899aa, wireframe: true })); ph.position.y = H / 2; g.add(ph);
  if (!glbCache.has(id)) glbCache.set(id, new GLTFLoader().loadAsync(`/api/models/${id}`).then((r) => r.scene));
  void glbCache.get(id)!.then((src) => {
    const m = src.clone(true), box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    m.position.sub(new THREE.Vector3(c.x, box.min.y, c.z)); const wrap = new THREE.Group(); wrap.add(m);
    wrap.scale.set(W / (size.x || 1), H / (size.y || 1), D / (size.z || 1));
    wrap.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { me.castShadow = me.receiveShadow = true; } });
    g.remove(ph); g.add(wrap); onLoad?.();
  }).catch(() => { (ph.material as THREE.MeshBasicMaterial).color.set(0xcc4444); });
  return g;
}
