import { Rng } from '../sim/rng';
import type { Pt } from '../sim/path';

/** 地面種類 */
export const enum Ground { Grass = 0, Wood = 1, Corridor = 2, WallTop = 3, WallFace = 4, Window = 5, Dirt = 6 }

export type Area = 'classroom' | 'corridor' | 'playground' | 'outside';

export interface PropDef {
  sprite: string;
  w: number; // 格（向上取整）
  h: number;
  block?: [number, number, number, number];
  /** 平放在地上（球場、黑板）：畫在人物下面 */
  flat?: boolean;
  label: string;
}

export interface Prop { id: number; key: string; x: number; y: number; def: PropDef }

export interface SchoolMap {
  w: number;
  h: number;
  ground: Uint8Array;
  /** 頂點格：泥土路 */
  dirt: Uint8Array;
  walk: Uint8Array;
  grassVar: Uint8Array;
  props: Prop[];
  /** 座號 → 座位（小人站的位置） */
  seats: Record<string, Pt>;
  teacherDesk: Pt;
  teacherFront: Pt;
  lunchTable: Pt;
  gate: Pt;
  door: Pt;
  court: { x0: number; y0: number; x1: number; y1: number };
  soccer: { x0: number; y0: number; x1: number; y1: number };
  playSpots: { key: string; p: Pt; label: string }[];
}

const P = (sprite: string, w: number, h: number, label: string, block?: [number, number, number, number], flat?: boolean): PropDef => ({ sprite, w, h, label, block, flat });

export const PROPS: Record<string, PropDef> = {
  desk: P('c_desk', 1, 2, '課桌', [0, 0, 1, 2]),
  teacher_desk: P('c_teacher_desk', 2, 3, '導師座位', [0, 1, 2, 2]),
  locker: P('c_locker', 1, 2, '置物櫃', [0, 0, 1, 2]),
  board: P('c_board', 2, 2, '電子黑板', undefined, true),
  lunch: P('c_lunch', 2, 2, '午餐桌', [0, 1, 2, 1]),
  map: P('c_map', 2, 2, '世界地圖', undefined, true),
  cork: P('c_cork', 2, 1, '布告欄', undefined, true),
  chart: P('c_chart', 2, 2, '元素表', undefined, true),
  globe: P('c_globe', 1, 2, '地球儀', [0, 1, 1, 1]),
  court: P('s_court', 14, 11, '籃球場', undefined, true),
  soccer: P('s_soccer', 12, 17, '足球場', undefined, true),
  slide: P('s_slide', 5, 5, '溜滑梯', [0, 2, 5, 3]),
  play: P('s_play', 7, 4, '遊戲器材', [0, 1, 7, 3]),
  swing: P('s_swing', 2, 2, '盪鞦韆', [0, 1, 2, 1]),
  arch: P('s_arch', 3, 4, '攀爬架', [0, 2, 3, 2]),
  flag: P('s_flag', 3, 9, '升旗台', [0, 7, 3, 2]),
  bench: P('s_bench', 2, 1, '長椅', undefined, true),
  tower: P('s_tower', 8, 15, '鐘樓', [0, 5, 8, 10]),
  railing: P('s_railing', 12, 1, '欄杆', [0, 0, 12, 1]),
  tree0: P('sv_tree_0', 2, 3, '樹', [0, 2, 2, 1]),
  tree1: P('sv_tree_1', 2, 3, '樹', [0, 2, 2, 1]),
  tree2: P('sv_tree_2', 2, 3, '樹', [0, 2, 2, 1]),
  tree3: P('sv_tree_3', 2, 3, '樹', [0, 2, 2, 1]),
  flower_r: P('sv_flower_red', 1, 1, '花', undefined, true),
  flower_y: P('sv_flower_yellow', 1, 1, '花', undefined, true),
  flower_w: P('sv_flower_white', 1, 1, '花', undefined, true),
  flower_b: P('sv_flower_blue', 1, 1, '花', undefined, true),
  bush: P('sv_bush', 1, 1, '灌木', [0, 0, 1, 1]),
};

