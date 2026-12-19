/** Фото-текстуры из ambientCG (лицензия CC0, https://ambientcg.com). Файлы — public/textures. scale — сторона повтора в метрах. */
export interface LibTex { id: string; name: string; cat: "floor" | "wall" | "fabric" | "wood"; scale: number; rough?: boolean }
export const TEX_LIB: LibTex[] = [
  { id: "WoodFloor051", name: "Паркет светлый (ёлочка/планка)", cat: "floor", scale: 1.1, rough: true },
  { id: "WoodFloor064", name: "Паркет тёмный (дуб)", cat: "floor", scale: 1.1, rough: true },
  { id: "WoodFloor043", name: "Доска старая тёмная", cat: "floor", scale: 1.6, rough: true },
  { id: "Tiles141", name: "Плитка светлая крупная", cat: "floor", scale: 1.8, rough: true },
  { id: "Tiles143", name: "Плитка песочная (травертин)", cat: "floor", scale: 1.8, rough: true },
  { id: "Marble012", name: "Мрамор серый", cat: "floor", scale: 1.2, rough: true },
  { id: "Carpet016", name: "Ковролин бежевый", cat: "floor", scale: 0.7 },
  { id: "Concrete034", name: "Бетон/наливной пол", cat: "floor", scale: 2 },
  { id: "PaintedPlaster017", name: "Окрашенная штукатурка", cat: "wall", scale: 1.5 },
  { id: "Plaster001", name: "Декоративная штукатурка", cat: "wall", scale: 1.5 },
  { id: "Wallpaper001A", name: "Обои светлые", cat: "wall", scale: 1 },
  { id: "Wallpaper002A", name: "Обои серо-белые", cat: "wall", scale: 1 },
  { id: "Tiles141", name: "Плитка светлая крупная", cat: "wall", scale: 1.8 },
  { id: "Marble012", name: "Мрамор серый", cat: "wall", scale: 1.2 },
  { id: "Fabric026", name: "Ткань бордовая (рубчик)", cat: "fabric", scale: 0.5 },
  { id: "Fabric087", name: "Ткань серая в клетку", cat: "fabric", scale: 0.5 },
  { id: "Leather037", name: "Кожа коричневая", cat: "fabric", scale: 0.6, rough: true },
  { id: "Carpet016", name: "Ткань/ковёр бежевый", cat: "fabric", scale: 0.6 },
  { id: "Wood095", name: "Дерево светлое (сосна/дуб)", cat: "wood", scale: 0.8 },
  { id: "Wood099", name: "Дерево волнистое", cat: "wood", scale: 0.8 },
  { id: "WoodFloor064", name: "Дерево тёмное (дуб)", cat: "wood", scale: 1.1 },
];
export const libById = (id: string) => TEX_LIB.find((t) => t.id === id);
export const CAT_LABEL: Record<string, string> = { floor: "Пол — фото-текстуры", wall: "Стены — фото-текстуры", fabric: "Ткань и кожа — фото-текстуры", wood: "Дерево — фото-текстуры" };
