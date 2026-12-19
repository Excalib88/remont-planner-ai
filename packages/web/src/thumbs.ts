import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildModel } from "./models3d.js";

let r: THREE.WebGLRenderer | null = null, scene: THREE.Scene, cam: THREE.PerspectiveCamera;
const cache = new Map<string, string>();

/** Миниатюра 3D-модели предмета (PNG data URL) — для каталога пресетов. */
export function thumb(key: string, kind: string, w: number, d: number, h: number, color: string): string {
  if (cache.has(key)) return cache.get(key)!;
  if (!r) {
    r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true }); r.setSize(220, 170); r.setClearColor(0xf1f1ee, 1);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = true;
    scene = new THREE.Scene(); scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.7;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(2, 4, 3); sun.castShadow = true; scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x999999, 0.6));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0xe4e0d8, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    cam = new THREE.PerspectiveCamera(32, 220 / 170, 0.05, 50);
  }
  const g = buildModel(kind, w / 1000, d / 1000, h / 1000, color);
  const grp = new THREE.Group(); grp.add(g); scene.add(grp);
  const R = Math.max(w, d, h) / 1000, big = R * 1.9 + 0.25;
  cam.position.set(big * 0.8, big * 0.65 + h / 2000, big * 0.95); cam.lookAt(0, h / 2000, 0);
  r.render(scene, cam); const url = r.domElement.toDataURL("image/png");
  scene.remove(grp); grp.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
  cache.set(key, url); return url;
}
