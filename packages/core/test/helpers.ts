import { createProject, type Project, type Item, type Opening, type Device } from "../src/index.js";

/** Одна прямоугольная комната w×d (мм), контур 0..w × 0..d; стены w1 (север), w2 (восток), w3 (юг), w4 (запад), по часовой стрелке. */
export function mkRoom(name: string, w: number, d: number, id = "r1"): Project {
  const p = createProject("тест"), pts = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
  pts.forEach((a, i) => p.walls.push({ id: `w${i + 1}`, level: "L1", stage: "existing", a, b: pts[(i + 1) % 4]!, thickness: 100, height: 2700, material: "brick", loadBearing: "unknown" } as never));
  p.rooms.push({ id, level: "L1", name, walls: ["w1", "w2", "w3", "w4"], outline: pts } as never);
  return p;
}
let n = 0;
export function item(p: Project, name: string, x: number, y: number, w: number, d: number, h: number, o: Partial<Item> = {}): Item {
  const it = { id: `t${++n}`, level: "L1", stage: "furniture", name, pos: { x, y }, z: 0, w, d, h, rot: 0, ...o } as Item; p.items.push(it); return it;
}
export function door(p: Project, wall: string, offset: number, width = 800, o: Partial<Opening> = {}): Opening {
  const d = { id: `o${++n}`, level: "L1", stage: "existing", kind: "door", wall, offset, width, height: 2100, sill: 0, ...o } as Opening; p.openings.push(d); return d;
}
export function window_(p: Project, wall: string, offset: number, width = 1400, o: Partial<Opening> = {}): Opening {
  const d = { id: `o${++n}`, level: "L1", stage: "existing", kind: "window", wall, offset, width, height: 1400, sill: 900, ...o } as Opening; p.openings.push(d); return d;
}
export function device(p: Project, type: string, wall: string, offset: number, z: number, room = "r1"): Device {
  const d = { id: `d${++n}`, level: "L1", stage: "rough", type, host: { wall, offset, z, room } } as Device; p.devices.push(d); return d;
}
export const ids = (fs: { ruleId: string }[], rule: string) => fs.filter((f) => f.ruleId === rule);
