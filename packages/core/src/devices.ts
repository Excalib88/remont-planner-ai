export interface DeviceInfo { abbr: string; name: string; about: string }

/** Условные обозначения на планах: что это и зачем. */
export const DEVICE_INFO: Record<string, DeviceInfo> = {
  socket: { abbr: "Р", name: "Розетка", about: "Одинарная розетка 16 А с заземлением. Высота по умолчанию 300 мм от чистого пола." },
  socket2: { abbr: "Р2", name: "Двойная розетка", about: "Две розетки в одной рамке (два поста). Используется там, где нужно подключить две вещи (изголовье кровати, рабочий стол)." },
  switch: { abbr: "В", name: "Выключатель", about: "Одноклавишный выключатель света, ставится у двери со стороны ручки, высота около 900 мм." },
  passthrough: { abbr: "ПВ", name: "Проходной выключатель", about: "Выключатель, который работает в паре со вторым (с двух мест): у входа и у кровати, в коридоре с двух концов." },
  tv: { abbr: "TV", name: "ТВ-розетка", about: "Антенная/ТВ-розетка (коаксиал) за телевизором." },
  lan: { abbr: "LAN", name: "Интернет-розетка", about: "Розетка RJ-45 для кабеля интернета (витая пара)." },
  light_ceiling: { abbr: "⊗", name: "Потолочный светильник", about: "Светильник на потолке (точечный, люстра или трек); точка вывода кабеля." },
  light_wall: { abbr: "Бр", name: "Бра", about: "Настенный светильник, выводится на высоте 1500–1700 мм." },
  panel: { abbr: "Щ", name: "Электрощит (ЩК)", about: "Квартирный распределительный щит: вводной автомат, УЗО/АВДТ и автоматы по группам." },
  lowv: { abbr: "СС", name: "Слаботочный щиток", about: "Щиток для роутера, коммутатора, ТВ-усилителя, домофона: сюда сходятся LAN и ТВ-кабели." },
  pe_box: { abbr: "УП", name: "Коробка уравнивания потенциалов", about: "Шина, к которой присоединяют металлические трубы, ванну и другие проводящие части (в санузлах)." },
};

/** Рамки из нескольких постов: «socket2+lan» → «Р2 + LAN». */
export function frameText(frame?: string): string {
  if (!frame) return "";
  const alias: Record<string, string> = { switch2: "Выключатель двухклавишный", pass2: "Проходной двухклавишный", pass: "Проходной", cross: "Перекрёстный", out: "Вывод кабеля" };
  return frame.split("+").map((t) => alias[t] ?? DEVICE_INFO[t]?.name ?? t).join(" + ");
}

import type { Discipline, PipeSystem } from "./schema.js";

export interface Fixture {
  name: string;
  /** Габариты прибора, мм: ширина вдоль стены, глубина от стены, высота. */
  w: number; d: number; h: number; z0: number;
  /** Подключения: система → { высота вывода над полом, диаметр трубы }. */
  needs: Partial<Record<PipeSystem, { z: number; d: number }>>;
  discipline: Discipline;
  color: string;
}

