import { expect, it } from 'vitest';
import { World, JOBS } from '../src/sim/world';
import { findPath } from '../src/sim/path';

const parts = { body: ['b'], eyes: ['e'], outfit: ['o'], hair: ['h'], acc: ['a'] };

it('工作依名額分配，每個工作地點都走得到', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = new World(seed);
    w.populate(parts, 10);
    const count: Record<string, number> = {};
    for (const n of w.npcs) count[n.job] = (count[n.job] ?? 0) + 1;
    for (const j of JOBS) expect(count[j.id] ?? 0).toBeLessThanOrEqual(j.slots);
    for (const n of w.npcs) {
      const home = w.entryPoint(w.obj(n.homeId)!);
      expect(findPath(w.map, n.x, n.y, home.x, home.y), `${n.name} 回家`).not.toBeNull();
      if (n.job === 'none') continue;
      const wp = w.workplace(n)!;
      expect(wp, n.job).not.toBeNull();
      expect(findPath(w.map, home.x, home.y, wp.dest.x, wp.dest.y), `${n.job} 上班`).not.toBeNull();
    }
  }
  // 吃東西、玩的地方也都走得到
  const w = new World(9);
  w.populate(parts, 1);
  const start = w.entryPoint(w.objectsOfKind('home')[0]);
  for (const o of w.objectsOfKind('market', 'kiosk', 'eatery', 'fountain', 'campfire', 'bench', 'picnic', 'altar', 'chapel', 'fishing', 'home')) {
    const p = w.entryPoint(o);
    expect(findPath(w.map, start.x, start.y, p.x, p.y), o.key).not.toBeNull();
  }
});

it('舊存檔換地圖後會搬家', () => {
  const w = new World(3);
  w.populate(parts, 10);
  const json = JSON.parse(w.serialize());
  json.mapVersion = 1;
  for (const n of json.npcs) { n.job = 'vendor'; n.homeId = 999; }
  const w2 = World.deserialize(JSON.stringify(json));
  expect(w2.npcs.filter((n) => n.job === 'vendor').length).toBe(1);
  for (const n of w2.npcs) expect(w2.obj(n.homeId)?.def.kind).toBe('home');
  w2.advance(600);
});
