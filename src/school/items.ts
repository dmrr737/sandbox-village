/** 玩家放的道具：球、零食、紙條、玩具。學生看到會去撿、玩、搶、傳。 */
import type { School, Kid, Agent } from './world';
import { isWalkable } from './map';
import { findPath } from '../sim/path';
import { award } from './play';
import { addRel2, note, newGossip, scene, stat } from './social';

export type ItemKind = 'ball' | 'snack' | 'note' | 'toy';
export interface Item { id: number; kind: ItemKind; x: number; y: number; heldBy?: string; claimed?: string; contest?: string }

export const ITEM_INFO: Record<ItemKind, { icon: string; name: string }> = {
  ball: { icon: '', name: '球' },
  snack: { icon: '', name: '零食' },
  note: { icon: '', name: '紙條' },
  toy: { icon: '', name: '玩具' },
};

const NOTE_TEXT = ['放學去福利社！', '你是笨蛋（畫了一個鬼臉）', '我喜歡……（被塗掉了）', '明天考試借我抄', '下課去操場集合', '老師今天心情不好，小心', '猜猜我是誰？', '今天午餐好難吃'];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function placeItem(w: School, kind: ItemKind, x: number, y: number): boolean {
  if (!isWalkable(w.map, Math.floor(x), Math.floor(y))) return false;
  w.items.push({ id: ++w.itemSeq, kind, x, y });
  if (w.items.length > 12) w.items.shift();
  award(w, 'item');
  w.meta.n['item_' + kind] = 1;
  if ((['ball', 'snack', 'note', 'toy'] as const).every((x) => w.meta.n['item_' + x])) award(w, 'item4');
  return true;
}

/** 每種道具誰比較有興趣 */
function interest(w: School, k: Kid, kind: ItemKind): number {
  const p = w.prof(k.no);
  switch (kind) {
    case 'ball': return 0.25 + (p.brk.sport ?? 0) * 0.3 + (k.no === '07' ? -1 : 0);
    case 'snack': return k.no === '15' ? 1 : 0.45 + (100 - k.satiety) / 200;
    case 'note': return ['09', '07', '02', '16'].includes(k.no) ? 0.8 : 0.4;
    case 'toy': return (p.brk.slime ?? 0) * 0.5 + (['03', '12', '19'].includes(k.no) ? 0.4 : 0.25);
  }
}

/** 下課時決定要不要去撿附近的道具 */
export function itemDecide(w: School, k: Kid, indoorOnly: boolean): boolean {
  if (!w.items.length) return false;
  const r = w.rng;
  let best: Item | undefined; let bd = 9;
  for (const it of w.items) {
    if (it.heldBy) continue;
    const d = w.dist(k, it);
    if (d >= bd) continue;
    if (indoorOnly && !w.inClassroom(it)) continue;
    // 已經有人要去撿：零食會有人搶
    if (it.claimed && (it.kind !== 'snack' || it.contest)) continue;
    best = it; bd = d;
  }
  if (!best || !r.chance(clamp(interest(w, k, best.kind), 0, 0.95))) return false;
  if (best.claimed) best.contest = k.no; else best.claimed = k.no;
  const info = ITEM_INFO[best.kind];
  if (r.chance(0.4)) w.sayText(k, r.pick([`咦？那邊有${info.name}！`, `地上有${info.name}欸！`, '那是什麼？']), 2.5);
  w.setTask(k, { kind: 'getItem', label: `去撿地上的${info.name}`, dest: { x: best.x, y: best.y }, phase: 'go', until: w.clock + 60, target: String(best.id) });
  return true;
}

function drop(_w: School, it: Item, k?: Kid) {
  if (k) { it.x = k.x; it.y = k.y + 0.2; }
  it.heldBy = undefined; it.claimed = undefined; it.contest = undefined;
}

