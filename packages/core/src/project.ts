import type { Project, View } from "./schema.js";

export const DEFAULT_VIEWS: View[] = [
  { id: "existing", name: "Как есть", mode: "2d", stages: ["existing"], disciplines: ["arch"] },
  { id: "demolition", name: "Демонтаж", mode: "2d", stages: ["existing", "demolition"], disciplines: ["arch"] },
  { id: "rough", name: "Черновой", mode: "2d", stages: ["existing", "rough"], disciplines: ["arch", "electric", "water"] },
  { id: "electric", name: "Электрика", mode: "2d", stages: ["existing", "rough", "finish"], disciplines: ["arch", "electric"] },
  { id: "finish", name: "Чистовой", mode: "2d", stages: ["existing", "rough", "finish"], disciplines: ["arch", "finish", "electric"] },
  { id: "water", name: "Вода и канализация", mode: "2d", stages: ["existing", "rough", "finish"], disciplines: ["arch", "water"] },
  { id: "heating", name: "Отопление", mode: "2d", stages: ["existing", "rough", "finish"], disciplines: ["arch", "hvac"] },
  { id: "furniture", name: "Мебель", mode: "2d", stages: ["existing", "rough", "finish", "furniture"], disciplines: ["arch", "furniture"] },
  { id: "all3d", name: "Всё вместе", mode: "3d", stages: ["existing", "rough", "finish", "furniture"], disciplines: ["arch", "electric", "water", "hvac", "finish", "furniture"] },
];

export function createProject(name: string): Project {
  return {
    schemaVersion: 1,
    name,
    units: "mm",
    levels: [{ id: "L1", name: "Этаж 1", floorZ: 0, height: 2700 }],
    walls: [], openings: [], rooms: [], items: [], devices: [], circuits: [], cables: [], pipes: [], textures: [], extras: [],
    views: DEFAULT_VIEWS.map((v) => ({ ...v })),
  };
}
