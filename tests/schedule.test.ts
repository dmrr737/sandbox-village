import { expect, it } from 'vitest';
import { World } from '../src/sim/world';

it('深夜大部分人在家，白天大部分人在外面', () => {
  const w = new World(11);
  w.populate({ body: ['b'], eyes: ['e'], outfit: ['o'], hair: ['h'], acc: ['a'] }, 10);
  w.advance(16 * 60); // 第 1 天 23:00
  const inside = w.npcs.filter((n) => n.indoors).length;
  w.advance(12 * 60); // 第 2 天 11:00
  const outside = w.npcs.filter((n) => !n.indoors).length;
  console.log({ inside, outside });
  expect(inside).toBeGreaterThanOrEqual(7);
  expect(outside).toBeGreaterThanOrEqual(4);
});
