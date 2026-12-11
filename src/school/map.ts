import { Rng } from '../sim/rng';
import type { Pt } from '../sim/path';

/** 地面種類 */
export const enum Ground { Grass = 0, Wood = 1, Corridor = 2, WallTop = 3, WallFace = 4, Window = 5, Dirt = 6 }

export type Area = 'classroom' | 'room' | 'corridor' | 'playground' | 'outside';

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
  seats: Record<string, Seat>;
  rooms: Record<RoomId, Room>;
  /** 辦公室門口（老師進出） */
  office: Pt;
  /** 科任老師在辦公室的位子（依 TEACHERS 順序） */
  officeSeats: Pt[];
  /** 廣播電腦前（11、13 午餐時播廣播） */
  broadcast: Pt[];
  /** 廁所隔間門口 */
  toilets: Pt[];
  /** 朝會排隊的位置（升旗台右邊） */
  assembly: Pt[];
  /** 朝會時校長站的位置 */
  flagFront: Pt;
  /** 視聽教室裡導師站的地方 */
  avSide: Pt;
  /** 自然教室實驗分組（同一張實驗桌） */
  sciGroups: string[][];
  /** 飲水機前 */
  water: Pt;
  /** 垃圾桶旁 */
  trashSpot: Pt;
  /** 體育課老師站的位置 */
  peFront: Pt;
  /** 隔壁班（走廊另一頭，地圖外） */
  nextClass: Pt;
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
  shelf: P('c_shelf', 2, 3, '櫃子', [0, 2, 2, 1]),
  lab: P('c_lab', 2, 3, '實驗桌', [0, 0, 2, 3]),
  lab_h: P('c_lab_h', 3, 2, '實驗桌', [0, 0, 3, 2]),
  long6: P('c_long6', 6, 2, '長桌', [0, 1, 6, 1]),
  table: P('c_table', 2, 3, '長方形桌', [0, 0, 2, 3]),
  long2: P('c_long2', 2, 2, '長桌', [0, 1, 2, 1]),
  counter: P('c_counter', 7, 2, '老師的桌子', [0, 1, 7, 1]),
  sofa: P('c_sofa', 2, 2, '沙發', [0, 1, 2, 1]),
  smalltable: P('c_smalltable', 1, 2, '小桌子', [0, 1, 1, 1]),
  cart: P('c_cart', 1, 3, '平板推車', [0, 2, 1, 1]),
  bookshelf: P('c_bookshelf', 2, 3, '書架', [0, 2, 2, 1]),
  cabinet: P('c_cabinet', 2, 3, '櫃子', [0, 2, 2, 1]),
  plant: P('c_plant', 2, 3, '盆栽', [0, 2, 2, 1]),
  plant_s: P('c_plant_s', 1, 3, '盆栽', [0, 2, 1, 1]),
  bonsai: P('c_bonsai', 1, 2, '盆栽', [0, 1, 1, 1]),
  easel: P('c_easel', 1, 2, '畫架', [0, 1, 1, 1]),
  easel2: P('c_easel2', 1, 2, '畫架', [0, 1, 1, 1]),
  stall: P('c_stall', 2, 3, '廁所隔間', [0, 2, 2, 1]),
  sink: P('c_sink', 2, 2, '洗手台', [0, 1, 2, 1]),
  water: P('c_water', 1, 3, '飲水機', [0, 2, 1, 1]),
  trash: P('c_trash', 1, 2, '垃圾桶', [0, 1, 1, 1]),
  recycle: P('c_recycle', 1, 2, '回收桶', [0, 1, 1, 1]),
  pcdesk: P('c_pcdesk', 2, 2, '廣播電腦', [0, 1, 2, 1]),
  serve: P('c_serve', 3, 3, '配膳桌', [0, 2, 3, 1]),
  podium: P('c_podium', 2, 2, '講台', [0, 1, 2, 1]),
  pcrow: P('c_pcrow', 20, 3, '電腦桌', [0, 1, 20, 2]),
  server: P('c_server', 1, 2, '伺服器矮櫃', [0, 0, 1, 2]),
};