export const FIXTURES: Record<string, Fixture> = {
  sink: { name: "Раковина", w: 600, d: 450, h: 850, z0: 0, discipline: "water", color: "#ffffff", needs: { cold: { z: 550, d: 20 }, hot: { z: 550, d: 20 }, sewer: { z: 450, d: 50 } } },
  kitchen_sink: { name: "Мойка кухонная", w: 600, d: 600, h: 850, z0: 0, discipline: "water", color: "#cfd8dc", needs: { cold: { z: 500, d: 20 }, hot: { z: 500, d: 20 }, sewer: { z: 400, d: 50 } } },
  toilet: { name: "Унитаз", w: 400, d: 700, h: 800, z0: 0, discipline: "water", color: "#ffffff", needs: { cold: { z: 250, d: 20 }, sewer: { z: 150, d: 110 } } },
  bath: { name: "Ванна", w: 1700, d: 750, h: 600, z0: 0, discipline: "water", color: "#ffffff", needs: { cold: { z: 700, d: 20 }, hot: { z: 700, d: 20 }, sewer: { z: 60, d: 50 } } },
  shower: { name: "Душевая", w: 900, d: 900, h: 2000, z0: 0, discipline: "water", color: "#bfe3f5", needs: { cold: { z: 1000, d: 20 }, hot: { z: 1000, d: 20 }, sewer: { z: 60, d: 50 } } },
  washer: { name: "Стиральная машина", w: 600, d: 600, h: 850, z0: 0, discipline: "water", color: "#eeeeee", needs: { cold: { z: 300, d: 20 }, sewer: { z: 800, d: 50 } } },
  dishwasher: { name: "Посудомоечная машина", w: 600, d: 600, h: 850, z0: 0, discipline: "water", color: "#dddddd", needs: { cold: { z: 300, d: 20 }, sewer: { z: 500, d: 50 } } },
  radiator: { name: "Радиатор отопления", w: 1000, d: 100, h: 600, z0: 150, discipline: "hvac", color: "#f4f4f4", needs: { heat_supply: { z: 250, d: 20 }, heat_return: { z: 250, d: 20 } } },
  riser: { name: "Стояк / коллектор", w: 300, d: 300, h: 2700, z0: 0, discipline: "water", color: "#8899aa", needs: {} },
};

export const PIPE_COLOR: Record<string, string> = { cold: "#1e6fd9", hot: "#d62828", sewer: "#7a7a7a", heat_supply: "#e76f00", heat_return: "#8a4fff" };
export const PIPE_NAME: Record<string, string> = { cold: "Холодная вода (ХВС)", hot: "Горячая вода (ГВС)", sewer: "Канализация", heat_supply: "Отопление, подача", heat_return: "Отопление, обратка" };

/** Дисциплина устройства для фильтрации по видам. */
export function deviceDiscipline(type: string): Discipline {
  return FIXTURES[type]?.discipline ?? "electric";
}

/** Вид предмета по названию и положению: определяет, какая 3D-модель рисуется. */
export function inferKind(name: string, z = 0, h = 0): string {
  const n = name.toLowerCase();
  if (/^верхн|^антресол|^навесн|^шкаф над|^полка над/.test(n)) return "wall_cabinet"; // «Шкаф над плитой» — шкаф, а не плита
  if (/^монитор/.test(n)) return "monitor";
  if (/^системн|^пк$|^компьютер$|^пк /.test(n)) return "pc";
  if (/^ноутбук/.test(n)) return "laptop";
  if (/^3d|^принтер/.test(n)) return "printer3d";
  if (/(компьютерн|офисн|рабоч)\S* (стул|кресл)/.test(n)) return "office_chair";
  if (/кроват/.test(n)) return "bed";
  if (/кресл/.test(n)) return "armchair";
  if (/диван/.test(n)) return "sofa";
  if (/табурет|барн.*стул|стул.*барн/.test(n)) return "stool";
  if (/стул/.test(n)) return "chair";
  if (/тв-тумба/.test(n)) return "tv_stand";
  if (/^тв|телевиз/.test(n)) return "tv";
  if (/холодил/.test(n)) return "fridge";
  if (/выдвижн\S* вытяж|вытяж\S* выдвижн/.test(n)) return "hood_slider";
  if (/вытяж/.test(n)) return "hood";
  if (/^штор|^тюль/.test(n)) return "curtain";
  if (/духов/.test(n)) return "oven";
  if (/свч|микроволн/.test(n)) return "microwave";
  if (/мойк/.test(n)) return "kitchen_sink";
  if (/пмм|посудом/.test(n)) return "dishwasher";
  if (/стир/.test(n)) return "washer";
  if (/ванн/.test(n)) return "bath";
  if (/инсталляц|подвесн\S* унитаз|унитаз подвесн/.test(n)) return "toilet_wall";
  if (/унитаз/.test(n)) return "toilet";
  if (/накладн/.test(n)) return "sink_vessel";
  if (/тумб\S* с раковин|раковин\S* в столешниц|врезн/.test(n)) return "sink_counter";
  if (/тюльпан|пьедестал/.test(n)) return "sink_pedestal";
  if (/подвесн\S* раковин|раковин\S* подвесн/.test(n)) return "sink_wall";
  if (/раковин/.test(n)) return "sink";
  if (/душев/.test(n)) return "shower";
  if (/верхни|антресол|навесн/.test(n)) return "wall_cabinet";
  if (/варочн|плита|плиту/.test(n)) return "kitchen_hob";
  if (/рабоч|ящик|б-\d|кухн|модуль/.test(n)) return z >= 1200 ? "wall_cabinet" : "kitchen_base";
  if (/стеллаж|полк|книжн/.test(n)) return "bookshelf";
  if (/шкаф|гардероб|пенал/.test(n)) return "wardrobe";
  if (/г-стол|письм|рабочий стол/.test(n)) return "desk";
  if (/столик|журнальн/.test(n)) return "side_table";
  if (/кругл.*стол|стол.*кругл/.test(n)) return "table_round";
  if (/стол|стойк/.test(n)) return "table";
  if (/тумб|комод/.test(n)) return "nightstand";
  if (/зеркал/.test(n)) return "mirror";
  if (/качел/.test(n)) return "swing";
  if (/шв\.|шведск/.test(n)) return "ladder";
  if (/шахт/.test(n)) return "shaft";
  if (/радиатор|батаре/.test(n)) return "radiator";
  if (!n.trim()) return "pouf";
  return h > 0 && z >= 1200 ? "wall_cabinet" : "box";
}

