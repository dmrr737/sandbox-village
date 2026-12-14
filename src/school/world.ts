import { Rng, clamp } from '../sim/rng';
import { findPath, nearestWalkable, Pt } from '../sim/path';
import { buildSchool, SchoolMap, areaOf, isWalkable, roomAt, RoomId, Seat } from './map';
import {
  segmentAt, Segment, WEEKDAYS, DAY_START, Subject, GRADED, SEMESTER_WEEKS, MIDTERM_WEEK, FINAL_WEEK,
  MORNING_QUIZ, EXAM_PERIODS, unitOf, STUDY_START,
  daySegments,
} from './schedule';
import { PROFILES, BreakAct, Profile } from './profiles';
import { line } from './lines';
import { TOPICS, TERSE, Topic, CLASS_QA, STAFF_TALK } from './talk';
import { TEACHERS, SPECIALIST_SUBJECTS, teacherFor, teacherById, TeacherProfile } from './teachers';
import studentsData from './data/students.json';
import { addRel, addRel2, stat, scene, note, newGossip, tryGossip, writeDiaries, Gossip } from './social';
import { makeReport, Report } from './report';
import { Item, itemDecide, itemArrived, itemTick, itemsInClass } from './items';
import { signLog, signLogMeet, deliverLog, deliverLogArrived, sciLunch, sciNap, sciChatTick, startTag, tagTick, hideArrived, TagGame } from './routines';
import { AFTER_KIDS, maybeAfterTeacherComes, afterLeave, afterStart, afterArrived, afterTick, hwChecked, afterDecide, mondayAssembly, lineUp, tuesdayMeeting, patrolCheck, tuesdayDecide, teacherSneak, teacherBack, pickMenu, dishComment } from './routines';
import { Growth, gv, growthOf, onObey, onCoached, onGrade, growthNight, issueOf } from './growth';
import { Meta, newMeta, onLogMeta, award, makeQuiz, dayStart, birthdayParty, Quiz, StickerDef } from './play';
import { SpecialKind, Critter, planDay, specialBefore, specialAfter, updateCritters, groupExperiment, planLecture, startLecture, endLecture } from './events';

export const SAVE_VERSION = 2;
const STEP = 1 / 30; // 模擬步長（現實秒）
const NIGHT_SEC = 3.5; // 夜晚過場（現實秒，不受快轉影響）

export interface StudentData {
  no: string; sex: 'M' | 'F'; height: string; build: string;
  str: number; int: number; agi: number; luk: number; desc: string;
  strong: string[]; mid: string[]; weak: string[];
  conflict: number; targets: Record<string, { v: number; when?: string }>; calm: number; homework: number;
  friends: Record<string, { v: number; when?: string }>; dislikes: Record<string, { v: number; when?: string }>;
}
export const STUDENTS = studentsData as unknown as StudentData[];

export type Dir = 0 | 1 | 2 | 3;
export type Anim = 'idle' | 'walk' | 'sit' | 'sleep' | 'phone' | 'pickup' | 'held' | 'fly' | 'down' | 'desk' | 'deskSleep';

export interface Look { body: string; eyes: string; outfit: string; hair: string; acc?: string }

export interface GradeEntry { sem: number; week: number; unit: number; kind: 'quiz' | 'eval' | 'midterm' | 'final'; score: number; day: number }

export interface Task {
  kind: string;
  label: string;
  dest?: Pt;
  path?: Pt[];
  phase: 'go' | 'do' | 'wait';
  until: number; // 世界時鐘（秒）
  target?: string;
  next?: number;
  evt?: number;
  lap?: number;
  route?: Pt[];
  fn?: () => void;
  /** 上課中離開，做完要回座位 */
  back?: boolean;
  face?: Dir;
  doAnim?: Anim;
}

export interface Agent {
  id: string; // 座號或 'T'
  x: number; y: number; dir: Dir; anim: Anim;
  present: boolean;
  task?: Task;
  bubble?: { text: string; until: number };
  state: 'normal' | 'held' | 'flying' | 'down';
  flight?: { vx: number; vy: number; z: number; vz: number };
  downUntil?: number;
  look: Look;
}

export interface Kid extends Agent {
  no: string;
  name: string | null;
  sex: 'M' | 'F';
  height: string;
  build: string;
  stamina: number;
  focus: number;
  mood: number;
  satiety: number;
  anger: number;
  cryUntil?: number;
  cmd?: { kind: string; until: number };
  grades: Record<string, GradeEntry[]>;
  hw: boolean[];
  hwReady: boolean;
  prep: Record<string, { sum: number; n: number }>;
  studied: Record<string, number>;
  together: Record<string, number>;
  arriveAt?: number;
  tookQuiz?: boolean;
  nextCheck: number;
  scolded: number;
  /** 跑出地圖（去隔壁班、去辦公室），下個時段開始時回來 */
  away?: Pt;
  /** 在廁所隔間裡，時間到才出來 */
  hiddenUntil?: number;
  /** 下課玩太久，這節課遲到 */
  lateClass?: boolean;
  lateReason?: string;
  /** 好感度變化（會隨事件改變） */
  rel?: Record<string, number>;
  /** 本週統計 */
  wk?: Record<string, number>;
  /** 今天發生的事（寫日記用） */
  today?: { t: string; w: number }[];
  diary?: { day: number; text: string }[];
  /** 成長（玩家陪伴造成的慢慢改變） */
  grow?: Growth;
}

export interface LogEntry { t: number; day: number; type: string; actors: string[]; text: string }
export interface Effect { type: string; x: number; y: number; at: number; big?: boolean }

/** 第二節下課在教室玩 Switch 的人 */
export const SWITCH_GROUP = ['01', '03', '04', '06', '09'];

export const HAIR_M = [1, 2, 3, 5, 8, 10, 12, 13, 16, 17, 20, 22, 23, 24, 25, 26];
export const HAIR_F = [4, 6, 7, 9, 11, 14, 15, 18, 19, 21];

const pad = (n: number) => String(n).padStart(2, '0');
/** target 存的不是人（道具、遊戲編號） */
const NON_AGENT_TARGET = new Set(['goHome', 'getItem', 'tag', 'toyPlay', 'ballPlay']);
const indoorOnlyNow = (seg?: { type: string } | null) => seg?.type === 'arrive' || seg?.type === 'lunch' || seg?.type === 'nap';
/** 早自修參加田徑隊 */
const TRACK = ['01', '09'];
/** 午休練手球 */
const HANDBALL = ['16', '01', '02', '17', '06'];
/** 下課打球常常上課遲到 */
const BALL_LATE = ['01', '02', '06', '17'];
/** 剛上課常問能不能去廁所、裝水 */
const ASK_OUT = ['01', '02', '04', '06', '08', '15'];

export class School {
  map: SchoolMap;
  rng: Rng;
  /** 第幾個上學日（0 起算，一週五天） */
  day = 0;
  /** 本週名場面候選 */
  scenes: { text: string; score: number; actors: string[]; day: number }[] = [];
  gossip: Gossip[] = [];
  gossipSeq = 0;
  reports: Report[] = [];
  items: Item[] = [];
  itemSeq = 0;
  // ---------- 特別日子、天氣、小事件 ----------
  plan?: { sem: number; sportsWeek: number; tripWeek: number; tripDay: number };
  special?: SpecialKind;
  weather?: 'rain';
  tripOut = false;
  tripPlace?: string;
  blackoutUntil = 0;
  critters: Critter[] = [];
  critSeq = 0;
  sports: { raceWinners?: string[]; tug?: boolean; relayRank?: number; hb?: [number, number] } = {};
  dayEvent?: { kind: 'roach' | 'blackout' | 'drill' | 'dog'; period: number; done: boolean };
  /** 特別活動時，沒事做的學生要做什麼；回傳 false 就像下課一樣自由活動 */
  idleTask?: (k: Kid) => boolean;
  freeIndoor = false;
  programLabel?: string;
  drill = false;
  expDone = false;
  // ---------- 課後班、朝會、開會、偷溜、午餐 ----------
  afterSeats: Record<string, Seat> = {};
  afterExcused = new Set<string>();
  afterLate = new Set<string>();
  afterStartAt = 0;
  assemblyUntil = 0;
  assemblyOn = false;
  meetingOn = false;
  patrolId?: string;
  patrolCd?: number;
  teacherOut = false;
  menu?: string[];
  /** 玩家的貼紙、星星 */
  meta: Meta = newMeta(1);
  quiz?: Quiz;
  birthday?: string;
  onSticker?: (s: StickerDef) => void;
  sciLunch = new Set<string>();
  tagGames: TagGame[] = [];
  tagSeq = 0;
  inLessonRoomOf(a: Pt, room: RoomId) { return roomAt(a.x, a.y) === room; }
  get daySegs() { return daySegments(this.weekday); }
  /** 每兩週一堂視聽教室講座 */
  lecturePlan?: { day: number; period: number; topic: string };
  lecture?: { period: number; topic: string };
  get indoorNow() { return indoorOnlyNow(this.seg) || this.weather === 'rain' || this.freeIndoor; }
  onReport?: (r: Report) => void;
  /** 今天的分鐘數 */
  minute = DAY_START;
  /** 世界時鐘：模擬過的現實秒數 */
  clock = 0;
  kids: Kid[] = [];
  teacher!: Agent;
  /** 科任老師，id 是「T:科目」 */
  staff: Agent[] = [];
  log: LogEntry[] = [];
  effects: Effect[] = [];
  night?: { left: number; label: string; weekend: boolean };
  test?: { subject: Subject; kind: GradeEntry['kind']; endsAt: number };
  seg: Segment | null = null;
  later: { at: number; fn: () => void }[] = [];
  acc = 0;
  trackUntil = 0;
  /** 早自修開始的時間（之前是打掃時間） */
  studyAt = 0;
  /** 今天午休去練手球的人、選擇睡覺的人 */
  napTeam = new Set<string>();
  napSleep = new Set<string>();
  /** 這堂課的特別狀態（用平板、吹直笛） */
  classMode?: { kind: 'tablet' | 'recorder'; until: number };
  classStyle?: 'fun' | 'serious';
  rowdyLogged = false;
  /** 特殊事件冷卻（世界時鐘秒） */
  cooldown: Record<string, number> = {};
  onLog?: (e: LogEntry) => void;
  onNight?: () => void;

  constructor(seed = 1) {
    this.rng = new Rng(seed);
    this.meta = newMeta(seed * 7919 + 13);
    this.map = buildSchool();
  }

  // ---------- 建立 ----------
  populate(parts: Record<string, string[]>) {
    const r = this.rng;
    const pickPart = (list: string[], pre: string) => list.filter((f) => f.includes(pre));
    for (const s of STUDENTS) {
      const hairNo = pad(r.pick(s.sex === 'M' ? HAIR_M : HAIR_F));
      const hairs = pickPart(parts.hair, `Hairstyle_${hairNo}_`).filter((f) => !/_0[5-7]\.png$/.test(f));
      const outfits = parts.outfit.filter((f) => !/Outfit_(0[6-9]|1\d|2\d|3\d)_/.test(f) || r.chance(0.5));
      const look: Look = {
        body: r.pick(parts.body.filter((f) => !/Body_0[7-9]/.test(f))),
        eyes: r.pick(parts.eyes),
        outfit: r.pick(outfits),
        hair: r.pick(hairs.length ? hairs : parts.hair),
      };
      if (PROFILES[s.no]?.glasses) look.acc = parts.acc.find((f) => f.includes('Glasses')) ;
      const k: Kid = {
        id: s.no, no: s.no, name: null, sex: s.sex, height: s.height, build: s.build, look,
        x: this.map.gate.x, y: this.map.gate.y, dir: 1, anim: 'idle', present: false, state: 'normal',
        stamina: 100, focus: 0.6, mood: 70, satiety: 80, anger: 0,
        grades: Object.fromEntries(GRADED.map((g) => [g, []])), hw: [], hwReady: r.chance(s.homework),
        prep: {}, studied: {}, together: {}, nextCheck: 0, scolded: 0,
      };
      this.kids.push(k);
    }
    this.teacher = {
      id: 'T', x: this.map.teacherDesk.x, y: this.map.teacherDesk.y, dir: 3, anim: 'idle', present: true, state: 'normal',
      look: { body: parts.body.find((f) => f.includes('Body_04')) ?? parts.body[0], eyes: parts.eyes[0], outfit: parts.outfit.find((f) => f.includes('Outfit_10_')) ?? parts.outfit[0], hair: parts.hair.find((f) => f.includes('Hairstyle_13_02')) ?? parts.hair[0] },
    };
    this.parts = parts;
    this.staff = TEACHERS.map((tp) => ({ id: tp.id, x: this.map.office.x, y: this.map.office.y, dir: 2 as Dir, anim: 'idle' as Anim, present: false, state: 'normal' as const, look: this.staffLook(tp, parts) }));
    this.addLog('world', [], '六年丙班的新學期開始了！');
    this.enterSegment();
  }

  staffNeedLooks: 'all' | string[] = [];

  /** 依設定產生科任老師的長相。白：膚色 02、03；黑：膚色 04 */
  staffLook(tp: TeacherProfile, parts: Record<string, string[]>): Look {
    const r = this.rng;
    const adultHair = parts.hair.filter((f) => /_0[1-6]\.png$/.test(f));
    const adultOutfit = parts.outfit.filter((f) => /Outfit_(0[1-9]|1[0-9])_/.test(f));
    const skin = tp.skin === 'dark' ? ['Body_04'] : tp.skin === 'brown' ? ['Body_01'] : ['Body_02', 'Body_03'];
    const styles = (tp.sex === 'F' ? HAIR_F : HAIR_M).map((n) => `Hairstyle_${pad(n)}_`);
    const hairs = adultHair.filter((f) => styles.some((st) => f.includes(st)));
    const bodies = parts.body.filter((f) => skin.some((b) => f.includes(b)));
    return { body: r.pick(bodies.length ? bodies : parts.body), eyes: r.pick(parts.eyes), outfit: r.pick(adultOutfit.length ? adultOutfit : parts.outfit), hair: r.pick(hairs.length ? hairs : parts.hair) };
  }

  ensureStaffLooks(parts: Record<string, string[]>) {
    this.parts = parts;
    const need = this.staffNeedLooks;
    for (const s of this.staff) if (need === 'all' || need.includes(s.id)) s.look = this.staffLook(teacherById(s.id)!, parts);
    this.staffNeedLooks = [];
  }

  // ---------- 查詢 ----------
  get weekday() { return this.day % 5; }
  get week() { return Math.floor(this.day / 5) + 1; }
  get semester() { return Math.floor((this.week - 1) / SEMESTER_WEEKS) + 1; }
  get semWeek() { return ((this.week - 1) % SEMESTER_WEEKS) + 1; }
  get segment() { return this.seg; }
  kid(no: string | undefined) { return no ? this.kids.find((k) => k.no === no) : undefined; }
  agent(id: string | undefined): Agent | undefined {
    if (id === 'T') return this.teacher;
    if (id?.startsWith('P:')) return this.visitors.find((v) => v.id === id);
    if (id?.startsWith('T:')) return this.staff.find((s) => s.id === id);
    return this.kid(id);
  }
  /** 現在負責這個班的老師：科任課是科任老師，其他時間是導師 */
  get lead(): Agent {
    const seg = this.seg;
    if (seg?.type === 'class' && seg.subject && SPECIALIST_SUBJECTS.includes(seg.subject) && !this.isExamPeriod() && !(this.lecture && seg.period === this.lecture.period)) {
      const s = this.staff.find((x) => x.id === teacherFor(seg.subject)?.id);
      if (s?.present) return s;
    }
    return this.teacher;
  }
  isExamPeriod() {
    const sem = this.semWeek;
    return (sem === MIDTERM_WEEK || sem === FINAL_WEEK) && !!EXAM_PERIODS[this.weekday]?.[this.seg?.period ?? 0];
  }
  teacherName(a: Agent) {
    if (a.id === 'L:講師') return '講師';
    if (a.id.startsWith('P:')) { const k = this.kid(a.id.slice(2)); return k ? `${this.callName(k)}的家長` : '家長'; }
    return a.id === 'T' ? '導師' : teacherById(a.id)?.name ?? '老師';
  }
  /** 這節課的科任老師設定（導師上課時沒有） */
  get leadProfile(): TeacherProfile | undefined { return this.lead === this.teacher ? undefined : teacherById(this.lead.id); }
  allTeachers() { return [this.teacher, ...this.staff, ...this.visitors]; }
  /** 來學校的家長 */
  visitors: Agent[] = [];
  parts?: Record<string, string[]>;
  /** 本週嚴重衝突的次數 */
  offenses: Record<string, number> = {};
  disciplineCd = 0;
  data(no: string) { return STUDENTS.find((s) => s.no === no)!; }
  prof(no: string): Profile { return PROFILES[no]; }
  callName(k: Kid) { return k.name ?? `${k.no}號`; }
  dist(a: Pt, b: Pt) { return Math.hypot(a.x - b.x, a.y - b.y); }
  /** 這節課在哪間教室上（考試週、導師的課都在班上） */
  get lessonRoom(): RoomId {
    const seg = this.seg;
    if (seg?.type !== 'class' || this.isExamPeriod()) return 'home';
    if (this.lecture && seg.period === this.lecture.period) return 'av';
    return ({ 自然: 'sci', 英語: 'eng', 國際: 'eng', 美勞: 'art', 本土: 'local', 資訊: 'pc' } as Record<string, RoomId>)[seg.subject ?? ''] ?? 'home';
  }
  /** 美勞、本土課隨機亂坐的位子 */
  freeSeats: Record<string, Seat> = {};
  /** 現在該坐的位子：上課時在科任教室就坐那邊，其他時間坐班上 */
  seatOf(k: Kid): Seat {
    if (k.task?.kind === 'earlyBack') return this.map.seats[k.no];
    if ((k.task?.kind === 'eat' || k.task?.kind === 'sciChat') && this.sciLunch.has(k.no)) return this.map.rooms.sci.seats?.[k.no] ?? this.map.seats[k.no];
    const st = this.seg?.type;
    if ((st === 'leave' || st === 'after') && this.afterSeats[k.no]) return this.afterSeats[k.no];
    const room = this.map.rooms[this.lessonRoom];
    if (room.id !== 'home') {
      const s = room.seats?.[k.no] ?? this.freeSeats[k.no];
      if (s) return s;
    }
    return this.map.seats[k.no];
  }
  inClassroom(a: Pt) { return areaOf(a.x, a.y) === 'classroom'; }
  /** 在這節課的教室裡 */
  inLessonRoom(a: Pt) { return roomAt(a.x, a.y) === this.lessonRoom; }

