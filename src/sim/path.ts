/** 尋路只需要地圖大小和可走格 */
export interface WalkGrid { w: number; h: number; walk: Uint8Array }
const isWalkable = (m: WalkGrid, x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && m.walk[y * m.w + x] === 1;

export interface Pt { x: number; y: number }

/** A* 尋路（8 方向，不切牆角）。回傳格中心座標的路徑，不含起點。 */
export function findPath(map: WalkGrid, sx: number, sy: number, gx: number, gy: number, maxNodes = 6000): Pt[] | null {
  const W = map.w;
  sx = Math.floor(sx); sy = Math.floor(sy); gx = Math.floor(gx); gy = Math.floor(gy);
  if (!isWalkable(map, gx, gy)) {
    const alt = nearestWalkable(map, gx, gy);
    if (!alt) return null;
    gx = alt.x; gy = alt.y;
  }
  if (sx === gx && sy === gy) return [{ x: gx + 0.5, y: gy + 0.5 }];
  const start = sy * W + sx, goal = gy * W + gx;
  const g = new Map<number, number>([[start, 0]]);
  const came = new Map<number, number>();
  const open: { i: number; f: number }[] = [{ i: start, f: 0 }];
  const closed = new Set<number>();
  const h = (i: number) => {
    const dx = Math.abs((i % W) - gx), dy = Math.abs(Math.floor(i / W) - gy);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
  };
  let expanded = 0;
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (open[k].f < open[bi].f) bi = k;
    const cur = open.splice(bi, 1)[0].i;
    if (cur === goal) break;
    if (closed.has(cur)) continue;
    closed.add(cur);
    if (++expanded > maxNodes) return null;
    const cx = cur % W, cy = Math.floor(cur / W);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!isWalkable(map, nx, ny)) continue;
        if (dx && dy && (!isWalkable(map, cx + dx, cy) || !isWalkable(map, cx, cy + dy))) continue;
        const ni = ny * W + nx;
        const ng = (g.get(cur) ?? 0) + (dx && dy ? 1.414 : 1);
        if (ng < (g.get(ni) ?? Infinity)) {
          g.set(ni, ng);
          came.set(ni, cur);
          open.push({ i: ni, f: ng + h(ni) });
        }
      }
  }
  if (!came.has(goal)) return null;
  const path: Pt[] = [];
  for (let c = goal; c !== start; c = came.get(c)!) path.push({ x: (c % W) + 0.5, y: Math.floor(c / W) + 0.5 });
  return path.reverse();
}

export function nearestWalkable(map: WalkGrid, x: number, y: number): Pt | null {
  x = Math.floor(x); y = Math.floor(y);
  for (let r = 0; r < 12; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (isWalkable(map, x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
  return null;
}
