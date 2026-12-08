import { Rng, clamp } from './rng';
import { buildMap, MapData, MapObject, MAP_VERSION, isWalkable, isWaterAt } from './map';
import { findPath, nearestWalkable, Pt } from './path';
import type { ActionKind, Dir, Effect, LogEntry, Npc, Relation, Task } from './types';
import traitsData from '../data/traits.json';
import namesData from '../data/names.json';
import { pickLine } from './dialogue';

export const SAVE_VERSION = 1;
export const MIN_PER_DAY = 1440;
/** 遊戲 1 年 = 3600 遊戲分鐘（約現實 2.5 天） */
export const MIN_PER_YEAR = 3600;
const STEP = 1 / 60; // 每個模擬步長（遊戲分鐘），1 倍速時約等於一個畫面幀
const GRAVITY = 30; // 格/秒²（拋擲用，1 遊戲分鐘當 1 秒算）

export interface CharParts {
  body: string[];
  eyes: string[];
  outfit: string[];
  hair: string[];
  acc: string[];
}

export const maxHp = (n: Npc) => 50 + n.stats.str * 5;
export const maxMp = (n: Npc) => 10 + n.stats.int * 4;
export const maxStamina = (n: Npc) => 60 + n.stats.str * 2 + n.stats.agi * 2;
export const has = (n: Npc, trait: string) => n.traits.includes(trait);

export const JOBS = traitsData.jobs;
export const TRAITS = traitsData.traits;
export const AXES = traitsData.axes;

export class World {
  map: MapData;
  rng: Rng;
  t = 7 * 60; // 第一天早上 7 點
  npcs: Npc[] = [];
  relations = new Map<string, Relation>();
  log: LogEntry[] = [];
  effects: Effect[] = [];
  scrolls = 5;
  nextNpcId = 1;
  private acc = 0;
  /** 延遲執行（遊戲時間），不存檔 */
  private later: { at: number; fn: () => void }[] = [];
  /** 有新日誌時呼叫（介面用） */
  onLog?: (e: LogEntry) => void;

  constructor(seed = Date.now()) {
    this.rng = new Rng(seed);
    this.map = buildMap();
  }

  // ---------- 建立 ----------
  populate(parts: CharParts, count = 10) {
    const homes = this.objectsOfKind('home');
    const names = this.rng.shuffle([...namesData]);
    for (let i = 0; i < count; i++) {
      const home = homes[i % homes.length];
      this.npcs.push(this.createNpc(parts, names[i % names.length], home.id));
    }
    this.assignJobs();
    // 室友互相認識，另外隨機認識幾個人
    for (const a of this.npcs)
      for (const b of this.npcs) {
        if (a.id >= b.id) continue;
        if (a.homeId === b.homeId) this.setRel(a.id, b.id, { v: this.rng.int(25, 50), met: this.t, roommate: true });
        else if (this.rng.chance(0.3)) this.setRel(a.id, b.id, { v: this.rng.int(-15, 30), met: this.t });
      }
    this.addLog('world', [], `第 1 天早上，${this.npcs.length} 位居民在小鎮醒來。`);
  }

  createNpc(parts: CharParts, name: string, homeId: number): Npc {
    const r = this.rng;
    const stat = () => Math.round(clamp(r.normal(10, 3), 1, 20));
    const axis = () => Math.round(clamp(r.normal(50, 20), 0, 100));
    const traits: string[] = [];
    const nTraits = r.chance(0.5) ? 2 : 1;
    while (traits.length < nTraits) {
      const t = r.pick(TRAITS);
      if (traits.includes(t.id)) continue;
      if (traits.some((x) => (t.excludes ?? []).includes(x) || (TRAITS.find((y) => y.id === x)?.excludes ?? []).includes(t.id))) continue;
      traits.push(t.id);
    }
    const n: Npc = {
      id: this.nextNpcId++,
      name,
      age: r.int(18, 60),
      look: {
        body: r.pick(parts.body),
        eyes: r.pick(parts.eyes),
        outfit: r.pick(parts.outfit),
        hair: r.pick(parts.hair),
        acc: r.chance(0.3) ? r.pick(parts.acc) : undefined,
      },
      stats: { str: stat(), int: stat(), agi: stat(), luk: stat(), magic: Math.round(clamp(r.normal(50, 15), 0, 100)) },
      pers: { extro: axis(), kind: axis(), diligent: axis(), brave: axis(), curious: axis() },
      traits,
      job: 'none',
      homeId,
      money: r.int(20, 80),
      hp: 0, mp: 0, stamina: 0,
      satiety: r.int(50, 90),
      social: r.int(40, 90),
      fun: r.int(40, 90),
      moodMods: [],
      x: 0, y: 0, dir: 3, anim: 'idle',
      state: 'normal',
      appraised: false,
      workedToday: 0,
      lastDay: this.day,
    };
    n.hp = maxHp(n);
    n.mp = maxMp(n);
    n.stamina = maxStamina(n) * r.range(0.7, 1);
    const home = this.obj(homeId)!;
    const p = this.entryPoint(home);
    n.x = p.x + r.range(-1, 1);
    n.y = p.y + r.range(0, 1.5);
    const w = nearestWalkable(this.map, n.x, n.y);
    if (w) { n.x = w.x + 0.5; n.y = w.y + 0.5; }
    return n;
  }

  /** 依名額分配工作，名額用完的人無業 */
  assignJobs(only?: Npc[]) {
    const slots: string[] = [];
    for (const j of JOBS) for (let k = 0; k < (j.slots ?? 1); k++) slots.push(j.id);
    const taken = new Map<string, number>();
    for (const n of this.npcs) if (!only?.includes(n) && n.job !== 'none') taken.set(n.job, (taken.get(n.job) ?? 0) + 1);
    const open = this.rng.shuffle(slots.filter((id) => {
      const t = taken.get(id) ?? 0;
      if (t > 0) { taken.set(id, t - 1); return false; }
      return true;
    }));
    for (const n of only ?? this.npcs) n.job = open.pop() ?? 'none';
  }