  /** 美勞、本土課：學生隨機亂坐，喜歡跟好朋友坐同一桌 */
  assignFreeSeats() {
    this.freeSeats = {};
    const room = this.map.rooms[this.lessonRoom];
    if (!room.free) return;
    const left = [...room.free];
    const tableOf = (s: Seat) => `${Math.round(s.x - (s.face === 0 ? -1.5 : 1.5))},${Math.round(s.y - (s.y % 3))}`;
    const order = this.rng.shuffle([...this.kids]);
    for (const k of order) {
      if (!left.length) break;
      let pick = -1;
      if (this.rng.chance(0.7)) {
        const friendsTables = new Set(Object.entries(this.freeSeats).filter(([no]) => (this.data(k.no).friends[no]?.v ?? 0) >= 0.6).map(([, s]) => tableOf(s)));
        pick = left.findIndex((s) => friendsTables.has(tableOf(s)));
      }
      if (pick < 0) pick = this.rng.int(0, left.length - 1);
      this.freeSeats[k.no] = left.splice(pick, 1)[0];
    }
  }
  clockText() {
    const m = Math.floor(this.minute);
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }
  /** 好感：正數是朋友、負數是討厭（後台用） */
  liking(a: string, b: string): number {
    const d = this.data(a);
    return (d.friends[b]?.v ?? 0) - (d.dislikes[b]?.v ?? 0) + (this.kid(a)?.together[b] ?? 0) * 0.002 + (this.kid(a)?.rel?.[b] ?? 0);
  }

  addLog(type: string, actors: string[], text: string) {
    const e: LogEntry = { t: Math.floor(this.minute), day: this.day, type, actors, text };
    this.log.push(e);
    if (this.log.length > 800) this.log.splice(0, this.log.length - 800);
    this.onLog?.(e);
    onLogMeta(this, e);
  }

  say(a: Agent, situation: string, target?: Agent, sec = 4) {
    const t = target ? (target.id.startsWith('T') ? '老師' : this.callName(target as Kid)) : undefined;
    const text = line(situation, a.id, (arr) => this.rng.pick(arr), t);
    if (text) a.bubble = { text, until: this.clock + sec };
  }

  sayText(a: Agent, text: string, sec = 4) { a.bubble = { text, until: this.clock + sec }; }
  recentTopics = new Map<string, string[]>();

  /** 有來有往的對話：a 開話題，b 回答這個話題，有時 a 再接一句 */
  converse(a: Kid, b: Agent) {
    const r = this.rng;
    const st = this.seg?.type;
    const bk = b as Kid;
    if (bk.no && st !== 'class' && tryGossip(this, a, bk)) return;
    if (bk.no) addRel2(a, bk, 0.006);
    const ctx = st === 'class' ? 'class' : st === 'arrive' ? 'arrive' : st === 'lunch' ? 'lunch' : 'break';
    const toTeacher = !bk.no;
    const recent = this.recentTopics.get(a.no) ?? [];
    const cands: [Topic, number][] = [];
    for (const tp of TOPICS) {
      if (toTeacher ? !tp.teacher : tp.teacher) continue;
      if (Array.isArray(tp.teacher) && !tp.teacher.includes(b.id)) continue;
      if (tp.who && !tp.who.includes(a.no)) continue;
      if (tp.to && !tp.to.includes(bk.no)) continue;
      if (!(tp.when ?? ['break', 'arrive', 'lunch']).includes(ctx)) continue;
      if (recent.includes(tp.open)) continue;
      if (tp.special && tp.special !== this.special && !(tp.special === 'rain' && this.weather === 'rain')) continue;
      cands.push([tp, (tp.w ?? 1) * (tp.who ? 3 : 1) * (tp.to ? 2 : 1)]);
    }
    if (!cands.length) return;
    let x = r.next() * cands.reduce((s, [, w]) => s + w, 0);
    let tp = cands[0][0];
    for (const [c, w] of cands) { x -= w; if (x <= 0) { tp = c; break; } }
    this.recentTopics.set(a.no, [tp.open, ...recent].slice(0, 4));
    const name = (o: Agent) => (o.id.startsWith('T') ? '老師' : this.callName(o as Kid));
    this.sayText(a, tp.open.replace(/\{t\}/g, name(b)));
    const list = (bk.no && tp.replyBy?.[bk.no]) || tp.replies;
    const terse = bk.no && TERSE.includes(bk.no) && r.chance(0.4);
    const rep = terse ? '……嗯。' : r.pick(list);
    const [ans, back] = typeof rep === 'string' ? [rep, undefined] : rep;
    this.later.push({ at: this.clock + 1.8, fn: () => { if (b.present) this.sayText(b, ans.replace(/\{t\}/g, name(a))); } });
    if (back && r.chance(0.75)) this.later.push({ at: this.clock + 3.6, fn: () => { if (a.present) this.sayText(a, back.replace(/\{t\}/g, name(b))); } });
  }

  fx(type: string, x: number, y: number, big = false) {
    this.effects.push({ type, x, y, at: this.clock, big });
  }

  // ---------- 時間推進 ----------
  /** sec：快轉後的模擬秒數；rawSec：實際經過的秒數（夜晚過場用） */
  advance(sec: number, rawSec = sec) {
    if (this.night) {
      this.night.left -= rawSec;
      if (this.night.left <= 0) this.morning();
      return;
    }
    this.acc += sec;
    while (this.acc >= STEP && !this.night) {
      this.acc -= STEP;
      this.step(STEP);
    }
  }