/** 座位：face 0 右、1 上、2 左、3 下；stool 坐圓凳，否則是有椅背的椅子 */
export interface Seat extends Pt { face: 0 | 1 | 2 | 3; stool?: boolean; /** 不畫椅子（被桌子擋住） */ bare?: boolean }

export type RoomId = 'home' | 'sci' | 'eng' | 'art' | 'local' | 'av' | 'pc';
export interface Room {
  id: RoomId;
  name: string;
  /** 地板範圍 */
  x0: number; y0: number; x1: number; y1: number;
  /** 老師上課站的地方 */
  front: Pt;
  /** 固定座位 */
  seats?: Record<string, Seat>;
  /** 隨機亂坐的位子 */
  free?: Seat[];
}

/** 座位表（前排在上，左邊靠窗） */
export const SEAT_CHART: string[][] = [
  ['16', '12', '19', '18', '02'],
  ['09', '20', '08', '17', '03', '05'],
  ['06', '10', '', '07', '01'],
  ['04', '13', '14', '11', '15'],
];

/** 原本校舍往下移的格數（上面加了科任教室） */
export const OY = 23;
const W = 112;
const H = 44 + OY;

const SCI = { x0: 0, y0: 5, x1: 21, y1: 22 };
const ENG = { x0: 25, y0: 0, x1: 46, y1: 19 };
const ART = { x0: 48, y0: 0, x1: 63, y1: 19 };
const LOCAL = { x0: 65, y0: 0, x1: 80, y1: 19 };
const OFFICE = { x0: 49, y0: 23, x1: 66, y1: 37 };
const WC = { x0: 41, y0: 37, x1: 48, y1: 45 };
const AV = { x0: 50, y0: 40, x1: 79, y1: 59 };
const PC = { x0: 83, y0: 23, x1: 110, y1: 48 };

