import * as THREE from "three";

/** Процедурные текстуры (без внешних файлов): паркет, ламинат, плитка, ковролин, бетон, штукатурка. Размеры — реальные (метры на повтор). */
const cache = new Map<string, THREE.Texture>();

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeatM: [number, number]): THREE.Texture {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(1 / repeatM[0], 1 / repeatM[1]); // UV в метрах → повторы
  return t;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const shade = (hex: string, k: number) => {
  const c = new THREE.Color(hex); c.multiplyScalar(k); return `#${c.getHexString()}`;
};

export function floorTexture(type: string, color: string): THREE.Texture {
  const key = `f:${type}:${color}`; if (cache.has(key)) return cache.get(key)!;
  let t: THREE.Texture;
  if (type === "tile") {
    t = canvasTex(512, 512, (g) => {
      g.fillStyle = shade(color, 0.7); g.fillRect(0, 0, 512, 512);
      g.fillStyle = color; g.fillRect(5, 5, 502, 502);
      for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${rnd(0, 255) | 0},${rnd(0, 255) | 0},${rnd(0, 255) | 0},0.025)`; g.fillRect(rnd(0, 512), rnd(0, 512), rnd(2, 12), rnd(2, 12)); }
    }, [0.6, 0.6]);
  } else if (type === "carpet") {
    t = canvasTex(256, 256, (g) => { g.fillStyle = color; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 9000; i++) { g.fillStyle = shade(color, rnd(0.85, 1.12)); g.fillRect(rnd(0, 256), rnd(0, 256), 2, 2); } }, [0.5, 0.5]);
  } else if (type === "concrete") {
    t = canvasTex(512, 512, (g) => { g.fillStyle = color; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(0,0,0,${rnd(0.01, 0.05)})`; g.fillRect(rnd(0, 512), rnd(0, 512), rnd(1, 7), rnd(1, 7)); } }, [1.5, 1.5]);
  } else { // wood / laminate: доски 1200×190 со смещением стыков
    const lam = type === "laminate";
    t = canvasTex(1024, 512, (g) => {
      const rows = 4, rh = 512 / rows;
      for (let r = 0; r < rows; r++) {
        const off = [0, 0.37, 0.71, 0.18][r]! * 1024;
        for (let k = -1; k < 2; k++) {
          const x0 = off + k * 1024; g.fillStyle = shade(color, rnd(lam ? 0.93 : 0.85, lam ? 1.05 : 1.12)); g.fillRect(x0, r * rh, 1024, rh);
          for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(60,30,10,${rnd(0.03, 0.1)})`; g.lineWidth = rnd(0.5, 1.6); g.beginPath(); const y = r * rh + rnd(3, rh - 3); g.moveTo(x0, y); g.bezierCurveTo(x0 + 300, y + rnd(-4, 4), x0 + 700, y + rnd(-4, 4), x0 + 1024, y + rnd(-3, 3)); g.stroke(); }
          g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(x0, r * rh, 1.5, rh); g.fillRect(x0 + 1023, r * rh, 1.5, rh);
        }
        g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0, r * rh, 1024, 1.5);
      }
    }, [1.2, 0.76]);
  }
  cache.set(key, t); return t;
}

export function wallTexture(type: string, color: string): THREE.Texture | null {
  if (type === "paint") return null;
  const key = `w:${type}:${color}`; if (cache.has(key)) return cache.get(key)!;
  let t: THREE.Texture;
  if (type === "plaster") t = canvasTex(256, 256, (g) => { g.fillStyle = color; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 5000; i++) { g.fillStyle = shade(color, rnd(0.93, 1.05)); g.fillRect(rnd(0, 256), rnd(0, 256), rnd(1, 3), rnd(1, 3)); } }, [1, 1]);
  else if (type === "tile") t = canvasTex(256, 128, (g) => { g.fillStyle = shade(color, 0.75); g.fillRect(0, 0, 256, 128); g.fillStyle = color; g.fillRect(2, 2, 252, 124); }, [0.3, 0.15]);
  else t = canvasTex(128, 512, (g) => { g.fillStyle = color; g.fillRect(0, 0, 128, 512); g.fillStyle = shade(color, 0.9); for (let y = 0; y < 512; y += 64) { g.beginPath(); g.arc(64, y + 32, 18, 0, 7); g.fill(); g.fillRect(0, y + 60, 128, 4); } g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(0, 0, 1.5, 512); }, [0.53, 2.0]); // обои
  cache.set(key, t); return t;
}

/** Своя текстура из загруженной картинки (data URL). Размер повтора по умолчанию 1 м. */
const userCache = new Map<string, THREE.Texture>();
export function userTexture(dataUrl: string, meters = 1): THREE.Texture {
  const key = `${meters}:${dataUrl.slice(-80)}:${dataUrl.length}`;
  if (userCache.has(key)) return userCache.get(key)!;
  const t = new THREE.TextureLoader().load(dataUrl);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.repeat.set(1 / meters, 1 / meters);
  userCache.set(key, t); return t;
}

import { libById } from "./textureLib.js";
const libCache = new Map<string, { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture }>();
/** Параметры материала для фото-текстуры из библиотеки (цвет + нормали + шероховатость). */
export function libParams(id: string): { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture; normalScale: THREE.Vector2 } | null {
  const t = libById(id); if (!t) return null;
  if (!libCache.has(id)) {
    const L = new THREE.TextureLoader(), ld = (k: string, srgb: boolean) => { const x = L.load(`/textures/${id}_${k}.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(1 / t.scale, 1 / t.scale); x.anisotropy = 8; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
    libCache.set(id, { map: ld("color", true), normalMap: ld("normal", false), ...(t.rough ? { roughnessMap: ld("rough", false) } : {}) });
  }
  return { ...libCache.get(id)!, normalScale: new THREE.Vector2(0.8, 0.8) };
}

/** Плитка заданного размера (мм) со швом: в картинке 2×2 плитки с разным оттенком, повтор — ровно по их размеру в метрах. */
export function tileTexture(color: string, w: number, h: number, joint: number, bond = 0, shiftRow = 0): THREE.Texture {
  const key = `t:${color}:${w}:${h}:${joint}:${bond}:${shiftRow}`; if (cache.has(key)) return cache.get(key)!;
  const cw = w + joint, ch = h + joint, k = Math.min(1, 900 / Math.max(cw, ch)), jpx = Math.max(3, Math.round(joint * k)), px = (v: number) => Math.max(1, Math.round(v * k));
  const W = px(cw) * 2, H = px(ch) * 2;
  const t = canvasTex(W, H, (g) => {
    g.fillStyle = "#7f7b72"; g.fillRect(0, 0, W, H); // затирка
    for (let j = 0; j < 2; j++) for (let i = bond && j === shiftRow ? -1 : 0; i < 2; i++) {
      const x = (i + (bond && j === shiftRow ? bond : 0)) * px(cw), y = j * px(ch), tw = px(cw) - jpx, th = px(ch) - jpx, j2 = jpx / 2;
      const grd = g.createLinearGradient(x, y, x + tw, y + th); const base = shade(color, rnd(0.95, 1.04)); grd.addColorStop(0, shade(base, 1.04)); grd.addColorStop(1, shade(base, 0.96));
      g.fillStyle = grd; g.fillRect(x + j2, y + j2, tw, th);
      for (let n = 0; n < 40; n++) { g.fillStyle = `rgba(255,255,255,${rnd(0.02, 0.05)})`; g.fillRect(x + j2 + rnd(0, tw), y + j2 + rnd(0, th), rnd(2, 10), rnd(1, 4)); }
      g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 1; g.strokeRect(x + j2 + 0.5, y + j2 + 0.5, tw - 1, th - 1);
    }
  }, [(2 * cw) / 1000, (2 * ch) / 1000]);
  cache.set(key, t); return t;
}

/** Вертикальная текстура древесного шпона для дверей и накладок. */
export function grainTexture(color: string): THREE.Texture {
  const key = `g:${color}`; if (cache.has(key)) return cache.get(key)!;
  const t = canvasTex(256, 512, (g) => {
    g.fillStyle = color; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(50,25,8,${rnd(0.04, 0.14)})`; g.lineWidth = rnd(0.5, 2.2); const x = rnd(0, 256); g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rnd(-10, 10), 170, x + rnd(-14, 14), 340, x + rnd(-8, 8), 512); g.stroke(); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,240,210,${rnd(0.01, 0.04)})`; g.fillRect(rnd(0, 256), rnd(0, 512), rnd(1, 3), rnd(8, 40)); }
  }, [1, 2]);
  cache.set(key, t); return t;
}