  step(dt: number) {
    this.clock += dt;
    const seg = this.seg;
    if (seg) {
      this.minute += ((seg.end - seg.start) / seg.real) * dt;
      if (this.minute >= seg.end) {
        this.minute = seg.end;
        this.leaveSegment(seg);
        this.enterSegment();
        if (this.night) return;
      }
    }
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= this.clock);
      this.later = this.later.filter((l) => l.at > this.clock);
      due.forEach((l) => l.fn());
    }
    for (const k of this.kids) this.updateKid(k, dt);
    this.updateTeacher(dt);
    if (this.critters.length) updateCritters(this, dt);
    this.effects = this.effects.filter((e) => this.clock - e.at < 3);
    if (this.test && this.clock >= this.test.endsAt) this.finishTest();
  }

  enterSegment() {
    const seg = segmentAt(this.weekday, this.minute);
    this.seg = seg;
    if (!seg) { this.beginNight(); return; }
    const sem = this.semWeek;
    // 跑去隔壁班、辦公室的人，新時段開始就回來
    for (const k of this.kids) if (k.away) {
      k.present = true; k.x = k.away.x; k.y = k.away.y; k.away = undefined; k.task = undefined;
    }
    if (seg.type === 'arrive') { planDay(this); planLecture(this); dayStart(this); }
    maybeAfterTeacherComes(this, seg);
    if (specialBefore(this, seg)) return;
    // 校長偶爾出現在辦公室，偶爾回校長室
    const pr = this.staff.find((x) => x.id === 'T:校長');
    if (pr && seg.type !== 'arrive') {
      if (!pr.present && this.rng.chance(0.3)) { pr.present = true; pr.x = this.map.office.x; pr.y = this.map.office.y; this.toOffice(pr); }
      else if (pr.present && pr.task?.kind === 'rest' && this.rng.chance(0.2)) this.setTask(pr, { kind: 'visitorLeave', label: '回校長室', dest: { ...this.map.office }, phase: 'go', until: Infinity });
    }
    switch (seg.type) {
      case 'arrive':
        for (const k of this.kids) {
          k.present = false; k.task = undefined; k.tookQuiz = false; k.scolded = 0;
          k.x = this.map.gate.x + this.rng.range(-1, 1); k.y = this.map.gate.y;
          const habit = !!this.prof(k.no).late;
          const g = gv(k);
          // 慣性遲到的人成長後會慢慢準時
          const onTime = habit && g > 0.1 && this.rng.chance(clamp(g * 1.1, 0, 0.9));
          const late = habit && !onTime && this.rng.chance(0.75);
          if (onTime) { const kk = k; this.later.push({ at: this.clock + 2, fn: () => { const gg = growthOf(kk); gg.onTime = (gg.onTime ?? 0) + 1; if (gg.onTime <= 3 || gg.onTime % 10 === 0) this.addLog('growth', [kk.no], gg.onTime <= 3 ? `${this.callName(kk)} 今天準時到校了！` : `${this.callName(kk)} 已經準時到校 ${gg.onTime} 次了！`); note(kk, '今天沒有遲到，老師嚇了一跳。', 2.5); } }); }
          // 07:00～08:00 陸陸續續到校（05 慣性遲到除外）
          k.arriveAt = late ? this.rng.range(9 * 60, 11 * 60)
            : habit && !onTime ? this.rng.range(STUDY_START + 5, seg.end - 2)
            : seg.start + (TRACK.includes(k.no) ? this.rng.range(0, 20) : this.rng.range(0, 57));
        }
        this.assemblyOn = false; this.meetingOn = false; this.teacherOut = false;
        const f8 = (STUDY_START - seg.start) / (seg.end - seg.start);
        this.studyAt = this.clock + seg.real * f8;
        const studyReal = seg.real * (1 - f8);
        // 08:00 打掃時間結束
        this.later.push({ at: this.studyAt, fn: () => {
          if (this.seg?.type !== 'arrive') return;
          if (this.teacher.present && !this.meetingOn) this.sayText(this.teacher, '打掃時間結束，大家回教室早自修！', 3.5);
          for (const k of this.kids) if (k.task?.kind === 'sweepArea') k.task = undefined;
        } });
        if (sem >= 2 && MORNING_QUIZ[this.weekday] && this.special !== 'sports' && this.special !== 'trip' && !(this.weekday === 0 && !this.special)) {
          const subject = MORNING_QUIZ[this.weekday];
          this.later.push({ at: this.studyAt + studyReal * 0.45, fn: () => this.startTest(subject, 'quiz', studyReal * 0.4) });
        }
        this.teacherTo(this.map.teacherFront, '早自習');
        if (this.weekday === 0) this.offenses = {};
        this.items = [];
        this.visitors = [];
        if (!this.special && this.weekday === 0) mondayAssembly(this, seg);
        if (!this.special && this.weekday === 1) tuesdayMeeting(this, seg);
        // 科任老師都在辦公室
        this.staff.forEach((st, i) => {
          const p = this.officeSeat(st);
          st.present = true; st.x = p.x; st.y = p.y; st.dir = 1; st.anim = 'idle';
          st.task = { kind: 'rest', label: '在辦公室休息', phase: 'do', until: Infinity, face: 1 };
          void i;
          // 校長不一定在辦公室；課後班老師平常不在學校
          if (st.id === 'T:校長' && this.rng.chance(0.5)) st.present = false;
          if (st.id === 'T:課後') { st.present = false; st.task = undefined; }
        });
        // 體育老師在操場帶田徑隊，到早自修中段結束（之後回教室，趕得上小考）
        {
          const pe = this.staff.find((x) => x.id === 'T:體育');
          if (pe && this.weekday > 1 && !this.special && this.weather !== 'rain') this.later.push({ at: this.studyAt - 12, fn: () => this.teacherTo({ x: this.map.soccer.x0 - 0.6, y: this.map.soccer.y0 + 3 }, '帶田徑隊', pe) });
          this.trackUntil = this.studyAt + studyReal * 0.4;
          this.later.push({ at: this.trackUntil, fn: () => {
            for (const k of this.kids) if (k.task?.kind === 'track') k.task = undefined;
            const t = this.staff.find((x) => x.id === 'T:體育');
            if (t?.present && this.seg?.type === 'arrive') this.toOffice(t);
          } });
        }
        break;
      case 'class': {
        const pe = seg.subject === '體育' && this.weather !== 'rain' && !(this.lecture && seg.period === this.lecture.period);
        this.expDone = false;
        this.fx('bell', 10, this.map.teacherFront.y);
        this.assignFreeSeats();
        for (const k of this.kids) if (k.present) {
          if (k.task?.kind === 'summoned' || (k.task?.kind === 'line' && this.assemblyOn)) continue;
          // 01、02、06、17 下課打球打太久，上課遲到
          if (!pe && BALL_LATE.includes(k.no) && k.task?.kind === 'sport' && this.rng.chance(0.55)) {
            const delay = this.rng.range(15, 45);
            k.task.until = this.clock + delay; k.lateClass = true;
            continue;
          }
          this.sendToClass(k, pe);
        }
        if (!pe && !this.isExamPeriod()) this.later.push({ at: this.clock + this.rng.range(10, 18), fn: () => this.askToGoOut() });
        // 第四節自然課：自然老師 11:45 左右去問導師能不能讓學生先回去吃飯
        if (seg.subject === '自然' && seg.period === 4 && !this.isExamPeriod()) {
          const at = ((11 * 60 + 40) - seg.start) / (seg.end - seg.start) * seg.real;
          if (at > 0 && at < seg.real) this.later.push({ at: this.clock + at, fn: () => {
            const t = this.lead;
            if (this.seg?.subject !== '自然' || t === this.teacher || this.test) return;
            this.setTask(t, { kind: 'askEarly', label: '去問導師能不能讓學生先回去吃飯', dest: { x: this.map.teacherDesk.x - 1.2, y: this.map.teacherDesk.y }, phase: 'go', until: Infinity });
          } });
        }
        const lectureNow = this.lessonRoom === 'av';
        const spec = !lectureNow && seg.subject && SPECIALIST_SUBJECTS.includes(seg.subject) && !this.isExamPeriod() ? this.staff.find((x) => x.id === teacherFor(seg.subject)?.id) : undefined;
        this.classMode = undefined;
        // 音樂課有時有趣、有時嚴肅
        this.classStyle = seg.subject === '音樂' ? (this.rng.chance(0.5) ? 'fun' : 'serious') : undefined;
        this.rowdyLogged = false;
        if (spec) {
          // 科任老師從走廊走進來，導師回座位改作業
          if (!spec.present) { const p = this.officeSeat(spec); spec.present = true; spec.x = p.x; spec.y = p.y; }
          spec.task = undefined;
          this.teacherTo(pe ? this.map.peFront : this.map.rooms[this.lessonRoom].front, pe ? '帶體育課' : `上${seg.subject}`, spec);
          this.teacherTo(this.map.teacherDesk, '改作業');
          if ((seg.period ?? 0) >= 5 && !this.special && this.rng.chance(0.3)) teacherSneak(this, seg);
        } else if (lectureNow) startLecture(this, seg);
        else this.teacherTo(this.map.teacherFront, `上${seg.subject}`);
        const exam = (sem === MIDTERM_WEEK || sem === FINAL_WEEK) ? EXAM_PERIODS[this.weekday]?.[seg.period ?? 0] : undefined;
        if (exam) {
          this.later.push({ at: this.clock + 8, fn: () => this.startTest(exam, sem === MIDTERM_WEEK ? 'midterm' : 'final', seg.real * 0.8) });
        } else if (sem >= 2 && !lectureNow && seg.subject && (seg.subject === '自然' || seg.subject === '社會' || seg.subject === '體育')) {
          const subject = seg.subject as Subject;
          const already = this.kids[0].grades[subject].some((g) => g.week === sem && g.sem === this.semester);
          if (!already && this.rng.chance(seg.subject === '體育' ? 0.25 : 0.3))
            this.later.push({ at: this.clock + seg.real * 0.45, fn: () => this.startTest(subject, 'eval', seg.real * 0.35) });
        }
        break;
      }
      case 'break':
        this.fx('bell', 10, this.map.teacherFront.y);
        for (const k of this.kids) if (k.present && k.task?.kind !== 'cry') this.freeKid(k);
        if (seg.real >= 300) this.switchTime(seg);
        // 16 號看到社會、自然老師還在教室，就會跑去找他們聊天
        if (this.staff.some((x) => x.present && x.task?.kind === 'linger'))
          for (const k of this.kids) if (k.present && k.state === 'normal' && this.prof(k.no).teacherFriend && this.rng.chance(0.75)) this.startAct(k, 'teacher');
        this.teacherTo(this.map.teacherDesk, '休息');
        break;
      case 'lunch': {
        const r = this.rng;
        pickMenu(this);
        birthdayParty(this);
        sciLunch(this, seg);
        for (const k of this.kids) if (k.present) {
          k.task = undefined;
          // 11、13 去辦公室播午間廣播
          if ((k.no === '11' || k.no === '13') && k.state === 'normal') {
            const spot = this.map.broadcast[k.no === '11' ? 0 : 1];
            note(k, '中午去辦公室播午間廣播。', 0.7);
            this.setTask(k, { kind: 'broadcast', label: '去辦公室播午間廣播', dest: { ...spot }, phase: 'go', until: this.clock + 150, face: 1 });
            continue;
          }
          // 01、02、03 常常拖拖拉拉不去裝飯
          if (['01', '02', '03'].includes(k.no) && r.chance(0.7)) {
            const home = this.map.rooms.home;
            this.setTask(k, { kind: 'dawdle', label: k.no === '03' ? '還在玩 Switch，不去裝飯' : '拖拖拉拉不去裝飯', dest: this.randomIn({ x0: home.x0 + 1, y0: home.y0 + 2, x1: home.x1 - 1, y1: home.y1 }), phase: 'go', until: this.clock + r.range(50, 120), doAnim: k.no === '03' ? 'phone' : 'idle' });
            this.later.push({ at: this.clock + r.range(25, 45), fn: () => {
              if (k.task?.kind !== 'dawdle') return;
              this.say(this.teacher, 'lunchNag', k);
              this.later.push({ at: this.clock + 1.8, fn: () => this.say(k, 'lunchNagReply') });
            } });
          } else this.goGetLunch(k);
        }
        this.teacherTo(this.map.teacherDesk, '吃午餐');
        // 07 在 12:10 左右喊「抬餐桶了」，喊好幾次
        const at = ((12 * 60 + 10) - seg.start) / (seg.end - seg.start) * seg.real;
        const n = r.int(3, 5);
        let tt = at;
        for (let i = 0; i < n; i++) {
          this.later.push({ at: this.clock + tt, fn: () => { const k = this.kid('07'); if (k?.present && this.seg?.type === 'lunch') this.sayText(k, i === n - 1 ? '抬餐桶了啦！！' : '抬餐桶了！', 3); } });
          tt += r.range(6, 14);
        }
        break;
      }
      case 'nap': {
        const r = this.rng;
        this.napTeam.clear(); this.napSleep.clear();
        const order = [...this.kids].sort((a, b) => (a.no === '12' ? -1 : 0) - (b.no === '12' ? -1 : 0)); // 12 先找好位置，17 才能睡旁邊
        for (const k of order) {
          if (!k.present || k.state !== 'normal') continue;
          // 手球隊午休去練球；17 偶爾會翹掉
          if (HANDBALL.includes(k.no) && this.weather !== 'rain' && r.chance(0.95) && !(k.no === '17' && r.chance(0.3))) {
            this.napTeam.add(k.no); note(k, '午休去練手球，好累但好好玩。', 0.5);
            this.setTask(k, { kind: 'sport', label: '午休練手球', dest: this.randomIn(this.map.soccer), phase: 'go', until: this.clock + seg.real - 5 });
            continue;
          }
          if (sciNap(this, k, seg.real)) continue;
          if (k.no === '12') { this.napSleep.add(k.no); this.floorNap(k, seg.real); continue; }
          if (k.no === '17') {
            // 翹掉手球練習，在教室睡覺，有時跟 12 一起用棉被睡地上
            this.napSleep.add(k.no);
            const twelve = this.kid('12');
            if (twelve?.task?.kind === 'floorNap' && r.chance(0.6)) this.floorNap(k, seg.real, twelve.task.dest);
            else this.toSeat(k, 'nap', '午休', seg.real);
            if (r.chance(0.5)) this.addLog('nap', [k.no], `${this.callName(k)} 翹掉手球練習，在教室睡午覺。`);
            continue;
          }
          // 03、09 一起在教室玩 Switch
          if (k.no === '03' || k.no === '09') {
            const host = this.map.seats['03'];
            const spot = k.no === '03' ? { x: host.x, y: host.y } : { x: host.x + 1, y: host.y };
            const mate = k.no === '03' ? '09' : '03';
            this.setTask(k, { kind: 'switchGroup', label: `午休和 ${this.callName(this.kid(mate)!)} 一起玩 Switch`, dest: spot, phase: 'go', until: this.clock + seg.real - 5, doAnim: 'phone' });
            continue;
          }
          // 其他人像下課一樣活動（不能離開教室），少數人選擇睡覺
          if (r.chance(0.22) || k.stamina < 25) { this.napSleep.add(k.no); this.toSeat(k, 'nap', '午休', seg.real); continue; }
          k.task = undefined;
        }
        // 手球教練來帶練習
        const coach = this.staff.find((x) => x.id === 'T:手球');
        if (coach && this.napTeam.size) {
          coach.present = true;
          this.teacherTo({ x: this.map.soccer.x0 - 0.6, y: (this.map.soccer.y0 + this.map.soccer.y1) / 2 }, '指導手球隊', coach);
        }
        this.teacherTo(this.map.teacherDesk, '午休');
        break;
      }
      case 'after':
        afterStart(this, seg);
        for (const k of this.kids) if (k.present && !AFTER_KIDS.includes(k.no) && k.task?.kind !== 'goHome') this.setTask(k, { kind: 'goHome', label: '放學回家', dest: { ...this.map.gate }, phase: 'go', until: this.clock + 500 });
        break;
      case 'leave':
        afterLeave(this);
        if (this.weekday === 2) this.later.push({ at: this.clock + 1, fn: () => deliverLog(this) });
        for (const k of this.kids) if (k.present && !(AFTER_KIDS.includes(k.no) && k.task)) this.setTask(k, { kind: 'goHome', label: '放學回家', dest: { x: this.map.gate.x + this.rng.range(-1.5, 1.5), y: this.map.gate.y }, phase: 'go', until: this.clock + 500 });
        this.teacherTo(this.map.teacherDesk, '改作業');
        break;
    }
    specialAfter(this, seg);
  }

  leaveSegment(seg: Segment) {
    this.tagGames = [];
    if (seg.type === 'class' && !this.special) { const id = this.lead.id; this.later.push({ at: this.clock + 0.5, fn: () => signLog(this, id) }); }
    if (this.teacherOut) teacherBack(this);
    if (seg.type === 'arrive') this.meetingOn = false;
    if (seg.type === 'class' && this.lecture && seg.period === this.lecture.period) endLecture(this);
    this.idleTask = undefined; this.freeIndoor = false; this.programLabel = undefined; this.drill = false;
    if (seg.type === 'class' || seg.type === 'nap') this.fx('bell', 10, this.map.teacherFront.y);
    // 科任老師下課離開
    for (const s of this.staff) {
      if (!s.present) continue;
      if (s.task?.kind === 'rest' || s.task?.kind === 'leaveRoom' || s.id === 'T:課後') continue;
      if (seg.type === 'lunch' && s.id === 'T:自然' && s.task?.label === '吃完午餐，回自然教室') continue;
      const leave = () => this.toOffice(s);
      // 社會、自然老師下課會在教室多待一下（16 號常去找他們聊天）
      const where = roomAt(s.x, s.y);
      if ((s.id === 'T:社會' || s.id === 'T:自然') && where && where !== 'office' && where !== 'toilet') {
        s.task = { kind: 'linger', label: '下課留在教室', phase: 'do', until: Infinity };
        this.later.push({ at: this.clock + this.rng.range(50, 80), fn: () => { if (s.present && s.task?.kind === 'linger') leave(); } });
      } else leave();
    }
    const tp = seg.type === 'class' ? (this.lead !== this.teacher ? teacherById(this.lead.id) : undefined) : undefined;
    if (tp) for (const k of this.kids) if (k.present) {
      let d = tp.like + (this.classStyle === 'fun' ? 3 : this.classStyle === 'serious' ? -1 : 0) + (tp.fans?.[k.no] ?? 0) * 4 - (tp.haters?.[k.no] ?? 0) * 8;
      k.mood = clamp(k.mood + d, 0, 100);
      d = 0;
    }
    if (seg.type === 'class' && seg.subject && (GRADED as readonly string[]).includes(seg.subject)) {
      // 這節課的平均專注度累積到該科
      for (const k of this.kids) {
        if (!k.present) continue;
        const p = (k.prep[seg.subject] ??= { sum: 0, n: 0 });
        p.sum += k.focus; p.n += 1;
        if (k.cmd?.kind === 'study') { k.studied[seg.subject] = (k.studied[seg.subject] ?? 0) + 1; onCoached(k, seg.subject); }
      }
    }
    for (const k of this.kids) if (k.cmd && k.cmd.until <= this.clock + 1) k.cmd = undefined;
    if (this.test) this.finishTest();
  }

  beginNight() {
    const fri = this.weekday === 4;
    for (const k of this.kids) { k.present = false; k.task = undefined; k.bubble = undefined; }
    // 今天還沒跑完的排程不要留到明天
    this.later = [];
    this.assemblyOn = false; this.meetingOn = false;
    this.night = { left: NIGHT_SEC, label: fri ? '週末' : '夜晚', weekend: fri };
    this.quiz = makeQuiz(this);
    growthNight(this);
    writeDiaries(this);
    if (fri) {
      const rep = makeReport(this);
      this.reports.push(rep);
      if (this.reports.length > 40) this.reports.shift();
      for (const k of this.kids) k.wk = {};
      this.scenes = this.scenes.filter((x) => this.day - x.day < 1);
      this.onReport?.(rep);
      award(this, 'week1');
      if (this.semWeek === SEMESTER_WEEKS) award(this, 'sem');
    }
    this.addLog('world', [], fri ? `第 ${this.week} 週結束，週末到了。` : `${WEEKDAYS[this.weekday]}放學了。`);
    this.onNight?.();
  }

  morning() {
    this.night = undefined;
    this.day += 1;
    this.minute = DAY_START;
    const r = this.rng;
    for (const k of this.kids) {
      const d = this.data(k.no);
      k.stamina = 100; k.satiety = 80; k.anger = 0; k.cryUntil = undefined; k.focus = 0.6;
      k.mood = clamp(k.mood + (70 - k.mood) * 0.6, 0, 100);
      k.state = 'normal'; k.flight = undefined;
      // 晚上寫作業：被叫去認真讀書的隔天比較會交
      const bonus = (k.studied.__hw ?? 0) > 0 ? 0.15 : 0;
      const base = r.chance(clamp(d.homework + bonus, 0, 1));
      // 成長後比較會把作業寫完；變差的人更常缺交
      const g = gv(k);
      k.hwReady = g >= 0 ? base || r.chance(g * 0.7) : base && !r.chance(-g * 0.6);
      if (!base && k.hwReady) note(k, '昨天有把作業寫完才去玩，今天可以交了。', 1.5);
      k.studied.__hw = 0;
    }
    this.addLog('world', [], `第 ${this.week} 週${WEEKDAYS[this.weekday]}，新的一天開始了。`);
    this.enterSegment();
  }

  // ---------- 考試 ----------
  startTest(subject: Subject, kind: GradeEntry['kind'], duration: number) {
    const seg = this.seg;
    if (!seg || this.test) return;
    this.test = { subject, kind, endsAt: this.clock + duration };
    const name = kind === 'quiz' ? `${subject}小考` : kind === 'eval' ? `${subject}隨堂評量` : `${subject}${kind === 'midterm' ? '期中考' : '期末考'}`;
    this.lead.bubble = { text: `開始${name}！`, until: this.clock + 4 };
    for (const k of this.kids) if (k.present && seg.subject !== '體育') this.toSeat(k, 'test', `考${subject}`, duration + 5);
  }

  finishTest() {
    const test = this.test;
    if (!test) return;
    this.test = undefined;
    const scores: string[] = [];
    for (const k of this.kids) {
      if (!k.present) continue;
      if (test.kind === 'quiz' && k.tookQuiz) continue;
      const s = this.grade(k, test.subject, test.kind);
      scores.push(`${this.callName(k)} ${s}`);
      k.tookQuiz = test.kind === 'quiz' ? true : k.tookQuiz;
      if (k.task?.kind === 'test') { k.task.until = this.clock; this.say(k, 'testDone'); }
    }
    const label = test.kind === 'quiz' ? '小考' : test.kind === 'eval' ? '隨堂評量' : test.kind === 'midterm' ? '期中考' : '期末考';
    this.lead.bubble = { text: '時間到，收卷！', until: this.clock + 3 };
    const avg = this.classAverage(test.subject);
    this.addLog('test', [], `${test.subject}${label}結束，全班平均 ${avg} 分。`);
  }

  classAverage(subject: string): number {
    const last = this.kids.map((k) => k.grades[subject]?.[k.grades[subject].length - 1]?.score).filter((v): v is number => v !== undefined);
    return last.length ? Math.round(last.reduce((a, b) => a + b, 0) / last.length) : 0;
  }

  /** 計算一次成績並記錄。擅長科目大多 85 以上、中等 65~84、弱勢常低於 64 */
  grade(k: Kid, subject: Subject, kind: GradeEntry['kind'], penalty = 0): number {
    const d = this.data(k.no);
    const tier = d.strong.includes(subject) ? 'strong' : d.weak.includes(subject) ? 'weak' : 'mid';
    let mean = tier === 'strong' ? 91 : tier === 'mid' ? 75 : 54;
    const p = k.prep[subject];
    const prepAvg = p && p.n ? p.sum / p.n : 0.6;
    mean += (prepAvg - 0.6) * 18;
    const hwRate = k.hw.length ? k.hw.slice(-5).filter(Boolean).length / Math.min(5, k.hw.length) : d.homework;
    mean += (hwRate - 0.7) * 6;
    mean += (d.int - 12) * 0.4;
    if (subject === '體育') mean += (d.str + d.agi - 22) * 0.35;
    mean += Math.min(2, k.studied[subject] ?? 0) * 2.5;
    mean += (k.mood - 65) * 0.04 + (d.luk - 10) * 0.15 - penalty + gv(k) * 5;
    const sd = Math.max(2.5, 8.5 - d.luk * 0.3) * (kind === 'midterm' || kind === 'final' ? 1.15 : 1);
    let score = this.rng.normal(mean, sd);
    const [lo, hi] = tier === 'strong' ? [72, 100] : tier === 'mid' ? [48, 92] : [12, 78];
    score = Math.round(clamp(score, lo, hi));
    const before = k.grades[subject].slice(-4).map((x) => x.score);
    k.grades[subject].push({ sem: this.semester, week: this.semWeek, unit: unitOf(subject, this.semWeek), kind, score, day: this.day });
    k.prep[subject] = { sum: 0, n: 0 };
    k.studied[subject] = 0;
    if (score >= 95) this.addLog('score', [k.no], `${this.callName(k)} ${subject}考了 ${score} 分！`);
    else if (score < 40) this.addLog('score', [k.no], `${this.callName(k)} ${subject}只考了 ${score} 分……`);
    k.mood = clamp(k.mood + (score - 70) * 0.15, 0, 100);
    const kindName = kind === 'quiz' ? '小考' : kind === 'eval' ? '評量' : kind === 'midterm' ? '期中考' : '期末考';
    note(k, `${subject}${kindName}考了 ${score} 分，${score >= 90 ? '超開心！' : score >= 70 ? '還可以。' : score >= 50 ? '有點糟……' : '完蛋了……'}`, kind === 'quiz' || kind === 'eval' ? 1 : 2.5);
    if (score >= 100) scene(this, `${this.callName(k)} ${subject}${kindName}考了一百分`, 3.5, [k.no]);
    onGrade(this, k, subject, score, before, kindName);
    return score;
  }

  // ---------- 任務 ----------
  setTask(a: Agent, t: Task) {
    a.task = t;
    if (t.phase === 'go' && t.dest) {
      const path = findPath(this.map, a.x, a.y, t.dest.x, t.dest.y, 9000);
      if (!path) { t.phase = 'do'; return; }
      const last = path[path.length - 1];
      if (last && Math.floor(last.x) === Math.floor(t.dest.x) && Math.floor(last.y) === Math.floor(t.dest.y)) path[path.length - 1] = { ...t.dest };
      t.path = path;
    }
  }

  toSeat(k: Kid, kind: string, label: string, dur: number) {
    const s = this.seatOf(k);
    this.setTask(k, { kind, label, dest: { x: s.x, y: s.y }, phase: 'go', until: this.clock + dur, face: s.face });
  }

  sendToClass(k: Kid, pe: boolean) {
    if (k.state !== 'normal') return;
    if (pe) {
      const c = this.rng.chance(0.5) ? this.map.court : this.map.soccer;
      this.setTask(k, { kind: 'pe', label: '上體育課', dest: this.randomIn(c), phase: 'go', until: this.clock + 400 });
    } else this.toSeat(k, 'class', `上${this.seg?.subject ?? '課'}`, 400);
  }

  /** 第二節下課：01、03、04、06、09 在教室圍著玩 Switch */
  switchTime(seg: Segment) {
    const host = this.kid('03');
    const hs = host?.present ? this.seatOf(host) : this.seatOf(this.kid('01')!);
    const spots: Pt[] = [{ x: hs.x, y: hs.y }, { x: hs.x - 1, y: hs.y }, { x: hs.x + 1, y: hs.y }, { x: hs.x - 1, y: hs.y + 0.7 }, { x: hs.x + 1, y: hs.y + 0.7 }];
    let i = 0;
    for (const no of SWITCH_GROUP) {
      const k = this.kid(no);
      if (!k?.present || k.state !== 'normal' || !this.rng.chance(0.9)) continue;
      const spot = spots[i++] ?? { x: hs.x, y: hs.y + 0.8 };
      this.setTask(k, { kind: 'switchGroup', label: '和同學在教室玩 Switch', dest: spot, phase: 'go', until: this.clock + seg.real - 10, doAnim: 'phone' });
    }
  }

  freeKid(k: Kid) {
    if (k.state !== 'normal') return;
    k.task = undefined;
  }

  randomIn(r: { x0: number; y0: number; x1: number; y1: number }): Pt {
    for (let i = 0; i < 20; i++) {
      const p = { x: this.rng.range(r.x0, r.x1), y: this.rng.range(r.y0, r.y1) };
      if (isWalkable(this.map, Math.floor(p.x), Math.floor(p.y))) return p;
    }
    return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  }

  onFight(a: Kid, b: Kid) {
    addRel2(a, b, -0.09);
    stat(a, 'fights'); stat(b, 'fights');
    note(a, `跟 ${this.callName(b)} 吵架了，好生氣。`, 2.5); note(b, `跟 ${this.callName(a)} 吵架了，好生氣。`, 2.5);
    newGossip(this, `{${a.no}}和{${b.no}}吵架了。`, [a.no, b.no], this.nearby(a, 6), false);
    scene(this, `${this.callName(a)} 和 ${this.callName(b)} 吵起來`, 2, [a.no, b.no]);
  }

  /** 附近看到的人（八卦的目擊者） */
  nearby(p: Pt, r: number): string[] {
    return this.kids.filter((k) => k.present && this.dist(k, p) < r).map((k) => k.no);
  }

  /** 起大衝突：被帶去辦公室給社會老師或體育老師處理，糾正完互相道歉；很嚴重就請家長 */
  maybeDiscipline(a: Kid, b: Kid, p: number) {
    const r = this.rng;
    if (this.clock < this.disciplineCd || !a.present || !b.present) return;
    if (a.task?.kind === 'summoned' || b.task?.kind === 'summoned') return;
    const heat = (a.anger + b.anger) / 200;
    if (!r.chance(clamp(p + heat * 0.3, 0, 0.9))) return;
    const handlers = this.staff.filter((x) => (x.id === 'T:社會' || x.id === 'T:體育') && x.present && (x.task?.kind === 'rest' || x.task?.kind === 'linger'));
    if (!handlers.length) return;
    const h = r.pick(handlers);
    this.disciplineCd = this.clock + 240;
    this.offenses[a.no] = (this.offenses[a.no] ?? 0) + 1;
    this.offenses[b.no] = (this.offenses[b.no] ?? 0) + 1;
    const severe = heat > 0.85 || (this.offenses[a.no] ?? 0) >= 3 || r.chance(0.05);
    // 導師（或附近的老師）把人帶走
    const caller = this.dist(this.teacher, a) < 12 ? this.teacher : this.lead;
    this.sayText(caller, `${this.callName(a)}、${this.callName(b)}，你們兩個去辦公室找${this.teacherName(h)}！`, 4);
    h.task = { kind: 'rest', label: '處理學生衝突', phase: 'do', until: Infinity, next: Infinity, face: 3 };
    h.dir = 3;
    const spots = [{ x: h.x - 0.6, y: h.y + 1.3 }, { x: h.x + 0.6, y: h.y + 1.3 }];
    const state = { arrived: 0, started: false };
    [a, b].forEach((k, i) => {
      const s = spots[i];
      const spot = isWalkable(this.map, Math.floor(s.x), Math.floor(s.y)) ? s : { x: h.x + (i ? 1 : -1), y: h.y };
      k.anger = Math.min(k.anger, 50);
      this.setTask(k, { kind: 'summoned', label: `被帶去辦公室找${this.teacherName(h)}`, dest: spot, phase: 'go', until: Infinity, face: 1, fn: () => {
        state.arrived++;
        if (state.arrived < 2 || state.started) return;
        state.started = true;
        this.disciplineTalk(h, a, b, severe);
      } });
    });
    // 走太久就直接開始
    this.later.push({ at: this.clock + 70, fn: () => { if (!state.started && a.task?.kind === 'summoned') { state.started = true; this.disciplineTalk(h, a, b, severe); } } });
  }

  disciplineTalk(h: Agent, a: Kid, b: Kid, severe: boolean) {
    const r = this.rng;
    const pe = h.id === 'T:體育';
    const steps: [number, Agent, string][] = [
      [0, h, pe ? '站好！你們兩個為什麼打架？' : '你們兩個，發生什麼事了？'],
      [2.5, a, r.pick(['是他先的！', '他先弄我的！', '是他先講我的！'])],
      [4.5, b, r.pick(['才不是！', '明明就是你！', '是你先的啦！'])],
      [7, h, pe ? '不管誰先，動手就是不對！聽到沒有？' : '不管誰先開始，動手、罵人都是不對的喔。'],
      [10, h, '現在，互相道歉。'],
      [12.5, a, r.pick(['對不起。', '……對不起。'])],
      [14.5, b, r.pick(['對不起……', '我也對不起。'])],
      [17, h, severe ? '這次太嚴重了，老師要請家長來學校一趟。' : '好，回去吧。下次不可以再這樣。'],
    ];
    for (const [dt, who, text] of steps) this.later.push({ at: this.clock + dt, fn: () => { if (who.present) this.sayText(who, text, 3.5); } });
    this.later.push({ at: this.clock + 19, fn: () => {
      for (const k of [a, b]) {
        k.anger = 0; k.mood = clamp(k.mood - 6, 0, 100);
        k.together[(k === a ? b : a).no] = (k.together[(k === a ? b : a).no] ?? 0) + 1;
      }
      this.addLog('discipline', [a.no, b.no], `${this.callName(a)} 和 ${this.callName(b)} 衝突太大，被帶去辦公室找${this.teacherName(h)}，糾正後互相道歉了。`);
      addRel2(a, b, 0.05);
      for (const k of [a, b]) note(k, `跟 ${this.callName(k === a ? b : a)} 被帶去辦公室，最後互相道歉了。`, 3);
      newGossip(this, `{${a.no}}和{${b.no}}打架，被帶去辦公室了！`, [a.no, b.no], this.nearby(a, 8), false);
      scene(this, `${this.callName(a)} 和 ${this.callName(b)} 被帶去辦公室互相道歉`, 4, [a.no, b.no]);
      if (severe) { b.task = undefined; this.callParent(h, a); }
      else { a.task = undefined; b.task = undefined; if (h.task?.label === '處理學生衝突') this.toOffice(h); }
    } });
  }

  parentLook(): Look {
    const r = this.rng;
    const parts = this.parts;
    if (!parts) return { ...this.teacher.look };
    const pick = (a: string[], re: RegExp) => { const f = a.filter((x) => re.test(x)); return r.pick(f.length ? f : a); };
    return { body: pick(parts.body, /Body_0[1-4]/), eyes: r.pick(parts.eyes), outfit: pick(parts.outfit, /Outfit_(0[1-9]|1[0-9])_/), hair: pick(parts.hair, /_0[1-6]\.png$/) };
  }

  /** 請家長到辦公室談話 */
  callParent(h: Agent, k: Kid) {
    const look = this.parentLook();
    const p: Agent = { id: 'P:' + k.no, x: this.map.gate.x, y: this.map.gate.y, dir: 1, anim: 'idle', present: true, state: 'normal', look };
    this.visitors.push(p);
    this.addLog('discipline', [k.no], `${this.callName(k)} 的家長被請到學校，到辦公室談話。`);
    note(k, '爸媽被請來學校了……回家一定會被罵。', 5);
    newGossip(this, `{${k.no}}的家長被請來學校了！`, [k.no], this.nearby(k, 10));
    scene(this, `${this.callName(k)} 的家長被請到學校`, 7, [k.no]);
    k.task = { kind: 'summoned', label: '在辦公室等家長來', phase: 'do', until: Infinity, face: 1 };
    const spot = { x: h.x + 1.2, y: h.y + 0.6 };
    this.setTask(p, { kind: 'parentMeet', label: '到辦公室和老師談話', dest: isWalkable(this.map, Math.floor(spot.x), Math.floor(spot.y)) ? spot : { x: h.x, y: h.y + 1.4 }, phase: 'go', until: Infinity, fn: () => {
      p.dir = this.faceDir(p, h); h.dir = this.faceDir(h, p);
      const steps: [number, Agent, string][] = [
        [0, p, '老師您好，我是' + this.callName(k) + '的家長。'],
        [2.5, h, '您好，今天' + this.callName(k) + '在學校跟同學起了很大的衝突……'],
        [6, p, '真的很不好意思，給老師添麻煩了。'],
        [9, h, '我們一起多注意他，回家也跟他聊一聊。'],
        [12, p, '好的，回家我會好好跟他說。'],
        [14.5, k, '……對不起。'],
      ];
      for (const [dt, who, text] of steps) this.later.push({ at: this.clock + dt, fn: () => { if (who.present) this.sayText(who, text, 3.5); } });
      this.later.push({ at: this.clock + 17, fn: () => {
        k.task = undefined; k.mood = clamp(k.mood - 10, 0, 100);
        this.setTask(p, { kind: 'visitorLeave', label: '離開學校', dest: { ...this.map.gate }, phase: 'go', until: Infinity });
        if (h.task?.label === '處理學生衝突') this.toOffice(h);
      } });
    } });
  }

  /** 辦公室聊天：學生的事、課務 */
  staffChat(t: Agent, o?: Agent) {
    if (!o || !o.present) { this.toOffice(t); return; }
    const r = this.rng;
    t.dir = this.faceDir(t, o); o.dir = this.faceDir(o, t);
    const pick = (): Kid => {
      const fought = this.kids.filter((k) => (this.offenses[k.no] ?? 0) > 0);
      return r.pick(fought.length && r.chance(0.4) ? fought : this.kids);
    };
    const tp = r.pick(STAFF_TALK.filter((x) => !x.fought || Object.keys(this.offenses).length));
    const k = tp.fought ? this.kids.find((x) => (this.offenses[x.no] ?? 0) > 0) ?? pick() : pick();
    const fill = (x: string) => x.replace(/\{k\}/g, this.callName(k));
    this.sayText(t, fill(tp.open));
    const rr = r.pick(tp.replies);
    const [ans, back] = typeof rr === 'string' ? [rr, undefined] : rr;
    this.later.push({ at: this.clock + 2.2, fn: () => { if (o.present) this.sayText(o, fill(ans)); } });
    if (back) this.later.push({ at: this.clock + 4.4, fn: () => { if (t.present) this.sayText(t, fill(back)); } });
    this.later.push({ at: this.clock + 7, fn: () => { if (t.task?.kind === 'visitTalk') this.toOffice(t); } });
  }

  /** 校長巡堂：走一圈再回辦公室 */
  principalRoam(t: Agent) {
    const r = this.rng;
    const m = this.map;
    const up = { x: r.range(30, 76), y: 21 };
    const routes: Pt[][] = [
      [{ x: 30, y: 21 }, { x: 23, y: 32 }, { x: 12, y: m.door.y + 2 }, { x: 36, y: m.door.y + 2 }, { x: 23, y: 21 }],
      [up, { x: 76, y: 21 }, { x: 30, y: 21 }],
      [{ x: 23, y: 21 }, { x: 23, y: m.door.y + 2 }, { x: 26, y: m.door.y + 10 }, { x: 18, y: m.door.y + 14 }, { x: 26, y: m.door.y + 6 }, { x: 23, y: 21 }],
    ];
    const route = r.pick(routes).map((p) => ({ ...p }));
    const first = route.shift()!;
    this.setTask(t, { kind: 'roam', label: '巡堂', dest: first, phase: 'go', until: Infinity, route });
  }

  greetCd: Record<string, number> = {};
  greetPrincipal(t: Agent) {
    const st = this.seg?.type;
    if (st === 'class' || st === 'nap') return;
    for (const k of this.kids) {
      if (!k.present || k.state !== 'normal' || this.dist(k, t) > 2.5 || (this.greetCd[k.no] ?? 0) > this.clock) continue;
      this.greetCd[k.no] = this.clock + 150;
      if (this.rng.chance(0.6)) { this.sayText(k, '校長好！', 2.5); k.dir = this.faceDir(k, t); }
    }
  }

  /** 剛上課：有人問能不能去廁所、裝水，老師可能拒絕 */
  askToGoOut() {
    const seg = this.seg;
    if (seg?.type !== 'class' || this.test) return;
    const t = this.lead;
    const r = this.rng;
    let n = 0;
    for (const no of ASK_OUT) {
      const k = this.kid(no);
      if (!k?.present || k.task?.kind !== 'class' || k.task.phase !== 'do' || !r.chance(0.12) || n >= 2) continue;
      n++;
      const water = r.chance(0.4);
      const delay = n * 3;
      this.later.push({ at: this.clock + delay, fn: () => {
        this.sayText(k, water ? '老師，我可以去裝水嗎？' : '老師，我可以去上廁所嗎？');
        const harsh = this.leadProfile?.harsh ?? 1;
        const no = r.chance(clamp(0.25 * harsh, 0.1, 0.6));
        this.later.push({ at: this.clock + 1.8, fn: () => {
          this.sayText(t, no ? r.pick(water ? ['下課怎麼不去裝？', '等一下再去。'] : ['下課怎麼不去？', '忍一下，快下課了。']) : r.pick(['快去快回。', '好，去吧。']));
          this.later.push({ at: this.clock + 1.8, fn: () => {
            if (no) { this.sayText(k, r.pick(['喔……', '好啦……', '可是我很急欸……'])); k.mood = clamp(k.mood - 3, 0, 100); return; }
            if (k.task?.kind !== 'class') return;
            if (water) this.setTask(k, { kind: 'water', label: '上課中去裝水', dest: { x: this.map.water.x + r.range(-0.6, 0.6), y: this.map.water.y }, phase: 'go', until: this.clock + 60, face: 1, back: true });
            else this.goToilet(k, '上課中去上廁所', true);
          } });
        } });
      } });
    }
  }

  /** 自然老師問導師能不能讓學生先回去吃飯 */
  askEarlyLunch(t: Agent) {
    t.dir = this.faceDir(t, this.teacher);
    this.sayText(t, '老師，可以讓他們先回去吃飯嗎？');
    this.later.push({ at: this.clock + 2, fn: () => {
      this.sayText(this.teacher, this.rng.pick(['好啊，讓他們先回來吧。', '可以啊，謝謝老師。']));
      this.later.push({ at: this.clock + 2, fn: () => {
        for (const k of this.kids) if (k.present && k.state === 'normal' && (k.task?.kind === 'class' || !k.task)) {
          const s = this.map.seats[k.no];
          this.setTask(k, { kind: 'earlyBack', label: '自然課提早下課，回教室準備吃飯', dest: { x: s.x, y: s.y }, phase: 'go', until: Infinity, face: 1, doAnim: 'desk' });
        }
        this.addLog('class', [], '自然老師讓大家提早回教室準備吃飯。');
        this.toOffice(t);
      } });
    } });
  }

  /** 科任老師在辦公室的位子 */
  officeSeat(t: Agent): Pt {
    const i = Math.max(0, TEACHERS.findIndex((x) => x.id === t.id));
    return this.map.officeSeats[i % this.map.officeSeats.length];
  }
  toOffice(t: Agent) {
    this.setTask(t, { kind: 'leaveRoom', label: '回辦公室', dest: { ...this.officeSeat(t) }, phase: 'go', until: Infinity, face: 1 });
  }

  teacherTo(p: Pt, label: string, who: Agent = this.teacher) {
    this.setTask(who, { kind: 'stand', label, dest: { ...p }, phase: 'go', until: Infinity });
  }

  moveAlong(a: Agent, dt: number, speed: number): boolean {
    const t = a.task!;
    if (!t.path || !t.path.length) return true;
    let budget = speed * dt;
    a.anim = 'walk';
    while (budget > 0 && t.path.length) {
      const p = t.path[0];
      const d = this.dist(a, p);
      if (d > 0.001) a.dir = this.faceDir(a, p);
      if (d <= budget) { a.x = p.x; a.y = p.y; budget -= d; t.path.shift(); }
      else { a.x += ((p.x - a.x) / d) * budget; a.y += ((p.y - a.y) / d) * budget; budget = 0; }
    }
    return t.path.length === 0;
  }

  faceDir(a: Pt, p: Pt): Dir {
    const dx = p.x - a.x, dy = p.y - a.y;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 0 : 2;
    return dy > 0 ? 3 : 1;
  }

  speedOf(k: Kid) {
    const agi = this.data(k.no).agi;
    // 基礎速度加上敏捷加成，不會差到兩倍
    let s = 1.7 + (agi - 10) * 0.025;
    if (k.stamina < 25) s *= 0.8;
    return clamp(s, 1.3, 2.3);
  }

  // ---------- 學生每一步 ----------
  updateKid(k: Kid, dt: number) {
    if (k.bubble && k.bubble.until < this.clock) k.bubble = undefined;
    if (!k.present) {
      if (k.hiddenUntil !== undefined) {
        if (this.clock >= k.hiddenUntil) {
          k.present = true; k.hiddenUntil = undefined; k.task = undefined;
          if (k.lateReason === 'hide') {
            if (this.seg?.type === 'class') { k.lateClass = true; this.sayText(k, '咦？已經上課了？！', 2.5); }
            else k.lateReason = undefined;
          }
        }
        return;
      }
      if (k.away || this.tripOut) return;
      if (this.seg?.type !== 'leave' && this.seg?.type !== 'after' && k.arriveAt !== undefined && this.minute >= k.arriveAt && this.seg) this.arrive(k);
      return;
    }
    this.updateBody(k, dt);
    this.updateNeeds(k, dt);
    if (k.state !== 'normal') return;
    if (!k.task) this.decide(k);
    const t = k.task;
    if (!t) return;
    if (t.phase === 'go') {
      if (t.target?.startsWith('T')) {
        const tt = this.agent(t.target);
        if (!tt?.present) { k.task = undefined; return; }
        if (this.dist(k, tt) < 1.4) {
          t.phase = 'do'; t.until = this.clock + this.rng.range(10, 20); t.next = this.clock;
          if (t.kind === 'signLog') { t.until = this.clock + 4; signLogMeet(this, k, tt); }
          return;
        }
        if (!t.path?.length || (t.next ?? 0) < this.clock) { t.next = this.clock + 1.5; t.path = findPath(this.map, k.x, k.y, tt.x, tt.y) ?? []; }
        this.moveAlong(k, dt, this.speedOf(k));
        if (this.clock > t.until) k.task = undefined;
        return;
      }
      if (t.target && !NON_AGENT_TARGET.has(t.kind)) {
        const o = this.agent(t.target);
        if (!o || !o.present || o.state !== 'normal') { k.task = undefined; return; }
        if (this.dist(k, o) < 1.3) { this.meet(k, o as Kid, t); return; }
        if (!t.path?.length || (t.next ?? 0) < this.clock) { t.next = this.clock + 1.5; t.path = findPath(this.map, k.x, k.y, o.x, o.y) ?? []; }
        this.moveAlong(k, dt, this.speedOf(k));
        if (this.clock > t.until) k.task = undefined;
        return;
      }
      if (this.moveAlong(k, dt, t.kind === 'race' ? t.lap ?? this.speedOf(k) : this.speedOf(k))) this.arrived(k, t);
      if (this.clock > t.until + 30) k.task = undefined;
      return;
    }
    if (t.phase === 'wait') { k.anim = 'idle'; const o = this.agent(t.target); if (o) k.dir = this.faceDir(k, o); if (this.clock > t.until) k.task = undefined; return; }
    this.doing(k, t, dt);
  }

  arrive(k: Kid) {
    k.present = true;
    k.x = this.map.gate.x + this.rng.range(-1, 1); k.y = this.map.gate.y;
    const seg = this.seg!;
    const late = seg.type !== 'arrive';
    if (late) {
      this.say(k, 'late', undefined, 4);
      this.addLog('late', [k.no], `${this.callName(k)} 遲到了，${this.clockText()} 才到學校。`);
    } else if (this.rng.chance(0.3)) this.say(k, 'arrive');
    if (seg.type === 'class') this.sendToClass(k, seg.subject === '體育');
    else if (seg.type === 'nap') this.toSeat(k, 'nap', '午休', seg.real);
    else this.toSeat(k, 'settle', '到教室放書包', 60);
    // 交作業
    k.hw.push(k.hwReady);
    if (k.hw.length > 20) k.hw.shift();
    if (!k.hwReady) {
      this.later.push({ at: this.clock + 20, fn: () => {
        if (!k.present) return;
        const t = this.teacher;
        if (this.rng.chance(0.7)) {
          this.say(t, 'scoldHw', k);
          k.mood = clamp(k.mood - 6, 0, 100);
          this.addLog('homework', [k.no], `${this.callName(k)} 沒有交作業。`);
          note(k, '早上沒交作業，被老師念了。', 1.2);
        }
      } });
    }
    // 早上的小考沒考到要補考
    if (late && this.semWeek >= 2 && MORNING_QUIZ[this.weekday] && !k.tookQuiz) {
      k.tookQuiz = true;
      const subj = MORNING_QUIZ[this.weekday];
      this.later.push({ at: this.clock + 30, fn: () => { const s = this.grade(k, subj, 'quiz', 4); this.addLog('test', [k.no], `${this.callName(k)} 補考${subj}小考，${s} 分。`); } });
    }
  }

  updateNeeds(k: Kid, dt: number) {
    const d = this.data(k.no);
    const m = dt / 60; // 每現實分鐘
    const t = k.task;
    const active = t?.kind === 'sport' || t?.kind === 'pe' || t?.kind === 'rough' || t?.kind === 'playground';
    const resting = t?.kind === 'nap' || t?.kind === 'deskNap' || (t?.kind === 'class' && t.doAnim === 'deskSleep');
    // 力量決定體力：力量低的人玩得太瘋會很累
    const drain = active ? 2.6 * (1.45 - d.str * 0.03) : k.anim === 'walk' ? 0.8 : 0.45;
    k.stamina = clamp(k.stamina + (resting ? 6 : -drain) * m, 0, 100);
    k.satiety = clamp(k.satiety - 0.9 * m, 0, 100);
    k.anger = clamp(k.anger - d.calm * 4 * dt, 0, 100);
    // 心情慢慢回到基準，緩和速度快的人恢復比較快
    const base = 65 + (k.satiety < 25 ? -10 : 0) + (k.stamina < 20 ? -8 : 0);
    k.mood = clamp(k.mood + (base - k.mood) * 0.02 * d.calm * dt, 0, 100);
    if (k.cryUntil && this.clock > k.cryUntil) { k.cryUntil = undefined; }
  }

  updateBody(k: Kid, dt: number) {
    if (k.state === 'down' && k.downUntil !== undefined && this.clock >= k.downUntil) { k.state = 'normal'; k.anim = 'idle'; k.downUntil = undefined; k.task = undefined; }
    if (k.state !== 'flying' || !k.flight) return;
    const f = k.flight;
    k.x += f.vx * dt; k.y += f.vy * dt;
    f.vz -= 30 * dt; f.z += f.vz * dt;
    if (k.x < 0.5 || k.x > this.map.w - 0.5) { f.vx *= -0.5; k.x = clamp(k.x, 0.5, this.map.w - 0.5); }
    if (k.y < 0.8 || k.y > this.map.h - 0.2) { f.vy *= -0.5; k.y = clamp(k.y, 0.8, this.map.h - 0.2); }
    if (f.z <= 0) this.land(k);
  }

  /** 去廁所：進隔間躲一下再出來 */
  goToilet(k: Kid, label: string, back = false) {
    const p = this.rng.pick(this.map.toilets);
    this.setTask(k, { kind: 'toilet', label, dest: { x: p.x + this.rng.range(-0.2, 0.2), y: p.y }, phase: 'go', until: this.clock + 120, face: 1, back });
  }

  goGetLunch(k: Kid) {
    this.setTask(k, { kind: 'getLunch', label: '去拿午餐', dest: { x: this.map.lunchTable.x + this.rng.range(-1.5, 1.5), y: this.map.lunchTable.y + this.rng.range(0, 1.2) }, phase: 'go', until: this.clock + 200 });
  }

  /** 12 午休帶棉被，在座位旁或教室空地躺著睡 */
  floorNap(k: Kid, dur: number, near?: Pt) {
    const s = this.map.seats[k.no];
    const home = this.map.rooms.home;
    const taken = (x: number, y: number) => this.kids.some((o) => o !== k && o.present && Math.hypot(o.x - x, o.y - y) < 0.8);
    const cands: Pt[] = near ? [{ x: near.x + 1, y: near.y }, { x: near.x - 1, y: near.y }, { x: near.x, y: near.y + 1 }, { x: near.x + 1, y: near.y + 1 }] : [{ x: s.x + 1, y: s.y }, { x: s.x - 1, y: s.y }, { x: s.x + 1, y: s.y + 1 }];
    for (let i = 0; i < 12; i++) cands.push(this.randomIn({ x0: home.x0 + 1, y0: home.y1 - 2, x1: home.x1 - 6, y1: home.y1 }));
    const spot = cands.find((p) => isWalkable(this.map, Math.floor(p.x), Math.floor(p.y)) && !taken(p.x, p.y)) ?? s;
    this.setTask(k, { kind: 'floorNap', label: '帶棉被躺在地上睡午覺', dest: { x: spot.x, y: spot.y }, phase: 'go', until: this.clock + dur, face: 3, doAnim: 'sleep' });
  }

  /** 到達目的地 */
  arrived(k: Kid, t: Task) {
    t.phase = 'do';
    if (t.face !== undefined) k.dir = t.face;
    k.anim = 'idle';
    switch (t.kind) {
      case 'class':
        if (k.lateClass) {
          k.lateClass = false;
          const lead = this.lead;
          this.later.push({ at: this.clock + 1, fn: () => {
            this.say(lead, 'scoldLateClass', k);
            const hid = k.lateReason === 'hide';
            this.later.push({ at: this.clock + 1.8, fn: () => { if (hid) this.sayText(k, '我玩鬼抓人躲在廁所，沒聽到鐘聲……', 3); else this.say(k, 'lateClassReply'); } });
          } });
          this.addLog('late', [k.no], k.lateReason === 'hide' ? `${this.callName(k)} 玩鬼抓人躲在廁所，沒發現上課，遲到了。` : `${this.callName(k)} 下課打球打太久，上課遲到了。`);
          if (k.lateReason === 'hide') { note(k, '玩鬼抓人躲在廁所，結果上課遲到被罵。', 2); scene(this, `${this.callName(k)} 玩鬼抓人躲在廁所，沒發現已經上課`, 3, [k.no]); }
          k.lateReason = undefined;
          stat(k, 'late'); note(k, '打球打太久，上課遲到被唸。', 1.2);
        }
        break;
      case 'getLunch': {
        // 12 會端著飯去 17 的座位旁邊吃
        const f = this.kid('17');
        if (k.no === '12' && f?.present) {
          const s = this.map.seats['17'];
          this.setTask(k, { kind: 'eat', label: `在 ${this.callName(f)} 的座位旁邊吃飯`, dest: { x: s.x + 1, y: s.y }, phase: 'go', until: this.clock + 9999, face: 2, doAnim: 'idle' });
          return;
        }
        this.toSeat(k, 'eat', '吃午餐', 9999);
        return;
      }
      case 'summoned':
        k.dir = 1; t.fn?.();
        return;
      case 'getItem':
        itemArrived(this, k, Number(t.target));
        return;
      case 'race':
        t.fn?.();
        return;
      case 'goAfter':
        afterArrived(this, k);
        return;
      case 'deliverLog':
        deliverLogArrived(this, k);
        return;
      case 'hideToilet':
        hideArrived(this, k);
        return;
      case 'hwCheck':
        hwChecked(this, k);
        return;
      case 'toilet':
        // 進隔間
        k.present = false; k.hiddenUntil = this.clock + this.rng.range(6, 14); k.task = undefined;
        return;
      case 'water':
        t.until = this.clock + this.rng.range(3, 6);
        k.anim = 'pickup';
        return;
      case 'trash':
        t.until = this.clock + 4; k.anim = 'pickup';
        if (this.rng.chance(0.5)) this.say(k, 'chores');
        return;
      case 'goAway':
        // 走出地圖：去隔壁班、去辦公室
        k.away = { x: k.x, y: k.y }; k.present = false; k.task = undefined;
        if (k.no === '15') note(k, '下課跑去隔壁班找蘇欣扉。', 0.8);
        return;
      case 'goHome':
        k.present = false;
        if (this.rng.chance(0.3)) this.say(k, 'goHome');
        return;
      case 'settle':
        t.until = this.clock + this.rng.range(3, 8);
        break;
      case 'pe':
        t.until = this.clock + 9999;
        break;
    }
  }

  /** 正在做事 */
  doing(k: Kid, t: Task, dt: number) {
    const seg = this.seg;
    const p = this.prof(k.no);
    const d = this.data(k.no);
    k.anim = t.doAnim ?? 'idle';
    if (itemTick(this, k, dt)) return;
    if (afterTick(this, k)) return;
    if (tagTick(this, k, dt)) return;
    if (sciChatTick(this, k)) return;
    switch (t.kind) {
      case 'class':
      case 'test': {
        k.dir = 1;
        if (t.kind === 'test') {
          k.anim = 'desk';
          k.focus = clamp(0.55 + (d.int - 10) * 0.015 + (k.cmd?.kind === 'study' ? 0.2 : 0), 0, 1);
          if (this.clock >= k.nextCheck) { k.nextCheck = this.clock + this.rng.range(15, 30); if (this.rng.chance(0.3)) this.say(k, 'test'); }
          break;
        }
        this.classTick(k, t, dt);
        return;
      }
      case 'pe': {
        k.anim = 'walk';
        if ((t.next ?? 0) < this.clock || !t.path?.length) {
          t.next = this.clock + this.rng.range(2, 5);
          const area = areaOf(k.x, k.y) === 'playground' && k.x > 30 ? this.map.soccer : this.map.court;
          const dest = this.randomIn(area);
          t.path = findPath(this.map, k.x, k.y, dest.x, dest.y) ?? [];
          if (this.rng.chance(0.15)) { this.say(k, 'sport'); this.fx(area === this.map.court ? 'basketball' : 'handball', k.x, k.y - 0.5); }
        }
        this.moveAlong(k, dt, this.speedOf(k) * 0.9);
        k.focus = clamp(0.5 + (d.str + d.agi - 20) * 0.02, 0, 1);
        return;
      }
      case 'eat':
        k.dir = t.face ?? 1; k.anim = t.doAnim ?? 'desk';
        if (!t.next) { t.next = this.clock + this.rng.range(50, 90); if (this.menu && this.rng.chance(0.6)) this.later.push({ at: this.clock + this.rng.range(4, 25), fn: () => { if (k.task?.kind === 'eat') dishComment(this, k); } }); else this.say(k, 'eat'); }
        k.satiety = clamp(k.satiety + 1.2 * dt, 0, 100);
        if (this.clock >= t.next) { k.task = undefined; if (this.prof(k.no).brk.snack) { this.say(k, 'snack'); } }
        return;
      case 'nap':
        k.dir = 1; k.anim = 'deskSleep';
        // 頑皮的人午休也不安分
        if (p.cls.leaveSeat && this.clock >= k.nextCheck) {
          k.nextCheck = this.clock + this.rng.range(15, 30);
          if (this.rng.chance(p.cls.leaveSeat * 0.8)) this.misbehave(k, 'leaveSeat');
        }
        return;
      case 'settle':
        if (this.clock >= t.until) k.task = undefined;
        return;
      case 'dawdle':
        k.anim = t.doAnim ?? 'idle';
        if (this.clock >= k.nextCheck) { k.nextCheck = this.clock + this.rng.range(10, 18); if (this.rng.chance(0.4)) this.say(k, 'dawdle'); }
        if (this.clock >= t.until) this.goGetLunch(k);
        return;
      case 'broadcast': {
        // 11 先講，13 接著講
        k.anim = 'idle'; k.dir = 1;
        if (t.next === undefined) { t.next = this.clock + (k.no === '11' ? 2 : 6); t.lap = 0; t.until = this.clock + 70; }
        if (this.clock >= t.next) {
          const lines = ['各位同學午安，現在是午間廣播時間。', '今天的午餐要吃光光喔。', '提醒大家，吃完飯記得刷牙。', '請大家把垃圾和回收分類好。', '午休時間請保持安靜。', '以上，午間廣播結束，謝謝大家。'];
          const i = (t.lap ?? 0) * 2 + (k.no === '11' ? 0 : 1);
          if (i < lines.length) { this.sayText(k, '（廣播）' + lines[i], 4); this.fx('music', k.x, k.y - 1.8); }
          t.lap = (t.lap ?? 0) + 1; t.next = this.clock + 8;
        }
        if (this.clock >= t.until) this.goGetLunch(k);
        return;
      }
      case 'sweepArea': {
        const r = this.rng;
        const c = t.route?.[0] ?? { x: k.x, y: k.y };
        if (t.path?.length) { k.anim = 'walk'; this.moveAlong(k, dt, 0.9); }
        else {
          k.anim = 'pickup';
          if ((t.next ?? 0) < this.clock) {
            t.next = this.clock + r.range(3, 6);
            for (let i = 0; i < 6; i++) {
              const p = { x: c.x + r.range(-2.5, 2.5), y: c.y + r.range(-1.8, 1.8) };
              if (!isWalkable(this.map, Math.floor(p.x), Math.floor(p.y)) || areaOf(p.x, p.y) !== areaOf(c.x, c.y)) continue;
              t.path = findPath(this.map, k.x, k.y, p.x, p.y, 1500) ?? [];
              break;
            }
            if (r.chance(0.12)) this.sayText(k, r.pick(['（掃地）', '落葉好多……', '好早喔……', '（打哈欠）', k.no === '09' ? '造孽啊，走廊好髒。' : '掃完了沒？']), 2.5);
          }
        }
        if (this.clock >= t.until) k.task = undefined;
        return;
      }
      case 'water': case 'trash':
        k.anim = 'pickup';
        if (this.clock >= t.until) k.task = undefined;
        return;
      case 'sweep':
        k.anim = 'pickup';
        if (this.clock >= k.nextCheck) {
          k.nextCheck = this.clock + this.rng.range(4, 7);
          const p = this.randomIn({ x0: k.x - 2, y0: k.y - 1.5, x1: k.x + 2, y1: k.y + 1.5 });
          if (this.inClassroom(p)) { k.x = p.x; k.y = p.y; }
          if (this.rng.chance(0.25)) this.sayText(k, this.rng.pick(['（掃地）', '地上好多屑屑……', k.no === '09' ? '造孽啊，掃好久……' : '掃好久喔……']), 2.5);
        }
        if (this.clock >= t.until) k.task = undefined;
        return;
      case 'floorNap':
        k.dir = 3; k.anim = 'sleep';
        if (this.clock >= k.nextCheck) { k.nextCheck = this.clock + this.rng.range(10, 16); this.fx('zzz', k.x, k.y - 1); }
        return;
      case 'wander':
        if (this.clock >= t.until) {
          k.task = undefined;
          if (seg?.type === 'class' || seg?.type === 'nap') this.toSeat(k, seg.type === 'nap' ? 'nap' : 'class', '回座位', 400);
        }
        return;
      case 'cry':
        k.anim = 'idle';
        if (this.clock >= t.until) { k.task = undefined; }
        if ((t.next ?? 0) < this.clock) { t.next = this.clock + 3; this.fx('tears', k.x, k.y - 1.7); }
        return;
    }
    // 下課活動
    this.breakTick(k, t, dt);
  }

  /** 上課時：專注、搗蛋、被老師抓 */
  classTick(k: Kid, t: Task, _dt: number) {
    const seg = this.seg;
    const p = this.prof(k.no);
    const d = this.data(k.no);
    const sleeping = t.doAnim === 'deskSleep';
    const tp = this.leadProfile;
    const fan = tp?.fans?.[k.no] ?? 0, hater = tp?.haters?.[k.no] ?? 0;
    const mode = this.classMode && this.classMode.until > this.clock ? this.classMode.kind : undefined;
    k.anim = t.doAnim ?? (mode === 'tablet' ? 'phone' : 'desk');
    let focus = 0.62 + (d.int - 12) * 0.012 + fan * 0.15 - hater * 0.15 + (mode ? 0.08 : 0);
    if (k.stamina < 40) focus -= (40 - k.stamina) / 100;
    if (k.cmd?.kind === 'study') focus += 0.25;
    if (k.mood < 35) focus -= 0.1;
    if (sleeping) focus = 0.05;
    if (t.label.startsWith('（')) focus -= 0.2; // 正在做小動作
    k.focus = clamp(k.focus + (clamp(focus, 0, 1) - k.focus) * 0.05, 0, 1);
    if (this.clock < k.nextCheck) return;
    k.nextCheck = this.clock + this.rng.range(10, 18);
    if (t.label.startsWith('（')) { t.label = `上${seg?.subject ?? '課'}`; t.doAnim = 'desk'; }
    if (sleeping && this.rng.chance(0.25)) { t.doAnim = 'desk'; t.label = `上${seg?.subject ?? '課'}`; return; }
    if (k.cmd?.kind === 'study' && this.rng.chance(0.85)) return;
    const afternoon = (seg?.period ?? 0) >= 5;
    const r = this.rng;
    // 科任老師的課：喜歡的課比較乖，討厭的課（美勞、本土）比較會吵、會睡
    const gk = gv(k);
    const mis = (tp?.misbehave ?? 1) * (1 + hater * 0.8) * (this.classStyle === 'serious' ? 0.7 : 1) * (1 - gk * 0.55);
    // 成長中的孩子偶爾會看得出來在忍耐
    if (gk >= 0.15 && issueOf(this, k) === 'move' && r.chance(0.04)) { this.sayText(k, r.pick(['（忍住，坐好……）', '（不能亂跑……）', '（專心、專心）']), 2.5); this.fx('sparkle', k.x, k.y - 1.2); return; }
    const slp = (tp?.sleep ?? 1) * (1 + hater * 0.8) * (this.lessonRoom === 'av' ? 1.6 : 1) * (1 - Math.max(0, gk) * 0.5);
    const sleepP = ((p.cls.sleep ?? 0) + (afternoon ? p.cls.sleepAfternoon ?? 0 : 0) + (p.cls.sleepSubjects?.[seg?.subject ?? ''] ?? 0) + (k.stamina < 25 ? 0.15 : 0) + (slp > 1 ? 0.025 * (slp - 1) : 0)) * slp + (k.cmd?.kind === 'sleep' ? 1 : 0);
    if (!sleeping && r.chance(sleepP)) { this.misbehave(k, 'sleep'); return; }
    if (p.cls.leaveSeat && r.chance(p.cls.leaveSeat * mis)) { this.misbehave(k, 'leaveSeat'); return; }
    if (p.cls.shout && r.chance(p.cls.shout * mis)) { this.misbehave(k, 'shout'); return; }
    if (p.cls.chat && r.chance(p.cls.chat.p * mis)) {
      const mate = this.kid(r.pick(p.cls.chat.with));
      if (mate?.present && mate.task?.kind === 'class') { this.misbehave(k, 'chat', mate); return; }
    }
    // 不喜歡的課，平常乖的人也會跟旁邊的人講話
    if (mis > 1 && r.chance(0.03 * (mis - 1))) {
      const mate = this.kids.find((o) => o !== k && o.present && o.task?.kind === 'class' && this.dist(o, k) < 2.5);
      if (mate) { this.misbehave(k, 'chat', mate); return; }
    }
    if (hater && r.chance(0.15)) { this.say(k, 'bored'); k.mood = clamp(k.mood - 2, 0, 100); return; }
    if (p.cls.fidget && r.chance(p.cls.fidget * mis)) { this.misbehave(k, 'fidget'); return; }
    if (p.cls.spaceOut && r.chance(p.cls.spaceOut)) { t.label = '（發呆）'; k.focus -= 0.1; this.say(k, 'spaceOut'); return; }
  }

  /** 上課搗蛋，老師可能會發現。幸運越高越不容易被抓到 */
  misbehave(k: Kid, kind: 'leaveSeat' | 'shout' | 'chat' | 'sleep' | 'fidget', mate?: Kid) {
    stat(k, 'mischief');
    const t = k.task;
    const d = this.data(k.no);
    const r = this.rng;
    let detect = { leaveSeat: 0.65, shout: 0.75, chat: 0.35, sleep: 0.45, fidget: 0.2 }[kind];
    detect *= clamp(1.15 - d.luk * 0.035, 0.35, 1.1);
    detect *= (this.leadProfile?.detect ?? 1) * (this.classStyle === 'serious' ? 1.3 : 1);
    const nearTeacher = this.dist(this.lead, k) < 5;
    if (nearTeacher) detect *= 1.2;
    let label = '';
    switch (kind) {
      case 'leaveSeat': {
        const spot = nearestWalkable(this.map, k.x + r.range(-5, 5), k.y + r.range(-3, 3));
        label = '離開座位亂跑';
        if (spot && this.inLessonRoom({ x: spot.x + 0.5, y: spot.y + 0.5 })) this.setTask(k, { kind: 'wander', label, dest: { x: spot.x + 0.5, y: spot.y + 0.5 }, phase: 'go', until: this.clock + r.range(6, 12) });
        if (r.chance(0.4)) this.say(k, 'shout');
        break;
      }
      case 'shout':
        label = '在課堂上大叫';
        this.say(k, 'shout', undefined, 3);
        this.fx('shout', k.x, k.y - 1.8);
        for (const o of this.kids) if (o !== k && o.present && this.dist(o, k) < 4) o.focus = clamp(o.focus - 0.08, 0, 1);
        break;
      case 'chat':
        label = `和 ${this.callName(mate!)} 聊天`;
        if (mate) this.converse(k, mate); else this.say(k, 'chatClass');
        if (mate) { mate.focus -= 0.08; k.together[mate.no] = (k.together[mate.no] ?? 0) + 1; }
        if (t) { t.label = '（' + label + '）'; }
        break;
      case 'sleep':
        label = '上課睡覺';
        if (t) { t.doAnim = 'deskSleep'; t.label = '（上課睡覺）'; }
        this.say(k, 'sleep', undefined, 6);
        break;
      case 'fidget':
        label = '偷玩東西';
        if (t) t.label = '（偷玩東西）';
        this.say(k, 'fidget');
        break;
    }
    k.focus = clamp(k.focus - 0.15, 0, 1);
    // 07 會被 01 影響分心
    for (const o of this.kids) if (o !== k && o.present && this.prof(o.no).cls.distractedBy === k.no && (kind === 'shout' || kind === 'leaveSeat')) {
      o.focus = clamp(o.focus - 0.2, 0, 1);
      this.later.push({ at: this.clock + 1, fn: () => { o.bubble = { text: '哈哈哈！', until: this.clock + 2 }; } });
    }
    // 17 看到 01 搗蛋會變成大象踩扁他
    for (const o of this.kids) if (o !== k && o.present && this.prof(o.no).elephantOn?.includes(k.no) && (kind === 'shout' || kind === 'leaveSeat') && this.clock > (this.cooldown.elephant ?? 0) && r.chance(0.25)) {
      this.cooldown.elephant = this.clock + 2400;
      this.later.push({ at: this.clock + 1.2, fn: () => this.elephant(o, k) });
      return;
    }
    if (r.chance(detect)) this.later.push({ at: this.clock + r.range(1, 2.5), fn: () => this.scold(k, kind) });
  }

  scold(k: Kid, kind: string) {
    if (!k.present || this.seg?.type === 'break') return;
    stat(k, 'scolded');
    note(k, kind === 'sleep' ? '上課睡覺被老師抓到。' : kind === 'chat' ? '上課聊天被老師罵。' : '上課被老師罵了，好丟臉。', 1.3);
    const t = this.lead;
    const tp = this.leadProfile;
    const key = tp?.scoldKey ?? ({ leaveSeat: 'scoldLeave', shout: 'scoldShout', chat: 'scoldChat', sleep: 'scoldSleep', fidget: 'scoldPlay' }[kind] ?? 'scold');
    this.say(t, key, k);
    const harsh = tp?.harsh ?? 1;
    if (harsh > 1.2) {
      // 大聲警告：全班都嚇一跳
      this.fx('anger', t.x, t.y - 1.9);
      for (const o of this.kids) if (o.present && o !== k && this.inLessonRoom(o)) o.focus = clamp(o.focus + 0.05, 0, 1);
    }
    t.dir = this.faceDir(t, k);
    k.scolded++;
    const friend = this.prof(k.no).teacherFriend;
    k.mood = clamp(k.mood - (friend ? 3 : 8) * harsh, 0, 100);
    k.anger = clamp(k.anger + 5, 0, 100);
    k.focus = clamp(k.focus + 0.15, 0, 1);
    if (k.task?.kind === 'wander' || k.task?.kind === 'class' || k.task?.kind === 'nap') {
      const seg = this.seg;
      if (seg?.type === 'class' || seg?.type === 'nap') this.toSeat(k, seg.type === 'nap' ? 'nap' : 'class', seg.type === 'nap' ? '午休' : `上${seg.subject}`, 400);
    }
    if (k.scolded === 3) this.addLog('scold', [k.no], `${this.callName(k)} 今天已經被老師罵第三次了。`);
    else if (this.rng.chance(0.35)) this.addLog('scold', [k.no], `${this.callName(k)} ${kind === 'sleep' ? '上課睡覺' : kind === 'shout' ? '上課大叫' : kind === 'leaveSeat' ? '上課離開座位' : kind === 'chat' ? '上課聊天' : '上課偷玩東西'}，被老師罵了。`);
  }

  elephant(e: Kid, victim: Kid) {
    if (!e.present || !victim.present) return;
    this.say(e, 'elephant', victim);
    this.fx('elephant', victim.x, victim.y - 1, true);
    victim.state = 'down'; victim.anim = 'down'; victim.downUntil = this.clock + 5; victim.task = undefined;
    this.later.push({ at: this.clock + 2, fn: () => this.say(victim, 'flattened') });
    this.addLog('special', [e.no, victim.no], `${this.callName(victim)} 搗蛋，${this.callName(e)} 變成大象把他踩扁了！`);
    scene(this, `${this.callName(e)} 變成大象，把搗蛋的 ${this.callName(victim)} 踩扁`, 6, [e.no, victim.no]);
    newGossip(this, `{${victim.no}}被{${e.no}}變成的大象踩扁了！`, [victim.no], this.nearby(victim, 6), false);
    note(victim, `被 ${this.callName(e)} 變成的大象踩扁了……`, 3); note(e, `${this.callName(victim)} 又在搗蛋，我就把他踩扁了！`, 2.5);
    addRel(victim, e, -0.05);
  }

  hammer(h: Kid, victim: Kid) {
    this.say(h, 'hammer', victim);
    this.fx('hammer', victim.x, victim.y - 1, true);
    victim.state = 'down'; victim.anim = 'down'; victim.downUntil = this.clock + 5; victim.task = undefined;
    if (h.task?.target === victim.no) h.task = undefined;
    this.later.push({ at: this.clock + 2, fn: () => this.say(victim, 'flattened') });
    this.addLog('special', [h.no, victim.no], `${this.callName(victim)} 捉弄 ${this.callName(h)}，被超巨大武器揍扁了！`);
    scene(this, `${this.callName(h)} 拿出超巨大武器，把 ${this.callName(victim)} 揍扁`, 6, [h.no, victim.no]);
    newGossip(this, `{${victim.no}}被{${h.no}}的超巨大武器揍扁了！`, [victim.no], this.nearby(victim, 6), false);
    note(victim, `捉弄 ${this.callName(h)}，結果被超巨大武器揍扁了。`, 3); note(h, `${this.callName(victim)} 一直捉弄我，我忍不住了。`, 2.5);
    addRel(victim, h, -0.04);
  }

  // ---------- 下課 ----------
  /** 下課、午餐後、早自習時決定要做什麼 */
  decide(k: Kid) {
    const seg = this.seg;
    if (!seg) return;
    if (seg.type === 'class') {
      if (this.idleTask) { if (this.idleTask(k)) return; }
      else { this.sendToClass(k, seg.subject === '體育' && this.weather !== 'rain'); return; }
    }
    if (seg.type === 'nap') {
      if (this.napTeam.has(k.no)) { this.setTask(k, { kind: 'sport', label: '午休練手球', dest: this.randomIn(this.map.soccer), phase: 'go', until: this.clock + 60 }); return; }
      if (this.napSleep.has(k.no)) { this.toSeat(k, 'nap', '午休', seg.real); return; }
    }
    // 早自修：01、09 去田徑隊
    // 08:00 以前：打掃時間。01、09 掃教室和走廊，其他人掃校園
    if (seg.type === 'arrive' && this.clock < this.studyAt - 6 && !this.special) {
      const r = this.rng;
      const home = this.map.rooms.home;
      let zone: { x0: number; y0: number; x1: number; y1: number }, label: string;
      if (k.no === '01') { zone = { x0: home.x0 + 1, y0: home.y0 + 1, x1: home.x1 - 1, y1: home.y1 }; label = '打掃教室'; }
      else if (k.no === '09') { zone = { x0: 2, y0: this.map.door.y + 0.6, x1: 38, y1: this.map.door.y + 2.4 }; label = '打掃走廊'; }
      else {
        const zones = [
          { x0: 3, y0: this.map.court.y1 + 1, x1: 16, y1: this.map.gate.y - 2 },
          { x0: 17, y0: this.map.court.y0, x1: 29, y1: this.map.gate.y - 3 },
          { x0: 25, y0: this.map.teacherFront.y - 2, x1: 32, y1: this.map.door.y - 2 },
          { x0: 46, y0: this.map.door.y + 6, x1: 78, y1: this.map.gate.y - 4 },
        ];
        zone = r.pick(zones); label = '打掃校園';
      }
      let c = this.randomIn(zone);
      for (let i = 0; i < 8 && !isWalkable(this.map, Math.floor(c.x), Math.floor(c.y)); i++) c = this.randomIn(zone);
      this.setTask(k, { kind: 'sweepArea', label, dest: c, route: [{ ...c }], phase: 'go', until: this.studyAt, doAnim: 'pickup' });
      return;
    }
    if (seg.type === 'arrive' && TRACK.includes(k.no) && this.clock >= this.studyAt - 6 && this.clock < this.trackUntil - 10 && this.weather !== 'rain' && !this.special && this.weekday !== 1 && this.weekday !== 0) {
      this.setTask(k, { kind: 'track', label: '參加田徑隊（體育老師帶）', dest: { x: this.map.soccer.x0, y: this.map.soccer.y0 }, phase: 'go', until: this.trackUntil });
      return;
    }
    if (afterDecide(this, k)) return;
    if (this.assemblyOn && (seg.type === 'arrive' || seg.type === 'class')) { lineUp(this, k); return; }
    if (seg.type === 'arrive' && tuesdayDecide(this, k)) return;
    if (seg.type === 'leave' || seg.type === 'after') { this.setTask(k, { kind: 'goHome', label: '放學回家', dest: { ...this.map.gate }, phase: 'go', until: this.clock + 500 }); return; }
    const p = this.prof(k.no);
    const d = this.data(k.no);
    const r = this.rng;
    // 早自習和午餐時間只能在教室裡
    const indoorOnly = this.indoorNow;
    // 玩家的指令優先
    if (k.cmd && k.cmd.until > this.clock) {
      const c = k.cmd.kind;
      if (c === 'study') return this.seatAct(k, 'study', '認真讀書', 60);
      if (c === 'sleep') return this.seatAct(k, 'deskNap', '趴著睡覺', 45);
      if (c === 'seat') return this.seatAct(k, 'quiet', '乖乖坐在座位上', 40);
      if (c === 'play' && !indoorOnly) return this.startAct(k, r.chance(0.5) && k.no !== '07' ? 'sport' : 'playground');
    }
    if (itemDecide(this, k, indoorOnly)) return;
    const weights: [BreakAct, number][] = [];
    for (const [a, w] of Object.entries(p.brk) as [BreakAct, number][]) {
      let v = w;
      if (indoorOnly && (a === 'sport' || a === 'playground' || a === 'nextClass')) continue;
      if ((a === 'sport' || a === 'playground' || a === 'roughhouse') && k.stamina < 30) v *= 0.3;
      if (a === 'chat') v *= 0.6 + (100 - k.mood) / 200;
      weights.push([a, v]);
    }
    if (k.stamina < 25) weights.push(['nap', 0.8]);
    weights.push(['corridor', indoorOnly ? 0 : 0.15], ['chat', 0.2], ['toilet', seg.type === 'nap' ? 0 : 0.12], ['tag', indoorOnly ? 0 : 0.14], ['water', seg.type === 'nap' ? 0 : 0.08]);
    // 衝突：依衝突率、對象程度、怒氣
    if (d.conflict > 0) {
      for (const [no, tv] of Object.entries(d.targets)) {
        const o = this.kid(no);
        if (!o?.present || o.state !== 'normal') continue;
        const chance = d.conflict * tv.v * 0.004 * (0.5 + k.anger / 40) * (1 - gv(k) * 0.5);
        if (r.chance(chance)) return this.startConflict(k, o);
      }
    }
    const total = weights.reduce((s, [, w]) => s + w, 0);
    let x = r.next() * total;
    let act: BreakAct = 'quiet';
    for (const [a, w] of weights) { x -= w; if (x <= 0) { act = a; break; } }
    this.startAct(k, act);
  }

  seatAct(k: Kid, kind: string, label: string, dur: number, anim: Anim = 'desk') {
    const s = this.seatOf(k);
    this.setTask(k, { kind, label, dest: { ...s }, phase: 'go', until: this.clock + dur + 20, face: 1, doAnim: anim });
    if (k.task) k.task.until = this.clock + dur + this.dist(k, s) / 1.5;
  }

  startAct(k: Kid, act: BreakAct): void {
    const r = this.rng;
    const p = this.prof(k.no);
    const pickPartner = (list?: string[]) => {
      const cands = this.kids.filter((o) => o !== k && o.present && o.state === 'normal' && this.free(o) && this.reachable(o) && (!list || list.includes(o.no)));
      if (!cands.length) return undefined;
      cands.sort((a, b) => this.liking(k.no, b.no) - this.liking(k.no, a.no) + r.range(-0.3, 0.3));
      return cands[0];
    };
    switch (act) {
      case 'sport': {
        // 跟著已經在打球的人比較多的那邊
        const inCourt = (c: { x0: number; y0: number; x1: number; y1: number }) => this.kids.filter((o) => o.task?.kind === 'sport' && o.x >= c.x0 - 1 && o.x <= c.x1 + 1 && o.y >= c.y0 - 1 && o.y <= c.y1 + 1).length;
        const a = inCourt(this.map.court), b = inCourt(this.map.soccer);
        const c = a === b ? (r.chance(0.5) ? this.map.court : this.map.soccer) : r.chance(0.8) ? (a > b ? this.map.court : this.map.soccer) : (a > b ? this.map.soccer : this.map.court);
        this.setTask(k, { kind: 'sport', label: c === this.map.court ? '打籃球' : '打手球', dest: this.randomIn(c), phase: 'go', until: this.clock + r.range(60, 140) });
        return;
      }
      case 'playground': {
        const s = r.pick(this.map.playSpots);
        this.setTask(k, { kind: 'playground', label: `玩${s.label}`, dest: { x: s.p.x + r.range(-0.4, 0.4), y: s.p.y }, phase: 'go', until: this.clock + r.range(30, 70) });
        return;
      }
      case 'corridor':
        this.setTask(k, { kind: 'corridor', label: '在走廊閒晃', dest: { x: r.range(2, 38), y: this.map.door.y + r.range(1, 3) }, phase: 'go', until: this.clock + r.range(15, 35) });
        return;
      case 'toilet': return this.goToilet(k, '去上廁所');
      case 'tag': if (!startTag(this, k)) return this.startAct(k, 'chat'); return;
      case 'water':
        this.setTask(k, { kind: 'water', label: '去裝水', dest: { x: this.map.water.x + r.range(-0.6, 0.6), y: this.map.water.y }, phase: 'go', until: this.clock + 60, face: 1 });
        return;
      case 'chores': {
        // 05 自己跑去掃地、倒垃圾
        if (r.chance(0.5) && !indoorOnlyNow(this.seg)) {
          this.setTask(k, { kind: 'trash', label: '自己跑去倒垃圾', dest: { ...this.map.trashSpot }, phase: 'go', until: this.clock + 90, face: 2 });
        } else {
          const home = this.map.rooms.home;
          this.setTask(k, { kind: 'sweep', label: '自己跑去掃地', dest: this.randomIn({ x0: home.x0 + 1, y0: home.y0 + 1, x1: home.x1 - 1, y1: home.y1 }), phase: 'go', until: this.clock + r.range(30, 50), doAnim: 'pickup' });
        }
        return;
      }
      case 'nextClass':
        // 15 跑去隔壁班找蘇欣扉
        if (k.no === '15' && r.chance(0.5)) this.sayText(k, '我要去找蘇欣扉！', 3);
        this.setTask(k, { kind: 'goAway', label: '跑去隔壁班玩', dest: { ...this.map.nextClass }, phase: 'go', until: this.clock + 300 });
        return;
      case 'chat': {
        const stick = p.stick ? this.kid(p.stick) : undefined;
        const o = stick && stick.present && this.free(stick) && this.reachable(stick) ? stick : pickPartner(p.partners && r.chance(0.75) ? p.partners : undefined);
        if (!o) return this.seatAct(k, 'quiet', '坐著發呆', 20);
        return this.approach(k, o, 'chat', `找 ${this.callName(o)} 聊天`);
      }
      case 'question': {
        const o = pickPartner();
        if (!o) return this.seatAct(k, 'quiet', '坐著', 15);
        return this.approach(k, o, 'question', `問 ${this.callName(o)} 奇怪的問題`);
      }
      case 'roughhouse': {
        const o = pickPartner(p.roughhouse);
        if (!o) return this.startAct(k, 'chat');
        return this.approach(k, o, 'rough', `和 ${this.callName(o)} 打鬧`);
      }
      case 'tease': {
        const o = pickPartner(p.teases);
        if (!o) return this.startAct(k, 'chat');
        return this.approach(k, o, 'tease', `捉弄 ${this.callName(o)}`);
      }
      case 'care': {
        const o = this.kids.find((x) => this.prof(x.no).weak && x.present && x !== k && this.reachable(x));
        if (!o) return this.startAct(k, 'chat');
        return this.approach(k, o, 'care', `照顧 ${this.callName(o)}`);
      }
      case 'chess': {
        const mate = this.kid(p.stick);
        if (mate?.present && this.free(mate)) {
          // 兩個人一起在 11 號的座位下棋
          const host = k.no < mate.no ? k : mate;
          const s = this.seatOf(host);
          this.setTask(k, { kind: 'chess', label: `和 ${this.callName(mate)} 下象棋`, dest: k === host ? { ...s } : { x: s.x + 1, y: s.y }, phase: 'go', until: this.clock + r.range(60, 120), face: k === host ? 0 : 2, doAnim: 'idle' });
          this.setTask(mate, { kind: 'chess', label: `和 ${this.callName(k)} 下象棋`, dest: mate === host ? { ...s } : { x: s.x + 1, y: s.y }, phase: 'go', until: this.clock + r.range(60, 120), face: mate === host ? 0 : 2, doAnim: 'idle' });
          k.together[mate.no] = (k.together[mate.no] ?? 0) + 3; mate.together[k.no] = (mate.together[k.no] ?? 0) + 3;
          return;
        }
        return this.seatAct(k, 'read', '在座位上看書', r.range(40, 80));
      }
      case 'slime': {
        // 大家喜歡在 15 號的桌上玩史萊姆
        const host = this.kid('15');
        if (host?.present && k.no !== '15') {
          const s = this.seatOf(host);
          this.setTask(k, { kind: 'slime', label: `在 ${this.callName(host)} 的桌上玩史萊姆`, dest: { x: s.x + r.pick([-1, 1]), y: s.y + r.range(-0.2, 0.3) }, phase: 'go', until: this.clock + r.range(40, 80), doAnim: 'pickup' });
          return;
        }
        return this.seatAct(k, 'slime', '玩史萊姆', r.range(30, 60), 'pickup');
      }
      case 'read': return this.seatAct(k, 'read', '在座位上看書', r.range(40, 90));
      case 'violin': return this.seatAct(k, 'violin', '拉小提琴', r.range(40, 80), 'idle');
      case 'switch': {
        const o = pickPartner(p.partners);
        if (o) return this.approach(k, o, 'switchTalk', `和 ${this.callName(o)} 聊 Switch`);
        return this.seatAct(k, 'quiet', '坐著', 20);
      }
      case 'homework': return this.seatAct(k, 'homework', '寫補習班作業', r.range(50, 90));
      case 'snack': return this.seatAct(k, 'snack', '吃零食', r.range(30, 60));
      case 'nap': return this.seatAct(k, 'deskNap', '趴在桌上睡覺', r.range(40, 80), 'deskSleep');
      case 'teacher': {
        // 比較喜歡找社會老師、自然老師；導師偶爾才去找
        const lingering = (id: string) => this.staff.find((x) => x.id === id && x.present && x.task?.kind === 'linger');
        const resting = (id: string) => this.staff.find((x) => x.id === id && x.present && x.task?.kind === 'rest');
        // 16 下課會去找社會老師（在教室或辦公室）；午餐、午休不能離開教室
        const fav = lingering('T:社會') ?? lingering('T:自然') ?? (!this.indoorNow && k.no === '16' ? resting('T:社會') ?? resting('T:自然') : undefined);
        // 16 不太找導師；其他人（例如 03）會去找導師
        const target = (k.no === '16' ? fav : undefined) ?? (this.inClassroom(this.teacher) && r.chance(k.no === '16' ? 0.06 : 0.85) ? this.teacher : fav);
        if (!target) return this.startAct(k, 'chat');
        const far = roomAt(target.x, target.y) === 'office';
        this.setTask(k, { kind: 'teacherChat', label: far ? `去辦公室找${this.teacherName(target)}聊天` : `找${this.teacherName(target)}聊天`, target: target.id, phase: 'go', until: this.clock + (far ? 110 : 40) });
        return;
      }
      default: return this.seatAct(k, 'quiet', '安靜地坐著', r.range(30, 70));
    }
  }

  /** 早自修、午餐、午休只能找教室裡的人 */
  reachable(o: Kid) { return !this.indoorNow || this.inClassroom(o); }

  free(o: Kid) {
    const k = o.task?.kind;
    return o.present && o.state === 'normal' && (!k || ['quiet', 'corridor', 'playground', 'read', 'sport', 'settle', 'deskNap'].includes(k)) && !o.cryUntil;
  }

  approach(k: Kid, o: Kid, kind: string, label: string) {
    this.setTask(k, { kind, label, target: o.no, phase: 'go', until: this.clock + 25 });
    if (kind !== 'tease' && kind !== 'fight') {
      o.task = { kind: 'respond', label: `等 ${this.callName(k)}`, target: k.no, phase: 'wait', until: this.clock + 25 };
    }
  }

  startConflict(k: Kid, o: Kid) {
    const p = this.prof(k.no);
    if (p.teases?.includes(o.no)) return this.approach(k, o, 'tease', `捉弄 ${this.callName(o)}`);
    if (p.roughhouse?.includes(o.no) && this.data(k.no).friends[o.no]) return this.approach(k, o, 'rough', `和 ${this.callName(o)} 打鬧`);
    this.approach(k, o, 'fight', `找 ${this.callName(o)} 吵架`);
  }

  /** 兩人碰面 */
  meet(k: Kid, o: Kid, t: Task) {
    const r = this.rng;
    t.phase = 'do';
    t.next = this.clock;
    k.dir = this.faceDir(k, o); o.dir = this.faceDir(o, k);
    k.anim = 'idle';
    k.together[o.no] = (k.together[o.no] ?? 0) + 1;
    o.together[k.no] = (o.together[k.no] ?? 0) + 1;
    const dur = { chat: r.range(12, 25), question: 6, rough: r.range(8, 14), tease: 5, care: 10, switchTalk: r.range(15, 25), fight: 7 }[t.kind] ?? 10;
    t.until = this.clock + dur;
    if (t.kind === 'tease') {
      this.say(k, 'tease', o);
      addRel(o, k, -0.05); stat(k, 'mischief');
      note(o, `被 ${this.callName(k)} 捉弄，很煩。`, 1.2);
      const op = this.prof(o.no);
      // 13 被 01、09 捉弄會拿出超巨大武器
      if (op.hammerOn?.includes(k.no) && this.clock > (this.cooldown.hammer ?? 0) && r.chance(0.6)) {
        this.cooldown.hammer = this.clock + 1800; this.later.push({ at: this.clock + 1.5, fn: () => this.hammer(o, k) }); return; }
      const cries = op.cryFrom === 'any' || (Array.isArray(op.cryFrom) && op.cryFrom.includes(k.no));
      o.anger = clamp(o.anger + 20, 0, 100);
      o.mood = clamp(o.mood - 12, 0, 100);
      if (cries && (o.anger > 35 || r.chance(0.35))) {
        this.later.push({ at: this.clock + 2, fn: () => this.cry(o, k) });
      } else this.later.push({ at: this.clock + 1.5, fn: () => this.say(o, 'teased', k) });
      return;
    }
    if (t.kind === 'fight') {
      this.say(k, 'fightStart', o);
      this.fx('anger', k.x, k.y - 1.8);
      o.task = { kind: 'respond', label: `和 ${this.callName(k)} 吵架`, target: k.no, phase: 'do', until: t.until };
      this.later.push({ at: this.clock + 2, fn: () => { this.say(o, 'fightReply', k); this.fx('anger', o.x, o.y - 1.8); } });
      k.anger = clamp(k.anger + 30, 0, 100); o.anger = clamp(o.anger + 30, 0, 100);
      k.mood -= 8; o.mood -= 10;
      this.addLog('fight', [k.no, o.no], `${this.callName(k)} 和 ${this.callName(o)} 吵架了。`);
      this.onFight(k, o);
      this.teacherNotice(k, o);
      this.later.push({ at: this.clock + 5, fn: () => this.maybeDiscipline(k, o, 0.22) });
      return;
    }
    if (t.kind === 'chat') stat(o, 'chats');
    o.task = { kind: 'respond', label: t.kind === 'rough' ? `和 ${this.callName(k)} 打鬧` : t.kind === 'care' ? `${this.callName(k)} 在照顧我` : `和 ${this.callName(k)} 聊天`, target: k.no, phase: 'do', until: t.until + 0.5 };
    if (t.kind === 'rough') {
      t.doAnim = 'pickup'; o.task.doAnim = 'pickup';
      addRel2(k, o, 0.01);
      this.say(k, 'rough');
      // 05 和 08 會玩到吵架打起來
      const escalate = (k.no === '05' && o.no === '08') || (k.no === '08' && o.no === '05') ? 0.45 : this.data(k.no).conflict * 0.15;
      if (r.chance(escalate)) this.later.push({ at: this.clock + dur * 0.6, fn: () => {
        if (k.task?.kind !== 'rough') return;
        this.say(k, 'fightStart', o); this.say(o, 'fightReply', k, 4);
        this.fx('anger', k.x, k.y - 1.8); this.fx('anger', o.x, o.y - 1.8);
        k.anger += 40; o.anger += 40; k.mood -= 10; o.mood -= 10;
        this.addLog('fight', [k.no, o.no], `${this.callName(k)} 和 ${this.callName(o)} 玩到吵架打起來了！`);
        this.onFight(k, o);
        this.teacherNotice(k, o);
        this.later.push({ at: this.clock + 4, fn: () => this.maybeDiscipline(k, o, 0.32) });
      } });
    } else if (t.kind === 'care') {
      this.say(k, 'care', o);
      this.later.push({ at: this.clock + 2, fn: () => this.say(o, 'cared', k) });
      o.mood = clamp(o.mood + 10, 0, 100);
      addRel(o, k, 0.06); addRel(k, o, 0.02); stat(k, 'helped');
      note(o, `${this.callName(k)} 來關心我，好感動。`, 1.5);
    } else if (t.kind === 'question') {
      this.converse(k, o);
    } else {
      this.say(k, 'greet', o);
    }
  }

  cry(o: Kid, by: Kid) {
    if (!o.present) return;
    o.cryUntil = this.clock + 20;
    this.setTask(o, { kind: 'cry', label: '在哭', phase: 'do', until: this.clock + 20 });
    this.say(o, 'cry', undefined, 6);
    this.fx('tears', o.x, o.y - 1.7);
    this.addLog('cry', [o.no, by.no], `${this.callName(o)} 被 ${this.callName(by)} 捉弄到哭了。`);
    note(o, `被 ${this.callName(by)} 捉弄到哭了……`, 3); note(by, `把 ${this.callName(o)} 弄哭了，有點後悔。`, 1.5);
    addRel(o, by, -0.1); stat(by, 'mischief', 2);
    newGossip(this, `{${o.no}}被{${by.no}}弄哭了。`, [o.no, by.no], this.nearby(o, 6), false);
    scene(this, `${this.callName(o)} 被 ${this.callName(by)} 捉弄到哭`, 3, [o.no, by.no]);
    // 好朋友會過來安慰
    const friend = this.kids.find((f) => f !== o && f !== by && f.present && this.free(f) && (this.data(f.no).friends[o.no]?.v ?? 0) >= 0.65);
    if (friend) this.approach(friend, o, 'care', `安慰 ${this.callName(o)}`);
    this.teacherNotice(by, o);
  }

  /** 老師在教室裡，看到衝突會出面 */
  teacherNotice(a: Kid, b: Kid) {
    const t = this.lead;
    if (roomAt(a.x, a.y) === undefined || roomAt(a.x, a.y) !== roomAt(t.x, t.y)) return;
    if (!this.rng.chance(0.55)) return;
    this.later.push({ at: this.clock + 3, fn: () => {
      this.say(t, 'scoldFight', a);
      t.dir = this.faceDir(t, a);
      for (const k of [a, b]) { k.anger = clamp(k.anger - 30, 0, 100); if (k.task?.kind !== 'cry') k.task = undefined; }
      a.mood -= 5;
    } });
  }

  breakTick(k: Kid, t: Task, dt: number) {
    const r = this.rng;
    const o = this.kid(t.target);
    if (t.target && t.target !== 'T' && (!o || !o.present)) { k.task = undefined; return; }
    if (o) k.dir = this.faceDir(k, o);
    const talk = (t.next ?? 0) <= this.clock;
    switch (t.kind) {
      case 'chat':
      case 'switchTalk':
        if (talk && o) {
          t.next = this.clock + r.range(5.5, 8);
          this.converse(k, o);
          if (r.chance(0.2)) this.fx('laugh', k.x, k.y - 1.8);
        }
        k.mood = clamp(k.mood + 0.3 * dt, 0, 100);
        break;
      case 'rough':
        k.anim = 'pickup';
        if (talk) { t.next = this.clock + r.range(2, 4); if (r.chance(0.5)) this.say(k, 'rough', o); }
        break;
      case 'respond':
        k.anim = t.doAnim ?? 'idle';
        if (o && o.task?.target !== k.no) { k.task = undefined; return; }
        break;
      case 'teacherChat': {
        const tt = this.agent(t.target) ?? this.teacher;
        if (!tt.present) { k.task = undefined; return; }
        k.dir = this.faceDir(k, tt);
        if (talk) { t.next = this.clock + 7; this.converse(k, tt); }
        break;
      }
      case 'sport':
        k.anim = 'walk';
        if (talk || !t.path?.length) {
          t.next = this.clock + r.range(2, 4);
          const area = k.x > 30 ? this.map.soccer : this.map.court;
          const p = this.randomIn(area);
          t.path = findPath(this.map, k.x, k.y, p.x, p.y) ?? [];
          if (r.chance(0.12)) { this.say(k, 'sport'); this.fx(area === this.map.court ? 'basketball' : 'handball', k.x, k.y - 0.5); }
        }
        this.moveAlong(k, dt, this.speedOf(k));
        break;
      case 'playground':
        k.anim = 'idle';
        if (talk) { t.next = this.clock + r.range(5, 10); if (r.chance(0.3)) this.say(k, 'play'); }
        break;
      case 'track': {
        // 沿著足球場外圈跑
        k.anim = 'walk';
        if (!t.path?.length) {
          const c = this.map.soccer;
          const corners = [{ x: c.x0 - 0.5, y: c.y0 - 0.5 }, { x: c.x1 + 0.5, y: c.y0 - 0.5 }, { x: c.x1 + 0.5, y: c.y1 + 0.5 }, { x: c.x0 - 0.5, y: c.y1 + 0.5 }];
          t.lap = ((t.lap ?? 0) + 1) % 4;
          const q = corners[t.lap];
          t.path = findPath(this.map, k.x, k.y, q.x, q.y) ?? [];
          if (!t.path.length) t.lap = (t.lap + 1) % 4;
        }
        if (talk) { t.next = this.clock + r.range(6, 12); if (r.chance(0.35)) this.say(k, 'track'); }
        this.moveAlong(k, dt, this.speedOf(k) * 1.15);
        k.stamina = clamp(k.stamina - 0.4 * dt, 0, 100);
        break;
      }
      case 'read': k.anim = 'desk'; if (talk) { t.next = this.clock + 20; if (r.chance(0.3)) this.say(k, 'read'); } break;
      case 'study': k.anim = 'desk'; if (talk) { t.next = this.clock + 15; this.say(k, 'study'); k.studied.__hw = (k.studied.__hw ?? 0) + 1; const s = this.nextQuizSubject(); if (s) { k.studied[s] = Math.min(2, (k.studied[s] ?? 0) + 0.5); if (k.cmd?.kind === 'study') onCoached(k, s, 0.5); } } break;
      case 'violin': k.anim = 'idle'; k.dir = 3; if (talk) { t.next = this.clock + 4; this.say(k, 'violin'); this.fx('music', k.x, k.y - 1.8); } break;
      case 'slime': k.anim = 'pickup'; if (talk) { t.next = this.clock + r.range(5, 9); if (r.chance(0.5)) this.say(k, 'slime'); this.fx('slime', k.x, k.y - 1); } break;
      case 'homework': k.anim = 'desk'; if (talk) { t.next = this.clock + 15; if (r.chance(0.4)) this.say(k, 'homework'); } break;
      case 'snack': k.anim = 'desk'; k.satiety = clamp(k.satiety + 0.3 * dt, 0, 100); if (talk) { t.next = this.clock + 12; this.say(k, 'snack'); } break;
      case 'deskNap': k.anim = 'deskSleep'; if (talk) { t.next = this.clock + 10; this.fx('zzz', k.x, k.y - 1.6); } break;
      case 'quiet': k.anim = 'desk'; break;
      case 'chess': k.anim = 'idle'; if (talk) { t.next = this.clock + r.range(6, 10); this.say(k, 'chess'); } break;
      case 'switchGroup': {
        k.anim = 'phone';
        const host = this.kid('03');
        if (host && host !== k && host.present) k.dir = this.faceDir(k, host); else k.dir = 3;
        if (talk) {
          t.next = this.clock + r.range(5, 9);
          if (r.chance(0.55)) this.say(k, 'switchGroup');
          if (r.chance(0.15)) this.fx('laugh', k.x, k.y - 1.8);
          for (const no of SWITCH_GROUP) if (no !== k.no) k.together[no] = (k.together[no] ?? 0) + 0.2;
        }
        k.mood = clamp(k.mood + 0.2 * dt, 0, 100);
        break;
      }
      case 'question': case 'care': case 'tease': case 'fight': break;
      case 'corridor': break;
    }
    if (this.clock >= t.until) k.task = undefined;
  }

  nextQuizSubject(): Subject | undefined {
    for (let i = 1; i <= 5; i++) {
      const wd = (this.weekday + i) % 5;
      if (MORNING_QUIZ[wd]) return MORNING_QUIZ[wd];
    }
    return undefined;
  }

  // ---------- 老師 ----------
  updateTeacher(dt: number) {
    for (const t of this.allTeachers()) {
      if (!t.present) continue;
      if (t.bubble && t.bubble.until < this.clock) t.bubble = undefined;
      const task = t.task;
      if (!task) continue;
      if (task.phase === 'go') {
        if (t.id === 'T:校長') this.greetPrincipal(t);
        if (this.moveAlong(t, dt, t.id.startsWith('P:') ? 1.5 : 1.8)) {
          task.phase = 'do'; t.anim = 'idle';
          if (task.kind === 'leaveRoom') { t.task = { kind: 'rest', label: '在辦公室休息', phase: 'do', until: Infinity }; t.dir = 1; continue; }
          if (task.kind === 'askEarly') { this.askEarlyLunch(t); continue; }
          if (task.kind === 'visitTalk') { this.staffChat(t, this.agent(task.target)); continue; }
          if (task.kind === 'visitorLeave') { t.present = false; this.visitors = this.visitors.filter((v) => v !== t); continue; }
          if (task.kind === 'parentMeet') { task.fn?.(); continue; }
          if (task.kind === 'sneak') { t.present = false; t.task = undefined; continue; }
          if (task.kind === 'roam') {
            patrolCheck(this, t);
            const next = task.route?.shift();
            if (next) { task.phase = 'go'; task.dest = next; task.path = findPath(this.map, t.x, t.y, next.x, next.y) ?? []; continue; }
            this.toOffice(t); continue;
          }
          t.dir = this.inLessonRoom(t) && this.seg?.type === 'class' && t === this.lead ? 3 : t === this.teacher && this.dist(t, this.map.teacherDesk) < 0.5 ? 1 : 3;
          if (task.face !== undefined) t.dir = task.face;
        }
        continue;
      }
      t.anim = 'idle';
      const seg = this.seg;
      // 辦公室裡的老師有時會起來找同事聊學生、課務；校長偶爾出去巡堂
      if (task.kind === 'rest' && t !== this.teacher) {
        if (task.next === undefined) task.next = this.clock + this.rng.range(20, 60);
        if (this.clock >= task.next) {
          task.next = this.clock + this.rng.range(40, 90);
          if (t.id === 'T:校長' && this.rng.chance(0.45)) this.principalRoam(t);
          else if (t.id !== 'T:校長' && this.rng.chance(0.4)) {
            const mates = this.staff.filter((o) => o !== t && o.present && o.task?.kind === 'rest' && o.id !== 'T:校長');
            if (mates.length) {
              const o = this.rng.pick(mates);
              this.setTask(t, { kind: 'visitTalk', label: `和${this.teacherName(o)}聊天`, target: o.id, dest: { x: o.x + (o.x > 60 ? -1 : 1), y: o.y + 0.1 }, phase: 'go', until: Infinity });
            }
          }
        }
      }
      // 校長經過，下課的學生會問好
      if (t.id === 'T:校長' && task.kind === 'roam') this.greetPrincipal(t);
      if ((task.label === '指導手球隊' || task.label === '帶田徑隊') && (task.evt ?? 0) < this.clock) {
        task.evt = this.clock + this.rng.range(7, 13);
        if (this.rng.chance(0.6)) this.say(t, task.label === '帶田徑隊' ? 'trackCoach' : 'coach');
      }
      if (t === this.lead && seg?.type === 'class' && !this.test && (task.evt ?? 0) < this.clock) {
        task.evt = this.clock + this.rng.range(12, 20);
        this.classEvent(t);
      }
      // 上課的老師偶爾在走道巡一下
      if (t === this.lead && seg?.type === 'class' && seg.subject !== '體育' && !this.test && (task.next ?? 0) < this.clock) {
        task.next = this.clock + this.rng.range(25, 50);
        if (this.rng.chance(0.4)) {
          const room = this.map.rooms[this.lessonRoom];
          const back = room.id === 'av' ? { ...this.map.avSide } : { ...room.front };
          let aisle: Pt = room.id === 'home' ? { x: 4 + 2 * this.rng.int(0, 4), y: this.map.teacherFront.y + this.rng.range(2.4, 11.4) } : this.randomIn({ x0: room.x0, y0: room.y0 + 4, x1: room.x1, y1: room.y1 });
          if (room.id !== 'home' && !isWalkable(this.map, Math.floor(aisle.x), Math.floor(aisle.y))) aisle = back;
          this.setTask(t, { kind: 'patrol', label: '巡視', dest: aisle, phase: 'go', until: Infinity });
          this.later.push({ at: this.clock + 10, fn: () => { if (this.seg?.type === 'class' && t.present && t.task?.kind === 'patrol') this.setTask(t, { kind: 'stand', label: '上課', dest: back, phase: 'go', until: Infinity }); } });
        } else t.dir = 3;
      }
    }
  }

  /** 上課中的事件：舉手回答、用平板、吹直笛、起鬨、切螢幕 */
  classEvent(t: Agent) {
    const r = this.rng;
    const tp = this.leadProfile;
    const seg = this.seg;
    const seated = this.kids.filter((k) => k.present && k.task?.kind === 'class' && k.task.phase === 'do' && k.task.doAnim !== 'deskSleep');
    if (!seated.length) return;
    if (this.drill || this.blackoutUntil > this.clock || this.lessonRoom === 'av') return;
    const ev = tp?.events ?? { interact: 0.08 };
    const fun = this.classStyle === 'fun' ? 1.5 : 1;
    if (this.items.length) itemsInClass(this, t);
    // 自然課分組實驗（一節最多一次）
    if (t.id === 'T:自然' && this.lessonRoom === 'sci' && !this.expDone && r.chance(0.1)) { this.expDone = true; groupExperiment(this, t); return; }
    // 06 數學課常提問；02、07 偶爾提問
    const math = seg?.subject === '數學';
    const asker = seated.find((k) => (k.no === '06' && r.chance(math ? 0.35 : 0.04)) || ((k.no === '02' || k.no === '07') && r.chance(math ? 0.08 : 0.03)));
    if (asker) {
      const q = asker.no === '06' && math
        ? r.pick(['老師，我聽不懂，可以再講一次嗎？', '老師，這題怎麼算？', `老師，第 ${r.int(1, 12)} 題怎麼算？`, '老師，為什麼要先乘再加？'])
        : r.pick(['老師，這題怎麼算？', '老師，可以再講一次嗎？', '老師，這裡是什麼意思？']);
      this.sayText(asker, q);
      const a = q.includes('再講一次') ? r.pick(['好，老師再講一次喔。', '好，我們慢慢來，再看一次。']) : q.includes('先乘') ? '因為要先算乘除，再算加減喔。' : r.pick(['你看，先把這裡算出來……', '好問題，老師寫在黑板上。', '這題要先想清楚題目在問什麼。']);
      this.later.push({ at: this.clock + 2, fn: () => { if (t.present) this.sayText(t, a); } });
      asker.focus = clamp(asker.focus + 0.12, 0, 1);
      return;
    }
    // 英語老師：計時一分鐘
    if (ev.timer && r.chance(ev.timer)) {
      const backToSeat = r.chance(0.4);
      this.sayText(t, backToSeat ? '計時一分鐘，回到座位！' : `計時一分鐘，完成習作第 ${r.int(8, 64)} 頁！`, 5);
      for (const k of this.kids) if (k.present && k.task?.kind === 'wander') this.toSeat(k, 'class', `上${seg?.subject}`, 400);
      if (!backToSeat) for (const k of seated) { k.focus = clamp(k.focus + 0.1, 0, 1); if (r.chance(0.2)) this.later.push({ at: this.clock + r.range(1, 5), fn: () => this.sayText(k, r.pick(['（趕快寫）', '來不及了啦！', '寫完了！'])) }); }
      this.later.push({ at: this.clock + 9, fn: () => { if (t.present && this.seg?.type === 'class') this.sayText(t, '時間到！'); } });
      return;
    }
    if (ev.interact && r.chance(ev.interact * fun)) {
      // 舉手回答：越聰明、心情越好、越喜歡這個老師的越常舉手
      const weights = seated.map((k) => Math.max(0.05, this.data(k.no).int / 20 + k.mood / 100 + (tp?.fans?.[k.no] ?? 0) * 2 - (tp?.haters?.[k.no] ?? 0) * 2));
      let x = r.next() * weights.reduce((a, b) => a + b, 0);
      let k = seated[0];
      for (let i = 0; i < seated.length; i++) { x -= weights[i]; if (x <= 0) { k = seated[i]; break; } }
      const subj = seg?.subject ?? '';
      const qs = CLASS_QA.filter((q) => (!q.who || q.who.includes(k.no)) && (!q.subj || q.subj.includes(subj)));
      const ws = qs.map((q) => (q.w ?? 1) * (q.who ? 3 : 1));
      let y = r.next() * ws.reduce((a, b) => a + b, 0);
      let qa = qs[0];
      for (let i = 0; i < qs.length; i++) { y -= ws[i]; if (y <= 0) { qa = qs[i]; break; } }
      this.sayText(k, qa.q);
      k.focus = clamp(k.focus + 0.1, 0, 1);
      k.mood = clamp(k.mood + 2, 0, 100);
      const ans = r.pick(qa.a).replace(/\{t\}/g, this.callName(k));
      this.later.push({ at: this.clock + 2, fn: () => { if (t.present) this.sayText(t, ans); } });
      return;
    }
    if (ev.tablet && r.chance(ev.tablet) && !this.classMode) {
      this.classMode = { kind: 'tablet', until: this.clock + 70 };
      this.say(t, 'tabletStart');
      for (const k of seated) if (r.chance(0.25)) this.later.push({ at: this.clock + r.range(1, 4), fn: () => this.say(k, 'tablet') });
      return;
    }
    if (ev.recorder && r.chance(ev.recorder) && !this.classMode) {
      this.classMode = { kind: 'recorder', until: this.clock + 50 };
      this.say(t, 'recorderStart');
      this.fx('recorder', t.x, t.y);
      for (const k of seated) if (r.chance(0.4)) this.later.push({ at: this.clock + r.range(1, 8), fn: () => { this.say(k, 'recorder'); this.fx('music', k.x, k.y - 1.8); } });
      return;
    }
    if (ev.rowdy && r.chance(ev.rowdy)) {
      // 起鬨：衝突率高的人帶頭
      const crowd = seated.filter((k) => r.chance(0.2 + this.data(k.no).conflict * 0.5)).slice(0, 7);
      crowd.forEach((k, i) => this.later.push({ at: this.clock + i * 0.35, fn: () => { this.say(k, 'rowdy', undefined, 3); k.focus = clamp(k.focus - 0.1, 0, 1); } }));
      this.later.push({ at: this.clock + 2.5, fn: () => this.say(t, 'rowdyTeacher') });
      if (!this.rowdyLogged && crowd.length >= 3) { this.rowdyLogged = true; this.addLog('class', crowd.map((k) => k.no), `${seg?.subject}課大家又在起鬨了。`); }
      return;
    }
    if (ev.screen && r.chance(ev.screen)) {
      this.say(t, 'screenStart');
      this.later.push({ at: this.clock + 1.3, fn: () => this.fx('scream', t.x, t.y) });
      for (const k of seated) this.later.push({ at: this.clock + 1.2 + r.range(0, 0.8), fn: () => { if (r.chance(0.6)) this.say(k, 'scream', undefined, 2.5); k.mood = clamp(k.mood - 1, 0, 100); } });
      if (r.chance(0.35)) this.addLog('class', [], '資訊老師切了螢幕，全班一起慘叫。');
    }
  }

  // ---------- 玩家 ----------
  setLook(no: string, look: Look) {
    const k = this.kid(no);
    if (k) { k.look = { ...look }; award(this, 'look'); }
  }

  rename(no: string, name: string) {
    const k = this.kid(no);
    name = name.trim().slice(0, 10);
    if (!k) return;
    const old = this.callName(k);
    k.name = name || null;
    this.addLog('rename', [k.no], `${old} 現在叫「${this.callName(k)}」。`);
  }

  /** 玩家下指令。回傳學生有沒有聽話 */
  command(no: string, kind: string): boolean {
    const k = this.kid(no);
    if (!k || !k.present || k.state !== 'normal') return false;
    const p = this.prof(k.no);
    const seg = this.seg;
    let obey = p.obey;
    if (kind === 'study' && this.data(k.no).int > 14) obey += 0.1;
    if (kind === 'play') obey += 0.2;
    if (kind === 'sleep' && seg?.type === 'class') obey -= 0.2;
    if (k.cryUntil) obey -= 0.3;
    // 常被稱讚的孩子比較願意聽
    obey += Math.min(0.15, (this.meta.praise[k.no] ?? 0) * 0.015) + gv(k) * 0.15;
    if (!this.rng.chance(clamp(obey, 0.05, 0.98))) { this.say(k, 'obeyNo'); return false; }
    this.say(k, 'obeyYes');
    award(this, 'obey');
    onObey(this, k, kind);
    const dur = seg ? seg.real : 60;
    if (kind === 'calm') { k.anger = 0; if (['fight', 'tease', 'rough'].includes(k.task?.kind ?? '')) k.task = undefined; k.mood = clamp(k.mood + 5, 0, 100); return true; }
    if (kind === 'friend') {
      const o = this.kids.filter((x) => x !== k && x.present && this.free(x)).sort((a, b) => (k.together[a.no] ?? 0) - (k.together[b.no] ?? 0))[0];
      if (o && seg?.type !== 'class' && seg?.type !== 'nap') this.approach(k, o, 'chat', `去認識 ${this.callName(o)}`);
      return true;
    }
    k.cmd = { kind, until: this.clock + dur };
    if (seg?.type === 'class' || seg?.type === 'nap') {
      if (kind === 'sleep' && k.task) { k.task.doAnim = 'deskSleep'; k.task.label = '（上課睡覺）'; if (seg.type === 'class') this.misbehave(k, 'sleep'); }
      if (kind === 'study' && k.task) { k.task.doAnim = 'desk'; k.task.label = `專心上${seg.subject ?? '課'}`; }
      if (kind === 'play' && seg.type === 'class') this.misbehave(k, 'leaveSeat');
      return true;
    }
    k.task = undefined; // 下課時馬上照做
    return true;
  }

  grab(no: string): boolean {
    const k = this.kid(no);
    if (!k || !k.present || k.state === 'held') return false;
    if (k.task?.target) { const o = this.kid(k.task.target); if (o?.task?.target === k.no) o.task = undefined; }
    k.task = undefined; k.state = 'held'; k.anim = 'held'; k.flight = undefined;
    this.say(k, 'held');
    award(this, 'grab');
    return true;
  }

  moveHeld(no: string, x: number, y: number) {
    const k = this.kid(no);
    if (!k || k.state !== 'held') return;
    k.x = clamp(x, 0.5, this.map.w - 0.5); k.y = clamp(y, 0.8, this.map.h - 0.2);
  }

  /** 放開：不會丟出去，直接落回地面 */
  release(no: string, _vx = 0, _vy = 0) {
    const k = this.kid(no);
    if (!k || k.state !== 'held') return;
    k.state = 'flying'; k.anim = 'fly';
    k.flight = { vx: 0, vy: 0, z: 1.2, vz: 0 };
  }

  land(k: Kid) {
    k.flight = undefined; k.state = 'normal'; k.anim = 'idle';
    if (!isWalkable(this.map, Math.floor(k.x), Math.floor(k.y))) {
      const w = nearestWalkable(this.map, k.x, k.y);
      if (w) { k.x = w.x + 0.5; k.y = w.y + 0.5; }
    }
    k.bubble = { text: '咦？', until: this.clock + 2 };
  }

  // ---------- 存檔 ----------
  serialize(): string {
    return JSON.stringify({
      v: SAVE_VERSION, day: this.day, minute: this.minute, clock: this.clock, rng: this.rng.state,
      kids: this.kids.map((k) => ({ ...k, task: undefined, bubble: undefined, flight: undefined, state: 'normal' })),
      meta: this.meta, plan: this.plan, lecturePlan: this.lecturePlan, gossip: this.gossip, gossipSeq: this.gossipSeq, reports: this.reports, scenes: this.scenes,
      teacherLook: this.teacher.look, staffV: 2, staffLooks: this.staff.map((x) => [x.id, x.look]), log: this.log.slice(-400), savedAt: Date.now(),
    });
  }

  static deserialize(json: string): School {
    const d = JSON.parse(json);
    if (d.v !== SAVE_VERSION) throw new Error('存檔版本不相容');
    const w = new School(1);
    w.day = d.day; w.rng.state = d.rng; w.log = d.log; w.clock = d.clock ?? 0;
    for (const e of w.log) e.text = e.text.replace('（又是他）', '');
    w.kids = d.kids;
    w.meta = { ...newMeta(d.rng ?? 1), ...(d.meta ?? {}) };
    w.plan = d.plan; w.lecturePlan = d.lecturePlan; w.gossip = d.gossip ?? []; w.gossipSeq = d.gossipSeq ?? 0; w.reports = d.reports ?? []; w.scenes = d.scenes ?? [];
    for (const k of w.kids) { k.x = w.map.gate.x; k.y = w.map.gate.y; k.away = undefined; k.hiddenUntil = undefined; k.lateClass = undefined; k.nextCheck = 0; k.cryUntil = undefined; k.cmd = undefined; k.downUntil = undefined; }
    w.teacher = { id: 'T', x: w.map.teacherDesk.x, y: w.map.teacherDesk.y, dir: 3, anim: 'idle', present: true, state: 'normal', look: d.teacherLook };
    const looks = new Map<string, Look>(d.staffLooks ?? []);
    // 舊版存檔的科任老師長相不符合設定，讀檔後由 ensureStaffLooks 重新產生
    w.staffNeedLooks = d.staffV !== 2 ? 'all' : TEACHERS.filter((tp) => !looks.has(tp.id)).map((tp) => tp.id);
    w.staff = TEACHERS.map((tp, i) => ({ id: tp.id, x: w.map.officeSeats[i % w.map.officeSeats.length].x, y: w.map.officeSeats[i % w.map.officeSeats.length].y, dir: 1 as Dir, anim: 'idle' as Anim, present: false, state: 'normal' as const, look: looks.get(tp.id) ?? { ...d.teacherLook } }));
    // 從存檔那天的早上重新開始，避免中途狀態對不起來
    w.minute = DAY_START;
    w.enterSegment();
    return w;
  }
}
