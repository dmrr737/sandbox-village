import { OBJECT_DEFS, ObjectDef } from './objects';
import { Rng } from './rng';

/** 地圖版本：佈局改變時加一，舊存檔讀進來會重新分配住處與位置 */
export const MAP_VERSION = 2;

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

const W = 52;
const H = 36;

type Rect = [number, number, number, number];

/** 一條兩格寬的直路（頂點座標），從 (x, y0) 往下到 y1 */
const vpath = (x: number, y0: number, y1: number): Rect => [x, y0, x + 2, y1];
const hpath = (y: number, x0: number, x1: number): Rect => [x0, y, x1, y + 2];
void vpath;

/** 森林小鎮：中央廣場、北邊一排小木屋和店家、西南池塘營火、東南教堂墓園 */
/** 細的小徑（一格寬，邊緣柔和） */
const tv = (x: number, y0: number, y1: number): Rect => [x, y0, x + 1, y1];
const th = (y: number, x0: number, x1: number): Rect => [x0, y, x1, y + 1];

const DIRT_RECTS: Rect[] = [
  hpath(17, 4, 48), // 東西向主路
  [21, 14, 31, 17], // 噴泉小廣場
  tv(25, 19, 32), // 往南的小徑
  // 北側各戶門口
  tv(6, 13, 18), tv(11, 12, 18), tv(19, 13, 18), tv(33, 13, 18), tv(39, 13, 18), tv(44, 12, 18),
  // 西南：小屋、營火、池塘
  th(26, 8, 26), tv(8, 26, 28), [17, 23, 21, 25],
  // 東南：教堂、墓園、祭壇
  th(31, 25, 45), tv(40, 29, 32), tv(29, 27, 32),
];
const WATER_RECTS: Rect[] = [
  [10, 29, 18, 34], [12, 28, 16, 29], [18, 30, 20, 33],
];

/** 手動擺放的物件：[鍵, x, y] */
const PLACEMENTS: [string, number, number][] = [
  // 北側小木屋與店家（門口在 y=13 左右）
  ['house_red', 5, 9], ['house_green_small', 10, 8], ['shop', 17, 9], ['kiosk_mushroom', 31, 6],
  ['house_blue', 38, 9], ['house_red_small', 43, 8],
  ['sv_mailbox', 8, 13], ['sv_mailbox', 13, 12], ['sv_mailbox', 42, 13], ['sv_mailbox', 46, 12],
  ['sv_flowerbox_blue', 3, 13], ['sv_flowerbox_yellow', 14, 12], ['sv_sign', 16, 13], ['sv_flowerbox_yellow', 36, 13],
  ['sv_fence', 3, 15], ['sv_fence', 8, 15], ['sv_fence', 13, 15], ['sv_fence', 40, 15], ['sv_fence', 46, 15],
  // 中央廣場
  ['garden_fountain', 25, 13], ['bench_2', 21, 14], ['bench_2', 28, 14], ['lemonade_1', 29, 19],
  ['sv_flowerbox_blue', 22, 20], ['sv_signpost', 24, 20],
  ['lantern', 20, 16], ['lantern', 31, 16], ['lantern', 15, 19], ['lantern', 36, 19],
  // 西南：小屋、營火、池塘、釣魚棧橋
  ['house_blue_small', 7, 22], ['sv_mailbox', 10, 25],
  ['campfire', 19, 22], ['stump', 16, 23], ['stump', 21, 23], ['sv_logs', 18, 25],
  ['fishing_spot', 14, 26], ['picnic_5', 12, 20], ['bench_1', 5, 28],
  // 東南：小屋、教堂、墓園、祭壇
  ['house_green', 28, 23], ['sv_mailbox', 32, 26],
  ['chapel', 38, 17 + 4], ['cross_1', 44, 24], ['cross_3', 46, 23], ['cross_1', 44, 27], ['cross_1', 46, 27], ['dead_tree', 43, 20],
  ['altar', 33, 27], ['lantern', 32, 29], ['lantern', 36, 29],
];