  // ---------- 查詢 ----------
  get day() { return Math.floor(this.t / MIN_PER_DAY) + 1; }
  get hour() { return (this.t % MIN_PER_DAY) / 60; }
  get isNight() { const h = this.hour; return h >= 22 || h < 6; }
  npc(id: number | undefined) { return id === undefined ? undefined : this.npcs.find((n) => n.id === id); }
  obj(id: number | undefined): MapObject | undefined { return this.map.objects.find((o) => o.id === id); }
  objectsOfKind(...kinds: string[]) { return this.map.objects.filter((o) => kinds.includes(o.def.kind)); }
  entryPoint(o: MapObject): Pt {
    const e = o.def.entry ?? [o.def.w / 2, o.def.h + 0.5];
    return { x: o.x + e[0], y: o.y + e[1] };
  }
  relKey(a: number, b: number) { return a < b ? `${a}-${b}` : `${b}-${a}`; }
  rel(a: number, b: number): Relation | undefined { return this.relations.get(this.relKey(a, b)); }
  relV(a: number, b: number) { return this.rel(a, b)?.v ?? 0; }
  setRel(a: number, b: number, r: Relation) { this.relations.set(this.relKey(a, b), r); }
  dist(a: { x: number; y: number }, b: { x: number; y: number }) { return Math.hypot(a.x - b.x, a.y - b.y); }

  mood(n: Npc): number {
    const base = n.satiety * 0.25 + (n.stamina / maxStamina(n)) * 100 * 0.2 + n.social * 0.2 + n.fun * 0.25 + (n.hp / maxHp(n)) * 100 * 0.1;
    return clamp(base + n.moodMods.reduce((s, m) => s + m.v, 0), 0, 100);
  }

  /** 加心情修正；樂天的人壞事減半 */
  addMood(n: Npc, v: number, why: string, minutes = 120) {
    if (v < 0 && has(n, 'optimist')) v /= 2;
    n.moodMods.push({ v, until: this.t + minutes, why });
    if (n.moodMods.length > 8) n.moodMods.shift();
  }

  changeRel(a: Npc, b: Npc, delta: number) {
    const r = this.rel(a.id, b.id) ?? { v: 0, met: this.t };
    if (delta > 0 && (has(a, 'romantic') || has(b, 'romantic'))) delta *= 1.3;
    const before = r.v;
    r.v = clamp(r.v + delta, -100, 100);
    this.setRel(a.id, b.id, r);
    if (before < 40 && r.v >= 40) this.addLog('friend', [a.id, b.id], `${a.name} 和 ${b.name} 成為了朋友。`);
    if (before > -40 && r.v <= -40) this.addLog('enemy', [a.id, b.id], `${a.name} 和 ${b.name} 變成了死對頭。`);
  }

  addLog(type: string, actors: number[], text: string) {
    const e = { t: this.t, type, actors, text };
    this.log.push(e);
    if (this.log.length > 600) this.log.splice(0, this.log.length - 600);
    this.onLog?.(e);
  }

  say(n: Npc, situation: string, target?: Npc, seconds = 4) {
    const text = pickLine(this, n, situation, target);
    if (text) n.bubble = { text, until: this.t + seconds };
  }

  fx(type: Effect['type'], x: number, y: number) {
    this.effects.push({ type, x, y, t: this.t });
  }

  // ---------- 時間推進 ----------
  /** 推進 dt 遊戲分鐘 */
  advance(dt: number) {
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
  }

