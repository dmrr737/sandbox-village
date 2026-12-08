import { OBJECT_DEFS, ObjectDef } from './objects';

/** 地圖上的一個物件實例 */
export interface MapObject {
  id: number;
  key: string; // OBJECT_DEFS 的鍵
  x: number; // 左上角（格）
  y: number;
  def: ObjectDef;
}

export interface MapData {
  w: number;
  h: number;
  /** 頂點格 (w+1)*(h+1)：1 表示泥土路 */
  dirt: Uint8Array;
  /** 頂點格：1 表示水 */
  water: Uint8Array;
  /** 每格是否可走 */
  walk: Uint8Array;
  objects: MapObject[];
  /** 草地點綴：每格的變化編號（0 = 素色） */
  grassVar: Uint8Array;
}

const W = 64;
const H = 40;

/** 小鎮第一張地圖。路和水用頂點矩形描述（含兩端）。 */
const DIRT_RECTS: [number, number, number, number][] = [
  [0, 18, 64, 21], // 東西向大路
  [30, 0, 33, 40], // 南北向大路
  // 各住宅門口連到大路
  [3, 16, 6, 19], [13, 16, 16, 19], [36, 16, 39, 19], [46, 16, 49, 19], [56, 16, 59, 19],
  // 公園小徑
  [9, 21, 11, 33], [4, 29, 16, 31],
  // 墓園小徑
  [33, 34, 58, 36], [41, 33, 43, 36],
];
const WATER_RECTS: [number, number, number, number][] = [
  [18, 28, 26, 36], [20, 26, 25, 28], [16, 31, 18, 34],
];

const PLACEMENTS: [string, number, number][] = [
  // 北側住宅區
  ['villa_1', 2, 3], ['villa_2', 12, 3], ['villa_3', 35, 3], ['villa_4', 45, 3], ['villa_5', 55, 3],
  ['market', 22, 10], ['lemonade_1', 27, 14],
  ['tree_4', 22, 2], ['tree_1', 26, 6], ['tree_2', 0, 0], ['tree_1', 9, 0],
  ['lamp', 8, 14], ['lamp', 20, 14], ['lamp', 34, 14], ['lamp', 52, 14],
  // 西南公園
  ['fountain', 8, 23], ['bench_2', 4, 25], ['bench_2', 13, 25], ['bench_1', 13, 31], ['picnic_5', 4, 33],
  ['tree_3', 1, 21], ['tree_4', 0, 35], ['tree_2', 13, 35], ['tree_1', 26, 22], ['shrub', 4, 22], ['shrub', 14, 21],
  ['lemonade_2', 23, 22],
  // 東南：咖啡亭、教堂、墓園、祭壇
  ['kiosk_coffee', 34, 23], ['chapel', 45, 23], ['angel', 38, 25],
  ['cross_1', 51, 26], ['cross_3', 54, 25], ['cross_1', 57, 26], ['cross_3', 51, 29], ['cross_1', 54, 30], ['cross_1', 57, 29],
  ['dead_tree', 59, 21], ['altar', 52, 36], ['tree_3', 59, 34], ['tree_2', 36, 36], ['lamp', 44, 33],
];

export function buildMap(seed = 7): MapData {
  const VW = W + 1;
  const dirt = new Uint8Array(VW * (H + 1));
  const water = new Uint8Array(VW * (H + 1));
  const paint = (arr: Uint8Array, r: [number, number, number, number]) => {
    for (let y = r[1]; y <= Math.min(H, r[3]); y++)
      for (let x = r[0]; x <= Math.min(W, r[2]); x++) arr[y * VW + x] = 1;
  };
  DIRT_RECTS.forEach((r) => paint(dirt, r));
  WATER_RECTS.forEach((r) => paint(water, r));

  const walk = new Uint8Array(W * H).fill(1);
  // 水：四角有三個以上是水的格子不能走
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const n = water[y * VW + x] + water[y * VW + x + 1] + water[(y + 1) * VW + x] + water[(y + 1) * VW + x + 1];
      if (n >= 3) walk[y * W + x] = 0;
    }

  const objects: MapObject[] = PLACEMENTS.map(([key, x, y], i) => ({ id: i + 1, key, x, y, def: OBJECT_DEFS[key] }));
  for (const o of objects) {
    const b = o.def.block;
    if (!b) continue;
    for (let y = o.y + b[1]; y < o.y + b[1] + b[3]; y++)
      for (let x = o.x + b[0]; x < o.x + b[0] + b[2]; x++)
        if (x >= 0 && y >= 0 && x < W && y < H) walk[y * W + x] = 0;
  }

  // 草地點綴：用簡單雜湊決定，約 6% 的格子有花草
  const grassVar = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    let h = (i * 2654435761 + seed * 97) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 1274126177) >>> 0;
    if (h % 100 < 6) grassVar[i] = 1 + ((h >>> 8) % 8);
  }
  return { w: W, h: H, dirt, water, walk, objects, grassVar };
}

/** 某格四角的遮罩：1 左上 2 右上 4 左下 8 右下 */
export function cornerMask(arr: Uint8Array, w: number, x: number, y: number): number {
  const VW = w + 1;
  return arr[y * VW + x] | (arr[y * VW + x + 1] << 1) | (arr[(y + 1) * VW + x] << 2) | (arr[(y + 1) * VW + x + 1] << 3);
}

export function isWaterAt(map: MapData, x: number, y: number): boolean {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return false;
  const m = cornerMask(map.water, map.w, tx, ty);
  let n = 0;
  for (let b = 0; b < 4; b++) if (m & (1 << b)) n++;
  return n >= 3;
}

export function isWalkable(map: MapData, tx: number, ty: number): boolean {
  return tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && map.walk[ty * map.w + tx] === 1;
}