export function buildSchool(): SchoolMap {
  const ground = new Uint8Array(W * H);
  const set = (x: number, y: number, g: Ground) => { if (x >= 0 && y >= 0 && x < W && y < H) ground[y * W + x] = g; };
  const fill = (x0: number, y0: number, x1: number, y1: number, g: Ground) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, g); };
  /** 一間教室：上牆、牆面、地板、左右牆（含窗）、下牆 */
  const room = (r: { x0: number; y0: number; x1: number; y1: number }, floor: Ground, winL: number[], winR: number[]) => {
    fill(r.x0, r.y0, r.x1, r.y0, Ground.WallTop);
    fill(r.x0 + 1, r.y0 + 1, r.x1 - 1, r.y0 + 2, Ground.WallFace);
    fill(r.x0 + 1, r.y0 + 3, r.x1 - 1, r.y1 - 1, floor);
    for (let y = r.y0 + 1; y < r.y1; y++) { set(r.x0, y, Ground.WallTop); set(r.x1, y, Ground.WallTop); }
    fill(r.x0, r.y1, r.x1, r.y1, Ground.WallTop);
    for (const y of winL) set(r.x0, r.y0 + y, Ground.Window);
    for (const y of winR) set(r.x1, r.y0 + y, Ground.Window);
  };

  // 六年丙班：x 0~21、y OY~OY+17
  fill(0, OY, 21, OY, Ground.WallTop);
  fill(1, OY + 1, 20, OY + 2, Ground.WallFace);
  fill(1, OY + 3, 20, OY + 16, Ground.Wood);
  for (let y = OY + 1; y <= OY + 16; y++) { set(0, y, Ground.WallTop); set(21, y, Ground.WallTop); }
  for (const y of [4, 5, 7, 8, 10, 11, 13, 14]) { set(0, OY + y, Ground.Window); set(21, OY + y, Ground.Window); }
  fill(0, OY + 17, 40, OY + 17, Ground.WallTop);
  set(18, OY + 17, Ground.Wood); set(19, OY + 17, Ground.Wood); // 教室門
  // 走廊（東邊盡頭接廁所）
  fill(0, OY + 18, 40, OY + 20, Ground.Corridor);
  set(40, OY + 17, Ground.WallTop); set(40, OY + 21, Ground.WallTop);
  // 廁所
  room(WC, Ground.Corridor, [], [3, 4]);
  for (let y = OY + 18; y <= OY + 20; y++) set(WC.x0, y, Ground.Corridor);
  // 辦公室：門開在上面，接科任教室走廊
  room(OFFICE, Ground.Wood, [5, 6, 9, 10], [5, 6, 9, 10]);
  for (let y = OFFICE.y0; y <= OFFICE.y0 + 2; y++) { set(57, y, Ground.Wood); set(58, y, Ground.Wood); }
  // 視聽教室：從科任教室走廊往下接過去，前面有講台（舞台）
  fill(67, 23, 69, AV.y0 - 1, Ground.Corridor);
  room(AV, Ground.Wood, [5, 6, 9, 10, 13, 14], [5, 6, 9, 10, 13, 14]);
  for (let y = AV.y0; y <= AV.y0 + 2; y++) { set(67, y, Ground.Wood); set(68, y, Ground.Wood); }
  fill(57, AV.y0 + 3, 72, AV.y0 + 4, Ground.Corridor);
  // 電腦教室：門在前面左邊（接科任教室走廊），後面（下方）一整排窗戶
  room(PC, Ground.Corridor, [], []);
  for (let y = PC.y0; y <= PC.y0 + 2; y++) { set(85, y, Ground.Corridor); set(86, y, Ground.Corridor); }
  for (let x = PC.x0 + 3; x < PC.x1 - 2; x += 3) { set(x, PC.y1, Ground.Window); set(x + 1, PC.y1, Ground.Window); }

  // 科任教室
  room(SCI, Ground.Corridor, [4, 5, 9, 10, 13, 14], [9, 10]);
  set(SCI.x1, 11, Ground.Corridor); set(SCI.x1, 12, Ground.Corridor); // 自然教室前門
  set(SCI.x1, 18, Ground.Corridor); set(SCI.x1, 19, Ground.Corridor); // 後門
  room(ENG, Ground.Wood, [5, 6, 9, 10, 13, 14], [5, 6, 9, 10, 13, 14]);
  set(43, ENG.y1, Ground.Wood); set(44, ENG.y1, Ground.Wood);
  room(ART, Ground.Wood, [5, 6, 9, 10, 13, 14], [5, 6, 9, 10, 13, 14]);
  set(61, ART.y1, Ground.Wood); set(62, ART.y1, Ground.Wood);
  room(LOCAL, Ground.Wood, [5, 6, 9, 10, 13, 14], [5, 6, 9, 10, 13, 14]);
  set(78, LOCAL.y1, Ground.Wood); set(79, LOCAL.y1, Ground.Wood);
  // 科任教室走廊：自然教室旁往下接到一樓走廊，往右接到英語、美勞、本土教室
  fill(22, 9, 24, OY + 20, Ground.Corridor);
  fill(22, 20, PC.x1, 22, Ground.Corridor);

  const VW = W + 1;
  const dirt = new Uint8Array(VW * (H + 1));
  const paint = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) dirt[y * VW + x] = 1; };
  paint(24, OY + 22, 28, OY + 44); // 校門到走廊
  paint(28, OY + 29, 31, OY + 31); // 往足球場

  const props: Prop[] = [];
  const add = (key: string, x: number, y: number) => props.push({ id: props.length + 1, key, x, y, def: PROPS[key] });

  // 六年丙班
  add('board', 6, OY + 1); add('board', 8, OY + 1); add('board', 10, OY + 1);
  add('map', 2, OY + 1); add('cork', 13, OY + 1); add('chart', 4, OY + 1);
  for (let i = 0; i < 6; i++) add('locker', 13 + i, OY + 3);
  // 右上角的門通到自然教室
  for (let y = OY - 1; y <= OY + 2; y++) { set(19, y, Ground.Wood); set(20, y, Ground.Wood); }
  add('serve', 15, OY + 7);
  add('teacher_desk', 17, OY + 12);
  add('globe', 20, OY + 9);
  const seats: Record<string, Seat> = {};
  SEAT_CHART.forEach((row, r) => row.forEach((no, c) => {
    const x = 3 + c * 2, y = OY + 4 + r * 3;
    if (!no) return; // 中間的空位不擺桌子
    add('desk', x, y);
    seats[no] = { x: x + 0.5, y: y + 2.55, face: 1 };
  }));

  // ---------- 自然教室（在六年丙班上面） ----------
  const S = (x: number, y: number, face: Seat['face']): Seat => ({ x, y, face, stool: face !== 1 });
  add('chart', 4, 6); add('board', 8, 6); add('board', 10, 6); add('board', 12, 6); add('cork', 15, 6);
  add('teacher_desk', 2, 8);
  add('long6', 8, 9);
  add('lab', 3, 13); add('lab', 9, 13); add('lab', 15, 13);
  add('lab', 3, 17); add('lab', 9, 17); add('lab_h', 15, 17);
  add('shelf', 18, 6);
  const sciSeats: Record<string, Seat> = {
    '17': S(12.5, 11.6, 1),
    '04': S(2.5, 14.1, 0), '05': S(5.5, 14.1, 2), '08': S(5.5, 15.7, 2),
    '15': S(10, 12.4, 3), '11': S(8.5, 14.1, 0), '14': S(11.5, 14.1, 2), '13': S(8.5, 15.7, 0), '19': S(11.5, 15.7, 2),
    '10': S(14.5, 14.1, 0), '18': S(14.5, 15.7, 0), '02': S(17.5, 15.7, 2),
    '06': S(2.5, 18.1, 0), '20': S(5.5, 18.1, 2), '03': S(2.5, 19.7, 0), '07': S(5.5, 19.7, 2), '09': S(4, 20.7, 1),
    '01': S(16.5, 16.6, 3), '12': S(15.5, 19.7, 1), '16': S(17.5, 19.7, 1),
  };

  // ---------- 英語教室 ----------
  add('shelf', 26, 1); add('shelf', 28, 1);
  add('board', 33, 1); add('board', 35, 1);
  add('counter', 38, 5);
  for (const [x, y] of [[29, 8], [35, 8], [41, 8], [29, 13], [35, 13], [41, 13]]) add('table', x, y);
  add('long2', 26, 11);
  add('smalltable', 26, 15); add('cart', 27, 14);
  add('sofa', 26, 17); add('bookshelf', 28, 16);
  const engSeats: Record<string, Seat> = {
    '20': S(39.5, 5.5, 3), '18': S(43.5, 5.5, 3),
    '05': S(28.5, 9.1, 0), '04': S(31.5, 9.1, 2), '17': S(31.5, 10.7, 2),
    '07': S(34.5, 9.1, 0), '09': S(37.5, 9.1, 2), '13': S(34.5, 10.7, 0), '11': S(37.5, 10.7, 2),
    '19': S(40.5, 9.1, 0), '01': S(43.5, 9.1, 2), '14': S(40.5, 10.7, 0), '15': S(43.5, 10.7, 2),
    '12': S(31.5, 14.1, 2), '10': S(34.5, 14.1, 0), '02': S(37.5, 14.1, 2),
    '06': S(40.5, 14.1, 0), '16': S(40.5, 15.7, 0), '03': S(43.5, 15.7, 2),
    '08': S(27, 13.6, 1),
  };

  // ---------- 美勞、本土教室：桌椅配置相同，學生隨機亂坐 ----------
  const freeRoom = (ox: number) => {
    add('teacher_desk', ox + 2, 3);
    add('board', ox + 7, 1); add('board', ox + 9, 1);
    const free: Seat[] = [];
    for (const [x, y] of [[3, 8], [7, 8], [3, 14], [7, 14], [11, 11]]) {
      add('table', ox + x, y);
      free.push(S(ox + x - 0.5, y + 1.1, 0), S(ox + x + 2.5, y + 1.1, 2), S(ox + x - 0.5, y + 2.7, 0), S(ox + x + 2.5, y + 2.7, 2));
    }
    return free;
  };
  const artFree = freeRoom(ART.x0);
  // 美勞教室：左邊窗戶旁、老師位置左右前方很多盆栽
  add('bonsai', ART.x0 + 1, 2); add('bonsai', ART.x0 + 4, 2); add('plant_s', ART.x0 + 5, 1);
  add('plant_s', ART.x0 + 1, 5); add('bonsai', ART.x0 + 1, 11); add('plant_s', ART.x0 + 1, 12); add('bonsai', ART.x0 + 1, 17);
  add('plant', ART.x0 + 12, 1); add('easel', ART.x0 + 13, 5); add('easel2', ART.x0 + 13, 7);
  const localFree = freeRoom(LOCAL.x0);
  add('map', LOCAL.x0 + 12, 1); add('cabinet', LOCAL.x0 + 13, 2);

  // 走廊欄杆，留 24~27 當樓梯口
  add('railing', 0, OY + 21); add('railing', 12, OY + 21); add('railing', 28, OY + 21);

  // 操場
  add('court', 2, OY + 24);
  add('soccer', 31, OY + 23);
  add('slide', 17, OY + 33);
  add('play', 4, OY + 37);
  add('swing', 18, OY + 24); add('swing', 21, OY + 24);
  add('arch', 18, OY + 27);
  add('bench', 14, OY + 36); add('bench', 22, OY + 40); add('bench', 29, OY + 26);
  // 校舍旁
  add('flag', 26, OY + 6);
  add('tower', 33, OY + 1);
  // 電腦教室：三排長桌，每排兩側各 10 台電腦；左邊一排伺服器矮櫃；老師的位子也有電腦
  add('board', 94, PC.y0 + 1); add('board', 96, PC.y0 + 1);
  add('pcdesk', 102, PC.y0 + 4);
  for (let y = PC.y0 + 7; y <= PC.y1 - 4; y += 2) add('server', 84, y);
  const pcFree: Seat[] = [];
  for (const ry of [PC.y0 + 6, PC.y0 + 12, PC.y0 + 18]) {
    add('pcrow', 88, ry);
    for (let i = 0; i < 10; i++) {
      const x = 89 + i * 2;
      pcFree.push({ x, y: ry + 0.1, face: 3, bare: true }, { x, y: ry + 3.7, face: 1 });
    }
  }

  // 視聽教室：講台、投影幕、很多排椅子
  add('board', 61, AV.y0 + 1); add('board', 63, AV.y0 + 1); add('board', 65, AV.y0 + 1);
  add('podium', 64, AV.y0 + 3);
  add('plant_s', 51, AV.y0 + 1); add('plant_s', 78, AV.y0 + 1);
  const avFree: Seat[] = [];
  for (let row = 0; row < 6; row++) for (let c = 0; c < 13; c++) {
    const x = 53.5 + c * 2, y = AV.y0 + 7.6 + row * 1.8;
    avFree.push({ x, y, face: 1 });
  }
  // 廁所、飲水機、垃圾桶
  add('stall', 42, 38); add('stall', 44, 38); add('stall', 46, 38);
  add('sink', 44, 43); add('sink', 46, 43);
  add('water', 16, OY + 16);
  add('trash', 22, OY + 22); add('recycle', 23, OY + 22);
  // 辦公室
  add('cabinet', 50, 24); add('plant', 64, 24); add('sofa', 50, 34); add('bookshelf', 54, 24);
  const officeDesks: [number, number][] = [[52, 27], [55, 27], [58, 27], [61, 27], [64, 28], [52, 32], [55, 32], [58, 32], [61, 32], [50, 28]];
  for (const [x, y] of officeDesks) add('teacher_desk', x, y);
  add('pcdesk', 64, 33);

  const used = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (ground[i] !== Ground.Grass) used[i] = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (dirt[y * VW + x] | dirt[y * VW + x + 1] | dirt[(y + 1) * VW + x] | dirt[(y + 1) * VW + x + 1]) used[y * W + x] = 1;
  }
  for (const p of props) for (let y = p.y; y < p.y + p.def.h; y++) for (let x = p.x; x < p.x + p.def.w; x++) if (x < W && y < H) used[y * W + x] = 1;
  // 門口留空
  for (let y = 23; y < 38; y++) for (let x = 46; x < 68; x++) used[y * W + x] = 1;
  // 朝會排隊的空地不要長樹
  for (let y = OY + 6; y <= OY + 16; y++) for (let x = 29; x <= 32; x++) used[y * W + x] = 1;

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
      const outsideTop = y >= OY && y < OY + 17 && x > 24 && x < 46;
      const garden = x >= 46 && y >= 23;
      const top = y < 5;
      const p = edge <= 0 ? 0.95 : edge <= 1 ? 0.5 : outsideTop ? 0.25 : garden ? 0.16 : top ? 0.5 : 0.03;
      if (!rng.chance(p)) continue;
      const key = rng.pick(['tree0', 'tree1', 'tree2', 'tree3']);
      if (!free(x, y + 1, 2, 2)) continue;
      add(key, x, y);
      for (let xx = x; xx < x + 2; xx++) if (xx >= 0 && xx < W && y + 2 < H && y + 2 >= 0) used[(y + 2) * W + xx] = 1;
    }
  for (let y = OY + 22; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (used[y * W + x] || !rng.chance(0.05)) continue;
    add(rng.pick(['flower_r', 'flower_y', 'flower_w', 'flower_b']), x, y);
    used[y * W + x] = 1;
  }
  for (let y = 23; y < H - 1; y++) for (let x = 23; x < W - 1; x++) {
    if (used[y * W + x] || !rng.chance(y < OY + 17 || x >= 46 ? 0.06 : 0)) continue;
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

  // 走不出去的小角落（例如鐘樓下面那一排）當成不能走，學生被放下去時會移到最近能走出去的地方
  {
    const seen = new Uint8Array(W * H);
    const gx = 26, gy = OY + 43;
    const q = [gy * W + gx];
    seen[q[0]] = 1;
    while (q.length) {
      const i = q.pop()!;
      const x = i % W, y = (i - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (seen[j] || !walk[j]) continue;
        seen[j] = 1; q.push(j);
      }
    }
    for (let i = 0; i < W * H; i++) if (!seen[i]) walk[i] = 0;
  }

  const grassVar = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (rng.chance(0.08)) grassVar[i] = rng.int(1, 8);

  const fl = (r: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: r.x0 + 1, y0: r.y0 + 3, x1: r.x1 - 1, y1: r.y1 - 1 });
  const rooms: Record<RoomId, Room> = {
    home: { id: 'home', name: '六年丙班', x0: 1, y0: OY + 3, x1: 20, y1: OY + 16, front: { x: 9, y: OY + 3.6 } },
    sci: { id: 'sci', name: '自然教室', ...fl(SCI), front: { x: 6.5, y: 9.4 }, seats: sciSeats },
    eng: { id: 'eng', name: '英語教室', ...fl(ENG), front: { x: 41.5, y: 5.2 }, seats: engSeats },
    art: { id: 'art', name: '美勞教室', ...fl(ART), front: { x: ART.x0 + 6, y: 5.2 }, free: artFree },
    local: { id: 'local', name: '本土語教室', ...fl(LOCAL), front: { x: LOCAL.x0 + 6, y: 5.2 }, free: localFree },
    pc: { id: 'pc', name: '電腦教室', ...fl(PC), front: { x: 103, y: PC.y0 + 3.6 }, free: pcFree },
    av: { id: 'av', name: '視聽教室', ...fl(AV), front: { x: 66.8, y: AV.y0 + 4.4 }, free: avFree },
  };

  return {
    w: W, h: H, ground, dirt, walk, grassVar, props, seats, rooms,
    office: { x: 57.5, y: OFFICE.y0 + 3.5 },
    officeSeats: officeDesks.map(([x, y]) => ({ x: x + 0.5, y: y + 3.6 })),
    broadcast: [{ x: 64.5, y: 35.6 }, { x: 65.5, y: 35.6 }],
    toilets: [{ x: 43, y: OY + 18.4 }, { x: 45, y: OY + 18.4 }, { x: 47, y: OY + 18.4 }],
    water: { x: 16.5, y: OY + 19.4 },
    avSide: { x: AV.x0 + 3, y: AV.y0 + 5 },
    assembly: Array.from({ length: 20 }, (_, i) => ({ x: 29.5 + (i % 4), y: OY + 9.6 + Math.floor(i / 4) * 1.5 })),
    flagFront: { x: 31, y: OY + 7.8 },
    sciGroups: [['04', '05', '08'], ['15', '11', '14', '13', '19'], ['10', '18', '02', '17'], ['06', '20', '03', '07', '09'], ['01', '12', '16']],
    trashSpot: { x: 24.5, y: OY + 23.6 },
    peFront: { x: 9, y: OY + 35.6 },
    nextClass: { x: 0.5, y: OY + 19.5 },
    teacherDesk: { x: 17.5, y: OY + 15.6 },
    teacherFront: { x: 9, y: OY + 3.6 },
    lunchTable: { x: 17, y: OY + 10.6 },
    gate: { x: 26, y: OY + 43.5 },
    door: { x: 19, y: OY + 17.5 },
    court: { x0: 3, y0: OY + 25, x1: 15, y1: OY + 34 },
    soccer: { x0: 32, y0: OY + 25, x1: 42, y1: OY + 38 },
    playSpots: [
      { key: 'slide', p: { x: 19.5, y: OY + 38.5 }, label: '溜滑梯' },
      { key: 'swing', p: { x: 19, y: OY + 26.5 }, label: '盪鞦韆' },
      { key: 'swing', p: { x: 22, y: OY + 26.5 }, label: '盪鞦韆' },
      { key: 'arch', p: { x: 19.5, y: OY + 31.5 }, label: '攀爬架' },
      { key: 'play', p: { x: 7.5, y: OY + 41.5 }, label: '遊戲器材' },
      { key: 'bench', p: { x: 15, y: OY + 36.6 }, label: '長椅' },
    ],
  };
}