  private step(dt: number) {
    const prevDay = this.day;
    this.t += dt;
    if (this.day !== prevDay) this.newDay();
    for (const n of this.npcs) {
      this.updateNeeds(n, dt);
      this.updateBody(n, dt);
      if (n.state === 'normal') this.updateTask(n, dt);
    }
    this.effects = this.effects.filter((e) => this.t - e.t < 3);
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= this.t);
      this.later = this.later.filter((l) => l.at > this.t);
      due.forEach((l) => l.fn());
    }
  }

  private newDay() {
    this.scrolls = Math.min(10, this.scrolls + 1);
    for (const n of this.npcs) n.workedToday = 0;
    // 不常見面的關係會慢慢淡掉
    for (const r of this.relations.values()) if (!r.roommate) r.v *= 0.96;
    this.addLog('world', [], `第 ${this.day} 天開始了。`);
  }

  private updateNeeds(n: Npc, dt: number) {
    const h = dt / 60;
    const asleep = n.task?.kind === 'sleep' && n.task.phase === 'do' || n.task?.kind === 'recover';
    n.age += dt / MIN_PER_YEAR;
    n.satiety -= 4 * (1 + (n.stats.str - 10) * 0.03) * (has(n, 'glutton') ? 1.15 : 1) * (asleep ? 0.5 : 1) * h;
    if (!(n.task?.kind === 'chat' && n.task.phase === 'do')) n.social -= 3 * (0.5 + n.pers.extro / 100) * (asleep ? 0.3 : 1) * h;
    n.fun -= 2.5 * (0.5 + n.pers.curious / 100) * (asleep ? 0.3 : 1) * h;
    const working = n.task?.kind === 'work' && n.task.phase === 'do';
    if (asleep) n.stamina += maxStamina(n) * 0.16 * h;
    else n.stamina -= (working ? 5 : n.anim === 'walk' ? 4.5 : 3) * h;
    if (n.satiety <= 0) n.hp -= 2 * h;
    else if (n.satiety > 30) n.hp += 1.5 * h;
    n.mp += n.stats.int * 0.5 * h * (n.task?.kind === 'altar' && n.task.phase === 'do' ? 3 : 1);

    n.satiety = clamp(n.satiety, 0, 100);
    n.social = clamp(n.social, 0, 100);
    n.fun = clamp(n.fun, 0, 100);
    n.stamina = clamp(n.stamina, 0, maxStamina(n));
    n.hp = clamp(n.hp, 0, maxHp(n));
    n.mp = clamp(n.mp, 0, maxMp(n));
    n.moodMods = n.moodMods.filter((m) => m.until > this.t);
    if (n.bubble && n.bubble.until < this.t) n.bubble = undefined;
    if (n.wet && n.wet < this.t) n.wet = undefined;

    if (n.state === 'normal' && n.hp <= 0) this.faint(n);
    if (n.state === 'normal' && n.stamina <= 0 && !asleep && !n.indoors) this.collapse(n);
  }

  private faint(n: Npc) {
    this.clearTask(n);
    n.indoors = undefined;
    n.state = 'down';
    n.anim = 'down';
    n.hp = 1;
    n.downUntil = this.t + 60;
    this.say(n, 'faint');
    this.addLog('faint', [n.id], `${n.name} 昏倒了！`);
  }

  private collapse(n: Npc) {
    this.clearTask(n);
    this.say(n, 'tired');
    this.setTask(n, { kind: 'recover', phase: 'do', start: this.t, until: this.t + 600, label: '累到在路邊睡著', giveUpAt: this.t + 700 });
    n.anim = 'sleep';
    this.addLog('collapse', [n.id], `${n.name} 累到直接在路邊睡著了。`);
  }

  /** 拋擲、昏倒等身體狀態 */
  private updateBody(n: Npc, dt: number) {
    if (n.state === 'down' && n.downUntil !== undefined && this.t >= n.downUntil) {
      n.state = 'normal';
      n.anim = 'idle';
      n.downUntil = undefined;
      this.addMood(n, -10, '昏倒過');
    }
    if (n.state !== 'flying' || !n.flight) return;
    const f = n.flight;
    n.x += f.vx * dt;
    n.y += f.vy * dt;
    f.vz -= GRAVITY * dt;
    f.z += f.vz * dt;
    // 撞到地圖邊緣反彈
    if (n.x < 0.5 || n.x > this.map.w - 0.5) { f.vx = -f.vx * 0.5; n.x = clamp(n.x, 0.5, this.map.w - 0.5); }
    if (n.y < 0.8 || n.y > this.map.h - 0.2) { f.vy = -f.vy * 0.5; n.y = clamp(n.y, 0.8, this.map.h - 0.2); }
    if (f.z <= 0) this.land(n);
  }

  // ---------- 玩家操作 ----------
  grab(id: number): boolean {
    const n = this.npc(id);
    if (!n || n.indoors || n.state === 'held') return false;
    this.clearTask(n);
    n.state = 'held';
    n.anim = 'held';
    n.flight = undefined;
    n.downUntil = undefined;
    this.say(n, 'held');
    return true;
  }

  moveHeld(id: number, x: number, y: number) {
    const n = this.npc(id);
    if (!n || n.state !== 'held') return;
    n.x = clamp(x, 0.5, this.map.w - 0.5);
    n.y = clamp(y, 0.8, this.map.h - 0.2);
  }

  /** 放開小人；vx、vy 單位：格/秒（遊戲分鐘） */
  release(id: number, vx: number, vy: number) {
    const n = this.npc(id);
    if (!n || n.state !== 'held') return;
    const sp = Math.hypot(vx, vy);
    const max = 40;
    if (sp > max) { vx *= max / sp; vy *= max / sp; }
    n.state = 'flying';
    n.anim = 'fly';
    n.flight = { vx, vy, z: 1.2, vz: 2 + Math.min(sp, max) * 0.25, thrownAt: this.t };
  }

  private land(n: Npc) {
    const f = n.flight!;
    const impact = Math.hypot(f.vx, f.vy) * 0.6 + Math.abs(f.vz) * 0.4;
    n.flight = undefined;
    n.state = 'normal';
    n.anim = 'idle';
    // 落在不能走的地方就推到最近的空地
    const water = isWaterAt(this.map, n.x, n.y);
    if (!water && !isWalkable(this.map, Math.floor(n.x), Math.floor(n.y))) {
      const w = nearestWalkable(this.map, n.x, n.y);
      if (w) { n.x = w.x + 0.5; n.y = w.y + 0.5; }
    }
    const gentle = impact < 6;
    const dmg = gentle ? 0 : Math.max(0, (impact - 6) * 1.2 * (1 - n.stats.luk * 0.02) * (1 - (n.stats.str - 10) * 0.03));
    n.hp -= dmg;
    n.lastThrown = this.t;

    if (water) {
      n.wet = this.t + 120;
      this.fx('splash', n.x, n.y);
      this.say(n, 'water');
      this.addMood(n, -8, '掉進水裡');
      this.addLog('thrown', [n.id], `${n.name} 被一股神秘的力量丟進了池塘。`);
      const w = nearestWalkable(this.map, n.x, n.y);
      if (w) { n.x = w.x + 0.5; n.y = w.y + 0.5; }
      return;
    }

    // 砸到別人
    const victim = this.npcs.find((o) => o !== n && o.state === 'normal' && !o.indoors && this.dist(o, n) < 0.9);
    if (victim && !gentle) {
      const vd = 3 + impact * 0.3 * (1 - victim.stats.luk * 0.02);
      victim.hp -= vd;
      this.fx('hit', victim.x, victim.y - 1);
      this.clearTask(victim);
      victim.dir = this.faceDir(victim, n);
      this.say(victim, 'hitByThrown', n);
      const delta = has(victim, 'optimist') ? 2 : has(victim, 'irritable') ? -15 : -6;
      this.changeRel(victim, n, delta);
      this.addMood(victim, has(victim, 'optimist') ? 3 : -10, '被人砸到');
      this.addLog('thrown', [n.id, victim.id], `${n.name} 從天而降，砸中了 ${victim.name}！`);
      if (victim.hp <= 0) this.faint(victim);
    } else if (!gentle) {
      this.addLog('thrown', [n.id], `${n.name} 被一股神秘的力量拋了出去。`);
    }

    if (n.hp <= 0) { this.faint(n); return; }
    if (gentle) { n.bubble = { text: '咦？', until: this.t + 3 }; return; }
    this.fx('hit', n.x, n.y - 1);
    const thrill = n.pers.brave > 60 || has(n, 'optimist');
    if (has(n, 'coward') || n.pers.brave < 30) {
      this.say(n, 'thrownScared');
      this.addMood(n, -15, '被丟出去');
      this.fleeFrom(n, n.x, n.y);
    } else if (thrill && dmg < 10) {
      this.say(n, 'thrownLaugh');
      n.fun = clamp(n.fun + 15, 0, 100);
      this.addMood(n, 6, '飛起來很好玩');
    } else {
      this.say(n, 'thrownAngry');
      this.addMood(n, has(n, 'irritable') ? -15 : -8, '被丟出去');
    }
  }

  rename(id: number, name: string) {
    const n = this.npc(id);
    name = name.trim().slice(0, 12);
    if (!n || !name || name === n.name) return;
    const old = n.name;
    n.oldName = old;
    n.name = name;
    n.renamedFor = this.npcs.filter((o) => o !== n && this.rel(o.id, n.id)).map((o) => o.id);
    this.addLog('rename', [n.id], `${old} 的名字變成了「${name}」。`);
  }

  appraise(id: number): boolean {
    const n = this.npc(id);
    if (!n || n.appraised || this.scrolls <= 0) return false;
    this.scrolls--;
    n.appraised = true;
    this.addLog('appraise', [n.id], `玩家用鑑定卷軸看穿了 ${n.name} 的潛能。`);
    return true;
  }

  // ---------- 行為 ----------
  clearTask(n: Npc) {
    const t = n.task;
    n.task = undefined;
    if (n.indoors) {
      const o = this.obj(n.indoors);
      if (o) { const p = this.entryPoint(o); n.x = p.x; n.y = p.y; }
      n.indoors = undefined;
    }
    if (n.state === 'normal') n.anim = 'idle';
    // 對方如果在等我，也取消
    if (t?.npcId !== undefined) {
      const o = this.npc(t.npcId);
      if (o?.task?.npcId === n.id) { o.task = undefined; if (o.state === 'normal') o.anim = 'idle'; }
    }
  }

  setTask(n: Npc, task: Task) {
    n.task = task;
    if (task.phase === 'go' && task.dest) {
      task.path = findPath(this.map, n.x, n.y, task.dest.x, task.dest.y) ?? undefined;
      if (!task.path) { n.task = undefined; return; }
      const last = task.path[task.path.length - 1];
      if (last && Math.floor(last.x) === Math.floor(task.dest.x) && Math.floor(last.y) === Math.floor(task.dest.y)) task.path[task.path.length - 1] = { ...task.dest };
    }
  }

  faceDir(n: { x: number; y: number }, p: { x: number; y: number }): Dir {
    const dx = p.x - n.x, dy = p.y - n.y;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 0 : 2;
    return dy > 0 ? 3 : 1;
  }

  private fleeFrom(n: Npc, x: number, y: number) {
    const ang = Math.atan2(n.y - y, n.x - x) + this.rng.range(-0.6, 0.6);
    const dest = nearestWalkable(this.map, n.x + Math.cos(ang) * 8, n.y + Math.sin(ang) * 8);
    if (dest) this.setTask(n, { kind: 'wander', phase: 'go', dest: { x: dest.x + 0.5, y: dest.y + 0.5 }, label: '嚇得逃跑', giveUpAt: this.t + 30 });
  }

  private moveAlong(n: Npc, dt: number): boolean {
    const task = n.task!;
    if (!task.path || task.path.length === 0) return true;
    let speed = 2 * (1 + (n.stats.agi - 10) * 0.03);
    if (n.stamina < maxStamina(n) * 0.2) speed *= 0.7;
    if (n.wet) speed *= 0.85;
    let budget = speed * dt;
    n.anim = 'walk';
    while (budget > 0 && task.path.length) {
      const p = task.path[0];
      const d = this.dist(n, p);
      if (d > 0.001) n.dir = this.faceDir(n, p);
      if (d <= budget) {
        n.x = p.x; n.y = p.y; budget -= d; task.path.shift();
      } else {
        n.x += ((p.x - n.x) / d) * budget; n.y += ((p.y - n.y) / d) * budget; budget = 0;
      }
    }
    return task.path.length === 0;
  }

  private updateTask(n: Npc, dt: number) {
    if (!n.task) {
      this.decide(n);
      if (!n.task) return;
    }
    const task = n.task;
    if (this.t > task.giveUpAt && task.phase !== 'do') { this.clearTask(n); return; }
    if (task.phase === 'go') {
      // 目標是人：持續追
      if (task.npcId !== undefined && task.leader) {
        const o = this.npc(task.npcId);
        if (!o || o.state !== 'normal' || o.indoors || o.task?.npcId !== n.id) { this.clearTask(n); return; }
        if (this.dist(n, o) < 1.4) { this.beginTogether(n, o); return; }
        if (!task.path?.length || (task.nextLine ?? 0) < this.t) {
          task.nextLine = this.t + 2;
          task.path = findPath(this.map, n.x, n.y, o.x, o.y) ?? [];
        }
        this.moveAlong(n, dt);
        return;
      }
      if (this.moveAlong(n, dt)) this.arrive(n);
      return;
    }
    if (task.phase === 'wait') {
      n.anim = 'idle';
      const o = this.npc(task.npcId);
      if (o) n.dir = this.faceDir(n, o);
      return;
    }
    this.doTask(n, task, dt);
  }

  /** 兩人碰面，開始聊天、送禮、吵架、治療 */
  private beginTogether(a: Npc, b: Npc) {
    const ta = a.task!;
    const dur = { chat: this.rng.range(8, 15), gift: 4, quarrel: 6, heal: 5 }[ta.kind as 'chat'] ?? 6;
    ta.phase = 'do'; ta.start = this.t; ta.until = this.t + dur; ta.nextLine = this.t;
    b.task = { kind: 'respond', npcId: a.id, phase: 'do', start: this.t, until: this.t + dur + 0.5, label: b.task?.label ?? '回應', giveUpAt: this.t + dur + 5 };
    a.anim = b.anim = 'idle';
    a.dir = this.faceDir(a, b);
    b.dir = this.faceDir(b, a);
    const r = this.rel(a.id, b.id);
    if (!r) {
      this.setRel(a.id, b.id, { v: 0, met: this.t });
      if (ta.kind === 'chat') this.addLog('meet', [a.id, b.id], `${a.name} 和 ${b.name} 第一次聊天。`);
    }
    if (ta.kind === 'chat') {
      if (b.renamedFor?.includes(a.id)) { this.say(a, 'renamed', b); b.renamedFor = b.renamedFor.filter((x) => x !== a.id); ta.nextLine = this.t + 2.5; }
    }
  }

  private arrive(n: Npc) {
    const task = n.task!;
    const o = this.obj(task.objId);
    task.phase = 'do';
    task.start = this.t;
    if (o?.def.face !== undefined) n.dir = o.def.face as Dir;
    const r = this.rng;
    switch (task.kind) {
      case 'eat': {
        const home = o?.def.kind === 'home';
        task.until = this.t + (home ? 30 : 15);
        if (o?.def.indoor) n.indoors = o.id;
        else {
          const staff = this.npcs.find((v) => v.task?.kind === 'work' && v.task.objId === o?.id && v.task.phase === 'do' && !v.indoors);
          if (staff) { staff.dir = this.faceDir(staff, n); this.say(staff, 'serve', n); this.later.push({ at: this.t + 2.5, fn: () => this.say(n, 'eat') }); }
          else this.say(n, 'eat');
        }
        break;
      }
      case 'sleep': task.until = this.t + 24 * 60; n.indoors = o?.id; break;
      case 'work': {
        if (!task.until || task.until <= this.t) { task.until = this.t + 120; if (r.chance(0.4)) this.say(n, 'work_' + n.job); }
        task.nextLine = this.t + r.range(15, 30);
        task.label = `${JOBS.find((j) => j.id === n.job)?.name ?? ''}工作中`;
        if (o?.def.indoor || o?.def.staffIndoor) n.indoors = o.id;
        break;
      }
      case 'rest': task.until = this.t + r.range(25, 50); n.anim = 'sit'; break;
      case 'fun': {
        task.until = this.t + r.range(20, 40);
        if (o?.def.kind === 'picnic') n.anim = 'sit';
        if (o?.def.kind === 'campfire') {
          n.dir = n.x < o.x + 0.5 ? 0 : 2;
          task.until = this.t + r.range(30, 60);
          if (r.chance(0.5)) this.say(n, 'campfire');
        }
        if (o?.def.kind === 'fountain' && r.chance(0.5)) this.say(n, 'fountain');
        break;
      }
      case 'altar': task.until = this.t + r.range(15, 30); this.say(n, 'altar'); break;
      case 'wander': task.until = this.t + r.range(0, 4); n.fun = clamp(n.fun + 3 + n.pers.curious * 0.04, 0, 100); break;
      default: task.until = this.t + 5;
    }
  }

  private doTask(n: Npc, task: Task, dt: number) {
    const h = dt / 60;
    const o = this.obj(task.objId);
    const other = this.npc(task.npcId);
    if (!n.indoors && n.anim === 'walk') n.anim = 'idle';
    switch (task.kind) {
      case 'eat': {
        const gain = o?.def.kind === 'eatery' ? 40 : o?.def.kind === 'kiosk' ? 30 : 70;
        n.satiety = clamp(n.satiety + (gain / (task.until! - task.start!)) * dt, 0, 100);
        break;
      }
      case 'sleep': {
        const full = n.stamina >= maxStamina(n) * 0.97;
        if (full && !this.isNight) { this.finish(n); return; }
        break;
      }
      case 'recover':
        n.anim = 'sleep';
        if (n.stamina >= maxStamina(n) * 0.5) { this.finish(n); return; }
        break;
      case 'work': {
        if (this.hour >= 19 || this.hour < 6 || n.workedToday >= 480) { this.finish(n); return; }
        n.money += 10 * (0.8 + n.pers.diligent / 250) * h;
        n.workedToday += dt;
        n.fun = clamp(n.fun - 1 * h, 0, 100);
        if (!n.indoors) {
          const job = JOBS.find((j) => j.id === n.job);
          n.anim = job?.style === 'roam' ? 'pickup' : 'idle';
          if (job?.id === 'fisher' && o?.def.face !== undefined) n.dir = o.def.face as Dir;
          if (this.t >= (task.nextLine ?? Infinity)) {
            if (this.rng.chance(0.5)) this.say(n, 'work_' + n.job);
            task.nextLine = this.t + this.rng.range(15, 30);
            // 園丁、樵夫每隔一段時間換個地方
            if (job?.style === 'roam') {
              const wp = this.workplace(n);
              if (wp) {
                const until = task.until;
                this.setTask(n, { ...task, objId: wp.obj.id, phase: 'go', dest: wp.dest, giveUpAt: this.t + 40 });
                if (n.task) n.task.until = until;
                return;
              }
            }
          }
        }
        break;
      }
      case 'rest':
        n.anim = 'sit';
        n.stamina = clamp(n.stamina + maxStamina(n) * 0.25 * h, 0, maxStamina(n));
        n.fun = clamp(n.fun + 0.3 * dt, 0, 100);
        break;
      case 'fun':
        n.fun = clamp(n.fun + 1.2 * dt, 0, 100);
        if (o?.def.kind === 'picnic') { n.anim = 'sit'; n.social = clamp(n.social + 0.2 * dt, 0, 100); }
        if (o?.def.kind === 'campfire') {
          n.anim = 'sit';
          n.social = clamp(n.social + 0.4 * dt, 0, 100);
          n.stamina = clamp(n.stamina + maxStamina(n) * 0.1 * (dt / 60), 0, maxStamina(n));
          // 偶爾跟旁邊的人說話
          if (this.rng.chance(dt / 25)) {
            const mate = this.npcs.find((m) => m !== n && m.task?.objId === o.id && m.task.phase === 'do' && this.dist(m, n) < 4);
            if (mate) { this.say(n, 'campfire', mate); this.changeRel(n, mate, 0.5); }
          }
        }
        break;
      case 'altar':
        n.fun = clamp(n.fun + 0.8 * dt, 0, 100);
        break;
      case 'idle':
        n.anim = (task.label === '滑手機') ? 'phone' : 'idle';
        n.fun = clamp(n.fun + 0.3 * dt, 0, 100);
        break;
      case 'sparkle':
        if (task.start === undefined || this.t - task.start < dt * 1.5) {
          n.mp -= 5;
          this.fx('sparkle', n.x, n.y - 1);
          this.say(n, 'sparkle');
          n.fun = clamp(n.fun + 15, 0, 100);
          if (has(n, 'showoff')) this.addMood(n, 8, '展現了魔法');
          const watchers = this.npcs.filter((o2) => o2 !== n && o2.state === 'normal' && !o2.indoors && this.dist(o2, n) < 7);
          for (const w of watchers) { w.fun = clamp(w.fun + 5, 0, 100); this.changeRel(w, n, 1); }
          const w = watchers[0];
          if (w && !w.bubble) { w.dir = this.faceDir(w, n); this.say(w, 'watchSparkle', n); }
        }
        break;
      case 'chat':
      case 'gift':
      case 'quarrel':
      case 'heal':
        if (!other || other.task?.npcId !== n.id) { this.clearTask(n); return; }
        this.together(n, other, task);
        break;
      case 'respond':
        if (!other || other.task?.npcId !== n.id || other.task.phase !== 'do') {
          if (this.t > (task.until ?? 0) || !other || other.task?.npcId !== n.id) { n.task = undefined; n.anim = 'idle'; return; }
        }
        if (other?.task?.kind === 'chat') n.social = clamp(n.social + 2 * dt, 0, 100);
        break;
    }
    if (task.until !== undefined && this.t >= task.until && task.kind !== 'sleep' && task.kind !== 'recover') this.finish(n);
  }

  /** 雙人互動每一步 */
  private together(n: Npc, o: Npc, task: Task) {
    n.dir = this.faceDir(n, o);
    o.dir = this.faceDir(o, n);
    const line = (task.nextLine ?? 0) <= this.t;
    switch (task.kind) {
      case 'chat': {
        n.social = clamp(n.social + 2 * STEP, 0, 100); // 每步
        n.fun = clamp(n.fun + 0.4 * STEP, 0, 100);
        o.fun = clamp(o.fun + 0.4 * STEP, 0, 100);
        if (line) {
          const first = task.start === undefined || this.t - task.start < 1;
          this.say(n, first ? 'greet' : 'chat', o);
          if (!first && this.rng.chance(0.8)) {
            const reply = pickLine(this, o, 'chatReply', n);
            if (reply) o.bubble = { text: reply, until: this.t + 4.5 };
          }
          task.nextLine = this.t + 3;
        }
        break;
      }
      case 'gift':
        if (line && task.start !== undefined && this.t - task.start < 1) {
          this.say(n, 'giftGive', o);
          task.nextLine = this.t + 2;
        } else if (line) {
          if (n.money >= 8) {
            n.money -= 8;
            this.say(o, 'giftReceive', n);
            this.changeRel(o, n, this.rel(o.id, n.id) && this.relV(o.id, n.id) < -30 ? 3 : this.rng.int(8, 15));
            this.addMood(o, 10, `收到 ${n.name} 的禮物`);
            this.fx('heart', o.x, o.y - 1.6);
            this.addLog('gift', [n.id, o.id], `${n.name} 送了一份小禮物給 ${o.name}。`);
          }
          task.nextLine = Infinity;
        }
        break;
      case 'quarrel':
        if (line) {
          const first = task.start !== undefined && this.t - task.start < 1;
          if (first) {
            this.say(n, 'quarrelStart', o);
            this.fx('anger', n.x, n.y - 1.6);
            this.addLog('quarrel', [n.id, o.id], `${n.name} 和 ${o.name} 大吵了一架。`);
          } else {
            this.say(o, 'quarrelReply', n);
            this.fx('anger', o.x, o.y - 1.6);
          }
          task.nextLine = this.t + 2.5;
        }
        break;
      case 'heal':
        if (line) {
          this.say(n, 'healCast', o);
          task.nextLine = Infinity;
          n.mp -= 10;
          o.hp = clamp(o.hp + 25 + n.stats.magic * 0.3, 0, maxHp(o));
          this.fx('heal', o.x, o.y - 1);
          this.later.push({ at: this.t + 2, fn: () => this.say(o, 'healed', n) });
          this.changeRel(o, n, 10);
          this.addLog('heal', [n.id, o.id], `${n.name} 用魔法治好了 ${o.name} 的傷。`);
        }
        break;
    }
  }

  private finish(n: Npc) {
    const task = n.task!;
    const o = this.obj(task.objId);
    const other = this.npc(task.npcId);
    switch (task.kind) {
      case 'eat': {
        const cost = o?.def.kind === 'eatery' ? 4 : o?.def.kind === 'kiosk' ? 5 : o?.def.kind === 'market' ? 6 : 0;
        n.money = Math.max(0, n.money - cost);
        const vendor = cost ? this.npcs.find((v) => v.task?.kind === 'work' && v.task.objId === o?.id && v.task.phase === 'do') : undefined;
        if (vendor) vendor.money += cost;
        if (has(n, 'glutton')) this.addMood(n, 10, '吃得很滿足');
        break;
      }
      case 'sleep':
        this.addMood(n, 5, '睡飽了', 180);
        n.indoors = undefined;
        if (o) { const p = this.entryPoint(o); n.x = p.x; n.y = p.y; }
        this.say(n, 'wake');
        break;
      case 'chat':
        if (other) {
          const compat = 1 - Math.abs(n.pers.extro - other.pers.extro) / 150 - Math.abs(n.pers.kind - other.pers.kind) / 200;
          const moodF = (this.mood(n) + this.mood(other)) / 200;
          const kindF = (n.pers.kind + other.pers.kind - 100) / 40;
          this.changeRel(n, other, (compat - 0.55) * 12 * (0.5 + moodF) + kindF + this.rng.range(-2, 2));
        }
        break;
      case 'quarrel':
        if (other) {
          this.changeRel(n, other, -this.rng.int(10, 20));
          this.addMood(n, -10, `和 ${other.name} 吵架`);
          this.addMood(other, -15, `被 ${n.name} 罵`);
          if (has(other, 'coward')) { other.task = undefined; this.fleeFrom(other, n.x, n.y); }
          for (const w of this.npcs) if (w !== n && w !== other && has(w, 'coward') && this.dist(w, n) < 6) this.addMood(w, -5, '看到有人吵架');
        }
        break;
    }
    if (n.indoors) {
      const io = this.obj(n.indoors);
      if (io) { const p = this.entryPoint(io); n.x = p.x; n.y = p.y; }
      n.indoors = undefined;
    }
    n.task = undefined;
    n.anim = 'idle';
    if (other?.task?.npcId === n.id && other.task.kind === 'respond') { other.task = undefined; other.anim = 'idle'; }
  }

  randomSpotNear(o: MapObject | undefined, r: number): Pt | null {
    const cx = o ? o.x + o.def.w / 2 : this.map.w / 2;
    const cy = o ? o.y + o.def.h : this.map.h / 2;
    for (let i = 0; i < 20; i++) {
      const x = Math.floor(cx + this.rng.range(-r, r)), y = Math.floor(cy + this.rng.range(-r / 2, r));
      if (isWalkable(this.map, x, y)) return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  }

  /** 工作地點 */
  workplace(n: Npc): { obj: MapObject; dest: Pt; indoor: boolean } | null {
    const job = JOBS.find((j) => j.id === n.job);
    if (!job) return null;
    const list = this.objectsOfKind(job.place);
    if (!list.length) return null;
    if (job.id === 'lumberjack') {
      // 找一棵靠近小鎮、樹下可以站人的樹
      const trees = list.filter((t) => {
        const b = t.def.block!;
        const x = t.x + b[0], y = t.y + b[1] + b[3];
        return isWalkable(this.map, x, y) && x > 2 && y > 2 && x < this.map.w - 3 && y < this.map.h - 2;
      });
      const t = this.rng.pick(trees.length ? trees : list);
      const b = t.def.block!;
      return { obj: t, dest: { x: t.x + b[0] + 0.5, y: t.y + b[1] + b[3] + 0.5 }, indoor: false };
    }
    const obj = list[n.id % list.length];
    if (job.style === 'indoor') return { obj, dest: this.entryPoint(obj), indoor: true };
    if (job.id === 'vendor') return { obj, dest: { x: obj.x + 1, y: obj.y + 0.6 }, indoor: false };
    if (job.style === 'stand') return { obj, dest: this.entryPoint(obj), indoor: false };
    const spot = this.randomSpotNear(obj, 7);
    return spot ? { obj, dest: spot, indoor: false } : null;
  }

  // ---------- 決策（需求驅動 + 效用評分） ----------
  decide(n: Npc) {
    const cands: { score: number; task: Task }[] = [];
    const urg = (v: number) => Math.pow(clamp((100 - v) / 100, 0, 1), 2);
    const near = (p: Pt) => 1 / (1 + this.dist(n, p) / 40);
    const T = this.t;
    const add = (score: number, task: Omit<Task, 'giveUpAt'>) => {
      if (score > 0) cands.push({ score: score * this.rng.range(0.85, 1.15), task: { giveUpAt: T + 90, ...task } as Task });
    };
    const home = this.obj(n.homeId)!;
    const hour = this.hour;
    const stamPct = (n.stamina / maxStamina(n)) * 100;
    const mood = this.mood(n);

    // 吃東西
    let hungerU = urg(n.satiety) * 1.3;
    if (has(n, 'glutton') && n.satiety < 60) hungerU *= 1.6;
    if (n.satiety < 35) hungerU += 0.5;
    add(hungerU * near(this.entryPoint(home)) * 1.2, { kind: 'eat', objId: home.id, dest: this.entryPoint(home), phase: 'go', label: '回家吃飯' });
    for (const o of this.objectsOfKind('eatery', 'kiosk', 'market')) {
      const cost = o.def.kind === 'eatery' ? 4 : o.def.kind === 'kiosk' ? 5 : 6;
      if (n.money < cost) continue;
      add(hungerU * near(this.entryPoint(o)) * (1 + n.pers.curious / 300), { kind: 'eat', objId: o.id, dest: this.entryPoint(o), phase: 'go', label: `去${o.def.label}吃東西` });
    }

    // 睡覺
    let sleepU = urg(stamPct) * (has(n, 'lazy') ? 1.6 : 1) * (1.1 - n.pers.diligent / 500);
    if (hour >= 22 || hour < 5) sleepU += 1.2;
    else if (hour >= 21) sleepU += 0.5;
    else if (stamPct > 60) sleepU *= 0.3;
    add(sleepU, { kind: 'sleep', objId: home.id, dest: this.entryPoint(home), phase: 'go', label: '回家睡覺' });

    // 夜裡大家都待在家，不做其他事
    const night = hour >= 22 || hour < 5;

    // 工作
    if (!night && hour >= 8 && hour < 18 && n.job !== 'none' && n.workedToday < 360) {
      const wp = this.workplace(n);
      if (wp) {
        const s = 0.55 * (0.5 + n.pers.diligent / 100) * (has(n, 'lazy') ? 0.5 : 1) + (n.money < 20 ? 0.4 : 0);
        add(s * (stamPct > 25 ? 1 : 0.2), { kind: 'work', objId: wp.obj.id, dest: wp.dest, phase: 'go', label: `去${JOBS.find((j) => j.id === n.job)?.name ?? ''}的工作` });
      }
    }

    if (!night) {
      // 社交
      const others = this.npcs.filter((o) => o !== n && o.state === 'normal' && !o.indoors && this.dist(o, n) < 25 && this.isInterruptible(o));
      const socialU = urg(n.social) * (0.5 + n.pers.extro / 100) + 0.05;
      for (const o of others) {
        const rv = this.relV(n.id, o.id);
        if (rv > -30) add(socialU * (1 + rv / 100) * near(o) * 1.3, { kind: 'chat', npcId: o.id, phase: 'go', leader: true, label: `找 ${o.name} 聊天` });
        if (n.money >= 8 && rv >= 25) add((urg(n.social) * 0.5 + 0.1) * (n.pers.kind / 100) * near(o), { kind: 'gift', npcId: o.id, phase: 'go', leader: true, label: `送禮物給 ${o.name}` });
        if ((mood < 50 && rv < 10 && (has(n, 'irritable') || n.pers.kind < 35)) || (rv <= -30 && has(n, 'irritable')))
          add(0.4 * (1 - mood / 100) * (has(n, 'irritable') ? 2 : 1) * (1 - n.pers.kind / 100) * near(o), { kind: 'quarrel', npcId: o.id, phase: 'go', leader: true, label: `找 ${o.name} 吵架` });
        if (n.stats.magic >= 45 && n.mp >= 10 && o.hp < maxHp(o) * 0.7)
          add(0.7 * (n.pers.kind / 100 + 0.3) * near(o), { kind: 'heal', npcId: o.id, phase: 'go', leader: true, label: `幫 ${o.name} 治療` });
      }

      // 休息、娛樂
      const funU = urg(n.fun);
      for (const o of this.objectsOfKind('bench')) add((urg(stamPct) * 0.6 + funU * 0.2) * near(this.entryPoint(o)), { kind: 'rest', objId: o.id, dest: this.entryPoint(o), phase: 'go', label: '坐在長椅上休息' });
      for (const o of this.objectsOfKind('fountain', 'picnic')) add(funU * 0.7 * near(this.entryPoint(o)), { kind: 'fun', objId: o.id, dest: this.entryPoint(o), phase: 'go', label: `去${o.def.label}玩` });
      for (const o of this.objectsOfKind('campfire')) {
        // 傍晚大家喜歡圍著營火
        const evening = hour >= 17 && hour < 22 ? 0.45 : 0.05;
        const side = this.rng.chance(0.5) ? -1 : 1;
        const spot = { x: o.x + 0.5 + side * this.rng.range(1.1, 1.8), y: o.y + 1.6 + this.rng.range(-0.3, 0.8) };
        add((funU * 0.5 + urg(n.social) * 0.3 + evening) * (0.6 + n.pers.extro / 250) * near(spot), { kind: 'fun', objId: o.id, dest: spot, phase: 'go', label: '去營火旁取暖' });
      }
      for (const o of this.map.objects.filter((x) => x.key === 'angel')) add(funU * 0.3 * near(this.entryPoint(o)), { kind: 'fun', objId: o.id, dest: this.entryPoint(o), phase: 'go', label: '看天使像' });
      for (const o of this.objectsOfKind('altar')) add((has(n, 'magicFan') ? 0.35 : 0.02 * (n.pers.curious / 50)) * (0.5 + funU), { kind: 'altar', objId: o.id, dest: this.entryPoint(o), phase: 'go', label: '去祭壇感受魔力' });

      // 魔法
      if (n.stats.magic >= 30 && n.mp >= 5)
        add((0.06 + (has(n, 'magicFan') ? 0.3 : 0) + (has(n, 'showoff') ? 0.1 : 0)) * (n.mp / maxMp(n)) * (n.stats.magic / 60), { kind: 'sparkle', phase: 'do', start: T, until: T + 3, label: '施展小魔法' });

      // 閒逛
      const spot = this.randomSpotNear(undefined, n.pers.curious > 60 ? 30 : 14);
      if (spot) add(0.1 + funU * 0.35 * (0.5 + n.pers.curious / 100), { kind: 'wander', dest: spot, phase: 'go', label: '到處閒逛' });
      add(0.05 + (has(n, 'lazy') ? 0.08 : 0), { kind: 'idle', phase: 'do', start: T, until: T + this.rng.range(4, 10), label: this.rng.chance(0.5) ? '滑手機' : '發呆' });
    }

    if (!cands.length) {
      add(0.01, { kind: 'idle', phase: 'do', start: T, until: T + 5, label: '發呆' });
    }
    cands.sort((a, b) => b.score - a.score);
    const top = cands.slice(0, 3);
    const sum = top.reduce((s, c) => s + c.score, 0);
    let r = this.rng.next() * sum;
    let chosen = top[0];
    for (const c of top) { r -= c.score; if (r <= 0) { chosen = c; break; } }
    const task = chosen.task;
    // 對象要配合
    if (task.npcId !== undefined) {
      const o = this.npc(task.npcId)!;
      if (o.task) this.clearTask(o);
      o.task = { kind: 'respond', npcId: n.id, phase: 'wait', label: `等 ${n.name}`, giveUpAt: T + 20 };
      o.anim = 'idle';
      task.giveUpAt = T + 20;
      if (task.kind === 'heal') o.task.label = `等 ${n.name} 治療`;
      task.path = findPath(this.map, n.x, n.y, o.x, o.y) ?? [];
      n.task = task;
      if (this.dist(n, o) < 1.4) this.beginTogether(n, o);
      return;
    }
    if (task.kind === 'sleep' && n.stamina < maxStamina(n) * 0.3) this.say(n, 'tired');
    if (task.kind === 'eat' && n.satiety < 30) this.say(n, 'hungry');
    if (task.kind === 'work' && this.rng.chance(0.3)) this.say(n, 'work');
    this.setTask(n, task);
  }

  isInterruptible(o: Npc) {
    const k: ActionKind | undefined = o.task?.kind;
    return !k || k === 'wander' || k === 'idle' || k === 'fun' || k === 'rest';
  }

  /** 地圖改版後：大家搬進新家、重新分配工作 */
  relocate() {
    const homes = this.objectsOfKind('home');
    this.npcs.forEach((n, i) => {
      n.homeId = homes[i % homes.length].id;
      n.task = undefined;
      n.indoors = undefined;
      n.state = 'normal';
      n.flight = undefined;
      n.anim = 'idle';
      const p = this.entryPoint(homes[i % homes.length]);
      const w = nearestWalkable(this.map, p.x + this.rng.range(-1, 1), p.y + this.rng.range(0, 1));
      n.x = (w?.x ?? p.x) + 0.5; n.y = (w?.y ?? p.y) + 0.5;
    });
    this.assignJobs(this.npcs);
    this.addLog('world', [], '一陣魔法的光芒閃過，小鎮變成了森林裡的小村莊。大家搬進了新的小木屋。');
  }

  // ---------- 存檔 ----------
  serialize(): string {
    return JSON.stringify({
      v: SAVE_VERSION,
      t: this.t,
      rng: this.rng.state,
      npcs: this.npcs,
      relations: [...this.relations.entries()],
      mapVersion: MAP_VERSION,
      log: this.log.slice(-300),
      scrolls: this.scrolls,
      nextNpcId: this.nextNpcId,
      savedAt: Date.now(),
    });
  }

  static deserialize(json: string): World {
    const d = JSON.parse(json);
    if (d.v !== SAVE_VERSION) throw new Error('存檔版本不相容');
    const w = new World(1);
    w.t = d.t;
    w.rng.state = d.rng;
    w.npcs = d.npcs;
    w.relations = new Map(d.relations);
    w.log = d.log;
    w.scrolls = d.scrolls;
    w.nextNpcId = d.nextNpcId;
    if (d.mapVersion !== MAP_VERSION) w.relocate();
    for (const n of w.npcs) {
      if (n.bubble) n.bubble = undefined;
      // 進行中的雙人互動不存，避免對不起來
      if (n.task && (n.task.npcId !== undefined || n.state !== 'normal')) n.task = undefined;
      if (n.state === 'held' || n.state === 'flying') { n.state = 'normal'; n.flight = undefined; n.anim = 'idle'; }
      if (n.task?.kind === 'respond') n.task = undefined;
      if (!n.task && n.indoors) n.indoors = undefined;
    }
    return w;
  }
}