export function buildMap(seed = 20261208): MapData {
  const VW = W + 1;
  const dirt = new Uint8Array(VW * (H + 1));
  const water = new Uint8Array(VW * (H + 1));
  const paint = (arr: Uint8Array, r: Rect) => {
    for (let y = r[1]; y <= Math.min(H, r[3]); y++)
      for (let x = r[0]; x <= Math.min(W, r[2]); x++) arr[y * VW + x] = 1;
  };
  DIRT_RECTS.forEach((r) => paint(dirt, r));
  WATER_RECTS.forEach((r) => paint(water, r));

  // 佔用：路、水、物件、門口附近，不能種樹或放花
  const used = new Uint8Array(W * H);
  const mark = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < W && y < H) used[y * W + x] = 1; };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = (a: Uint8Array) => a[y * VW + x] | a[y * VW + x + 1] | a[(y + 1) * VW + x] | a[(y + 1) * VW + x + 1];
      if (v(dirt) || v(water)) mark(x, y);
    }

  const objects: MapObject[] = [];
  const add = (key: string, x: number, y: number) => {
    const def = OBJECT_DEFS[key];
    if (!def) throw new Error('未知物件 ' + key);
    objects.push({ id: objects.length + 1, key, x, y, def });
    // 物件整個範圍都算佔用（含門口前一格）
    for (let yy = y; yy < y + def.h; yy++) for (let xx = x; xx < x + def.w; xx++) mark(xx, yy);
    if (def.entry) for (let dy = 0; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) mark(Math.floor(x + def.entry[0]) + dx, Math.floor(y + def.entry[1]) + dy);
  };
  PLACEMENTS.forEach(([k, x, y]) => add(k, x, y));

  const rng = new Rng(seed);
  const free = (x: number, y: number, w: number, h: number) => {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; // 樹可以超出地圖邊緣
        if (used[yy * W + xx]) return false;
      }
    return true;
  };

  // 森林：邊緣一圈密林，越往裡越稀疏
  const edge = (x: number, y: number) => Math.min(x, y, W - 1 - x, H - 1 - y);
  const trees = ['sv_tree_0', 'sv_tree_1', 'sv_tree_2', 'sv_tree_3', 'sv_tree_0', 'sv_tree_1', 'sv_tree_2', 'sv_tree_3', 'sv_tree_4', 'tree_1', 'tree_2'];
  for (let gy = -2; gy < H; gy += 2)
    for (let gx = -1; gx < W; gx += 2) {
      const x = gx + rng.int(-1, 0), y = gy + rng.int(-1, 0);
      const d = edge(x + 1, y + 2);
      const p = d <= 1 ? 1 : d <= 3 ? 0.75 : d <= 5 ? 0.25 : 0.05;
      if (!rng.chance(p)) continue;
      const key = rng.pick(trees);
      const def = OBJECT_DEFS[key];
      // 樹冠可以重疊，只檢查樹幹和底下一格
      const b = def.block!;
      if (!free(x + b[0], y + b[1], b[2], b[3] + 1)) continue;
      objects.push({ id: objects.length + 1, key, x, y, def });
      for (let yy = y + b[1]; yy < y + b[1] + b[3]; yy++) for (let xx = x + b[0]; xx < x + b[0] + b[2]; xx++) mark(xx, yy);
    }

  // 花、蘑菇、石頭、灌木
  const flowers = ['sv_flower_red', 'sv_flower_blue', 'sv_flower_yellow', 'sv_flower_white', 'sv_flower_sky'];
  const shrooms = ['sv_mushroom', 'mushrooms_1', 'mushrooms_2', 'mushrooms_3', 'mushrooms_4', 'mushrooms_5', 'mushrooms_6'];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (used[y * W + x]) continue;
      const d = edge(x, y);
      const r = rng.next();
      let key: string | null = null;
      if (d <= 6 && r < 0.05) key = rng.pick(shrooms);
      else if (r < 0.11) key = rng.pick(flowers);
      else if (r < 0.118 && d > 3) key = rng.pick(['sv_rock_1', 'sv_rock_2', 'sv_bush', 'bush_20', 'bush_21']);
      if (!key) continue;
      const def = OBJECT_DEFS[key];
      if (!free(x, y, def.w, def.h)) continue;
      objects.push({ id: objects.length + 1, key, x, y, def });
      if (def.block) for (let yy = y + def.block[1]; yy < y + def.block[1] + def.block[3]; yy++) for (let xx = x; xx < x + def.w; xx++) mark(xx, yy);
      else mark(x, y);
    }

  // 可走：水和物件的阻擋範圍不能走
  const walk = new Uint8Array(W * H).fill(1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const n = water[y * VW + x] + water[y * VW + x + 1] + water[(y + 1) * VW + x] + water[(y + 1) * VW + x + 1];
      if (n >= 3) walk[y * W + x] = 0;
    }
  for (const o of objects) {
    const b = o.def.block;
    if (!b) continue;
    for (let y = o.y + b[1]; y < o.y + b[1] + b[3]; y++)
      for (let x = o.x + b[0]; x < o.x + b[0] + b[2]; x++)
        if (x >= 0 && y >= 0 && x < W && y < H) walk[y * W + x] = 0;
  }
  for (const o of objects) {
    const f = o.def.floor;
    if (!f) continue;
    for (let y = o.y + f[1]; y < o.y + f[1] + f[3]; y++)
      for (let x = o.x + f[0]; x < o.x + f[0] + f[2]; x++)
        if (x >= 0 && y >= 0 && x < W && y < H) walk[y * W + x] = 1;
  }

  // 草地點綴：約 10% 的格子有花草
  const grassVar = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (rng.chance(0.1)) grassVar[i] = rng.int(1, 8);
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
