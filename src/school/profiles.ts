/** 每位學生的行為傾向（由角色設定轉成遊戲規則）。這些都是後台資料，不顯示給玩家。 */

export type BreakAct =
  | 'sport' | 'playground' | 'chat' | 'corridor' | 'read' | 'chess' | 'violin' | 'slime' | 'switch'
  | 'homework' | 'quiet' | 'nap' | 'teacher' | 'care' | 'roughhouse' | 'tease' | 'snack' | 'question' | 'nextClass' | 'toilet' | 'water' | 'chores' | 'tag';

export interface Profile {
  /** 上課時的小動作，數字是每次檢查的機率 */
  cls: {
    leaveSeat?: number;
    shout?: number;
    chat?: { with: string[]; p: number };
    sleep?: number;
    sleepAfternoon?: number;
    sleepSubjects?: Record<string, number>;
    distractedBy?: string;
    fidget?: number;
    spaceOut?: number;
  };
  /** 下課活動的權重 */
  brk: Partial<Record<BreakAct, number>>;
  /** 喜歡一起行動的人 */
  partners?: string[];
  /** 下課總是黏在一起 */
  stick?: string;
  teases?: string[];
  roughhouse?: string[];
  cryFrom?: string[] | 'any';
  hammerOn?: string[];
  elephantOn?: string[];
  late?: boolean;
  glasses?: boolean;
  swears?: boolean;
  teacherFriend?: boolean;
  weak?: boolean;
  /** 上課點到時聽話的機率基準（玩家下指令也會用到） */
  obey: number;
}

export const PROFILES: Record<string, Profile> = {
  '01': { cls: { leaveSeat: 0.08, shout: 0.07 }, brk: { sport: 2, roughhouse: 0.3, chat: 0.4, playground: 0.3, tease: 0.15 }, teases: ['13'], partners: ['16', '17', '04', '07'], obey: 0.35 },
  '02': { cls: { chat: { with: ['03', '17'], p: 0.14 } }, brk: { sport: 2, chat: 0.6, playground: 0.2 }, partners: ['03', '17', '06', '09', '16'], obey: 0.6 },
  '03': { cls: { sleepAfternoon: 0.12 }, brk: { switch: 1, chat: 0.7, playground: 0.3, teacher: 0.12 }, cryFrom: 'any', partners: ['02', '04', '06', '09', '12', '16', '17'], obey: 0.8 },
  '04': { cls: {}, brk: { roughhouse: 0.8, sport: 0.25, chat: 0.6, playground: 0.3 }, roughhouse: ['08'], partners: ['08', '05', '03', '06', '09'], obey: 0.8 },
  '05': { cls: { spaceOut: 0.1 }, brk: { chores: 0.35, roughhouse: 0.6, sport: 0.3, chat: 0.5, playground: 0.4 }, roughhouse: ['08'], partners: ['04', '06', '08', '01'], late: true, obey: 0.55 },
  '06': { cls: {}, brk: { homework: 0.7, sport: 1.6, chat: 0.4 }, cryFrom: ['07'], partners: ['03', '04', '05', '09', '16', '17'], obey: 0.75 },
  '07': { cls: { distractedBy: '01' }, brk: { tease: 0.3, chat: 1.2, read: 0.3 }, teases: ['06'], partners: ['02', '03', '06', '01'], obey: 0.7 },
  '08': { cls: { sleep: 0.08, sleepSubjects: { 國語: 0.2, 數學: 0.2 } }, brk: { roughhouse: 0.6, sport: 0.2, nap: 0.4, chat: 0.3, playground: 0.2 }, roughhouse: ['04', '05'], partners: ['04', '05'], obey: 0.35 },
  '09': { cls: {}, brk: { question: 0.6, chat: 0.7, sport: 0.15, read: 0.3, tease: 0.1 }, teases: ['13'], partners: ['02', '03', '04', '06', '07'], glasses: true, obey: 0.8 },
  '10': { cls: {}, brk: { quiet: 1.5, read: 0.2 }, obey: 0.95 },
  '11': { cls: {}, brk: { read: 1, chess: 1 }, stick: '13', partners: ['13', '14'], obey: 0.98 },
  '12': { cls: {}, brk: { violin: 0.15, chat: 0.9, quiet: 0.3 }, stick: '17', partners: ['17', '06', '03'], obey: 0.85 },
  '13': { cls: {}, brk: { read: 1, chess: 1 }, stick: '11', partners: ['11', '14'], hammerOn: ['01', '09'], obey: 0.98 },
  '14': { cls: { fidget: 0.06 }, brk: { slime: 1, chat: 0.8, care: 0.25 }, partners: ['19', '11', '13', '18', '15', '13', '15'], obey: 0.85 },
  '15': { cls: { spaceOut: 0.18 }, brk: { nextClass: 2.2, snack: 0.5, quiet: 0.3, chat: 0.4 }, partners: ['01', '14', '16', '18', '19'], obey: 0.6 },
  '16': { cls: { shout: 0.05, chat: { with: ['12', '02'], p: 0.05 } }, brk: { sport: 1.8, chat: 0.6, teacher: 0.6, care: 0.2 }, swears: true, teacherFriend: true, partners: ['01', '02', '03', '06', '09', '12', '17'], obey: 0.65 },
  '17': { cls: {}, brk: { chat: 0.6, sport: 1.6 }, stick: '12', elephantOn: ['01'], partners: ['12', '01', '02', '03', '06', '16'], obey: 0.75 },
  '18': { cls: { spaceOut: 0.08 }, brk: { quiet: 1.2 }, weak: true, partners: ['19', '14'], obey: 0.95 },
  '19': { cls: { fidget: 0.1 }, brk: { slime: 0.9, care: 0.6, chat: 0.5 }, partners: ['14', '18', '15'], obey: 0.85 },
  '20': { cls: {}, brk: { quiet: 1.5, read: 0.2 }, obey: 0.95 },
};
