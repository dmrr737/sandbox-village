/** 地圖物件的定義：圖檔、阻擋範圍、使用位置、提供的功能。座標單位都是格（16px）。
 *  圖片以「左下角」對齊物件範圍的左下角，所以 w、h 是向上取整後的格數。 */
export type ObjectKind =
  | 'home' | 'market' | 'eatery' | 'kiosk' | 'tree' | 'bench' | 'picnic' | 'fountain' | 'campfire'
  | 'lamp' | 'deco' | 'flat' | 'chapel' | 'grave' | 'altar' | 'fishing' | 'seat';

export interface ObjectDef {
  sprite: string;
  kind: ObjectKind;
  w: number;
  h: number;
  /** 阻擋範圍 [x, y, w, h]，相對物件左上角 */
  block?: [number, number, number, number];
  /** 強制可走的範圍（例如棧橋） */
  floor?: [number, number, number, number];
  /** 小人使用這個物件時站的位置（格座標），相對物件左上角 */
  entry?: [number, number];
  /** 使用時面向：0 右 1 上 2 左 3 下 */
  face?: number;
  /** 進去後看不到人（房子、商店） */
  indoor?: boolean;
  /** 只有員工進得去（例如咖啡館的吧台） */
  staffIndoor?: boolean;
  /** 夜晚會發光 */
  glow?: [number, number];
  label: string;
  frames?: number;
}

const house = (sprite: string, w: number, door: number, label = '住宅', kind: ObjectKind = 'home'): ObjectDef => ({
  sprite, kind, w, h: 4, block: [0, 1, w, 3], entry: [door, 4.5], face: 1, indoor: true, label,
});
const tree = (sprite: string, w: number, h: number, block: [number, number, number, number], label = '樹'): ObjectDef => ({ sprite, kind: 'tree', w, h, block, label });
const flat = (sprite: string, label: string): ObjectDef => ({ sprite, kind: 'flat', w: 1, h: 1, label });
const deco = (sprite: string, w: number, h: number, block: [number, number, number, number] | undefined, label: string): ObjectDef => ({ sprite, kind: 'deco', w, h, block, label });

