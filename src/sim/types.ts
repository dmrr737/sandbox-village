import type { Pt } from './path';

export type Dir = 0 | 1 | 2 | 3; // 右 上 左 下
export type Anim = 'idle' | 'walk' | 'sleep' | 'sit' | 'phone' | 'pickup' | 'held' | 'fly' | 'down';

export interface Appearance {
  body: string;
  eyes: string;
  outfit: string;
  hair: string;
  acc?: string;
}

export interface Stats {
  str: number;
  int: number;
  agi: number;
  luk: number;
  magic: number; // 魔法天分 0~100
}

export interface Personality {
  extro: number;
  kind: number;
  diligent: number;
  brave: number;
  curious: number;
}

export type ActionKind =
  | 'eat' | 'sleep' | 'chat' | 'wander' | 'rest' | 'fun' | 'work' | 'gift' | 'quarrel'
  | 'heal' | 'sparkle' | 'altar' | 'idle' | 'respond' | 'recover';

export interface Task {
  kind: ActionKind;
  /** 目標物件 id */
  objId?: number;
  /** 目標小人 id */
  npcId?: number;
  /** 目的地（格座標） */
  dest?: Pt;
  path?: Pt[];
  phase: 'go' | 'wait' | 'do';
  /** 開始做的時間與預計結束時間（遊戲分鐘） */
  start?: number;
  until?: number;
  /** 下一次說話的時間 */
  nextLine?: number;
  label: string;
  /** 給聊天、吵架的主導者用 */
  leader?: boolean;
  /** 放棄的時間（避免卡住） */
  giveUpAt: number;
}

export interface Flight {
  vx: number; // 格/秒
  vy: number;
  z: number; // 高度（格）
  vz: number;
  thrownAt: number;
}

export interface Npc {
  id: number;
  name: string;
  oldName?: string;
  /** 改名後還沒被誰叫過新名字的人 */
  renamedFor?: number[];
  age: number; // 歲
  look: Appearance;
  stats: Stats;
  pers: Personality;
  traits: string[];
  job: string;
  homeId: number;
  money: number;

  hp: number;
  mp: number;
  stamina: number;
  satiety: number;
  social: number;
  fun: number;
  /** 短期心情加減：值、到期時間、原因 */
  moodMods: { v: number; until: number; why: string }[];

  x: number;
  y: number;
  dir: Dir;
  anim: Anim;
  /** 在室內（物件 id），看不到 */
  indoors?: number;
  state: 'normal' | 'held' | 'flying' | 'down';
  flight?: Flight;
  downUntil?: number;
  wet?: number; // 濕到什麼時候
  task?: Task;
  appraised: boolean;
  bubble?: { text: string; until: number };
  workedToday: number;
  lastDay: number;
  /** 最近一次被丟的時間，用來決定好不好玩 */
  lastThrown?: number;
}

export interface Relation {
  v: number; // -100 ~ 100
  met: number; // 認識的時間
  roommate?: boolean;
}

export interface LogEntry {
  t: number;
  type: string;
  actors: number[];
  text: string;
}

export interface Effect {
  type: 'sparkle' | 'heal' | 'splash' | 'hit' | 'heart' | 'anger';
  x: number;
  y: number;
  t: number;
}