export const FLOOR_TYPES: Record<string, string> = { wood: "Паркет/доска", laminate: "Ламинат", tile: "Плитка", carpet: "Ковролин", concrete: "Бетон/наливной", custom: "Своя текстура" };
export const WALL_TYPES: Record<string, string> = { paint: "Краска", plaster: "Штукатурка", wallpaper: "Обои (полоса)", tile: "Плитка", custom: "Своя текстура" };

/** Типоразмеры плитки «ШxВxшов» (мм) для выбора в 3D и для сметы. */
export const TILE_SIZES: Record<string, string> = {
  "600x600x3": "600×600, шов 3", "600x1200x2": "600×1200, шов 2", "300x600x2": "300×600, шов 2", "300x300x3": "300×300, шов 3",
  "200x600x2": "200×600, шов 2", "200x200x2": "200×200, шов 2", "75x150x2": "75×150 «кабанчик», шов 2", "100x100x2": "100×100, шов 2",
  "450x450x3": "450×450, шов 3", "800x800x2": "800×800, шов 2", "1200x600x2": "1200×600 (горизонтально), шов 2",
};
export function parseTile(v: string | undefined, def = "600x600x3"): { w: number; h: number; joint: number } {
  const m = /^(\d+)x(\d+)x(\d+(?:\.\d+)?)$/.exec(v ?? "") ?? /^(\d+)x(\d+)x(\d+(?:\.\d+)?)$/.exec(def)!;
  return { w: +m[1]!, h: +m[2]!, joint: +m[3]! };
}

export const DOOR_STYLES: Record<string, string> = { flat: "Гладкая (шпон/эмаль)", panel: "Филёнчатая", glass: "Со стеклом", entry: "Входная металлическая", sliding: "Раздвижная (амбарная)" };
export const BASE_TYPES: Record<string, string> = { none: "Без плинтуса", flat60: "Плоский 60 мм", flat80: "Плоский 80 мм", classic: "Профильный 100 мм (классика)", tall: "Высокий 120 мм с карнизом", modern: "Минимализм 40 мм", shadow: "Алюминиевый «теневой шов» 60 мм", cable: "Кабель-канал 70 мм" };
export const SOCKET_STYLES: Record<string, string> = { white: "Белая", ivory: "Слоновая кость", black: "Чёрная", alu: "Алюминий", graphite: "Графит" };
export const FRAMES: Record<string, string> = { "": "По типу", "socket+socket": "Розетка двойная", "socket+socket+socket": "Розетка тройная", "switch+switch": "Выключатель двухклавишный", "switch+switch+switch": "Выключатель трёхклавишный", "socket+lan": "Розетка + интернет", "socket+tv": "Розетка + ТВ", "socket+lan+tv": "Розетка + интернет + ТВ", "switch+socket": "Выключатель + розетка" };