/** 走到道具旁邊 */
export function itemArrived(w: School, k: Kid, itemId: number) {
  const r = w.rng;
  const it = w.items.find((x) => x.id === itemId);
  if (!it || it.heldBy || (it.claimed && it.claimed !== k.no && it.contest !== k.no)) { w.sayText(k, '咦？不見了。', 2); k.task = undefined; return; }
  // 搶零食
  if (it.kind === 'snack' && it.claimed && it.contest) {
    const other = w.kid(it.claimed === k.no ? it.contest : it.claimed);
    if (other?.present && w.dist(other, k) < 2.2) {
      w.sayText(k, '那是我先看到的！', 3);
      w.later.push({ at: w.clock + 1.8, fn: () => w.sayText(other, '明明就是我！', 3) });
      addRel2(k, other, -0.05);
      if (r.chance(0.35)) w.later.push({ at: w.clock + 3.5, fn: () => { w.addLog('fight', [k.no, other.no], `${w.callName(k)} 和 ${w.callName(other)} 為了地上的零食吵起來。`); w.onFight(k, other); } });
      else { w.later.push({ at: w.clock + 3.5, fn: () => w.sayText(k, '好啦，一人一半。', 3) }); addRel2(k, other, 0.07); note(k, `撿到零食，跟 ${w.callName(other)} 一人一半。`, 1); note(other, `跟 ${w.callName(k)} 分了地上的零食。`, 1); }
    }
  }
  it.heldBy = k.no;
  const info = ITEM_INFO[it.kind];
  switch (it.kind) {
    case 'ball': {
      w.sayText(k, r.pick(['有球！來玩！', '誰要一起踢球？', '傳球傳球！']), 3);
      w.setTask(k, { kind: 'ballPlay', label: '玩撿到的球', dest: { x: k.x, y: k.y }, phase: 'do', until: w.clock + r.range(45, 80), target: String(it.id), route: [{ x: k.x, y: k.y }] });
      // 附近有興趣的人會加入
      const join = w.kids.filter((o) => o !== k && o.present && w.free(o) && w.dist(o, k) < 7 && o.no !== '07' && r.chance(0.5)).slice(0, 3);
      for (const o of join) w.setTask(o, { kind: 'ballPlay', label: `和 ${w.callName(k)} 玩球`, dest: { x: k.x, y: k.y }, phase: 'do', until: w.clock + r.range(35, 70), route: [{ x: k.x, y: k.y }] });
      for (const o of join) addRel2(k, o, 0.02);
      note(k, '撿到一顆球，大家一起玩。', 1);
      if (w.inClassroom(k) && w.inClassroom(w.teacher) && r.chance(0.5)) w.later.push({ at: w.clock + 8, fn: () => {
        if (!w.items.includes(it) || it.heldBy !== k.no) return;
        w.sayText(w.teacher, '不要在教室玩球！沒收！', 3);
        w.items = w.items.filter((x) => x !== it);
        for (const o of w.kids) if (o.task?.kind === 'ballPlay') o.task = undefined;
        w.addLog('item', [k.no], `${w.callName(k)} 在教室玩球，被導師沒收了。`);
      } });
      break;
    }
    case 'snack':
      w.sayText(k, r.pick(['耶！零食！', '這是誰的？我吃了喔。', '（喀滋喀滋）']), 3);
      w.items = w.items.filter((x) => x !== it);
      w.setTask(k, { kind: 'snackEat', label: '吃撿到的零食', phase: 'do', until: w.clock + 15, doAnim: 'pickup' });
      k.satiety = clamp(k.satiety + 15, 0, 100); k.mood = clamp(k.mood + 5, 0, 100);
      note(k, '在地上撿到零食，好幸運！', 1.2);
      break;
    case 'note': {
      const text = r.pick(NOTE_TEXT);
      w.items = w.items.filter((x) => x !== it);
      w.sayText(k, '（偷看紙條）', 2);
      w.later.push({ at: w.clock + 2, fn: () => { w.sayText(k, `上面寫「${text}」！`, 4); w.fx('laugh', k.x, k.y - 1.8); } });
      newGossip(w, `有人在地上撿到一張紙條，上面寫著「${text}」。`, [], w.nearby(k, 5));
      note(k, `撿到一張紙條，上面寫「${text}」。`, 1.5);
      scene(w, `${w.callName(k)} 撿到神秘紙條「${text}」`, 2.5, [k.no]);
      // 拿去給好朋友看
      const f = w.kids.filter((o) => o !== k && o.present && w.free(o) && w.dist(o, k) < 10).sort((a, b) => w.liking(k.no, b.no) - w.liking(k.no, a.no))[0];
      if (f) w.later.push({ at: w.clock + 4, fn: () => { if (k.task?.kind === 'readNote') w.approach(k, f, 'chat', `拿紙條給 ${w.callName(f)} 看`); } });
      w.setTask(k, { kind: 'readNote', label: '看撿到的紙條', phase: 'do', until: w.clock + 6, doAnim: 'pickup' });
      break;
    }
    case 'toy':
      w.sayText(k, r.pick(['好可愛的玩具！', '這是誰的？借我玩一下。']), 3);
      w.setTask(k, { kind: 'toyPlay', label: `玩撿到的${info.name}`, phase: 'do', until: w.clock + r.range(30, 55), doAnim: 'pickup', target: String(it.id) });
      note(k, '撿到一個玩具，玩了好久。', 0.8);
      // 有人想借
      w.later.push({ at: w.clock + r.range(8, 15), fn: () => {
        if (k.task?.kind !== 'toyPlay') return;
        const o = w.kids.find((x) => x !== k && x.present && w.free(x) && w.dist(x, k) < 4);
        if (!o) return;
        w.sayText(o, '借我玩！', 2.5);
        const share = w.liking(k.no, o.no) > 0.2 || r.chance(0.4);
        w.later.push({ at: w.clock + 1.8, fn: () => {
          w.sayText(k, share ? '好啊，給你。' : '不要，是我先撿到的！', 3);
          addRel2(k, o, share ? 0.05 : -0.05);
          if (share) { it.heldBy = o.no; k.task = undefined; w.setTask(o, { kind: 'toyPlay', label: `玩 ${w.callName(k)} 借的玩具`, phase: 'do', until: w.clock + 30, doAnim: 'pickup', target: String(it.id) }); stat(k, 'helped'); }
        } });
      } });
      break;
  }
}

