import { z } from "zod";

export const Pt = z.object({ x: z.number(), y: z.number() });
export type Pt = z.infer<typeof Pt>;
export const Pt3 = Pt.extend({ z: z.number() });
export type Pt3 = z.infer<typeof Pt3>;

/** Когда делается работа. */
export const Stage = z.enum(["existing", "demolition", "rough", "finish", "furniture"]);
export type Stage = z.infer<typeof Stage>;

/** К чему относится элемент. */
export const Discipline = z.enum(["arch", "electric", "water", "hvac", "finish", "furniture"]);
export type Discipline = z.infer<typeof Discipline>;

const base = { id: z.string().min(1), level: z.string().default("L1"), stage: Stage.default("rough") };

export const Wall = z.object({
  ...base,
  a: Pt,
  b: Pt,
  thickness: z.number().positive(),
  height: z.number().positive().default(2700),
  material: z.enum(["brick", "concrete", "gkl", "block", "unknown"]).default("unknown"),
  loadBearing: z.enum(["yes", "no", "unknown"]).default("unknown"),
  color: z.string().optional(),
  texture: z.string().optional(),
});
export type Wall = z.infer<typeof Wall>;

export const Opening = z.object({
  ...base,
  wall: z.string(),
  kind: z.enum(["door", "window", "passage"]),
  offset: z.number().min(0),
  width: z.number().positive(),
  height: z.number().positive(),
  sill: z.number().min(0).default(0),
  hinge: z.enum(["start", "end"]).optional(),
  /** Вид полотна: flat, panel, glass, entry, sliding. */
  style: z.string().optional(),
  color: z.string().optional(),
  /** Комната, в которую открывается дверь / с которой снята привязка. */
  room: z.string().optional(),
});
export type Opening = z.infer<typeof Opening>;

export const Room = z.object({
  id: z.string().min(1),
  level: z.string().default("L1"),
  name: z.string(),
  walls: z.array(z.string()).min(3),
  floorType: z.string().optional(),
  floorColor: z.string().optional(),
  floorTexture: z.string().optional(),
  /** Размер плитки пола «ШxВxшов» в мм, например 600x600x3. */
  floorTile: z.string().optional(),
  wallTile: z.string().optional(),
  /** Раскладка: пол center|corner|door; стены по горизонтали center|corner, по вертикали floor|top, смещение рядов 0|0.5. */
  floorTileStart: z.string().optional(),
  wallTileStart: z.string().optional(),
  wallTileV: z.string().optional(),
  wallTileBond: z.string().optional(),
  wallType: z.string().optional(),
  wallColor: z.string().optional(),
  wallTexture: z.string().optional(),
  ceilingType: z.string().optional(),
  ceilingColor: z.string().optional(),
  /** Плинтус: none, flat60, flat80, classic, tall, modern, shadow, cable. */
  baseType: z.string().optional(),
  baseColor: z.string().optional(),
  /** Внутренний контур по чистовым стенам (кэш для отрисовки и площади). */
  outline: z.array(Pt).optional(),
});
export type Room = z.infer<typeof Room>;

export const Item = z.object({
  ...base,
  name: z.string(),
  pos: Pt,
  z: z.number().default(0),
  w: z.number().positive(),
  d: z.number().positive(),
  h: z.number().positive(),
  rot: z.number().default(0),
  /** Точка, на которую смотрит «лицо» предмета (диван — на ТВ); иначе лицо смотрит от ближайшей стены. */
  faceTo: Pt.optional(),
  color: z.string().optional(),
  kind: z.string().optional(),
  /** Вариант модели одного вида: у углового стола «main» — длинная часть с тумбой, «wing» — боковое крыло без тумбы. */
  variant: z.string().optional(),
  texture: z.string().optional(),
});
export type Item = z.infer<typeof Item>;