const inR = (x: number, y: number, r: { x0: number; y0: number; x1: number; y1: number }) => x >= r.x0 && x < r.x1 + 1 && y >= r.y0 && y < r.y1 + 1;

/** 在哪間教室裡（含牆） */
export function roomAt(x: number, y: number): RoomId | 'office' | 'toilet' | undefined {
  if (inR(x, y, OFFICE)) return 'office';
  if (inR(x, y, WC)) return 'toilet';
  if (inR(x, y, AV)) return 'av';
  if (inR(x, y, PC)) return 'pc';
  if (y < OY + 17.5 && y >= OY && x < 21.5) return 'home';
  if (inR(x, y, SCI)) return 'sci';
  if (inR(x, y, ENG)) return 'eng';
  if (inR(x, y, ART)) return 'art';
  if (inR(x, y, LOCAL)) return 'local';
  return undefined;
}

export function areaOf(x: number, y: number): Area {
  const r = roomAt(x, y);
  if (r === 'home') return 'classroom';
  if (r) return 'room';
  if (y < OY + 21.5 && x < 40.5 && y >= OY + 17.5) return 'corridor';
  if ((x >= 22 && x < 25 && y >= 9 && y < OY + 21) || (y >= 20 && y < 23 && x >= 22 && x < 111)) return 'corridor';
  if (y < OY + 17.5) return 'outside';
  return 'playground';
}

export function cornerMask(arr: Uint8Array, w: number, x: number, y: number): number {
  const VW = w + 1;
  return arr[y * VW + x] | (arr[y * VW + x + 1] << 1) | (arr[(y + 1) * VW + x] << 2) | (arr[(y + 1) * VW + x + 1] << 3);
}

export function isWalkable(m: SchoolMap, x: number, y: number) {
  return x >= 0 && y >= 0 && x < m.w && y < m.h && m.walk[y * m.w + x] === 1;
}
