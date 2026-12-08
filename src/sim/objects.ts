/** 地圖物件的定義：圖檔、阻擋範圍、使用位置、提供的功能。座標單位都是格（16px）。 */
export type ObjectKind =
  | 'home' | 'market' | 'eatery' | 'kiosk' | 'tree' | 'bench' | 'picnic' | 'fountain'
  | 'lamp' | 'deco' | 'chapel' | 'grave' | 'altar';

export interface ObjectDef {
  sprite: string;
  kind: ObjectKind;
  w: number;
  h: number;
  /** 阻擋範圍 [x, y, w, h]，相對物件左上角 */
  block?: [number, number, number, number];
  /** 小人使用這個物件時站的位置（格中心），相對物件左上角 */
  entry?: [number, number];
  /** 使用時面向：0 右 1 上 2 左 3 下 */
  face?: number;
  /** 進去後看不到人（房子、商店） */
  indoor?: boolean;
  label: string;
  frames?: number;
}

const villa = (n: number): ObjectDef => ({
  sprite: `villa_${n}`, kind: 'home', w: 9, h: 13, block: [0, 0, 8, 13], entry: [2.5, 13.5], face: 1, indoor: true, label: '住宅',
});

export const OBJECT_DEFS: Record<string, ObjectDef> = {
  villa_1: villa(1), villa_2: villa(2), villa_3: villa(3), villa_4: villa(4), villa_5: villa(5),
  market: { sprite: 'market', kind: 'market', w: 5, h: 8, block: [0, 0, 5, 8], entry: [1.5, 8.5], face: 1, indoor: true, label: '雜貨店' },
  kiosk_coffee: { sprite: 'kiosk_coffee', kind: 'kiosk', w: 6, h: 9, block: [0, 5, 5, 4], entry: [2.5, 9.5], face: 1, label: '咖啡亭' },
  lemonade_1: { sprite: 'lemonade_1', kind: 'eatery', w: 2, h: 3, block: [0, 1, 2, 2], entry: [1, 3.5], face: 1, label: '檸檬水攤' },
  lemonade_2: { sprite: 'lemonade_2', kind: 'eatery', w: 2, h: 3, block: [0, 1, 2, 2], entry: [1, 3.5], face: 1, label: '檸檬水攤' },
  tree_1: { sprite: 'tree_1', kind: 'tree', w: 3, h: 4, block: [1, 3, 1, 1], label: '樹' },
  tree_2: { sprite: 'tree_2', kind: 'tree', w: 3, h: 4, block: [1, 3, 1, 1], label: '樹' },
  tree_3: { sprite: 'tree_3', kind: 'tree', w: 5, h: 4, block: [2, 3, 1, 1], label: '樹' },
  tree_4: { sprite: 'tree_4', kind: 'tree', w: 6, h: 5, block: [2, 4, 2, 1], label: '大樹' },
  dead_tree: { sprite: 'dead_tree', kind: 'tree', w: 4, h: 4, block: [1, 3, 2, 1], label: '枯樹' },
  bench_1: { sprite: 'bench_1', kind: 'bench', w: 2, h: 2, entry: [1, 1.2], face: 3, label: '長椅' },
  bench_2: { sprite: 'bench_2', kind: 'bench', w: 3, h: 2, entry: [1.5, 1.2], face: 3, label: '長椅' },
  picnic_5: { sprite: 'picnic_5', kind: 'picnic', w: 3, h: 2, entry: [1.5, 1.3], face: 3, label: '野餐墊' },
  fountain: { sprite: 'fountain', kind: 'fountain', w: 4, h: 5, block: [0, 2, 4, 3], entry: [2, 5.5], face: 1, label: '噴水池' },
  lamp: { sprite: 'lamp', kind: 'lamp', w: 2, h: 4, block: [0, 3, 1, 1], label: '路燈' },
  shrub: { sprite: 'shrub', kind: 'deco', w: 3, h: 3, block: [0, 1, 3, 2], label: '花圃' },
  angel: { sprite: 'angel', kind: 'deco', w: 5, h: 7, block: [1, 5, 3, 2], entry: [2.5, 7.5], face: 1, label: '天使像' },
  chapel: { sprite: 'chapel', kind: 'chapel', w: 5, h: 9, block: [0, 2, 5, 7], entry: [2.5, 9.5], face: 1, indoor: true, label: '教堂' },
  cross_1: { sprite: 'cross_1', kind: 'grave', w: 2, h: 2, block: [0, 1, 1, 1], label: '墓碑' },
  cross_3: { sprite: 'cross_3', kind: 'grave', w: 2, h: 3, block: [0, 2, 1, 1], label: '墓碑' },
  altar: { sprite: 'altar', kind: 'altar', w: 3, h: 4, block: [0, 2, 3, 2], entry: [1.5, 4.5], face: 1, label: '神秘祭壇', frames: 6 },
};