/** 撿到道具之後在做的事 */
export function itemTick(w: School, k: Kid, dt: number): boolean {
  const t = k.task;
  if (!t) return false;
  const r = w.rng;
  switch (t.kind) {
    case 'ballPlay': {
      const it = t.target ? w.items.find((x) => x.id === Number(t.target)) : undefined;
      const c = t.route?.[0] ?? { x: k.x, y: k.y };
      k.anim = 'walk';
      if (!t.path?.length) {
        for (let i = 0; i < 6; i++) {
          const p = { x: c.x + r.range(-3, 3), y: c.y + r.range(-2, 2) };
          if (!isWalkable(w.map, Math.floor(p.x), Math.floor(p.y)) || (w.inClassroom(c) !== w.inClassroom(p))) continue;
          t.path = findPath(w.map, k.x, k.y, p.x, p.y, 2000) ?? [];
          break;
        }
        if ((t.next ?? 0) < w.clock) { t.next = w.clock + r.range(5, 10); if (r.chance(0.5)) w.sayText(k, r.pick(['傳過來！', '我的！', '好球！', '射門！']), 2); }
      }
      w.moveAlong(k, dt, w.speedOf(k) * 0.9);
      if (it && it.heldBy === k.no) { it.x = k.x + 0.35; it.y = k.y + 0.1; }
      if (w.clock >= t.until) { if (it && it.heldBy === k.no) drop(w, it, k); k.task = undefined; }
      return true;
    }
    case 'toyPlay': {
      k.anim = 'pickup';
      const it = t.target ? w.items.find((x) => x.id === Number(t.target)) : undefined;
      if (it && it.heldBy === k.no) { it.x = k.x + 0.3; it.y = k.y - 0.2; }
      if (w.clock >= t.until) { if (it && it.heldBy === k.no) drop(w, it, k); k.task = undefined; }
      return true;
    }
    case 'snackEat': case 'readNote':
      k.anim = 'pickup';
      if (w.clock >= t.until) k.task = undefined;
      return true;
  }
  return false;
}

/** 上課時教室地上有道具：有人分心，老師會沒收 */
export function itemsInClass(w: School, teacher: Agent) {
  const r = w.rng;
  for (const it of [...w.items]) {
    if (it.heldBy || !w.inLessonRoom(it)) continue;
    const near = w.kids.filter((k) => k.present && k.task?.kind === 'class' && w.dist(k, it) < 3);
    if (near.length && r.chance(0.5)) {
      const k = r.pick(near);
      w.sayText(k, `（偷看地上的${ITEM_INFO[it.kind].name}）`, 3);
      k.focus = clamp(k.focus - 0.1, 0, 1);
    }
    if (r.chance(0.3)) {
      w.sayText(teacher, `地上怎麼有${ITEM_INFO[it.kind].name}？沒收！`, 3);
      w.items = w.items.filter((x) => x !== it);
      w.addLog('item', [], `老師在教室地上發現${ITEM_INFO[it.kind].name}，沒收了。`);
      return;
    }
  }
}