export const DeviceType = z.enum([
  "socket", "socket2", "switch", "passthrough", "tv", "lan",
  "light_ceiling", "light_wall", "panel", "lowv", "pe_box",
  // сантехника и отопление
  "sink", "kitchen_sink", "toilet", "bath", "shower", "washer", "dishwasher", "radiator", "riser",
]);
export const Device = z.object({
  ...base,
  type: DeviceType,
  host: z.union([
    z.object({ wall: z.string(), offset: z.number().min(0), z: z.number(), room: z.string().optional() }),
    z.object({ pos: Pt3 }),
  ]),
  circuit: z.string().optional(),
  /** Рамка из нескольких постов, например «socket2+lan». */
  frame: z.string().optional(),
  /** Серия механизмов: white, ivory, black, alu, graphite. */
  style: z.string().optional(),
  label: z.string().optional(),
  note: z.string().optional(),
});
export type Device = z.infer<typeof Device>;

export const Circuit = z.object({
  id: z.string().min(1),
  name: z.string(),
  kw: z.number().nonnegative(),
  breakerA: z.number().positive(),
  curve: z.enum(["B", "C", "D"]).default("C"),
  cable: z.string(),
});
export type Circuit = z.infer<typeof Circuit>;

export const Cable = z.object({
  ...base,
  circuit: z.string(),
  cable: z.string(),
  path: z.array(Pt3).min(2),
  laying: z.enum(["ceiling", "wall_drop", "floor", "conduit"]).default("ceiling"),
});
export type Cable = z.infer<typeof Cable>;

export const PipeSystem = z.enum(["cold", "hot", "sewer", "heat_supply", "heat_return"]);
export type PipeSystem = z.infer<typeof PipeSystem>;
export const Pipe = z.object({
  ...base,
  system: PipeSystem,
  /** Внешний диаметр, мм. */
  d: z.number().positive(),
  path: z.array(Pt3).min(2),
  fixture: z.string().optional(),
});
export type Pipe = z.infer<typeof Pipe>;

/** Ручная позиция сметы (сверх рассчитанных из модели). */
export const Extra = z.object({ id: z.string().min(1), name: z.string(), unit: z.string().default("шт."), qty: z.number().nonnegative(), price: z.number().nonnegative(), type: z.enum(["material", "work"]).default("work"), section: z.string().default("Прочее") });
export type Extra = z.infer<typeof Extra>;

export const Texture = z.object({ id: z.string().min(1), name: z.string().optional(), data: z.string() });
export type Texture = z.infer<typeof Texture>;

export const View = z.object({
  id: z.string().min(1),
  name: z.string(),
  mode: z.enum(["2d", "3d"]).default("2d"),
  stages: z.array(Stage),
  disciplines: z.array(Discipline),
});
export type View = z.infer<typeof View>;

export const Level = z.object({ id: z.string(), name: z.string(), floorZ: z.number(), height: z.number() });

export const Project = z.object({
  schemaVersion: z.literal(1),
  /** Выделенная мощность ввода, кВт (однофазный ввод); по умолчанию 15. */
  powerKw: z.number().positive().optional(),
  name: z.string(),
  units: z.literal("mm"),
  levels: z.array(Level),
  walls: z.array(Wall),
  openings: z.array(Opening),
  rooms: z.array(Room),
  items: z.array(Item),
  devices: z.array(Device),
  circuits: z.array(Circuit),
  cables: z.array(Cable),
  pipes: z.array(Pipe).default([]),
  /** Загруженные текстуры (картинки обоев, пола, мебели) как data URL. */
  textures: z.array(Texture).default([]),
  extras: z.array(Extra).default([]),
  views: z.array(View),
});
export type Project = z.infer<typeof Project>;

export const COLLECTIONS = ["walls", "openings", "rooms", "items", "devices", "circuits", "cables", "pipes", "textures", "extras", "views"] as const;
export type Collection = (typeof COLLECTIONS)[number];

export const ELEMENT_SCHEMAS = { walls: Wall, openings: Opening, rooms: Room, items: Item, devices: Device, circuits: Circuit, cables: Cable, pipes: Pipe, textures: Texture, extras: Extra, views: View } as const;