/** 座位表（前排在上，左邊靠窗） */
export const SEAT_CHART: string[][] = [
  ['16', '12', '19', '18', '02'],
  ['09', '20', '08', '17', '03', '05'],
  ['06', '10', '', '07', '01'],
  ['04', '13', '14', '11', '15'],
];

const W = 46;
const H = 44;

export function buildSchool(): SchoolMap {
  const ground = new Uint8Array(W * H);
  const set = (x: number, y: number, g: Ground) => { if (x >= 0 && y >= 0 && x < W && y < H) ground[y * W + x] = g; };
  const fill = (x0: number, y0: number, x1: number, y1: number, g: Ground) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, g); };

  // 教室：x 0~21、y 0~17
  fill(0, 0, 21, 0, Ground.WallTop);
  fill(1, 1, 20, 2, Ground.WallFace);
  fill(1, 3, 20, 16, Ground.Wood);
  for (let y = 1; y <= 16; y++) { set(0, y, Ground.WallTop); set(21, y, Ground.WallTop); }
  for (const y of [4, 5, 7, 8, 10, 11, 13, 14]) { set(0, y, Ground.Window); set(21, y, Ground.Window); }
  fill(0, 17, 40, 17, Ground.WallTop);
  set(18, 17, Ground.Wood); set(19, 17, Ground.Wood); // 教室門
  // 走廊：y 18~20
  fill(0, 18, 39, 20, Ground.Corridor);
  set(40, 17, Ground.WallTop); for (let y = 18; y <= 21; y++) set(40, y, Ground.WallTop);

  const VW = W + 1;
  const dirt = new Uint8Array(VW * (H + 1));
  const paint = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) dirt[y * VW + x] = 1; };
  paint(24, 22, 28, 44); // 校門到走廊
  paint(28, 29, 31, 31); // 往足球場

  const props: Prop[] = [];
  const add = (key: string, x: number, y: number) => props.push({ id: props.length + 1, key, x, y, def: PROPS[key] });

  // 教室佈置
  add('board', 6, 1); add('board', 8, 1); add('board', 10, 1);
  add('map', 2, 1); add('cork', 13, 1); add('chart', 4, 1);
  for (let i = 0; i < 6; i++) add('locker', 15 + i, 3);
  add('lunch', 16, 8);
  add('teacher_desk', 17, 12);
  add('globe', 20, 9);
  const seats: Record<string, Pt> = {};
  SEAT_CHART.forEach((row, r) => row.forEach((no, c) => {
    const x = 3 + c * 2, y = 4 + r * 3;
    if (!no) return; // 中間的空位不擺桌子
    add('desk', x, y);
    seats[no] = { x: x + 0.5, y: y + 2.55 };
  }));

  // 走廊欄杆，留 24~27 當樓梯口
  add('railing', 0, 21); add('railing', 12, 21); add('railing', 28, 21);

  // 操場
  add('court', 2, 24);
  add('soccer', 31, 23);
  add('slide', 17, 33);
  add('play', 4, 37);
  add('swing', 18, 24); add('swing', 21, 24);
  add('arch', 18, 27);
  add('bench', 14, 36); add('bench', 22, 40); add('bench', 29, 26);
  // 校舍旁
  add('flag', 25, 6);
  add('tower', 33, 1);

  const used = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (ground[i] !== Ground.Grass) used[i] = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (dirt[y * VW + x] | dirt[y * VW + x + 1] | dirt[(y + 1) * VW + x] | dirt[(y + 1) * VW + x + 1]) used[y * W + x] = 1;
  }
  for (const p of props) for (let y = p.y; y < p.y + p.def.h; y++) for (let x = p.x; x < p.x + p.def.w; x++) if (x < W && y < H) used[y * W + x] = 1;

  // 樹和花：沿著操場與校舍外圍
  const rng = new Rng(6060);
  const free = (x: number, y: number, w: number, h: number) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (xx >= 0 && yy >= 0 && xx < W && yy < H && used[yy * W + xx]) return false;
    return true;
  };
  for (let gy = -2; gy < H; gy += 2)
    for (let gx = -1; gx < W; gx += 2) {
      const x = gx + rng.int(-1, 0), y = gy + rng.int(-1, 0);
      const edge = Math.min(x + 1, W - 2 - x, H - 2 - y);
      const outsideTop = y < 17 && x > 22;
      const p = edge <= 0 ? 0.95 : edge <= 1 ? 0.5 : outsideTop ? 0.25 : 0.03;
      if (!rng.chance(p)) continue;
      const key = rng.pick(['tree0', 'tree1', 'tree2', 'tree3']);
      if (!free(x, y + 1, 2, 2)) continue;
      add(key, x, y);
      for (let xx = x; xx < x + 2; xx++) if (xx >= 0 && xx < W && y + 2 < H && y + 2 >= 0) used[(y + 2) * W + xx] = 1;
    }
  for (let y = 22; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (used[y * W + x] || !rng.chance(0.05)) continue;
    add(rng.pick(['flower_r', 'flower_y', 'flower_w', 'flower_b']), x, y);
    used[y * W + x] = 1;
  }
  for (let y = 1; y < 17; y++) for (let x = 23; x < W - 1; x++) {
    if (used[y * W + x] || !rng.chance(0.06)) continue;
    add(rng.pick(['flower_r', 'flower_y', 'flower_w', 'bush']), x, y);
    used[y * W + x] = 1;
  }

  // 可走格
  const walk = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) walk[i] = ground[i] === Ground.WallTop || ground[i] === Ground.WallFace || ground[i] === Ground.Window ? 0 : 1;
  for (const p of props) {
    const b = p.def.block;
    if (!b) continue;
    for (let y = p.y + b[1]; y < p.y + b[1] + b[3]; y++) for (let x = p.x + b[0]; x < p.x + b[0] + b[2]; x++) if (x >= 0 && y >= 0 && x < W && y < H) walk[y * W + x] = 0;
  }

  const grassVar = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (rng.chance(0.08)) grassVar[i] = rng.int(1, 8);

  return {
    w: W, h: H, ground, dirt, walk, grassVar, props, seats,
    teacherDesk: { x: 17.5, y: 15.6 },
    teacherFront: { x: 9, y: 3.6 },
    lunchTable: { x: 17, y: 10.6 },
    gate: { x: 26, y: 43.5 },
    door: { x: 19, y: 17.5 },
    court: { x0: 3, y0: 25, x1: 15, y1: 34 },
    soccer: { x0: 32, y0: 25, x1: 42, y1: 38 },
    playSpots: [
      { key: 'slide', p: { x: 19.5, y: 38.5 }, label: '溜滑梯' },
      { key: 'swing', p: { x: 19, y: 26.5 }, label: '盪鞦韆' },
      { key: 'swing', p: { x: 22, y: 26.5 }, label: '盪鞦韆' },
      { key: 'arch', p: { x: 19.5, y: 31.5 }, label: '攀爬架' },
      { key: 'play', p: { x: 7.5, y: 41.5 }, label: '遊戲器材' },
      { key: 'bench', p: { x: 15, y: 36.6 }, label: '長椅' },
    ],
  };
}

export function areaOf(x: number, y: number): Area {
  if (y < 17.5 && x < 21.5) return 'classroom';
  if (y < 21.5 && x < 40.5 && y >= 17.5) return 'corridor';
  if (y < 17.5) return 'outside';
  return 'playground';
}

export function cornerMask(arr: Uint8Array, w: number, x: number, y: number): number {
  const VW = w + 1;
  return arr[y * VW + x] | (arr[y * VW + x + 1] << 1) | (arr[(y + 1) * VW + x] << 2) | (arr[(y + 1) * VW + x + 1] << 3);
}

export function isWalkable(m: SchoolMap, x: number, y: number) {
  return x >= 0 && y >= 0 && x < m.w && y < m.h && m.walk[y * m.w + x] === 1;
}
