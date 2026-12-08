import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isWalkable } from '../src/sim/map';

const parts = { body: ['b'], eyes: ['e'], outfit: ['o'], hair: ['h'], acc: ['a'] };

describe('模擬核心', () => {
  it('跑三天不出錯，數值合理', () => {
    const w = new World(42);
    w.populate(parts, 10);
    const kinds = new Map<string, number>();
    for (let i = 0; i < 3 * 1440; i++) {
      w.advance(1);
      for (const n of w.npcs) if (n.task) kinds.set(n.task.kind, (kinds.get(n.task.kind) ?? 0) + 1);
    }
    for (const n of w.npcs) {
      for (const v of [n.x, n.y, n.hp, n.mp, n.stamina, n.satiety, n.social, n.fun, n.money]) expect(Number.isFinite(v)).toBe(true);
      expect(n.satiety).toBeGreaterThan(0);
    }
    console.log('行為分佈', Object.fromEntries(kinds));
    const types: Record<string, number> = {}; w.log.forEach((e) => (types[e.type] = (types[e.type] ?? 0) + 1)); console.log(types);
    expect(w.log.length).toBeGreaterThan(5);
    expect(kinds.get('sleep')).toBeGreaterThan(0);
    expect(kinds.get('chat')).toBeGreaterThan(0);
  });

  it('同一個種子結果一樣', () => {
    const run = () => { const w = new World(7); w.populate(parts, 6); w.advance(600); return w.serialize().replace(/"savedAt":\d+/, ''); };
    expect(run()).toBe(run());
  });

  it('丟人會落地，存讀檔可還原', () => {
    const w = new World(3);
    w.populate(parts, 4);
    const n = w.npcs[0];
    expect(w.grab(n.id)).toBe(true);
    w.moveHeld(n.id, 31, 19);
    w.release(n.id, 25, 0);
    w.advance(5);
    expect(n.state === 'normal' || n.state === 'down').toBe(true);
    expect(isWalkable(w.map, Math.floor(n.x), Math.floor(n.y))).toBe(true);
    const w2 = World.deserialize(w.serialize());
    expect(w2.npcs.length).toBe(4);
    w2.advance(60);
  });
});
