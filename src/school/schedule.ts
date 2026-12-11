/** 六年丙班的作息與課表。時間單位：一天中的分鐘數。real 是這段在 1 倍速下的現實秒數。 */

export type SegType = 'arrive' | 'class' | 'break' | 'lunch' | 'nap' | 'leave' | 'after';

export interface Segment {
  type: SegType;
  start: number;
  end: number;
  real: number;
  period?: number; // 第幾節
  subject?: string;
  label: string;
}

export const WEEKDAYS = ['星期一', '星期二', '星期三', '星期四', '星期五'];

/** 課表（星期一到五，每天七節，空字串代表沒課） */
export const TIMETABLE: string[][] = [
  ['資訊', '國語', '國語', '數學', '社會', '社會', '校本'],
  ['英語', '本土', '數學', '國語', '自然', '美勞', '美勞'],
  ['數學', '國語', '自然', '自然', '', '', ''],
  ['國語', '閱讀', '數學', '國際', '校本', '體育', '綜合'],
  ['體育', '數學', '綜合', '社會', '英語', '音樂', '健康'],
];

/** 有成績的科目 */
export const GRADED = ['國語', '數學', '英語', '自然', '社會', '體育'] as const;
export type Subject = (typeof GRADED)[number];

const hm = (h: number, m: number) => h * 60 + m;
const PERIODS: [number, number][] = [
  [hm(8, 30), hm(9, 10)], [hm(9, 20), hm(10, 0)], [hm(10, 20), hm(11, 0)], [hm(11, 10), hm(11, 50)],
  [hm(13, 35), hm(14, 15)], [hm(14, 25), hm(15, 5)], [hm(15, 15), hm(15, 55)],
];

export const CLASS_SEC = 300;
export const BREAK_SEC = 150;
export const LONG_BREAK_SEC = 300; // 第二節下課
export const LUNCH_SEC = 300;
export const NAP_SEC = 150;
/** 07:00 到校、打掃，08:00 早自修，到第一節 */
export const ARRIVE_SEC = 250;
export const LEAVE_SEC = 120;

const cache = new Map<number, Segment[]>();

/** 某個星期幾（0 = 星期一）的一整天時段 */
/** 課後班（放學後 20～60 分鐘）真實秒數 */
export const AFTER_SEC = 240;

export function daySegments(weekday: number): Segment[] {
  const hit = cache.get(weekday);
  if (hit) return hit;
  const subj = TIMETABLE[weekday];
  const segs: Segment[] = [{ type: 'arrive', start: hm(7, 0), end: PERIODS[0][0], real: ARRIVE_SEC, label: '早自習' }];
  const lastPeriod = subj.reduce((last, s, i) => (s ? i : last), 0);
  for (let i = 0; i <= lastPeriod; i++) {
    const [a, b] = PERIODS[i];
    segs.push({ type: 'class', start: a, end: b, real: CLASS_SEC, period: i + 1, subject: subj[i], label: `第${i + 1}節 ${subj[i]}` });
    if (i === lastPeriod) break;
    if (i === 3) {
      segs.push({ type: 'lunch', start: b, end: hm(12, 40), real: LUNCH_SEC, label: '午餐' });
      segs.push({ type: 'nap', start: hm(12, 40), end: PERIODS[4][0], real: NAP_SEC, label: '午休' });
    } else {
      segs.push({ type: 'break', start: b, end: PERIODS[i + 1][0], real: i === 1 ? LONG_BREAK_SEC : BREAK_SEC, label: i === 1 ? '下課（大下課）' : '下課' });
    }
  }
  const end = segs[segs.length - 1].end;
  if (lastPeriod === 3) {
    // 星期三：上完四節，吃完午餐放學
    segs.push({ type: 'lunch', start: end, end: hm(12, 40), real: LUNCH_SEC, label: '午餐' });
    segs.push({ type: 'leave', start: hm(12, 40), end: hm(13, 0), real: LEAVE_SEC, label: '放學' });
    segs.push({ type: 'after', start: hm(13, 0), end: hm(13, 40), real: AFTER_SEC, label: '課後班' });
  } else {
    segs.push({ type: 'leave', start: end, end: end + 20, real: LEAVE_SEC, label: '放學' });
    // 課後班：放學後一小時
    segs.push({ type: 'after', start: end + 20, end: end + 60, real: AFTER_SEC, label: '課後班' });
  }
  cache.set(weekday, segs);
  return segs;
}

export function segmentAt(weekday: number, minute: number): Segment | null {
  for (const s of daySegments(weekday)) if (minute >= s.start && minute < s.end) return s;
  return null;
}

export const DAY_START = hm(7, 0);
/** 早自修開始（之前是打掃時間） */
export const STUDY_START = hm(8, 0);

/** 學期週數：一學期 20 週，第 10 週期中考、第 20 週期末考 */
export const SEMESTER_WEEKS = 20;
export const MIDTERM_WEEK = 10;
export const FINAL_WEEK = 20;

/** 早自習小考：第 2 週起，週一英語、週四國語、週五數學 */
export const MORNING_QUIZ: Record<number, Subject> = { 0: '英語', 3: '國語', 4: '數學' };

/** 段考：星期三第 1~4 節考國數英自，星期四第 1 節考社會 */
export const EXAM_PERIODS: Record<number, Record<number, Subject>> = {
  2: { 1: '國語', 2: '數學', 3: '英語', 4: '自然' },
  3: { 1: '社會' },
};

/** 單元：國數英每 2 週一個單元，自社每 3 週，體育每 4 週 */
export function unitOf(subject: Subject, semWeek: number): number {
  const per = subject === '國語' || subject === '數學' || subject === '英語' ? 2 : subject === '體育' ? 4 : 3;
  return Math.ceil(semWeek / per);
}