export const OBJECT_DEFS: Record<string, ObjectDef> = {
  // 住宅（Serene Village 小木屋）
  house_red: house('sv_house_red', 4, 1.31),
  house_green: house('sv_house_green', 4, 1.31),
  house_blue: house('sv_house_blue', 4, 1.31),
  house_red_small: house('sv_house_red_small', 3, 1.38),
  house_green_small: house('sv_house_green_small', 3, 1.38),
  house_blue_small: house('sv_house_blue_small', 3, 1.38),
  shop: house('sv_house_green_wide', 5, 2.06, '雜貨店', 'market'),

  // 吃東西的地方
  kiosk_mushroom: { sprite: 'kiosk_mushroom', kind: 'kiosk', w: 6, h: 7, block: [0, 4, 5, 3], entry: [2.5, 7.5], face: 1, staffIndoor: true, label: '蘑菇咖啡館' },
  lemonade_1: { sprite: 'lemonade_1', kind: 'eatery', w: 2, h: 3, block: [0, 1, 2, 2], entry: [1, 3.5], face: 1, label: '檸檬水攤' },

  // 公共設施
  garden_fountain: { sprite: 'garden_fountain', kind: 'fountain', w: 2, h: 3, block: [0, 1, 2, 2], entry: [1, 3.5], face: 1, label: '噴泉', frames: 6 },
  campfire: { sprite: 'campfire', kind: 'campfire', w: 1, h: 2, block: [0, 1, 1, 1], entry: [0.5, 2.6], face: 1, label: '營火', frames: 6, glow: [0.5, 1.3] },
  bench_1: { sprite: 'bench_1', kind: 'bench', w: 2, h: 2, entry: [1, 1.2], face: 3, label: '長椅' },
  bench_2: { sprite: 'bench_2', kind: 'bench', w: 3, h: 2, entry: [1.5, 1.2], face: 3, label: '長椅' },
  picnic_5: { sprite: 'picnic_5', kind: 'picnic', w: 3, h: 2, entry: [1.5, 1.3], face: 3, label: '野餐墊' },
  stump: { sprite: 'stump', kind: 'seat', w: 2, h: 1, label: '樹墩' },
  fishing_spot: { sprite: 'fishing_spot', kind: 'fishing', w: 2, h: 4, block: [0, 0, 1, 4], floor: [1, 0, 1, 2], entry: [1.5, 1.4], face: 3, label: '釣魚棧橋' },
  lantern: { sprite: 'lantern', kind: 'lamp', w: 1, h: 1, block: [0, 0, 1, 1], label: '提燈', glow: [0.5, 0.4] },
  chapel: { sprite: 'chapel', kind: 'chapel', w: 5, h: 9, block: [0, 2, 5, 7], entry: [2.5, 9.5], face: 1, indoor: true, label: '教堂' },
  cross_1: { sprite: 'cross_1', kind: 'grave', w: 2, h: 2, block: [0, 1, 1, 1], label: '墓碑' },
  cross_3: { sprite: 'cross_3', kind: 'grave', w: 2, h: 3, block: [0, 2, 1, 1], label: '墓碑' },
  altar: { sprite: 'altar', kind: 'altar', w: 3, h: 4, block: [0, 2, 3, 2], entry: [1.5, 4.5], face: 1, label: '神秘祭壇', frames: 6, glow: [1.5, 1] },
  angel: { sprite: 'angel', kind: 'deco', w: 5, h: 7, block: [1, 5, 3, 2], entry: [2.5, 7.5], face: 1, label: '天使像' },

  // 樹
  sv_tree_0: tree('sv_tree_0', 2, 3, [0, 2, 2, 1]),
  sv_tree_1: tree('sv_tree_1', 2, 3, [0, 2, 2, 1]),
  sv_tree_2: tree('sv_tree_2', 2, 3, [0, 2, 2, 1]),
  sv_tree_3: tree('sv_tree_3', 2, 3, [0, 2, 2, 1]),
  sv_tree_4: tree('sv_tree_4', 2, 2, [0, 1, 2, 1], '小樹'),
  tree_1: tree('tree_1', 3, 4, [1, 3, 1, 1]),
  tree_2: tree('tree_2', 3, 4, [1, 3, 1, 1]),
  tree_3: tree('tree_3', 5, 4, [2, 3, 1, 1]),
  tree_4: tree('tree_4', 6, 5, [2, 4, 2, 1], '大樹'),
  dead_tree: tree('dead_tree', 4, 4, [1, 3, 2, 1], '枯樹'),

  // 小裝飾
  sv_flower_red: flat('sv_flower_red', '紅花'),
  sv_flower_blue: flat('sv_flower_blue', '藍花'),
  sv_flower_yellow: flat('sv_flower_yellow', '黃花'),
  sv_flower_white: flat('sv_flower_white', '白花'),
  sv_flower_sky: flat('sv_flower_sky', '水藍花'),
  sv_mushroom: flat('sv_mushroom', '蘑菇'),
  sv_logs: flat('sv_logs', '柴堆'),
  mushrooms_1: flat('mushrooms_1', '蘑菇'), mushrooms_2: flat('mushrooms_2', '蘑菇'), mushrooms_3: flat('mushrooms_3', '蘑菇'),
  mushrooms_4: flat('mushrooms_4', '蘑菇'), mushrooms_5: flat('mushrooms_5', '蘑菇'), mushrooms_6: flat('mushrooms_6', '蘑菇'),
  sv_bush: deco('sv_bush', 1, 1, [0, 0, 1, 1], '灌木'),
  bush_20: deco('bush_20', 2, 2, [0, 1, 2, 1], '灌木'),
  bush_21: deco('bush_21', 2, 2, [0, 1, 2, 1], '灌木'),
  bush_22: deco('bush_22', 3, 2, [0, 1, 3, 1], '灌木'),
  bush_23: deco('bush_23', 3, 2, [0, 1, 3, 1], '灌木'),
  sv_fence: deco('sv_fence', 2, 1, [0, 0, 2, 1], '柵欄'),
  sv_sign: deco('sv_sign', 1, 1, [0, 0, 1, 1], '告示牌'),
  sv_signpost: deco('sv_signpost', 1, 2, [0, 1, 1, 1], '路標'),
  sv_arrow: deco('sv_arrow', 1, 1, [0, 0, 1, 1], '指示牌'),
  sv_mailbox: deco('sv_mailbox', 1, 1, [0, 0, 1, 1], '信箱'),
  sv_flowerbox_blue: deco('sv_flowerbox_blue', 2, 1, [0, 0, 2, 1], '花箱'),
  sv_flowerbox_yellow: deco('sv_flowerbox_yellow', 2, 1, [0, 0, 2, 1], '花箱'),
  sv_rock_1: deco('sv_rock_1', 2, 2, [0, 1, 2, 1], '石頭'),
  sv_rock_2: deco('sv_rock_2', 2, 2, [0, 1, 2, 1], '石頭'),
  sv_rock_big: deco('sv_rock_big', 2, 2, [0, 1, 2, 1], '大石頭'),
  sv_log: deco('sv_log', 1, 1, [0, 0, 1, 1], '木樁'),
};
